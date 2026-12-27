// Resource owner: RO-07, RO-08, RO-53 (signaling broadcast delivery, asset
// duration reads and the browser receipt ledger; see
// docs/design/resource-ownership-registry.md).
import { roomServiceRoutes, SIGNALING_BROADCAST_PATH } from './room-service-routes.ts';
import { PRO_SIGNALING_TICKET_VERSION, PRO_SIGNALING_TICKET_KIND } from './signaling-transport.ts';
import { roomStorage } from './pro-room-storage.ts';
import {
  DEVICE_PLATFORM_HEADER,
  PRO_ROOM_ENTRY_TICKET_HEADER,
  PRO_ROOM_KNOWN_PLAYLIST_HEADER,
  PRO_ROOM_PLAYING_CHECKPOINT_HEADER,
  parseProRoomPlayingCheckpoint,
  proSessionSchema,
  proRoomPath,
  proRoomCodeFromPath,
  SYSTEM_AUDIO_END_REASON_HEADER,
  type ProRoomPlayingCheckpoint,
  type SystemAudioEndReason,
} from './pro-room-session-contract.ts';
import {
  roomRoutes,
  projectionSchema,
  receiptSchema,
  INITIAL_MEDIA_ASSET_VERSION,
} from './developer-api-internal.ts';
import {
  ACCOUNT_ASSERTION_AUDIENCE_PRO_ROOM,
  ACCOUNT_ASSERTION_HEADER,
  verifyAccountAssertion,
} from './account-assertion.ts';
import {
  initialEffectsState,
  mergeRoomEffectsPatch,
  normalizeStoredEffects,
  parseRoomEffects,
  parseRoomEffectsPatch,
  publicEffects,
  publicSettingsSync,
} from './pro-room-effects.ts';
import {
  developerQueueMode,
  initialQueueModeState,
  isPlaylistVideoShuffle,
  newPlaylistVideoShuffle,
  normalizeStoredQueueMode,
  parseQueueModeValues,
  PLAYLIST_MAX_ITEMS,
  playlistVideoOrder,
  publicQueueMode,
  QUEUE_ITEM_ID_RE,
  shuffledQueueItemIds,
  shuffleOrderStartingAt,
  shuffleOrderWithAdded,
  successorAfterRemoval,
} from './pro-room-queue-mode.ts';
import type { PlaylistVideoShuffle, StoredQueueMode } from './pro-room-queue-mode.ts';
import {
  emptyPlaylistSlots,
  inactivePlaylistItems,
  isPlaylistSlot,
  parseStoredPlaylistSlots,
  playlistItemsAt,
  PRO_ROOM_PLAYLIST_SLOT_COUNT,
  referencedPlaylistAssetIds,
  storedPlaylistSlots,
  summarizePlaylistSlots,
  swapActivePlaylist,
} from './pro-room-playlists.ts';
import type { ProRoomPlaylistSlots } from './pro-room-playlists.ts';
import {
  capabilitiesFromPermissions,
  clonePermissionSet,
  DELEGATED_ADMIN_PERMISSIONS,
  isProInternalAuthorityPermission,
  MEMBER_PERMISSIONS,
  normalizePermissionSet,
  OWNER_PERMISSIONS,
  PRO_ROOM_PERMISSION_KEYS,
  requiredProSystemMessagePermission,
} from './pro-room-permissions.ts';
import type {
  ProRoomCapability,
  ProRoomPermission,
  ProRoomPermissionSet,
  ProRoomRole,
} from './pro-room-permissions.ts';
import type { RoomEffectsPatch, RoomEffectsState } from './pro-room-effects.ts';
import {
  ProRoomDiagnostics,
  type ProRoomDiagnosticDetail,
  type ProRoomDiagnosticEvent,
  type ProRoomDiagnosticEventReason,
} from './pro-room-diagnostics.ts';
import { hasExactKeys, isSafeNonNegativeInteger } from './pro-room-validation.ts';
import { PRO_ROOM_MEDIA_COPY_TIMEOUT_MS } from './pro-room-media-timing.ts';
import {
  PRO_ROOM_PLAYBACK_COMMIT_LEAD_MS,
  PRO_ROOM_PLAYBACK_TRANSITION_DEADLINE_MS,
  type ProRoomPlaybackTimingMode,
} from './pro-room-playback-timing.ts';
import {
  PRO_ROOM_BOT_REQUEST_LEASE_MS,
  PRO_ROOM_REQUEST_RECEIPT_TTL_MS,
  proRoomCompletionReceiptTtlMs,
  proRoomPlaybackReceiptTtlMs,
} from './pro-room-receipt-timing.ts';
import {
  PRO_ROOM_ACTIVATION_CLAIM_MAX_LIFETIME_MS as ACTIVATION_CLAIM_MAX_LIFETIME_MS,
  PRO_ROOM_OWNER_TRANSFER_CLAIM_DEFAULT_LIFETIME_MS as OWNER_TRANSFER_CLAIM_DEFAULT_LIFETIME_MS,
  createProRoomOwnerTransferCommitProof as ownerTransferCommitProof,
  inspectProRoomOwnerTransferClaim as inspectOwnerTransferClaim,
  issueProRoomActivationClaim,
  issueProRoomOwnerRecoveryClaim,
  issueProRoomOwnerTransferClaim,
  verifyProRoomActivationClaim as verifyActivationClaim,
  verifyProRoomOwnerRecoveryClaim as verifyOwnerRecoveryClaim,
  verifyProRoomOwnerTransferRevocationReceipt as verifyOwnerTransferRevocationReceipt,
} from './pro-room-claims.ts';
import {
  base64UrlDecode,
  base64UrlEncode,
  constantTimeEqual,
  hmacBase64Url,
  hmacBytes,
  randomToken,
  sha256Base64Url,
  sha256Bytes,
} from './pro-room-crypto.ts';
import { botAnswer, type BotAnswerCode } from './pro-bot-answers.ts';
import { isSafeVisibleDisplayName } from './display-name-policy.ts';
import {
  INITIAL_PRO_ROOM_GENERATION,
  isProRoomGeneration,
  proRoomGenerationHeaderValue,
  proRoomMediaPrefix,
  proRoomObjectName,
} from './pro-room-generation.ts';
import { isUnplayableAudioType } from '../src/media/unplayable-audio.ts';
import { cancelReadableBody, readBodyBytesLimited } from './pro-room-body.ts';
import {
  checkDeveloperMutationCredential,
  developerMutationScopes,
} from './developer-api-credential.ts';
import {
  readAppBuildFloor,
  readFailStaticServiceMaintenance,
  readServiceMaintenance,
  readSettledServiceMaintenance,
  serviceMaintenanceEndedAtMs,
  serviceMaintenanceResponse,
} from './service-maintenance.ts';
import {
  APP_BUILD_HEADER,
  APP_UPDATE_REQUIRED_CODE,
  parseAppBuild,
} from './app-build-floor-contract.ts';
import { maintenanceGateDiagnostic, reportProRoomFrontDiagnostic } from './pro-room-diagnostics.ts';
import {
  PRO_ROOM_FILE_DURATION_READER,
  readProRoomFileDuration,
} from './pro-room-media-duration.ts';
import { resolveProYouTubeDuration } from './pro-youtube-duration.ts';
import { logErrorClass } from './worker-log.ts';
import {
  finalizeProRoomActivationEntitlement,
  releaseProRoomActivationReservation,
  reserveProRoomActivationEntitlement,
  reserveProRoomOwnershipTransferEntitlement,
} from './pro-room-grants.ts';

export { MusixquareServiceControl } from './service-control-object.ts';
export {
  issueProRoomActivationClaim,
  issueProRoomOwnerRecoveryClaim,
  issueProRoomOwnerTransferClaim,
} from './pro-room-claims.ts';
export type {
  ProRoomActivationClaimOptions,
  ProRoomOwnerRecoveryClaimOptions,
  ProRoomOwnerTransferClaimOptions,
} from './pro-room-claims.ts';

type JsonRecord = Record<string, unknown>;
type HeaderRecord = Record<string, string>;

interface FetcherPort {
  fetch(request: Request): Promise<Response>;
}

type FetchOperation = (request: Request) => Promise<Response>;

interface DurableObjectNamespacePort {
  idFromName(name: string): unknown;
  get(id: unknown): FetcherPort;
}

interface D1BoundStatementPort {
  first(): Promise<JsonRecord | null>;
  all(): Promise<{ results?: JsonRecord[] }>;
  run(): Promise<unknown>;
}

interface D1PreparedStatementPort {
  bind(...values: unknown[]): D1BoundStatementPort;
}

interface D1DatabasePort {
  prepare(query: string): D1PreparedStatementPort;
  batch?(statements: D1BoundStatementPort[]): Promise<unknown[]>;
}

interface R2ObjectPort {
  readonly key?: string;
  readonly size?: number;
  readonly etag?: string;
  readonly uploaded?: Date;
  readonly customMetadata?: Record<string, string>;
  readonly httpMetadata?: { readonly contentType?: string };
  readonly body?: ReadableStream<Uint8Array>;
}

interface R2BucketPort {
  list(options?: { prefix?: string; cursor?: string; limit?: number }): Promise<unknown>;
  head(key: string): Promise<R2ObjectPort | null>;
  get(
    key: string,
    options?: { range: { offset: number; length: number } },
  ): Promise<R2ObjectPort | null>;
  put(
    key: string,
    value: ReadableStream | ArrayBuffer | ArrayBufferView | string | null,
    options?: unknown,
  ): Promise<unknown>;
  delete(keys: string | string[]): Promise<void>;
}

interface DurableObjectStoragePort {
  get(key: string | string[]): Promise<unknown>;
  put(key: string | Record<string, unknown>, value?: unknown): Promise<void>;
  delete(key: string | string[]): Promise<unknown>;
  transaction?<T>(callback: (storage: DurableObjectStoragePort) => Promise<T>): Promise<T>;
  getAlarm?(): Promise<number | null>;
  setAlarm(value: number): Promise<void>;
  deleteAlarm(): Promise<void>;
}

interface DurableObjectStatePort {
  readonly storage: DurableObjectStoragePort;
  blockConcurrencyWhile?<T>(callback: () => Promise<T>): Promise<T>;
  waitUntil?(promise: Promise<unknown>): void;
}

interface ProRoomEnvPort {
  readonly ADMIN_METRICS_DB?: D1DatabasePort;
  readonly ALLOWED_ORIGINS?: unknown;
  readonly ASSET_GC_GRACE_SECONDS?: unknown;
  readonly CF_VERSION_METADATA?: { readonly id?: unknown };
  readonly DECOMMISSION_FINAL_EMPTY_WINDOW_SECONDS?: unknown;
  readonly DEVELOPER_API_DB?: D1DatabasePort;
  readonly DEVELOPER_API_LIMITERS?: DurableObjectNamespacePort;
  readonly MUSIXQUARE_ADMIN_DB?: D1DatabasePort;
  readonly MUSIXQUARE_AUTH_DB?: D1DatabasePort;
  readonly MUSIXQUARE_SERVICE_CONTROL?: unknown;
  readonly MXQR_PRO_ROOM_ACCOUNT_ASSERTION_SECRET?: unknown;
  readonly PRESENCE_TTL_SECONDS?: unknown;
  readonly PRESIGN_TTL_SECONDS?: unknown;
  readonly PRO_MEDIA_BUCKET?: R2BucketPort;
  readonly PRO_ROOM_ACTIVATION_SECRET?: unknown;
  readonly PRO_ROOM_PIN_PEPPER?: unknown;
  readonly PRO_ROOM_RATE_LIMIT_SECRET?: unknown;
  readonly PRO_ROOM_SESSION_SECRET?: unknown;
  readonly PRO_ROOMS?: DurableObjectNamespacePort;
  readonly PRO_SIGNALING_ROOMS?: DurableObjectNamespacePort;
  readonly PRO_SIGNALING_SECRET?: unknown;
  readonly PRO_YOUTUBE_METADATA?: FetcherPort;
  readonly R2_ACCESS_KEY_ID?: unknown;
  readonly R2_ACCOUNT_ID?: unknown;
  readonly R2_BUCKET_NAME?: unknown;
  readonly R2_SECRET_ACCESS_KEY?: unknown;
  readonly RESERVATION_TTL_SECONDS?: unknown;
  readonly SESSION_TTL_SECONDS?: unknown;
}

interface ProRoomWorkerHandler {
  fetch(request: Request, env: ProRoomEnvPort): Promise<Response>;
}

interface PlaylistYouTubeSource {
  kind: 'youtube';
  videoId: string;
  playlistId?: string;
  videoIds?: string[];
}

interface PlaylistR2Source {
  kind: 'pro-r2';
  assetId: string;
  version: number;
  byteLength: number;
  mime: string;
  sha256?: string;
}

type PlaylistSource = PlaylistYouTubeSource | PlaylistR2Source;

interface PlaylistItem {
  queueItemId: string;
  name: string;
  title?: string;
  artist?: string;
  thumbnail?: string;
  source: PlaylistSource;
  developerOwnerKeyId?: string;
}

interface PlaybackState {
  coordinatorEpoch: number;
  revision: number;
  state: 'idle' | 'playing' | 'paused';
  queueItemId: string | null;
  positionSeconds: number;
  updatedAtMs: number;
  youtubeVideoId: string | null;
  youtubeSubIndex: number | null;
}

interface PlaybackMediaIdentity {
  youtubeVideoId: string;
  youtubeSubIndex: number;
}

type PlaybackDurationIdentity =
  | {
      queueItemId: string;
      mediaKind: 'file';
      assetId: string;
      assetVersion: number;
      byteLength: number;
    }
  | { queueItemId: string; mediaKind: 'youtube'; youtubeVideoId: string; youtubeSubIndex: number };

interface PlaybackDurationEvidence {
  identity: PlaybackDurationIdentity;
  // Null is an explicit provider-confirmed unplayable video, never unknown/live.
  durationSeconds: number | null;
  checkedAtMs: number;
  // 8.9.5-8.10.0 also stored client-supplied 'upload' lengths. Those, like
  // server file lengths without the current `reader`, are discarded on load.
  source: 'server' | 'controller';
  // PRO_ROOM_FILE_DURATION_READER behind a server file length. Older Workers
  // ignore and drop the key; this Worker then rebuilds the entry from the asset.
  reader?: number;
}

interface AssetDurationEvidence {
  assetVersion: number;
  byteLength: number;
  roomGeneration: number;
  durationSeconds: number;
  checkedAtMs: number;
  source: PlaybackDurationEvidence['source'];
  // Current-reader server length beneath a controller value, measured before
  // or after it. Later controller reports keep the same floor; older Workers
  // ignore and drop the key.
  measuredSeconds?: number;
  // Reader version of a server length, or of a controller value's
  // `measuredSeconds` (or its unknown result when absent). Server evidence
  // without the current version, and legacy 'upload' evidence, count as
  // absent. Older Workers keep the key until they rewrite the evidence.
  reader?: number;
}

function durationSourcePriority(source: PlaybackDurationEvidence['source']) {
  return source === 'controller' ? 2 : 1;
}

interface PlaybackDurationProbe {
  identity: PlaybackDurationIdentity;
  attempts: number;
  retryAtMs: number;
  // First YouTube "not found" answer for this identity. A later answer from a
  // separate lookup confirms it. Older Workers keep or drop the extra key.
  notFoundAtMs?: number;
}

type PlaybackAuthorityCommand =
  | {
      type: 'play' | 'pause' | 'stop';
      baseRevision: number;
    }
  | {
      type: 'next' | 'previous';
      baseRevision: number;
      /** The pending transition this press steps on from; without one, the committed track. */
      pendingTransitionId?: string;
      /** A YouTube playlist crossing into its next video by itself, not a person's Next. */
      automatic?: true;
    }
  | {
      type: 'seek';
      baseRevision: number;
      positionSeconds: number;
      /** The pending transition whose media the person moved, when it is not the committed one. */
      pendingTransitionId?: string;
    }
  | {
      type: 'select';
      baseRevision: number;
      queueItemId: string;
      state: 'playing' | 'paused';
      positionSeconds: number;
      youtubeVideoId?: string;
      youtubeSubIndex?: number;
    }
  | {
      type: 'ended' | 'unavailable';
      baseRevision: number;
      queueItemId: string;
      mediaKind: 'file' | 'youtube';
      observedPositionSeconds: number;
      durationSeconds: number | null;
      youtubeVideoId?: string;
      youtubeSubIndex?: number;
    };

interface PlaybackAuthorityResult {
  status: string | number;
  error?: string;
  event?: JsonRecord | null;
  cancelEvent?: JsonRecord | null;
  transitionId?: string;
  targets?: string[];
}

interface PlaybackOutcome {
  event?: JsonRecord | null;
  cancelEvent?: JsonRecord | null;
  targets?: string[];
}

/** What playback goes on with once its row has left the playlist. */
interface PlaybackAfterRemoval {
  queueItemId: string;
  state: PlaybackState['state'];
  positionSeconds: number;
  mediaIdentity: PlaybackMediaIdentity | null;
  /** Null commits the paused row at once instead of preparing a start. */
  timingMode: ProRoomPlaybackTimingMode | null;
  /** Null starts the pass at the video that the row's link names. */
  videoStartIndex: number | null;
  developerCommandId: string | null;
}

interface AppliedPlaybackRemoval {
  cancelEvent: JsonRecord | null;
  commitEvent: JsonRecord;
  outcome: PlaybackOutcome | null;
}

interface PlaybackBroadcastOptions {
  basePlaybackRevision?: number;
}

interface PresenceRevision {
  coordinatorEpoch: number;
  presenceRevision: number;
}

type PlaybackManifestResult =
  | { error: string; status: number }
  | {
      index: number;
      videoIds: string[];
      mediaIdentity: PlaybackMediaIdentity;
    };

interface RoomSession {
  participantId: string;
  memberId: string;
  memberDisplayNumber?: number;
  peerOrdinal?: number;
  displayName: string;
  role: ProRoomRole;
  authEpoch: number;
  roomGeneration: number;
  createdAtMs: number;
  expiresAtMs: number;
  signalingTicketSequence: number;
  presenceIncarnationId: string | null;
  accountId?: string;
  accountLeaseExpiresAtMs?: number;
  /** Retention only; never evidence of current account identity or authority. */
  detachedAccountMemberId?: string;
}

interface PresenceParticipant {
  participantId: string;
  presenceIncarnationId: string;
  sessionHash: string;
  memberId: string;
  memberDisplayNumber?: number;
  displayName: string;
  role: ProRoomRole;
  accountId?: string;
  devicePlatform: string;
  joinedAtMs: number;
  lastSeenAtMs: number;
}

interface PresenceState {
  coordinatorEpoch: number;
  revision: number;
  /**
   * Always null: a PRO room has no browser coordinator, and the public
   * snapshot reports the constant. The key stays in stored state so that a
   * PRO Worker this one replaced, after a rollback, still reads null and does
   * not fence every room it loads (see normalizeLoadedPlaybackAuthority).
   */
  coordinatorParticipantId: null;
  participants: Record<string, PresenceParticipant>;
}

interface SystemAudioSfuPublication {
  publicationId: string;
  sessionId: string;
  track: {
    trackName: string;
    mid?: string;
  };
}

interface SystemAudioDirectPublication {
  publicationId: string;
  transport: 'lan-direct';
  protocolVersion: 2;
}

type SystemAudioPublication = SystemAudioSfuPublication | SystemAudioDirectPublication;

interface SystemAudioState {
  generation: number;
  status: 'idle' | 'preparing' | 'live';
  ownerParticipantId: string | null;
  ownerPresenceIncarnationId: string | null;
  leaseId: string | null;
  claimExpiresAt: number | null;
  liveExpiresAt: number | null;
  publication: SystemAudioPublication | null;
}

interface RoomQuota {
  limitBytes: number;
  perAssetLimitBytes: number;
  usedBytes: number;
  reservedBytes: number;
}

interface PinRecord {
  salt: string;
  iterations: number;
  hash: string;
}

interface AccountMember {
  memberId: string;
  displayName: string;
  displayNumber: number;
  role: ProRoomRole;
  permissions: ProRoomPermissionSet;
  createdAtMs: number;
  updatedAtMs: number;
}

type AccountMemberWithId = AccountMember & { accountId: string };

interface DetachAccountSessionOptions {
  requireUniqueDisplayNumber?: boolean;
  touchPresence?: boolean;
}

interface OwnerTransferCommitOptions {
  reconcile?: boolean;
}

interface RemoveAccountAuthorityOptions {
  retainDeletionTombstone?: boolean;
  suspensionReason?: 'owner_account_deleted' | 'ownership_transfer_pending';
}

interface AccountAuthorityRemovalResult {
  changed: boolean;
  authorityChanged: boolean;
  ownerAuthorityRemoved: boolean;
  removal: OwnerAuthorityRemoval | null;
  removedSessions: number;
}

interface OwnerAuthorityDetachResponseOptions {
  changed?: boolean;
  removedSessions?: number;
}

interface AnonymousAdministrator {
  memberId: string;
  displayName: string;
  displayNumber: number;
  permissions: ProRoomPermissionSet;
  createdAtMs: number;
  updatedAtMs: number;
}

interface OwnershipTransferPending {
  transferId: string;
  requestId: string;
  targetAccountId: string;
  targetDisplayName: string;
  previousOwnerAccountId: string | null;
  preservedOwnerMemberId: string;
  claimNonceHash: string;
  claimGeneration: number;
  ownerAuthorityEpoch: number;
  preparedAtMs: number;
  expiresAtMs: number;
  devicePlatform: string;
  commitProofHash: string;
}

interface OwnershipTransferCompleted {
  transferId: string;
  requestId: string;
  targetAccountId: string;
  previousOwnerAccountId: string | null;
  preservedOwnerMemberId: string;
  claimNonceHash: string;
  commitProofHash: string;
  revocationReceiptHash: string;
  ownerAuthorityEpoch: number;
  authEpoch: number;
  preparedAtMs: number;
  expiresAtMs: number;
  committedAtMs: number;
  replayUntilMs: number;
  sessionTokenHash: string;
  ownerCredentialHash: string;
}

interface OwnerAuthorityRemoval {
  accountId: string;
  removalId: string;
  removedAtMs: number;
  ownerAuthorityEpoch: number;
  fencedCoordinatorEpoch: number;
  projectionAcked: boolean;
}

interface StagingCleanupFields {
  cleanupAfterMs?: number;
  emptySinceMs?: number | null;
  stagingCleanupAfterMs?: number;
  stagingEmptySinceMs?: number | null;
}

interface AssetDeletionRequest {
  scope: string;
  key: string;
  fingerprint: string;
}

interface AssetDeletionPending {
  reason: 'explicit' | 'reservation-expired' | 'orphan-gc';
  originalStatus: 'reserved' | 'ready';
  requestedAtMs: number;
  retryAtMs: number;
  request?: AssetDeletionRequest;
}

interface RoomAsset extends StagingCleanupFields {
  // Private immutable-object metadata; never included in publicAsset().
  duration?: AssetDurationEvidence;
  status: 'reserved' | 'ready' | 'deleting';
  assetId: string;
  objectKey: string;
  stagingObjectKey?: string;
  // Durable source identity: ambiguous copies must never adopt different bytes.
  completionSourceEtag?: string;
  version: number;
  byteLength: number;
  mime: string;
  roomGeneration: number;
  sha256?: string;
  expiresAtMs?: number;
  uploadExpiresAtMs?: number;
  gcAfterMs?: number;
  stagingCleanupAfterMs?: number;
  stagingEmptySinceMs?: number | null;
  completedAtMs?: number;
  reservedByParticipantId?: string;
  reservedByDeveloperKeyId?: string;
  developerMetadata?: JsonRecord;
  developerQueueItemId?: string;
  // Zero-based slot that was active at the reservation; its completion adds the
  // track there. Reservations of an earlier Worker have none.
  developerPlaylistSlot?: number;
  upload?: JsonRecord;
  name?: string;
  createdAtMs?: number;
  deletionPending?: AssetDeletionPending;
}

interface RateLimitRecord {
  count: number;
  resetAtMs: number;
}

interface IdempotencyRecord {
  fingerprint: string;
  body?: JsonRecord;
  kind?: string;
  status?: number;
  committedRevision?: number;
  // Zero-based slot whose items a `developer-queue` or `developer-playlist-queue`
  // replay reads. An earlier Worker stored `developer-queue` receipts without it.
  playlistSlot?: number;
  tokenHash?: string;
  participantId?: string;
  expiresAtMs: number;
}

type SessionRevocationReason = 'PIN_ENABLED' | 'PIN_CHANGED' | 'REMOVED' | 'DEVICE_REMOVED';

/**
 * Why the owner or an administrator removed one exact session cookie. It is
 * never authority: it only adds a machine-readable `reason` to the ordinary
 * SESSION_REQUIRED 401 that the same revoked cookie already receives.
 */
interface SessionRevocationNotice {
  reason: SessionRevocationReason;
  authEpoch: number;
  roomGeneration: number;
  expiresAtMs: number;
}

interface DeveloperCommandRecord {
  roomCode: string;
  commandId: string;
  keyId: string;
  idempotencyKey: string;
  status: string;
  attempts?: number;
  nextAttemptAtMs?: number;
  createdAtMs: number;
  expiresAtMs: number;
  retainUntilMs: number;
  coordinatorEpoch: number;
  command: DeveloperControlCommand;
  expected: {
    queueItemId: string | null;
    playlistRevision: number;
    playbackRevision: number;
  };
  resultCode?: string;
  completedAtMs?: number;
  dispatchCapacityReserve?: boolean;
  terminalCapacityReserve?: boolean;
}

interface DeveloperCommandIdempotencyRecord {
  idempotencyKey: string;
  fingerprint: string;
  commandId: string;
  body: JsonRecord;
  status: number;
  expiresAtMs: number;
}

type DeveloperControlCommand =
  | { type: 'play' | 'pause' | 'next' }
  | { type: 'seek'; positionSeconds: number }
  // `playlist` is one-based; omitted means the active playlist.
  | { type: 'play_item'; queueItemId: string; youtubeSubIndex?: number; playlist?: number }
  | { type: 'switch_playlist'; playlist: number }
  | { type: 'set_effects'; effects: RoomEffectsPatch };

interface DeveloperMetadata extends JsonRecord {
  name?: string;
  title?: string;
  artist?: string;
  thumbnail?: string;
}

interface DeveloperNamedMetadata extends DeveloperMetadata {
  name: string;
}

interface DeveloperYouTubeItem extends DeveloperNamedMetadata {
  videoId: string;
  playlistId?: string;
  videoIds?: string[];
}

type DeveloperQueueMutation =
  | ({
      type: 'add_youtube';
      videoId: string;
      playlistId?: string;
      videoIds?: string[];
    } & DeveloperNamedMetadata)
  | { type: 'add_youtube_batch'; items: DeveloperYouTubeItem[] }
  | { type: 'remove'; queueItemId: string; playlist?: number }
  | { type: 'remove_many'; queueItemIds: string[]; playlist?: number }
  | { type: 'clear' }
  | { type: 'clear_owned' }
  | { type: 'reorder'; basePlaylistRevision: number; queueItemIds: string[] };

type BotPlan =
  | {
      intent: 'add_youtube';
      trackQueries: string[];
      playAddedIndex: number;
      playlist?: number;
      answer?: string;
    }
  | {
      intent: 'play_existing';
      queueItemId: string;
      youtubeSubItemNumber?: number;
      basePlaylistRevision?: number;
      playlist?: number;
      answer?: string;
    }
  | { intent: 'remove_items'; queueItemIds: string[]; playlist?: number; answer?: string }
  | { intent: 'clear_queue'; basePlaylistRevision: number; answer?: string }
  | {
      intent: 'playback';
      playbackCommand: 'play' | 'pause' | 'next';
      playlist?: number;
      answer?: string;
    }
  | {
      intent: 'queue_mode';
      repeatMode?: 'off' | 'all' | 'one';
      shuffleEnabled?: boolean;
      answer?: string;
    }
  | { intent: 'virtual_treble'; virtualTrebleEnabled: boolean; answer?: string }
  | { intent: 'answer'; answer: string };

interface DeveloperMediaUpload extends DeveloperNamedMetadata {
  byteLength: number;
  mime: string;
  sha256?: string;
}

interface StagingTombstone extends StagingCleanupFields {
  objectKey: string;
  // A bounded CopyObject request can still finish remotely after cancellation.
  finalObjectKey?: string;
  emptySinceMs?: number | null;
  cleanupAfterMs: number;
}

interface DecommissionState {
  requestId: string;
  startedAtMs: number;
  purgeAfterMs?: number;
  retryAtMs?: number;
  signalingCleared?: boolean;
  initialSweepCompleted?: boolean;
  developerDataCleared?: boolean;
  developerLimiterCleared?: boolean;
  finalEmptySinceMs?: number | null;
  completedAtMs?: number;
  maintenanceAtMs?: number;
}

interface PlaybackTransition {
  transitionId: string;
  coordinatorEpoch: number;
  basePlaybackRevision: number;
  createdAtMs: number;
  deadlineAtMs: number;
  target: PlaybackState;
  cohort: string[];
  ready: Record<string, 'ready' | 'failed'>;
  resumeFromSleep?: true;
  /**
   * The start kind. This Worker stores it on every transition it opens; one
   * that a PRO Worker before PRO snapshot schemaVersion 2 stored has none and
   * reads as scheduled-control (playbackTransitionTimingMode).
   */
  timingMode?: ProRoomPlaybackTimingMode;
  developerCommandId: string | null;
}

/**
 * Previous led to the playback of this revision, which is being prepared or
 * was committed last. When that cannot play, the room goes on backwards, and
 * back to the media where Previous was pressed when nothing before it plays.
 */
interface PreviousWalk {
  revision: number;
  /** Null when nothing was selected. */
  origin: PlaybackOrigin | null;
}

interface PlaybackOrigin {
  queueItemId: string;
  youtubeVideoId: string | null;
  youtubeSubIndex: number | null;
}

interface PlaybackBroadcastRecord {
  kind: 'prepare' | 'cancel' | 'commit';
  coordinatorEpoch: number;
  transitionId: string | null;
  playbackRevision: number;
  basePlaybackRevision: number;
  event: JsonRecord;
  targets: string[];
  attempts: number;
  retryAtMs: number;
  createdAtMs: number;
}

/** What a signaling broadcast carries besides the room address (RO-07). */
type SignalingBroadcast = { coordinatorEpoch: number; targets: string[]; event: JsonRecord };

interface PresenceBroadcastRecord {
  coordinatorEpoch: number;
  presenceRevision: number;
  roomRevision: number;
  attempts: number;
  retryAtMs: number;
}

interface ProRoomState {
  v: number;
  roomCode: string;
  roomGeneration: number;
  provisioned: boolean;
  activationClaimGeneration: number;
  ownershipTransferClaimGeneration: number;
  status: 'unactivated' | 'active' | 'suspended' | 'decommissioning' | 'decommissioned';
  suspensionReason: string | null;
  runtime: 'sleeping' | 'awake';
  revision: number;
  playlistRevision: number;
  // The active playlist. The room's other playlists are stored outside the
  // core record (`pro-room-playlists.ts`); absent means one playlist at slot 0.
  playlist: PlaylistItem[];
  playlistSlots?: ProRoomPlaylistSlots<PlaylistItem>;
  currentQueueItemId: string | null;
  playback: PlaybackState;
  pendingPlaybackTransition: PlaybackTransition | null;
  pendingPlaybackBroadcasts: PlaybackBroadcastRecord[];
  playbackDurations: Record<string, PlaybackDurationEvidence>;
  pendingAssetDurationProbes?: string[];
  playbackDurationProbe: PlaybackDurationProbe | null;
  automaticUnavailableSkips: number;
  presence: PresenceState;
  pendingPresenceBroadcast: PresenceBroadcastRecord | null;
  queueMode: StoredQueueMode;
  /** Present while shuffle is on; a room stored without it gets one on first use. */
  playlistVideoShuffle?: PlaylistVideoShuffle;
  /**
   * Present once Next led past the end of the playlist: the YouTube playlists of
   * that moment whose link names a later video. The queue now enters them at
   * their first video. A track that someone chooses starts a first round again.
   */
  laterRoundRows?: string[];
  previousWalk?: PreviousWalk;
  systemAudio: SystemAudioState;
  effects: RoomEffectsState;
  quota: RoomQuota;
  pin: PinRecord | null;
  passwordRequired: boolean;
  authEpoch: number;
  ownerAuthorityEpoch: number;
  developerAuthorityEpoch: number;
  ownerMemberId: string | null;
  ownerAccountId: string | null;
  ownerDisplayName: string | null;
  accountMembers: Record<string, AccountMember>;
  anonymousAdministrators: Record<string, AnonymousAdministrator>;
  accountDeletionTombstones: Record<string, number>;
  nextMemberDisplayNumber: number;
  ownerCredentialHash: string | null;
  pendingOwnershipTransfer: OwnershipTransferPending | null;
  completedOwnershipTransfer: OwnershipTransferCompleted | null;
  ownerAuthorityRemoval: OwnerAuthorityRemoval | null;
  sessions: Record<string, RoomSession>;
  assets: Record<string, RoomAsset>;
  idempotency: Record<string, IdempotencyRecord>;
  developerMutationIdempotency: Record<string, IdempotencyRecord>;
  sessionCreateIdempotency: Record<string, IdempotencyRecord>;
  presenceCloseIdempotency: Record<string, IdempotencyRecord>;
  sessionRevocationNotices: Record<string, SessionRevocationNotice>;
  rateLimits: Record<string, RateLimitRecord>;
  botRateLimits: Record<string, RateLimitRecord>;
  consumedRecoveryNonces: Record<string, number>;
  consumedOwnershipTransferClaims: Record<string, { requestId: string; expiresAtMs: number }>;
  stagingTombstones: Record<string, StagingTombstone>;
  developerCommands: Record<string, DeveloperCommandRecord>;
  developerCommandIdempotency: Record<string, DeveloperCommandIdempotencyRecord>;
  decommission?: DecommissionState;
}

interface InMemoryCheckpoint {
  room: ProRoomState | null;
  persistedPlaylistSignatures: Map<string, string>;
  persistedSlotItemSignatures: Map<string, string>;
  persistedSlotsSignature: string | null;
  persistedPresenceLastSeenAtMs: Map<string, number>;
  hasPersistedCore: boolean;
  heartbeatDurabilityDirty: boolean;
  lastHeartbeatDurabilityPersistedAtMs: number | null;
  heartbeatFlushGeneration: number;
  pendingHeartbeatFlushGeneration: number | null;
  pendingHeartbeatFlushTimer: ReturnType<typeof setTimeout> | null;
  scheduledAlarmMs: number | null | undefined;
  systemAudioMigrationPending: boolean;
  effectsMigrationPending: boolean;
  queueModeMigrationPending: boolean;
  accountIdentityMigrationPending: boolean;
  developerCommandMigrationPending: boolean;
  playbackAuthorityMigrationPending: boolean;
  assetDeletionMigrationPending: boolean;
  playlistSlotsMigrationPending: boolean;
  alarmMaintenanceDirty: boolean;
  alarmMaintenanceRetryAttempt: number;
  alarmMaintenanceRetryTimer: ReturnType<typeof setTimeout> | null;
}

// Deliberately instance memory, not room state: the soft admission throttle
// needs no schema field, migration, alarm, or rollback marker. A Durable
// Object restart forgets it, and any authentication-epoch change (a PIN
// enable/rotate that makes everyone re-enter, suspension, ownership transfer,
// owner removal) resets it so a revoked venue can rejoin at once. A PIN
// enable/rotate that keeps present people leaves the epoch unchanged, so it
// clears the throttle explicitly once its commit has succeeded.
interface SessionAdmissionThrottle {
  authEpoch: number;
  roomGeneration: number;
  entries: Map<string, RateLimitRecord>;
}

interface StoredRoomEnvelope {
  schemaVersion: number;
  core: Omit<ProRoomState, 'playlist'>;
  playlistOrder: string[];
}

interface PersistOptions {
  heartbeatFlushGeneration?: number;
  flushPlaybackOutbox?: boolean;
  retainEarlierAlarm?: boolean;
}

interface AlarmScheduleOptions {
  retainEarlier?: boolean;
}

interface BotTerminalOptions {
  action: 'remove_items' | 'clear_queue';
  languageHint: string;
  expectedPlaylistRevision?: number;
  terminalScope: string;
  terminalKey: string;
  terminalFingerprint: string;
}

interface DeveloperInvalidationHint {
  actorName?: unknown;
  fallback: string;
  count: number;
  firstTitle?: string;
}

interface AuthenticatedSession {
  tokenHash: string;
  session: RoomSession;
  participant?: PresenceParticipant;
  response?: never;
}

interface ActivePresenceSession extends AuthenticatedSession {
  participant: PresenceParticipant;
}

interface SessionRequirementFailure {
  response: Response;
  tokenHash?: never;
  session?: never;
  participant?: never;
}

type SessionRequirementResult = AuthenticatedSession | SessionRequirementFailure;
type ActivePresenceRequirementResult = ActivePresenceSession | SessionRequirementFailure;

interface RequireSessionOptions {
  owner?: boolean;
  capability?: ProRoomCapability;
  capabilities?: ProRoomCapability[];
  permission?: ProRoomPermission;
  activePresence?: boolean;
}

type ParsedBodyResult =
  | { response: Response; value?: never; empty?: never }
  | { response?: never; value: unknown; empty: boolean };

function isRecord(value: unknown): value is JsonRecord {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isSafeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isString(value: unknown): value is string {
  return typeof value === 'string';
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every(isString);
}

function matchesPattern(value: unknown, pattern: RegExp): value is string {
  return typeof value === 'string' && pattern.test(value);
}

function isProRoomPermission(value: string): value is keyof ProRoomPermissionSet {
  return PRO_ROOM_PERMISSION_KEYS.some((permission) => permission === value);
}

function r2ListObjectKeys(value: unknown): string[] {
  if (!isRecord(value) || !Array.isArray(value.objects)) return [];
  return value.objects.flatMap((object) =>
    isRecord(object) && typeof object.key === 'string' ? [object.key] : [],
  );
}

/**
 * MUSIXQUARE persistent PRO room service.
 *
 * The public bootstrap endpoint intentionally exposes only room status. Owner
 * claim credentials are issued offline with `issueProRoomActivationClaim` and
 * are never returned by this Worker. Persistent room state is serialized by a
 * per-room Durable Object; private media bytes live in a dedicated R2 bucket.
 */

const PRO_ROOM_CODE_RE = /^0\d{5}$/;
const INITIAL_PRO_ROOMS = Object.freeze([
  Object.freeze({ roomCode: '000000', label: 'MUSIXQUARE Developer' }),
]);
const INITIAL_PRO_ROOM_CODES: ReadonlySet<string> = new Set(
  INITIAL_PRO_ROOMS.map((room) => room.roomCode),
);
const OWNER_TRANSFER_COMPLETED_REPLAY_TTL_MS = 10 * 60 * 1000;
const OWNER_TRANSFER_COMPLETED_REPLAY_MAX_LIFETIME_MS = 15 * 60 * 1000;
const PRO_ROOM_REGISTRY_MAX_ITEMS = 1000;
const PRO_ROOM_REGISTRY_REFRESH_MS = 5_000;
const PRO_ROOM_REGISTRY_READ_TIMEOUT_MS = 2_000;
// After an owner-account read that timed out, requests without owner authority
// skip that read for this long, so a stalled database cannot hold the room's
// request queue for one full wait per request.
const OWNER_ACCOUNT_READ_TIMEOUT_HOLD_MS = 10_000;
const PRO_ROOM_GENERATION_HEADER = 'x-mxqr-pro-room-generation';
const PIN_RE = /^\d{8}$/;
const ACCOUNT_ID_RE = /^acct_[A-Za-z0-9_-]{22}$/;
const ACCOUNT_TABLE = 'mxqr_accounts';
const ACCOUNT_DELETION_TABLE = 'mxqr_account_deletions';
const OWNER_TRANSFER_ID_RE = /^transfer_[A-Za-z0-9_-]{22}$/;
const OWNER_TRANSFER_REQUEST_ID_RE = /^[A-Za-z0-9_-]{16,64}$/;
const OWNER_AUTHORITY_REMOVAL_ID_RE = /^removal_[A-Za-z0-9_-]{22}$/;
const OPAQUE_ID_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{15,127}$/;
const IDEMPOTENCY_KEY_RE = /^[A-Za-z0-9](?:[A-Za-z0-9._~-]{14,126})[A-Za-z0-9]$/;
const PRO_ROOM_SESSION_ACTOR_HEADER = 'x-mxqr-pro-session-actor';
const PRO_ROOM_SESSION_ACTOR_RE = /^[A-Za-z0-9_-]{43}$/;
const ADMIN_REQUEST_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const MIME_RE = /^[A-Za-z0-9][A-Za-z0-9!#$&^_.+-]{0,126}\/[A-Za-z0-9][A-Za-z0-9!#$&^_.+-]{0,126}$/;
const SHA256_RE = /^(?:[a-f0-9]{64}|[A-Za-z0-9_-]{43})$/;
const YOUTUBE_VIDEO_ID_RE = /^[A-Za-z0-9_-]{11}$/;
const YOUTUBE_PLAYLIST_ID_RE = /^[A-Za-z0-9_-]{1,128}$/;
const DEVELOPER_AUDIO_EXTENSIONS = new Set([
  'mp3',
  'wav',
  'flac',
  'm4a',
  'aac',
  'ogg',
  'oga',
  'opus',
  'webm',
  'aif',
  'aiff',
  'caf',
]);
const SYSTEM_AUDIO_LEASE_ID_RE = /^[A-Za-z0-9_-]{43}$/;
const DEVELOPER_API_KEY_ID_RE = /^[A-Za-z0-9_-]{16}$/;
const DEVELOPER_COMMAND_ID_RE = /^cmd_[A-Za-z0-9_-]{22}$/;
const BOT_DEVELOPER_KEY_ID = 'MxqrGeminiBot001';
const BOT_REQUEST_ID_RE = IDEMPOTENCY_KEY_RE;
// A 24-byte random token is encoded as exactly 32 Base64URL characters. Unlike
// public resource identifiers, Base64URL tokens may legitimately begin with
// `-` or `_`; rejecting those values would make a server-issued BOT lease fail
// nondeterministically on its next request.
const BOT_LEASE_TOKEN_RE = /^[A-Za-z0-9_-]{32}$/;

function proRoomGenerationWireFields(roomGeneration: number) {
  if (!isProRoomGeneration(roomGeneration)) throw new Error('Invalid room generation');
  return { roomGeneration };
}

function proRoomGenerationWireHeaders(roomGeneration: number) {
  if (!isProRoomGeneration(roomGeneration)) throw new Error('Invalid room generation');
  return { [PRO_ROOM_GENERATION_HEADER]: proRoomGenerationHeaderValue(roomGeneration) };
}

function proRoomGenerationUploadMetadataHeaders(roomGeneration: number) {
  if (!isProRoomGeneration(roomGeneration)) throw new Error('Invalid room generation');
  return { 'x-amz-meta-mxqr-generation': proRoomGenerationHeaderValue(roomGeneration) };
}

function responseRoomGenerationMatches(payload: unknown, roomGeneration: number) {
  if (!isRecord(payload) || !isProRoomGeneration(roomGeneration)) return false;
  return payload.roomGeneration === roomGeneration;
}

function exactInternalRoomGeneration(request: Request, payload: unknown) {
  const header = request.headers.get(PRO_ROOM_GENERATION_HEADER);
  if (!/^(?:0|[1-9]\d*)$/.test(header || '')) return null;
  const roomGeneration = Number(header);
  if (!isProRoomGeneration(roomGeneration)) return null;
  return !isRecord(payload) ||
    payload.roomGeneration === undefined ||
    payload.roomGeneration === roomGeneration
    ? roomGeneration
    : null;
}

// Keep the bounded core and playlist rows in separate keys so a large queue
// cannot crowd media completion metadata out of the Durable Object record.
const ROOM_QUOTA_BYTES = 1024 * 1024 * 1024;
const ASSET_MAX_BYTES = 200 * 1024 * 1024;
const DEVELOPER_YOUTUBE_BATCH_MAX_ITEMS = 100;
const YOUTUBE_PLAYLIST_MANIFEST_MAX_ITEMS = 5000;
const DEVELOPER_REMOVE_MANY_MAX_ITEMS = 20;
const BOT_MAX_TRACK_ITEMS = 3;
const BOT_MEMBER_MINUTE_LIMIT = 3;
const BOT_ROOM_HOUR_LIMIT = 100;
const BOT_MEMBER_MINUTE_MS = 60 * 1000;
const BOT_ROOM_HOUR_MS = 60 * 60 * 1000;
// Active PRO participants share one host-inclusive 100-device ceiling, and
// signaling applies the same limit to their authenticated control sockets.
// Admission reserves one of those places for the room owner: at most 99
// non-owner presences may be live, so an absent owner can re-enter a filled
// public room and enable a PIN with "make everyone re-enter", which revokes
// every other session (unless its own live session was demoted in place; see
// presenceAdmissionAvailable). Keeping the people present revokes only
// dormant sessions, so it is not the flood remedy. Delegated controllers are
// ordinary non-owner presences for this purpose.
const PRESENCE_MAX_ITEMS = 100;
const OWNER_RESERVED_PRESENCE_SLOTS = 1;
const SESSION_MAX_ITEMS = 128;
const DEFAULT_PEER_DISPLAY_NAME = 'Peer';
/** How long a number stays with the person who left; the host of a Standard room does the same. */
const MEMBER_NUMBER_HOLD_MS = 10 * 60_000;
const ASSET_MAX_ITEMS = 1024;
const RESERVED_ASSET_MAX_ITEMS = 32;
const RESERVED_ASSET_MAX_ITEMS_PER_PARTICIPANT = 8;
const RESERVED_ASSET_MAX_ITEMS_PER_DEVELOPER_KEY = 2;
// The browser receipt ledger that every participant's playlist, media,
// playback and BOT mutations share (RO-53). A receipt lives only as long as
// the App can send its request again (cloudflare/pro-room-receipt-timing.ts),
// so the cap bounds receipts per window, not per day. Keep 256: a 9.0.17 or
// 9.0.18 Worker refuses to load a room whose ledger holds more, so a
// rolled-back Worker could not open it. A raise needs two releases (load
// first, write second) or a separate ledger field.
const IDEMPOTENCY_MAX_ITEMS = 256;
// Developer mutations receive their own full 24-hour replay budget. Because
// the complete room core is deliberately bounded to one 1.2 MiB value, this
// ledger cannot grow without limit; once full, new mutations fail closed while
// all accepted receipts remain exact.
const DEVELOPER_MUTATION_IDEMPOTENCY_MAX_ITEMS = 256;
const RATE_LIMIT_MAX_ITEMS = 512;
const BOT_RATE_LIMIT_MAX_ITEMS = 512;
const RECOVERY_NONCE_MAX_ITEMS = 128;
const OWNER_TRANSFER_NONCE_MAX_ITEMS = 128;
const STAGING_TOMBSTONE_MAX_ITEMS = ASSET_MAX_ITEMS;
const DEVELOPER_COMMAND_MAX_ITEMS = 64;
const DEVELOPER_COMMAND_MAX_ACTIVE_ITEMS = 8;
// The command ledger is intentionally separate from the browser mutation
// idempotency ledger. Keeping the API window independent prevents sustained
// automation from evicting a fresh browser receipt and turning a retry into a
// duplicate command.
// One room-bound API key may issue 30 commands/minute; 384 entries preserve a
// full ten-minute window even across a fixed-window rate-limit boundary.
const DEVELOPER_COMMAND_IDEMPOTENCY_MAX_ITEMS = 384;
// All keys and BOT share those entries. Each of four senders (the three keys
// that fill the room's rate limit, and BOT) has this many of its own, so busy
// keys refuse only each other. The 312 shared ones and the 18 of one key hold
// the 330 commands it can send in eleven one-minute windows of its rate limit.
const DEVELOPER_COMMAND_IDEMPOTENCY_OWN_ITEMS = 18;
const DEVELOPER_COMMAND_IDEMPOTENCY_SHARED_ITEMS =
  DEVELOPER_COMMAND_IDEMPOTENCY_MAX_ITEMS - 4 * DEVELOPER_COMMAND_IDEMPOTENCY_OWN_ITEMS;
// SQLite-backed Durable Object KV rejects a single value above 2 MiB. Keep
// enough headroom for storage encoding overhead and future schema additions.
// Playlist rows are stored independently and therefore have their own public
// snapshot budget below the client's 4 MiB response ceiling.
const STATE_MAX_BYTES = 1200 * 1024;
const PLAYLIST_STATE_MAX_BYTES = 3 * 1024 * 1024;
const PLAYLIST_ITEM_MAX_BYTES = 128 * 1024;
// Compact mutations must be able to carry every playlist accepted by the
// 3 MiB persisted-state budget. Keep the endpoint bounded while matching the
// browser client's JSON ceiling.
const REQUEST_MAX_BYTES = 4 * 1024 * 1024;
// Match the facade allowance for a valid 128 KiB public queue body plus its
// authenticated envelope. Public and persisted playlist limits are separate.
const DEVELOPER_QUEUE_MUTATION_REQUEST_MAX_BYTES = 192 * 1024;
const PUBLIC_MUTATION_BODY_TIMEOUT_MS = 10_000;
const INTERNAL_REQUEST_BODY_TIMEOUT_MS = 2_000;
const SMALL_REQUEST_MAX_BYTES = 16 * 1024;
const UNLOAD_CLOSE_REQUEST_MAX_BYTES = 4 * 1024;
// Counted from the last use, not from the first entry: entering the room and,
// at most once per renewal interval, a heartbeat start the lifetime again.
const SESSION_TTL_SECONDS = 30 * 24 * 60 * 60;
const SESSION_RENEW_INTERVAL_MS = 24 * 60 * 60 * 1000;
// Google account identity is optional and must not inherit the 30-day room
// cookie lifetime. A fresh App-Worker assertion renews this short server-owned
// lease; logout-all therefore removes room authority even when another device
// cannot receive the browser logout event. The remaining lease is also the
// bounded grace window for a transient App/D1 outage.
const ACCOUNT_IDENTITY_LEASE_TTL_MS = 120 * 1000;
const ACCOUNT_IDENTITY_LEASE_RENEW_THRESHOLD_MS = 60 * 1000;
const PRESENCE_TTL_SECONDS = 45;
// Keep this in sync with src/pro-room/runtime.ts. The guard covers one normal
// client interval, one coalescing window, and one storage-retry interval.
const PRESENCE_HEARTBEAT_EXPECTED_INTERVAL_MS = 15_000;
const PRESENCE_HEARTBEAT_PERSIST_COALESCE_MS = 1_000;
const PRESENCE_HEARTBEAT_PERSIST_RETRY_MS = 1_000;
const ALARM_MAINTENANCE_RETRY_MAX_MS = 60_000;
const PRESENCE_HEARTBEAT_PERSIST_EXPIRY_GUARD_MS =
  PRESENCE_HEARTBEAT_EXPECTED_INTERVAL_MS +
  PRESENCE_HEARTBEAT_PERSIST_COALESCE_MS +
  PRESENCE_HEARTBEAT_PERSIST_RETRY_MS;
// The App, the front door and the room each answer from their last known
// maintenance state and refresh it behind the answer. In a quiet service each
// can therefore refuse one more heartbeat after the maintenance ended.
const MAINTENANCE_END_REFUSED_HEARTBEATS_MS = 3 * PRESENCE_HEARTBEAT_EXPECTED_INTERVAL_MS;
// Signaling broadcast delivery (registry RO-07). Every request to the
// signaling object (the presence marker, the playback outbox and the no-retry
// invalidation lane) waits at most SIGNALING_BROADCAST_TIMEOUT_MS, so an
// awaited send adds up to that much to its HTTP response. The presence marker
// and the playback outbox use the same transport and back off on the same
// failures, so they share one schedule (signalingBroadcastRetryDelayMs) and
// one attempt cap, which both durable record normalizers also enforce. To
// retune one lane alone, give it its own constants here.
const SIGNALING_BROADCAST_TIMEOUT_MS = 900;
const SIGNALING_BROADCAST_RETRY_BASE_MS = 1_000;
const SIGNALING_BROADCAST_RETRY_MAX_MS = 60_000;
const SIGNALING_BROADCAST_RETRY_MAX_ATTEMPTS = 16;

/**
 * The wait after a failed signaling broadcast: 1 s, 2 s, 4 s and so on, capped
 * at 60 s. The presence marker passes the attempt count it stores with the
 * retry, the playback outbox that count minus one.
 */
function signalingBroadcastRetryDelayMs(failures: number) {
  return Math.min(
    SIGNALING_BROADCAST_RETRY_MAX_MS,
    SIGNALING_BROADCAST_RETRY_BASE_MS * 2 ** Math.min(failures, 6),
  );
}

/** RO-07 delivery classes: presence marker, playback outbox, or one send (RO-46). */
function signalingDeliveryClass(event: JsonRecord): 'presence' | 'playback' | 'transient' {
  if (event?.type === 'pro-presence-snapshot') return 'presence';
  return event?.type === 'pro-playback-prepare' ||
    event?.type === 'pro-playback-cancel' ||
    event?.type === 'pro-playback-commit'
    ? 'playback'
    : 'transient';
}

/**
 * The earliest positive safe-integer candidate. A due one becomes the next tick
 * (never dropped), so a late alarm install still prunes work already due.
 */
function earliestAlarmAtMs(candidates: ReadonlyArray<number | null | undefined>, nowMs: number) {
  return (
    candidates
      .filter((value): value is number => isSafeInteger(value) && value > 0)
      .map((value) => (value <= nowMs ? nowMs + 1 : value))
      .sort((a, b) => a - b)[0] ?? null
  );
}

// One undelivered canonical COMMIT may be the base for one newer PREPARE or
// CANCEL. Newer COMMITs supersede both, so the durable playback outbox never
// needs more than these two ordered records.
const PLAYBACK_BROADCAST_OUTBOX_MAX_ITEMS = 2;
const RESERVATION_TTL_SECONDS = 15 * 60;
// The App sends a file for as long as its bytes keep moving, so a reservation
// lasts as long as the file needs at a slow uplink (0.5 Mbps), when that is
// longer than the configured lifetime. The largest file fits inside the cap.
const RESERVATION_MIN_UPLOAD_BYTES_PER_SECOND = 62_500;
const RESERVATION_MAX_TTL_SECONDS = 60 * 60;
// A completed upload is deliberately retained long enough for the client to
// append it to the authoritative playlist. If that never happens, the asset is
// an orphan and the Durable Object reclaims it after this grace period.
const ASSET_GC_GRACE_SECONDS = 15 * 60;
const ASSET_GC_RETRY_SECONDS = 60;
// One edit can orphan every file of a room at the same deadline, and a pass
// holds the room's only work queue. The rest follow in the next alarm, so
// playback commands and heartbeats are served in between.
const ASSET_DELETIONS_PER_PASS = 4;
// A presigned PUT may have started before its signature expired but become
// visible in R2 only after the first cleanup pass. Keep checking the staging
// key until it has remained absent for the same one-hour continuous-empty
// window used by room decommissioning.
const STAGING_OBJECT_EMPTY_WINDOW_MS = 60 * 60 * 1000;
// A late object stays until this room deletes it, so checks spread over the
// window prove the same absence as a check every minute, and each one wakes an
// empty room. An R2 failure is still retried after ASSET_GC_RETRY_SECONDS.
const STAGING_OBJECT_RECHECK_MS = 10 * 60 * 1000;
const PRESIGN_TTL_SECONDS = 10 * 60;
const DECOMMISSION_RETRY_MS = 60 * 1000;
const DECOMMISSION_FINAL_EMPTY_WINDOW_SECONDS = 60 * 60;
const DECOMMISSION_TOMBSTONE_MAINTENANCE_MS = 24 * 60 * 60 * 1000;
const SIGNALING_TICKET_TTL_SECONDS = 90;
const SYSTEM_AUDIO_MAX_PRESENCE_ITEMS = 4;
const SYSTEM_AUDIO_CLAIM_TTL_MS = 45 * 1000;
const SYSTEM_AUDIO_LIVE_TTL_MS = 2 * 60 * 60 * 1000;
const SYSTEM_AUDIO_TRACK_NAME_MAX_LENGTH = 160;
const SYSTEM_AUDIO_TRACK_MID_MAX_LENGTH = 64;
// Developer mutation receipts (the public 24-hour replay contract, and BOT's
// internal key, whose receipt is the only dedupe a late run of the same BOT
// request has for its additions) and presence-close receipts. Browser
// receipts use the windows of RO-53 instead.
const IDEMPOTENCY_TTL_MS = 24 * 60 * 60 * 1000;
const BROWSER_COMPLETION_RECEIPT_KEY_RE = /^participant:[^:]+:complete:[^:]+$/;
const BROWSER_RESERVE_RECEIPT_KEY_RE = /^participant:[^:]+:reserve:[^:]+$/;
const ASSET_DELETE_PENDING_EXPIRES_AT_MS = Number.MAX_SAFE_INTEGER;
// Session admission sits behind the App facade's bounded response window. A
// room mutation can therefore commit after the browser receives a gateway
// timeout. Retain a compact receipt long enough for an explicit retry.
const SESSION_CREATE_IDEMPOTENCY_TTL_MS = 10 * 60 * 1000;
// Unauthenticated public admissions must not be able to exhaust the receipt
// ledger that protects playback, queue, and media mutations. Session-create
// receipts therefore use their own fail-closed ledger. Its final slots are
// reserved for proven owner admissions, so a join flood can delay new
// non-owner entrants for one receipt TTL but never take the owner's receipt
// slots. The reservation counts receipts, not bytes: a flood's receipts (about
// 101 KiB at 240 maximum-length requests) still share the room core budget.
const SESSION_CREATE_IDEMPOTENCY_SCOPE_PREFIX = 'session-create:';
const SESSION_CREATE_IDEMPOTENCY_MAX_ITEMS = 256;
const SESSION_CREATE_OWNER_IDEMPOTENCY_HEADROOM = 16;
// A soft, in-memory throttle on successful non-owner session creation per
// room and per client address prefix (IPv4 address or IPv6 /64). It admits a
// full 99-device same-NAT venue plus generous re-entry, stays below the 240
// non-owner receipt slots, and resets whenever the authentication epoch
// changes. It never limits replays, recovery, presence resume, or heartbeats.
const SESSION_ADMISSION_LIMIT = 200;
const SESSION_ADMISSION_WINDOW_MS = 10 * 60 * 1000;
const SESSION_ADMISSION_THROTTLE_MAX_ITEMS = 1024;
const PRO_ROOM_ADMISSION_KEY_HEADER = 'x-mxqr-pro-admission-key';
// Wrong entry PINs per room and per client address prefix, in a fixed window
// that starts at the first failure. People behind one venue NAT share the
// count, so it is as wide as the Standard-room limit
// (standard-room-pin-membership.ts), which a parity test compares.
const PRO_ROOM_PIN_FAILURE_LIMIT = 20;
const PRO_ROOM_PIN_FAILURE_WINDOW_MS = 600_000;
// Apart from its admission receipt, which has its own throttled ledger,
// presence close is the only browser receipt an ordinary member writes, and
// resuming presence is never throttled. Its receipts therefore live in their
// own ledger rather than the participant ledger that protects owner playback,
// queue, and media control. Each session keeps only its latest close, and a
// receipt is released once its session is gone, so the ledger holds at most
// one receipt per stored session.
const PRESENCE_CLOSE_IDEMPOTENCY_SCOPE_SUFFIX = ':presence-close';
const PRESENCE_CLOSE_IDEMPOTENCY_MAX_ITEMS = SESSION_MAX_ITEMS;
const PRESENCE_CLOSE_RECEIPT_SESSION_RE =
  /^participant:[^:]+:incarnation:[^:]+:session:([^:]+):presence-close:[^:]+$/;
// A cookie the owner or an administrator removed on purpose (a kick, or a PIN
// enable/rotate that made everyone re-enter) still gets SESSION_REQUIRED, the
// code every App release treats as terminal. A compact notice adds the reason
// for that exact verified cookie. Only owner/administrator actions write
// notices, never public admission traffic, and each one is written while a
// far larger session record (about 530 bytes) is deleted. A notice is scoped
// to the authentication epoch and room generation that wrote it, never
// outlives its session, and is ignored while a live session holds the hash.
// 256 notices of about 140 bytes cost at most about 36 KiB of the core budget.
const SESSION_REVOCATION_NOTICE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const SESSION_REVOCATION_NOTICE_MAX_ITEMS = 256;
const SESSION_REVOCATION_REASONS: ReadonlySet<string> = new Set<SessionRevocationReason>([
  'PIN_ENABLED',
  'PIN_CHANGED',
  'REMOVED',
  'DEVICE_REMOVED',
]);
// workerd rejects PBKDF2 counts above 100,000. Keep the stored record at the
// runtime ceiling so activation and PIN verification use the strongest value
// Cloudflare can execute instead of surfacing an unhandled NotSupportedError.
const PBKDF2_MAX_ITERATIONS = 100_000;
const PBKDF2_ITERATIONS = PBKDF2_MAX_ITERATIONS;
const MAX_DISPLAY_NAME_LENGTH = 64;
const MAX_MEDIA_NAME_LENGTH = 2048;
const MAX_TEXT_LENGTH = 2048;
// Ten years: a live's position counts from the start of its broadcast, and some
// have run for years. The App, the developer API and its schema use the same value.
const PLAYBACK_MAX_POSITION_SECONDS = 10 * 365 * 24 * 60 * 60;
/** How late an entry's own position may arrive and still be on the room's timeline. */
const PLAYING_CHECKPOINT_TRAVEL_SECONDS = 2;
/** The length of a file or a video that ends. */
const MEDIA_MAX_DURATION_SECONDS = 7 * 24 * 60 * 60;
// The transition barrier and COMMIT lead come from the shared timing home
// (pro-room-playback-timing.ts). This Worker names the start kind in
// `timingMode` on every transition it stores and on its PREPARE and COMMIT,
// with that barrier and lead for either kind (PRO snapshot schemaVersion 2).
// A browser ENDED event is an observation, not a control command.  When the
// media reports a finite duration, require both the browser cursor and the
// server-projected room cursor to be genuinely near that end.  Unknown/live
// durations use the narrower timeline-alignment rule in
// applyPlaybackAuthorityCommand instead of being rejected wholesale.
const PLAYBACK_ENDED_NEAR_END_TOLERANCE_SECONDS = 2;
// Previous starts the current track again after this many seconds, as in a
// Standard room (PREV_TRACK_RESTART_THRESHOLD_SEC). A worker test compares both.
const PREVIOUS_RESTART_THRESHOLD_SECONDS = 3;
const PLAYBACK_DURATION_CACHE_MAX_ITEMS = 64;
const PLAYBACK_DURATION_YOUTUBE_TTL_MS = 60 * 60 * 1000;
const PLAYBACK_DURATION_PROBE_WATCHDOG_MS = 10_000;
const PLAYBACK_DURATION_UNKNOWN_RETRY_MS = 60_000;
const PLAYBACK_DURATION_YOUTUBE_RETRY_MAX_MS = 15 * 60_000;
// A YouTube lookup that got no answer retries after 5 s, then 30 s, before it
// joins the backoff above. This is the provider-quota policy, kept apart from
// the file ladder below although the first values match.
const PLAYBACK_DURATION_YOUTUBE_QUICK_RETRY_MS = [5_000, 30_000] as const;
// Two "not found" answers this far apart (separate lookups; the App caches an
// answer for 30 s) skip a deleted/private video. Live is never skipped.
const PLAYBACK_DURATION_NOT_FOUND_CONFIRM_MS = 60_000;
const PLAYBACK_DURATION_FILE_RETRY_MS = 5 * 60_000;
// An R2 duration read with no answer (registry RO-08) waits 5 s, then 30 s,
// then PLAYBACK_DURATION_FILE_RETRY_MS for every later attempt. The
// registration memo and a failed playback-probe read share this ladder.
const FILE_DURATION_READ_RETRY_MS = [5_000, 30_000, PLAYBACK_DURATION_FILE_RETRY_MS] as const;

function fileDurationReadRetryDelayMs(attempts: number) {
  return FILE_DURATION_READ_RETRY_MS[attempts] ?? PLAYBACK_DURATION_FILE_RETRY_MS;
}

// A due natural end whose commit is refused (room state capacity) would
// otherwise re-arm the alarm at now+1 and repeat on every request's prune().
const PLAYBACK_NATURAL_ADVANCE_RETRY_MS = 30_000;
// A decoded controller length may trim a header estimate (priming, padding,
// edit lists) but not undercut measured media timing materially. Otherwise a
// briefly trusted controller could leave a short boundary that keeps skipping
// the asset early after it loses playback.control.
const PLAYBACK_CONTROLLER_DURATION_MIN_RATIO = 0.9;
const PLAYBACK_UNKNOWN_DURATION_POSITION_TOLERANCE_SECONDS = 10;
const PLAYBACK_UNKNOWN_DURATION_MIN_PLAYING_MS = 750;
const PLAYBACK_TRANSITION_ID_RE = /^transition_[A-Za-z0-9_-]{22}$/;
const OWNER_COOKIE_MAX_AGE_SECONDS = 400 * 24 * 60 * 60;
// The wire version of the `pro-queue-addition` hint. Its bounded first-track
// title is an optional field of version 1.
const SESSION_FINGERPRINT_PURPOSE = 'session-create-fingerprint:v1';
const SESSION_CREATION_PURPOSE = 'session-create:v1';
const OPAQUE_CREDENTIAL_MARKER = 'v1';
const QUEUE_ADDITION_HINT_VERSION = 1;
const DEVELOPER_COMMAND_TTL_MS = 30 * 1000;
const DEVELOPER_COMMAND_MAX_ATTEMPTS = 3;
const INTERNAL_SERVICE_RESPONSE_TIMEOUT_MS = 2_000;
const INTERNAL_SERVICE_RESPONSE_MAX_BYTES = 16 * 1024;
const DEVELOPER_COMMAND_RETENTION_MS = 10 * 60 * 1000;

const ACCOUNT_MEMBER_MAX_ITEMS = 100;
const ANONYMOUS_ADMIN_MAX_ITEMS = 100;
const ACCOUNT_DELETION_TOMBSTONE_MAX_ITEMS = 256;
const ACCOUNT_DELETION_TOMBSTONE_TTL_MS = 5 * 60 * 1000;

const DEFAULT_ALLOWED_ORIGINS = new Set([
  'https://musixquare.com',
  'https://www.musixquare.com',
  'http://localhost:3000',
  'http://127.0.0.1:3000',
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  'http://localhost:4173',
  'http://127.0.0.1:4173',
]);
const SECURITY_HEADERS = {
  'cache-control': 'no-store',
  'content-security-policy': "default-src 'none'; frame-ancestors 'none'; base-uri 'none'",
  'referrer-policy': 'no-referrer',
  'strict-transport-security': 'max-age=31536000; includeSubDomains; preload',
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
};

const encoder = new TextEncoder();

function configuredNumber(
  value: unknown,
  fallback: number,
  min = 1,
  max = Number.MAX_SAFE_INTEGER,
): number {
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed >= min && parsed <= max ? parsed : fallback;
}

function isProRoomCode(value: unknown): value is string {
  return typeof value === 'string' && PRO_ROOM_CODE_RE.test(value);
}

interface ProRoomExecutionContext {
  waitUntil(promise: Promise<unknown>): void;
}

class ProRoomRegistryReadTimeoutError extends Error {}

interface ProRoomRegistryCache {
  registered: Map<string, number>;
  suspended: Map<string, number>;
  suspendedRechecks: Map<string, Promise<ProRoomFrontGeneration>>;
  refreshedAtMs: number;
  /** The last list read failed, so a room missing from it may still exist. */
  unreadable: boolean;
  refreshPromise: Promise<void> | null;
  refreshVersion: number;
  settledVersion: number;
}

/** `unavailable`: the registry gave no answer, so the room is closed but not unknown. */
type ProRoomFrontGeneration = number | 'unavailable' | null;

const registryCacheByDb = new WeakMap<D1DatabasePort, ProRoomRegistryCache>();

function registryCacheFor(db: D1DatabasePort): ProRoomRegistryCache {
  let cache = registryCacheByDb.get(db);
  if (!cache) {
    cache = {
      registered: new Map<string, number>(),
      suspended: new Map<string, number>(),
      suspendedRechecks: new Map<string, Promise<ProRoomFrontGeneration>>(),
      refreshedAtMs: 0,
      unreadable: false,
      refreshPromise: null,
      refreshVersion: 0,
      settledVersion: 0,
    };
    registryCacheByDb.set(db, cache);
  }
  return cache;
}

// Bounds one D1 read of the public front door or of the owner account.
async function boundedRegistryRead<T>(read: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      read,
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new ProRoomRegistryReadTimeoutError('PRO_REGISTRY_READ_TIMEOUT')),
          PRO_ROOM_REGISTRY_READ_TIMEOUT_MS,
        );
      }),
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

async function recheckSuspendedRoomGeneration(
  db: D1DatabasePort,
  cache: ProRoomRegistryCache,
  roomCode: string,
  expectedGeneration: number,
  context?: ProRoomExecutionContext,
  versionId?: unknown,
): Promise<ProRoomFrontGeneration> {
  const key = `${roomCode}:${expectedGeneration}`;
  const pending = cache.suspendedRechecks.get(key);
  if (pending) return pending;
  const suspended = cache.suspended;
  const version = cache.refreshVersion;
  const recheck = (async () => {
    try {
      const statement = db
        .prepare(
          `SELECT room_generation, status FROM mxqr_pro_room_registry
           WHERE room_code = ?1 LIMIT 1`,
        )
        .bind(roomCode);
      const row = await boundedRegistryRead(
        typeof statement.first === 'function'
          ? statement.first()
          : statement.all().then((result) => result.results?.[0] || null),
      );
      const generation = Number(row?.room_generation);
      if (
        row?.status === 'registered' &&
        generation === expectedGeneration &&
        cache.refreshVersion === version &&
        cache.suspended === suspended &&
        (suspended.get(roomCode) === expectedGeneration ||
          cache.registered.get(roomCode) === expectedGeneration)
      ) {
        cache.suspended.delete(roomCode);
        cache.registered.set(roomCode, expectedGeneration);
        return expectedGeneration;
      }
      // A still-suspended row, recycled generation, replaced snapshot, or
      // missing row stays closed at the public facade. A room that is open
      // again meanwhile is not called unknown: the next list read has it.
      return row?.status === 'registered' ? 'unavailable' : null;
    } catch (error) {
      reportProRoomFrontDiagnostic({ scope: 'front', roomCode, versionId }, 'registry_failure', {
        reason: error instanceof ProRoomRegistryReadTimeoutError ? 'timeout' : 'lookup',
        operation: 'registry_lookup',
        status: 503,
      });
      return 'unavailable';
    }
  })().finally(() => {
    if (cache.suspendedRechecks.get(key) === recheck) {
      cache.suspendedRechecks.delete(key);
    }
  });
  // A shared promise must outlive the request that created its I/O and
  // continuations. Without an execution context, only completed values are
  // reusable; an independent read is safer than sharing cancellable work.
  if (context) {
    context.waitUntil(recheck);
    cache.suspendedRechecks.set(key, recheck);
  }
  return recheck;
}

async function frontProvisionedRoomGeneration(
  roomCode: string,
  env: ProRoomEnvPort,
  nowMs = Date.now(),
  allowSuspended = false,
  context?: ProRoomExecutionContext,
): Promise<ProRoomFrontGeneration> {
  const db = env?.MUSIXQUARE_ADMIN_DB || env?.ADMIN_METRICS_DB || null;
  // Local/test environments without the shared registry keep only the
  // developer canary. Production always binds D1 and resolves every room from
  // the canonical registry.
  if (!db?.prepare) {
    return INITIAL_PRO_ROOM_CODES.has(roomCode) ? INITIAL_PRO_ROOM_GENERATION : null;
  }
  const cache = registryCacheFor(db);
  if (nowMs - cache.refreshedAtMs < PRO_ROOM_REGISTRY_REFRESH_MS) {
    const registeredGeneration = cache.registered.get(roomCode);
    if (registeredGeneration !== undefined) return registeredGeneration;
    const suspendedGeneration = cache.suspended.get(roomCode);
    if (suspendedGeneration === undefined) return cache.unreadable ? 'unavailable' : null;
    if (allowSuspended) return suspendedGeneration;
    // A transfer commit can promote D1 immediately after bootstrap populated
    // this short-lived suspended cache. Re-read only this exact room before a
    // non-allowlisted request so the new owner never inherits a five-second
    // false 404, while a still-suspended/recycled/unreadable row stays closed.
    return recheckSuspendedRoomGeneration(
      db,
      cache,
      roomCode,
      suspendedGeneration,
      context,
      env.CF_VERSION_METADATA?.id,
    );
  }
  let refresh = cache.refreshPromise;
  if (!refresh) {
    const version = ++cache.refreshVersion;
    refresh = (async () => {
      try {
        const result = await boundedRegistryRead(
          db
            .prepare(
              `SELECT room_code, room_generation, status FROM mxqr_pro_room_registry
             WHERE status IN ('registered', 'suspended')
             ORDER BY room_code ASC LIMIT ?1`,
            )
            .bind(PRO_ROOM_REGISTRY_MAX_ITEMS + 1)
            .all(),
        );
        const rows = Array.isArray(result?.results) ? result.results : [];
        if (rows.length > PRO_ROOM_REGISTRY_MAX_ITEMS) {
          throw new Error('PRO room registry exceeds its bounded cache capacity');
        }
        const registered = new Map<string, number>();
        const suspended = new Map<string, number>();
        for (const row of rows) {
          const generation = Number(row?.room_generation);
          if (isProRoomCode(row?.room_code) && isProRoomGeneration(generation)) {
            if (row.status === 'registered') registered.set(row.room_code, generation);
            else if (row.status === 'suspended') suspended.set(row.room_code, generation);
          }
        }
        if (cache.refreshVersion !== version) return;
        cache.registered = registered;
        cache.suspended = suspended;
        cache.unreadable = false;
        cache.refreshedAtMs = Date.now();
        cache.settledVersion = version;
      } catch (error) {
        if (cache.refreshVersion !== version) return;
        // Fail closed once the registry is bound. A stale positive result must
        // not keep a permanently deleted room open during a D1 incident.
        reportProRoomFrontDiagnostic(
          { scope: 'front', roomCode, versionId: env.CF_VERSION_METADATA?.id },
          'registry_failure',
          {
            reason: error instanceof ProRoomRegistryReadTimeoutError ? 'timeout' : 'refresh',
            operation: 'registry_refresh',
            status: 503,
          },
        );
        cache.registered = new Map();
        cache.suspended = new Map();
        cache.unreadable = true;
        cache.refreshedAtMs = Date.now();
        cache.settledVersion = version;
      }
    })().finally(() => {
      if (cache.refreshPromise === refresh) cache.refreshPromise = null;
    });
    if (context) {
      context.waitUntil(refresh);
      cache.refreshPromise = refresh;
    }
  }
  await refresh;
  // An unowned read can be overtaken by a newer, still-pending read. Its
  // completion must not fall through to an expired positive snapshot, nor
  // say that a room is unknown.
  if (cache.settledVersion !== cache.refreshVersion) return 'unavailable';
  return (
    cache.registered.get(roomCode) ??
    (allowSuspended ? cache.suspended.get(roomCode) : undefined) ??
    (cache.unreadable ? 'unavailable' : null)
  );
}

function configuredAllowedOrigins(env: ProRoomEnvPort): ReadonlySet<string> {
  const configured = String(env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean);
  return configured.length > 0 ? new Set(configured) : DEFAULT_ALLOWED_ORIGINS;
}

function allowedOrigin(request: Request, env: ProRoomEnvPort): string | null {
  const origin = request.headers.get('origin') || '';
  return configuredAllowedOrigins(env).has(origin) ? origin : null;
}

const DEVICE_PLATFORMS: readonly unknown[] = [
  'ios',
  'android',
  'windows',
  'macos',
  'linux',
  'other',
];

function devicePlatformFromRequest(request: Request): string {
  const reported = request.headers.get(DEVICE_PLATFORM_HEADER);
  if (reported !== null && DEVICE_PLATFORMS.includes(reported)) return reported;
  // An App that does not report its platform.
  const userAgent = String(request.headers.get('user-agent') || '');
  if (
    /iPad|iPhone|iPod/i.test(userAgent) ||
    (/Macintosh/i.test(userAgent) && /Mobile/i.test(userAgent))
  ) {
    return 'ios';
  }
  if (/Android/i.test(userAgent)) return 'android';
  if (/Windows/i.test(userAgent)) return 'windows';
  if (/Macintosh|Mac OS X/i.test(userAgent)) return 'macos';
  if (/Linux|X11/i.test(userAgent)) return 'linux';
  return 'other';
}

/** The diagnostic operation of an admission route (path after the room prefix), or null. */
function admissionOperation(suffix: string) {
  return suffix === '/sessions'
    ? 'sessions'
    : suffix === '/presence/enter'
      ? 'presence_enter'
      : suffix === '/presence/close' || suffix === '/presence/current' || suffix === '/presence'
        ? 'presence_close'
        : suffix === '/sessions/current/close'
          ? 'session_close'
          : suffix === '/presence/heartbeat'
            ? 'heartbeat'
            : null;
}

function corsHeaders(origin: string): HeaderRecord {
  return {
    'access-control-allow-origin': origin,
    'access-control-allow-credentials': 'true',
    'access-control-allow-methods': 'GET,POST,PUT,DELETE,OPTIONS',
    'access-control-allow-headers':
      'content-type,idempotency-key,authorization,x-mxqr-pro-participant-id,x-mxqr-pro-presence-incarnation,x-mxqr-pro-presence-recovery,x-mxqr-pro-playing-checkpoint,x-mxqr-pro-entry-ticket,x-mxqr-pro-known-playlist,x-mxqr-app-build,x-mxqr-device-platform',
    'access-control-expose-headers': SYSTEM_AUDIO_END_REASON_HEADER,
    'access-control-max-age': '86400',
    vary: 'origin',
  };
}

function jsonResponse(body: unknown, status = 200, extraHeaders: HeadersInit = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...SECURITY_HEADERS,
      ...extraHeaders,
      'content-type': 'application/json; charset=utf-8',
    },
  });
}

function errorResponse(error: string, status: number, extraHeaders: HeadersInit = {}): Response {
  return jsonResponse({ error }, status, extraHeaders);
}

function withPublicHeaders(response: Response, origin: string): Response {
  const headers = new Headers(response.headers);
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) headers.set(name, value);
  for (const [name, value] of Object.entries(corsHeaders(origin))) headers.set(name, value);
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

function boundedString(value: unknown, maxLength: number, allowEmpty = false): string | null {
  if (typeof value !== 'string') return null;
  const result = value.trim();
  if ((!allowEmpty && result.length === 0) || result.length > maxLength) return null;
  return result;
}

function validDeveloperActorName(value: unknown) {
  const normalized = boundedString(value, MAX_DISPLAY_NAME_LENGTH);
  return normalized !== null && isSafeVisibleDisplayName(normalized);
}

function signalingDisplayName(value: unknown) {
  const normalized = boundedString(value, MAX_DISPLAY_NAME_LENGTH);
  return normalized !== null && isSafeVisibleDisplayName(normalized) ? normalized : 'Peer';
}

// An API key keeps the label it was issued with, which can hold characters that
// a display name cannot. The notice then names the fallback, and the request runs.
function queueAdditionActorName(value: unknown, fallback = 'Peer') {
  const normalized = boundedString(value, MAX_DISPLAY_NAME_LENGTH);
  const source =
    normalized !== null && isSafeVisibleDisplayName(normalized) ? normalized : fallback;
  let result = '';
  for (const character of source) {
    if (result.length + character.length > 30) break;
    result += character;
  }
  return result || 'Peer';
}

function queueAdditionTrackTitle(value: unknown) {
  const normalized =
    typeof value === 'string'
      ? value.replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, '').trim()
      : '';
  if (!normalized) return null;
  let result = '';
  for (const character of normalized) {
    if (result.length + character.length > 120) break;
    result += character;
  }
  return result || null;
}

async function createProSignalingTicket(payload: unknown, secret: string) {
  const encoded = base64UrlEncode(encoder.encode(JSON.stringify(payload)));
  return `${encoded}.${await hmacBase64Url(secret, encoded)}`;
}

async function signOpaqueCredential(secret: string, value: string) {
  const body = `${OPAQUE_CREDENTIAL_MARKER}.${value}`;
  return `${body}.${await hmacBase64Url(secret, body)}`;
}

async function createOpaqueCredential(secret: string) {
  return signOpaqueCredential(secret, randomToken(32));
}

async function createDeterministicOpaqueCredential(secret: string, context: string) {
  const deterministic = await hmacBase64Url(secret, `pro-room-credential\u0000${context}`);
  return signOpaqueCredential(secret, deterministic);
}

async function verifyOpaqueCredential(token: string, secret: string) {
  if (!token || typeof secret !== 'string' || secret.length < 32) return false;
  const parts = token.split('.');
  if (parts.length !== 3 || parts[0] !== OPAQUE_CREDENTIAL_MARKER || !parts[1] || !parts[2])
    return false;
  return constantTimeEqual(await hmacBase64Url(secret, `${parts[0]}.${parts[1]}`), parts[2]);
}

async function derivePinHash(
  pin: string,
  salt: string,
  pepper: string,
  iterations = PBKDF2_ITERATIONS,
) {
  if (!Number.isSafeInteger(iterations) || iterations < 1 || iterations > PBKDF2_MAX_ITERATIONS) {
    throw new RangeError('Invalid PBKDF2 iteration count');
  }
  const material = await crypto.subtle.importKey(
    'raw',
    encoder.encode(`${pin}\u0000${pepper}`),
    'PBKDF2',
    false,
    ['deriveBits'],
  );
  return base64UrlEncode(
    new Uint8Array(
      await crypto.subtle.deriveBits(
        { name: 'PBKDF2', hash: 'SHA-256', salt: base64UrlDecode(salt), iterations },
        material,
        256,
      ),
    ),
  );
}

async function createPinRecord(pin: string, pepper: string): Promise<PinRecord> {
  const salt = randomToken(16);
  return { salt, iterations: PBKDF2_ITERATIONS, hash: await derivePinHash(pin, salt, pepper) };
}

async function verifyPin(pin: string, record: unknown, pepper: string) {
  if (!isRecord(record) || typeof pepper !== 'string' || pepper.length < 32) return false;
  if (
    typeof record.salt !== 'string' ||
    !/^[A-Za-z0-9_-]{16,128}$/.test(record.salt) ||
    typeof record.hash !== 'string' ||
    !/^[A-Za-z0-9_-]{43}$/.test(record.hash) ||
    !isSafeInteger(record.iterations) ||
    record.iterations < 1 ||
    record.iterations > PBKDF2_MAX_ITERATIONS
  ) {
    return false;
  }
  try {
    const actual = await derivePinHash(pin, record.salt, pepper, record.iterations);
    return constantTimeEqual(actual, record.hash);
  } catch {
    // Corrupt or runtime-incompatible stored credentials fail closed instead
    // of turning a PIN attempt into a Worker exception.
    return false;
  }
}

type JsonBodyReadResult = { value: unknown } | { empty: true } | { error: string; status?: number };

async function readJsonBody(
  request: Request,
  maxBytes: number,
  allowSimpleText = false,
  allowEmpty = false,
): Promise<JsonBodyReadResult> {
  const contentType = request.headers.get('content-type') || '';
  const acceptedContentType = allowSimpleText
    ? /^text\/plain(?:\s*;|$)/i.test(contentType)
    : /^application\/json(?:\s*;|$)/i.test(contentType);
  if (!acceptedContentType && !allowEmpty) return { error: 'INVALID_REQUEST' };
  const declared = request.headers.get('content-length');
  if (declared !== null && (!/^\d+$/.test(declared.trim()) || Number(declared) > maxBytes)) {
    return { error: 'REQUEST_TOO_LARGE', status: 413 };
  }
  const declaredLength = declared === null ? null : Number(declared);
  if (!request.body) {
    return allowEmpty && (declaredLength === null || declaredLength === 0)
      ? { empty: true }
      : { error: 'INVALID_REQUEST' };
  }
  const bounded = await readBodyBytesLimited(request, maxBytes, INTERNAL_REQUEST_BODY_TIMEOUT_MS);
  if ('error' in bounded && bounded.error === 'too-large') {
    return { error: 'REQUEST_TOO_LARGE', status: 413 };
  }
  if ('error' in bounded && (bounded.error === 'timeout' || bounded.error === 'aborted')) {
    return { error: 'REQUEST_TIMEOUT', status: 408 };
  }
  if ('error' in bounded || !(bounded.body instanceof Uint8Array)) {
    return { error: 'INVALID_REQUEST' };
  }
  if (
    bounded.body.byteLength === 0 &&
    allowEmpty &&
    (declaredLength === null || declaredLength === 0)
  ) {
    return { empty: true };
  }
  if (!acceptedContentType) return { error: 'INVALID_REQUEST' };
  try {
    return {
      value: JSON.parse(
        new TextDecoder('utf-8', { fatal: true, ignoreBOM: false }).decode(bounded.body),
      ),
    };
  } catch {
    return { error: 'INVALID_REQUEST' };
  }
}

function cookieValue(request: Request, name: string) {
  const cookie = request.headers.get('cookie') || '';
  for (const part of cookie.split(';')) {
    const separator = part.indexOf('=');
    if (separator < 0) continue;
    if (part.slice(0, separator).trim() === name) return part.slice(separator + 1).trim();
  }
  return '';
}

function sessionCookieName(roomCode: string) {
  return `__Host-mxqr_pro_session_${roomCode}`;
}

/**
 * A renewal repeats the same token under its own name. Its response can arrive
 * after another tab signed in again, and must not replace that newer cookie.
 */
function renewedSessionCookieName(roomCode: string) {
  return `__Host-mxqr_pro_session_renewed_${roomCode}`;
}

function ownerCookieName(roomCode: string) {
  return `__Host-mxqr_pro_owner_${roomCode}`;
}

function requestSessionToken(request: Request, roomCode: string) {
  const authorization = request.headers.get('authorization') || '';
  const bearer = authorization.match(/^Bearer\s+([^\s]+)$/i);
  // The sign-in cookie wins while the browser has it. The renewed copy takes
  // over when that cookie reaches the end it was issued with.
  return (
    bearer?.[1] ??
    (cookieValue(request, sessionCookieName(roomCode)) ||
      cookieValue(request, renewedSessionCookieName(roomCode)))
  );
}

function requestOwnerToken(request: Request, roomCode: string) {
  return cookieValue(request, ownerCookieName(roomCode));
}

function sessionCookie(roomCode: string, token: string, maxAgeSeconds: number) {
  return `${sessionCookieName(roomCode)}=${token}; Path=/; Max-Age=${maxAgeSeconds}; HttpOnly; Secure; SameSite=Strict`;
}

function renewedSessionCookie(roomCode: string, token: string, maxAgeSeconds: number) {
  return `${renewedSessionCookieName(roomCode)}=${token}; Path=/; Max-Age=${maxAgeSeconds}; HttpOnly; Secure; SameSite=Strict`;
}

function ownerCookie(roomCode: string, token: string) {
  return `${ownerCookieName(roomCode)}=${token}; Path=/; Max-Age=${OWNER_COOKIE_MAX_AGE_SECONDS}; HttpOnly; Secure; SameSite=Strict`;
}

function initialRoomState(
  roomCode: string,
  provisioned = INITIAL_PRO_ROOM_CODES.has(roomCode),
  roomGeneration = INITIAL_PRO_ROOM_GENERATION,
): ProRoomState {
  return {
    v: roomStorage.stateSchema,
    roomCode,
    roomGeneration,
    provisioned,
    activationClaimGeneration: 0,
    ownershipTransferClaimGeneration: 0,
    status: 'unactivated',
    suspensionReason: null,
    runtime: 'sleeping',
    revision: 0,
    playlistRevision: 0,
    playlist: [],
    currentQueueItemId: null,
    playback: {
      coordinatorEpoch: 0,
      revision: 0,
      state: 'idle',
      queueItemId: null,
      positionSeconds: 0,
      updatedAtMs: 0,
      youtubeVideoId: null,
      youtubeSubIndex: null,
    },
    pendingPlaybackTransition: null,
    pendingPlaybackBroadcasts: [],
    playbackDurations: {},
    playbackDurationProbe: null,
    automaticUnavailableSkips: 0,
    presence: {
      coordinatorEpoch: 0,
      revision: 0,
      coordinatorParticipantId: null,
      participants: {},
    },
    pendingPresenceBroadcast: null,
    queueMode: initialQueueModeState(),
    systemAudio: initialSystemAudioState(),
    effects: initialEffectsState(),
    quota: {
      limitBytes: ROOM_QUOTA_BYTES,
      perAssetLimitBytes: ASSET_MAX_BYTES,
      usedBytes: 0,
      reservedBytes: 0,
    },
    pin: null,
    passwordRequired: true,
    authEpoch: 0,
    ownerAuthorityEpoch: 0,
    developerAuthorityEpoch: 0,
    ownerMemberId: null,
    ownerAccountId: null,
    ownerDisplayName: null,
    accountMembers: {},
    anonymousAdministrators: {},
    accountDeletionTombstones: {},
    nextMemberDisplayNumber: 1,
    ownerCredentialHash: null,
    pendingOwnershipTransfer: null,
    completedOwnershipTransfer: null,
    ownerAuthorityRemoval: null,
    sessions: {},
    assets: {},
    idempotency: {},
    developerMutationIdempotency: {},
    sessionCreateIdempotency: {},
    presenceCloseIdempotency: {},
    sessionRevocationNotices: {},
    rateLimits: {},
    botRateLimits: {},
    consumedRecoveryNonces: {},
    consumedOwnershipTransferClaims: {},
    stagingTombstones: {},
    developerCommands: {},
    developerCommandIdempotency: {},
  };
}

function internalOwnerTransferReconciliation(room: ProRoomState) {
  const completed = room.completedOwnershipTransfer;
  if (completed) {
    return {
      phase: 'completed',
      transferId: completed.transferId,
      claimGeneration: null,
      requestId: completed.requestId,
      targetAccountId: completed.targetAccountId,
      previousOwnerAccountId: completed.previousOwnerAccountId,
      preparedAtMs: completed.preparedAtMs,
      expiresAtMs: completed.expiresAtMs,
      committedAtMs: completed.committedAtMs,
      replayUntilMs: completed.replayUntilMs,
    };
  }
  const record = room.pendingOwnershipTransfer;
  if (!record) return null;
  return {
    phase: 'pending',
    transferId: record.transferId,
    claimGeneration: record.claimGeneration,
    requestId: record.requestId,
    targetAccountId: record.targetAccountId,
    previousOwnerAccountId: record.previousOwnerAccountId,
    preparedAtMs: record.preparedAtMs,
    expiresAtMs: record.expiresAtMs,
    committedAtMs: null,
    replayUntilMs: record.expiresAtMs,
  };
}

function internalOwnerAuthorityRemoval(room: ProRoomState) {
  const removal = room.ownerAuthorityRemoval;
  if (!removal) return null;
  return {
    accountId: removal.accountId,
    removalId: removal.removalId,
    removedAtMs: removal.removedAtMs,
    ownerAuthorityEpoch: removal.ownerAuthorityEpoch,
    fencedCoordinatorEpoch: removal.fencedCoordinatorEpoch,
    projectionAcked: removal.projectionAcked,
  };
}

/** The current row and the row a prepared transition is about to make current. */
function selectedQueueItemIds(room: ProRoomState) {
  return [room.currentQueueItemId, room.pendingPlaybackTransition?.target.queueItemId];
}

function reconcileQueueModePlaylist(room: ProRoomState, nowMs = Date.now()) {
  const current = room.queueMode;
  // Rows that already played keep their place; new ones join the rest at random.
  const nextOrder = current.shuffleEnabled
    ? shuffleOrderWithAdded(
        current.shuffleOrder.filter((queueItemId: string) =>
          room.playlist.some((item: PlaylistItem) => item.queueItemId === queueItemId),
        ),
        room.playlist
          .map((item: PlaylistItem) => item.queueItemId)
          .filter((queueItemId: string) => !current.shuffleOrder.includes(queueItemId)),
        selectedQueueItemIds(room),
      )
    : [];
  if (
    nextOrder.length === current.shuffleOrder.length &&
    nextOrder.every((queueItemId, index) => queueItemId === current.shuffleOrder[index])
  ) {
    return false;
  }
  if (current.revision >= Number.MAX_SAFE_INTEGER) throw new RoomStateCapacityError();
  room.queueMode = {
    ...current,
    revision: current.revision + 1,
    updatedAtMs: nowMs,
    shuffleOrder: nextOrder,
  };
  return true;
}

function initialSystemAudioState(generation = 0): SystemAudioState {
  return {
    generation,
    status: 'idle',
    ownerParticipantId: null,
    ownerPresenceIncarnationId: null,
    leaseId: null,
    claimExpiresAt: null,
    liveExpiresAt: null,
    publication: null,
  };
}

function publicSystemAudio(state: SystemAudioState) {
  return {
    generation: state.generation,
    status: state.status,
    ownerParticipantId: state.ownerParticipantId,
    claimExpiresAt: state.claimExpiresAt,
    liveExpiresAt: state.liveExpiresAt,
    publication: state.publication ? structuredClone(state.publication) : null,
  };
}

function parseSystemAudioPublication(value: unknown): SystemAudioPublication | null {
  if (hasExactKeys(value, ['publicationId', 'transport', 'protocolVersion'])) {
    return typeof value.publicationId === 'string' &&
      OPAQUE_ID_RE.test(value.publicationId) &&
      value.transport === 'lan-direct' &&
      value.protocolVersion === 2
      ? {
          publicationId: value.publicationId,
          transport: 'lan-direct',
          protocolVersion: 2,
        }
      : null;
  }
  if (!hasExactKeys(value, ['publicationId', 'sessionId', 'track'])) return null;
  if (
    typeof value.publicationId !== 'string' ||
    !OPAQUE_ID_RE.test(value.publicationId) ||
    typeof value.sessionId !== 'string' ||
    !OPAQUE_ID_RE.test(value.sessionId)
  ) {
    return null;
  }
  if (!hasExactKeys(value.track, ['trackName'], ['mid'])) return null;
  const trackName = boundedString(value.track.trackName, SYSTEM_AUDIO_TRACK_NAME_MAX_LENGTH);
  const mid: string | null | undefined =
    value.track.mid === undefined
      ? undefined
      : boundedString(value.track.mid, SYSTEM_AUDIO_TRACK_MID_MAX_LENGTH);
  if (!trackName || (value.track.mid !== undefined && !mid)) return null;
  return {
    publicationId: value.publicationId,
    sessionId: value.sessionId,
    track: {
      trackName,
      ...(typeof mid === 'string' ? { mid } : {}),
    },
  };
}

function normalizeStoredSystemAudio(value: unknown): SystemAudioState | null {
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    !hasExactKeys(value, [
      'generation',
      'status',
      'ownerParticipantId',
      'ownerPresenceIncarnationId',
      'leaseId',
      'claimExpiresAt',
      'liveExpiresAt',
      'publication',
    ]) ||
    !isSafeNonNegativeInteger(value.generation)
  ) {
    return null;
  }
  if (value.status === 'idle') {
    return value.ownerParticipantId === null &&
      value.ownerPresenceIncarnationId === null &&
      value.leaseId === null &&
      value.claimExpiresAt === null &&
      value.liveExpiresAt === null &&
      value.publication === null
      ? initialSystemAudioState(value.generation)
      : null;
  }
  if (
    value.generation === 0 ||
    typeof value.ownerParticipantId !== 'string' ||
    !OPAQUE_ID_RE.test(value.ownerParticipantId) ||
    typeof value.ownerPresenceIncarnationId !== 'string' ||
    !OPAQUE_ID_RE.test(value.ownerPresenceIncarnationId) ||
    typeof value.leaseId !== 'string' ||
    !SYSTEM_AUDIO_LEASE_ID_RE.test(value.leaseId)
  ) {
    return null;
  }
  if (value.status === 'preparing') {
    if (
      !isSafeInteger(value.claimExpiresAt) ||
      value.claimExpiresAt <= 0 ||
      value.liveExpiresAt !== null ||
      value.publication !== null
    ) {
      return null;
    }
    return {
      generation: value.generation,
      status: 'preparing',
      ownerParticipantId: value.ownerParticipantId,
      ownerPresenceIncarnationId: value.ownerPresenceIncarnationId,
      leaseId: value.leaseId,
      claimExpiresAt: value.claimExpiresAt,
      liveExpiresAt: null,
      publication: null,
    };
  }
  const publication = parseSystemAudioPublication(value.publication);
  // An SFU publication meters Cloudflare media and always has a deadline. A
  // LAN-direct one has none to meter, so its liveExpiresAt is null. PRO
  // Workers before PRO snapshot schemaVersion 2 stored a numeric
  // compatibility value there; it loads as null (normalizeLoadedSystemAudio
  // stores that). Keep this conversion in later PRO releases too: a room that
  // no Worker has loaded since still stores the number, and an App that
  // refuses a numeric LAN-direct deadline drops the whole heartbeat answer.
  const storedDeadline =
    isSafeInteger(value.liveExpiresAt) && value.liveExpiresAt > 0 ? value.liveExpiresAt : undefined;
  const liveExpiresAt =
    publication !== null && 'transport' in publication
      ? storedDeadline !== undefined || value.liveExpiresAt === null
        ? null
        : undefined
      : storedDeadline;
  if (
    value.status !== 'live' ||
    value.claimExpiresAt !== null ||
    liveExpiresAt === undefined ||
    !publication
  ) {
    return null;
  }
  return {
    generation: value.generation,
    status: 'live',
    ownerParticipantId: value.ownerParticipantId,
    ownerPresenceIncarnationId: value.ownerPresenceIncarnationId,
    leaseId: value.leaseId,
    claimExpiresAt: null,
    liveExpiresAt,
    publication,
  };
}

function publicAsset(asset: RoomAsset): PlaylistR2Source {
  return {
    kind: 'pro-r2',
    assetId: asset.assetId,
    version: asset.version,
    byteLength: asset.byteLength,
    mime: asset.mime,
    ...(asset.sha256 ? { sha256: asset.sha256 } : {}),
  };
}

function publicPlaylistItem(item: PlaylistItem): PlaylistItem {
  const source: PlaylistSource =
    item.source.kind === 'youtube'
      ? {
          kind: 'youtube',
          videoId: item.source.videoId,
          ...(item.source.playlistId === undefined ? {} : { playlistId: item.source.playlistId }),
          ...(item.source.videoIds === undefined ? {} : { videoIds: [...item.source.videoIds] }),
        }
      : {
          kind: 'pro-r2',
          assetId: item.source.assetId,
          version: item.source.version,
          byteLength: item.source.byteLength,
          mime: item.source.mime,
          ...(item.source.sha256 === undefined ? {} : { sha256: item.source.sha256 }),
        };
  return {
    queueItemId: item.queueItemId,
    name: item.name,
    ...(item.title === undefined ? {} : { title: item.title }),
    ...(item.artist === undefined ? {} : { artist: item.artist }),
    ...(item.thumbnail === undefined ? {} : { thumbnail: item.thumbnail }),
    source,
  };
}

function sessionPermissionSet(room: ProRoomState, session: RoomSession) {
  if (session.role === 'owner') return clonePermissionSet(OWNER_PERMISSIONS);
  if (session.accountId) {
    const member = room.accountMembers?.[session.accountId];
    if (member?.role === 'controller') {
      return (
        normalizePermissionSet(member.permissions, DELEGATED_ADMIN_PERMISSIONS) ??
        clonePermissionSet(DELEGATED_ADMIN_PERMISSIONS)
      );
    }
    return clonePermissionSet(MEMBER_PERMISSIONS);
  }
  const administrator = room.anonymousAdministrators?.[session.memberId];
  return administrator
    ? (normalizePermissionSet(administrator.permissions, DELEGATED_ADMIN_PERMISSIONS) ??
        clonePermissionSet(DELEGATED_ADMIN_PERMISSIONS))
    : clonePermissionSet(MEMBER_PERMISSIONS);
}

function sessionCapabilities(room: ProRoomState, session: RoomSession) {
  return capabilitiesFromPermissions(session.role, sessionPermissionSet(room, session));
}

function compareAdministratorText(left: string, right: string) {
  // Do not let an isolate's default locale affect a server-authoritative
  // projection. Relational string comparison has a fixed UTF-16 code-unit
  // order, and memberId provides the final deterministic tie-breaker.
  if (left === right) return 0;
  return left < right ? -1 : 1;
}

function publicAdministrators(room: ProRoomState) {
  const liveCounts = new Map();
  for (const participant of Object.values(room.presence.participants || {})) {
    liveCounts.set(participant.memberId, (liveCounts.get(participant.memberId) || 0) + 1);
  }
  const ownerAccount = room.ownerAccountId ? room.accountMembers?.[room.ownerAccountId] : null;
  const administrators = [
    {
      memberId: room.ownerMemberId,
      memberDisplayNumber: 0,
      isAuthenticated: !!ownerAccount,
      displayName: ownerAccount?.displayName || room.ownerDisplayName || 'Owner',
      role: 'owner',
      permissions: clonePermissionSet(OWNER_PERMISSIONS),
      inheritedPermissions: [...PRO_ROOM_PERMISSION_KEYS],
      onlineDeviceCount: room.ownerMemberId ? liveCounts.get(room.ownerMemberId) || 0 : 0,
    },
  ];
  for (const member of Object.values(room.accountMembers || {})) {
    if (member.role !== 'controller') continue;
    administrators.push({
      memberId: member.memberId,
      memberDisplayNumber: member.displayNumber,
      isAuthenticated: true,
      displayName: member.displayName,
      role: 'controller',
      permissions: clonePermissionSet(member.permissions),
      inheritedPermissions: [],
      onlineDeviceCount: liveCounts.get(member.memberId) || 0,
    });
  }
  for (const administrator of Object.values(room.anonymousAdministrators || {})) {
    administrators.push({
      memberId: administrator.memberId,
      memberDisplayNumber: administrator.displayNumber,
      isAuthenticated: false,
      displayName: administrator.displayName,
      role: 'controller',
      permissions: clonePermissionSet(administrator.permissions),
      inheritedPermissions: [],
      onlineDeviceCount: liveCounts.get(administrator.memberId) || 0,
    });
  }
  return administrators.sort((left, right) => {
    const ownerOrder = Number(right.role === 'owner') - Number(left.role === 'owner');
    if (ownerOrder !== 0) return ownerOrder;

    const leftOnline = left.onlineDeviceCount > 0;
    const rightOnline = right.onlineDeviceCount > 0;
    const onlineOrder = Number(rightOnline) - Number(leftOnline);
    if (onlineOrder !== 0) return onlineOrder;

    if (leftOnline) {
      const displayNumberOrder = left.memberDisplayNumber - right.memberDisplayNumber;
      if (displayNumberOrder !== 0) return displayNumberOrder;
    } else {
      const displayNameOrder = compareAdministratorText(left.displayName, right.displayName);
      if (displayNameOrder !== 0) return displayNameOrder;
    }

    return compareAdministratorText(left.memberId ?? '', right.memberId ?? '');
  });
}

function publicSnapshot(room: ProRoomState, session: RoomSession | null = null) {
  const participants = Object.values(room.presence.participants)
    .sort(
      (left, right) =>
        left.joinedAtMs - right.joinedAtMs || left.participantId.localeCompare(right.participantId),
    )
    .map((participant) => {
      const participantSession = room.sessions[participant.sessionHash];
      const memberDisplayNumber =
        participant.memberDisplayNumber ??
        participantSession?.memberDisplayNumber ??
        participantSession?.peerOrdinal ??
        (participant.role === 'owner' ? 0 : null);
      return {
        participantId: participant.participantId,
        memberId: participant.memberId,
        memberDisplayNumber,
        isAuthenticated: typeof participant.accountId === 'string',
        displayName: participant.displayName,
        devicePlatform: participant.devicePlatform || 'other',
        role: participant.role,
        capabilities:
          participantSession && room.status === 'active'
            ? sessionCapabilities(room, participantSession)
            : [],
        joinedAtMs: participant.joinedAtMs,
      };
    });
  const participant = session ? room.presence.participants[session.participantId] : null;
  const viewer = session
    ? {
        memberId: session.memberId,
        memberDisplayNumber:
          session.memberDisplayNumber ?? session.peerOrdinal ?? (session.role === 'owner' ? 0 : 1),
        isAuthenticated: typeof session.accountId === 'string',
        participantId: session.participantId,
        presenceIncarnationId: participant?.presenceIncarnationId || session.presenceIncarnationId,
        displayName: session.displayName,
        role: session.role,
        capabilities: room.status === 'active' ? sessionCapabilities(room, session) : [],
      }
    : null;
  // An awake snapshot may only advertise a viewer currently in presence.
  const safeViewer = room.runtime === 'awake' && !participant ? null : viewer;
  // Snapshot schemaVersion 2, keys in the order of the App parser's memory
  // shape. The entry policy and the playlist summaries come from the same room
  // state as the playlist they describe.
  return {
    schemaVersion: proSessionSchema.snapshot,
    roomCode: room.roomCode,
    status: room.status,
    passwordRequired: room.passwordRequired,
    runtime: room.runtime,
    revision: room.revision,
    playlistRevision: room.playlistRevision,
    effectsRevision: room.effects.revision,
    queueModeRevision: room.queueMode.revision,
    // Developer ownership is private server state. Keeping the public playlist
    // rows exact (the same keys in snapshot schemaVersion 1 and 2) lets cached
    // clients round-trip snapshots without learning or being able to forge
    // API-key attribution.
    playlist: room.playlist.map(publicPlaylistItem),
    currentQueueItemId: room.currentQueueItemId,
    playback: structuredClone(room.playback),
    presence: {
      coordinatorEpoch: room.presence.coordinatorEpoch,
      revision: room.presence.revision,
      participants,
    },
    quota: { ...room.quota },
    viewer: safeViewer,
    administrators: publicAdministrators(room),
    playlistSlots: summarizePlaylistSlots(room.playlist, room.playlistSlots),
  };
}

function developerQueueItem(item: PlaylistItem, requesterKeyId: string | undefined) {
  const developerText = (value: unknown) => {
    if (typeof value !== 'string' || value.length <= 512) return value;
    const truncated = value.slice(0, 512);
    return /[\uD800-\uDBFF]$/.test(truncated) ? truncated.slice(0, -1) : truncated;
  };
  const addedBy = DEVELOPER_API_KEY_ID_RE.test(requesterKeyId || '')
    ? DEVELOPER_API_KEY_ID_RE.test(item.developerOwnerKeyId || '') &&
      item.developerOwnerKeyId === requesterKeyId
      ? 'current_api_key'
      : DEVELOPER_API_KEY_ID_RE.test(item.developerOwnerKeyId || '')
        ? 'another_api_key'
        : 'participant'
    : null;
  const metadata = {
    queueItemId: item.queueItemId,
    kind: item.source.kind === 'youtube' ? 'youtube' : 'audio',
    name: developerText(item.name),
    ...(addedBy === null ? {} : { addedBy }),
    ...(item.title === undefined ? {} : { title: developerText(item.title) }),
    ...(item.artist === undefined ? {} : { artist: developerText(item.artist) }),
    ...(item.thumbnail === undefined ? {} : { thumbnail: item.thumbnail }),
    ...(item.source.kind === 'youtube' && item.source.videoIds !== undefined
      ? {
          youtubeSubItemCount: item.source.videoIds.length,
          youtubeEntrySubIndex: item.source.videoIds.indexOf(item.source.videoId),
        }
      : {}),
  };
  return item.source.kind === 'pro-r2'
    ? { ...metadata, byteLength: item.source.byteLength }
    : metadata;
}

function developerProjection(
  room: ProRoomState,
  projection: unknown,
  nowMs: number,
  requesterKeyId: string | undefined,
) {
  if (projection === 'room') {
    return {
      schemaVersion: projectionSchema.room,
      view: 'room',
      roomCode: room.roomCode,
      status: room.status,
      runtime: room.runtime,
      revision: room.revision,
      participantCount: Object.keys(room.presence.participants).length,
      // The Durable Object is the authority. Developer control no longer
      // depends on one browser tab remaining awake and relay-capable.
      controlAvailable: room.status === 'active',
      quota: { ...room.quota },
    };
  }
  const playlistById = new Map(room.playlist.map((item: PlaylistItem) => [item.queueItemId, item]));
  if (projection === 'playback') {
    const item = room.playback.queueItemId
      ? playlistById.get(room.playback.queueItemId) || null
      : null;
    if ((item === null) !== (room.playback.queueItemId === null)) return null;
    let positionSeconds = room.playback.positionSeconds;
    if (
      room.runtime === 'awake' &&
      room.playback.state === 'playing' &&
      room.playback.updatedAtMs > 0 &&
      nowMs > room.playback.updatedAtMs
    ) {
      positionSeconds = Math.min(
        PLAYBACK_MAX_POSITION_SECONDS,
        positionSeconds + (nowMs - room.playback.updatedAtMs) / 1_000,
      );
    }
    return {
      schemaVersion: projectionSchema.playback,
      view: 'playback',
      roomCode: room.roomCode,
      revision: room.playback.revision,
      playlistRevision: room.playlistRevision,
      state: room.playback.state,
      queueItemId: room.playback.queueItemId,
      positionSeconds,
      youtubeVideoId: room.playback.youtubeVideoId,
      youtubeSubIndex: room.playback.youtubeSubIndex,
      observedAtMs: nowMs,
      // Nobody hears the item above during a share. The room holds a file, and
      // the timeline of a video goes on.
      ...(room.systemAudio.status === 'live' ? { systemAudioShared: true } : {}),
      item: item ? developerQueueItem(item, requesterKeyId) : null,
    };
  }
  if (projection === 'queue') {
    return developerQueue(room, room.playlistSlots?.activeSlot ?? 0, requesterKeyId);
  }
  if (projection === 'effects') return publicEffects(room);
  if (projection === 'queue-mode') return developerQueueMode(room);
  if (projection === 'playlists') {
    const summary = summarizePlaylistSlots(room.playlist, room.playlistSlots);
    return {
      schemaVersion: projectionSchema.playlists,
      view: 'playlists',
      roomCode: room.roomCode,
      playlistRevision: room.playlistRevision,
      activePlaylist: summary.activeSlot + 1,
      playlists: summary.slots.map((slot, index) => ({
        playlist: index + 1,
        active: index === summary.activeSlot,
        itemCount: slot.count,
        byteLength: slot.bytes,
      })),
    };
  }
  return null;
}

function developerQueue(room: ProRoomState, slot: number, requesterKeyId: string | undefined) {
  const active = slot === (room.playlistSlots?.activeSlot ?? 0);
  return {
    schemaVersion: projectionSchema.queue,
    view: 'queue',
    roomCode: room.roomCode,
    playlistRevision: room.playlistRevision,
    currentQueueItemId: active ? room.currentQueueItemId : null,
    items: playlistItemsAt(room.playlist, room.playlistSlots, slot).map((item) =>
      developerQueueItem(item, requesterKeyId),
    ),
  };
}

// Developer API playlist numbers are one-based; slot 0 is playlist 1.
function developerPlaylistQueue(room: ProRoomState, slot: number, requesterKeyId?: string) {
  const active = slot === (room.playlistSlots?.activeSlot ?? 0);
  return {
    schemaVersion: projectionSchema['playlist-queue'],
    view: 'playlist-queue',
    roomCode: room.roomCode,
    playlist: slot + 1,
    active,
    playlistRevision: room.playlistRevision,
    currentQueueItemId: active ? room.currentQueueItemId : null,
    items: playlistItemsAt(room.playlist, room.playlistSlots, slot).map((item) =>
      developerQueueItem(item, requesterKeyId),
    ),
  };
}

function isDeveloperPlaylistNumber(value: unknown): value is number {
  return isSafeInteger(value) && value >= 1 && value <= PRO_ROOM_PLAYLIST_SLOT_COUNT;
}

function parseDeveloperCommand(value: unknown): DeveloperControlCommand | null {
  if (!isRecord(value)) return null;
  if (value.type === 'play' || value.type === 'pause' || value.type === 'next') {
    return hasExactKeys(value, ['type']) ? { type: value.type } : null;
  }
  if (value.type === 'seek') {
    return hasExactKeys(value, ['type', 'positionSeconds']) &&
      isFiniteNumber(value.positionSeconds) &&
      value.positionSeconds >= 0 &&
      value.positionSeconds <= PLAYBACK_MAX_POSITION_SECONDS
      ? { type: 'seek', positionSeconds: value.positionSeconds }
      : null;
  }
  if (value.type === 'play_item') {
    return hasExactKeys(value, ['type', 'queueItemId'], ['youtubeSubIndex', 'playlist']) &&
      typeof value.queueItemId === 'string' &&
      QUEUE_ITEM_ID_RE.test(value.queueItemId) &&
      (value.youtubeSubIndex === undefined ||
        (isSafeNonNegativeInteger(value.youtubeSubIndex) &&
          value.youtubeSubIndex < YOUTUBE_PLAYLIST_MANIFEST_MAX_ITEMS)) &&
      (value.playlist === undefined || isDeveloperPlaylistNumber(value.playlist))
      ? {
          type: 'play_item',
          queueItemId: value.queueItemId,
          ...(value.youtubeSubIndex === undefined
            ? {}
            : { youtubeSubIndex: value.youtubeSubIndex }),
          ...(value.playlist === undefined ? {} : { playlist: value.playlist }),
        }
      : null;
  }
  if (value.type === 'switch_playlist') {
    return hasExactKeys(value, ['type', 'playlist']) && isDeveloperPlaylistNumber(value.playlist)
      ? { type: 'switch_playlist', playlist: value.playlist }
      : null;
  }
  if (value.type === 'set_effects') {
    const effects = hasExactKeys(value, ['type', 'effects'])
      ? parseRoomEffectsPatch(value.effects)
      : null;
    return effects ? { type: 'set_effects', effects } : null;
  }
  return null;
}

function randomQueueItemId() {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x40;
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;
  const value = [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');
  return `${value.slice(0, 8)}-${value.slice(8, 12)}-${value.slice(12, 16)}-${value.slice(16, 20)}-${value.slice(20)}`;
}

function parseDeveloperMetadata(value: unknown, requiredName?: true): DeveloperNamedMetadata | null;
function parseDeveloperMetadata(value: unknown, requiredName: false): DeveloperMetadata | null;
function parseDeveloperMetadata(value: unknown, requiredName = true): DeveloperMetadata | null {
  if (!isRecord(value)) return null;
  const name = requiredName ? boundedString(value.name, 512) : undefined;
  if (requiredName && !name) return null;
  const metadata: DeveloperMetadata = {};
  if (typeof name === 'string') metadata.name = name;
  for (const key of ['title', 'artist', 'thumbnail']) {
    if (value[key] === undefined) continue;
    const parsed = boundedString(value[key], 512);
    if (!parsed) return null;
    metadata[key] = parsed;
  }
  return metadata;
}

function canonicalizeDeveloperYouTubeBatchItems(
  items: DeveloperYouTubeItem[],
): DeveloperYouTubeItem[] | null {
  const result: DeveloperYouTubeItem[] = [];
  const playlistAggregates = new Map<string, { index: number; mode: 'rows' | 'manifest' }>();
  for (const item of items) {
    if (item.playlistId === undefined) {
      result.push(item);
      continue;
    }
    const aggregate = playlistAggregates.get(item.playlistId);
    if (aggregate === undefined) {
      playlistAggregates.set(item.playlistId, {
        index: result.length,
        mode: item.videoIds === undefined ? 'rows' : 'manifest',
      });
      result.push(item);
      continue;
    }
    const existing = result[aggregate.index];
    if (!existing) return null;
    if (aggregate.mode === 'manifest') {
      const existingVideoIds = existing.videoIds;
      const itemVideoIds = item.videoIds;
      if (
        itemVideoIds === undefined ||
        existingVideoIds === undefined ||
        existingVideoIds.length !== itemVideoIds.length ||
        existingVideoIds.some((videoId: string, index: number) => videoId !== itemVideoIds[index])
      ) {
        return null;
      }
      continue;
    }
    if (item.videoIds !== undefined) return null;
    const videoIds = [
      ...(existing.videoIds === undefined ? [existing.videoId] : existing.videoIds),
      item.videoId,
    ];
    if (videoIds.length > YOUTUBE_PLAYLIST_MANIFEST_MAX_ITEMS) return null;
    result[aggregate.index] = { ...existing, videoIds };
  }
  return result;
}

function parseYouTubeVideoIds(
  value: unknown,
  videoId: string,
  playlistId: string | undefined,
): string[] | null | undefined {
  if (value === undefined) return undefined;
  if (
    playlistId === undefined ||
    !Array.isArray(value) ||
    value.length < 1 ||
    value.length > YOUTUBE_PLAYLIST_MANIFEST_MAX_ITEMS ||
    !value.includes(videoId) ||
    !isStringArray(value) ||
    value.some((candidate) => !YOUTUBE_VIDEO_ID_RE.test(candidate))
  ) {
    return null;
  }
  return [...value];
}

function parseDeveloperQueueMutation(value: unknown): DeveloperQueueMutation | null {
  if (!isRecord(value)) return null;
  if (value.type === 'add_youtube') {
    if (
      !hasExactKeys(
        value,
        ['type', 'videoId', 'name'],
        ['playlistId', 'videoIds', 'title', 'artist', 'thumbnail'],
      ) ||
      typeof value.videoId !== 'string' ||
      !YOUTUBE_VIDEO_ID_RE.test(value.videoId) ||
      (value.playlistId !== undefined &&
        (typeof value.playlistId !== 'string' || !YOUTUBE_PLAYLIST_ID_RE.test(value.playlistId)))
    ) {
      return null;
    }
    const metadata = parseDeveloperMetadata(value);
    const videoIds = parseYouTubeVideoIds(value.videoIds, value.videoId, value.playlistId);
    if (!metadata || videoIds === null) return null;
    return {
      type: 'add_youtube',
      videoId: value.videoId,
      ...(value.playlistId === undefined ? {} : { playlistId: value.playlistId }),
      ...(videoIds === undefined ? {} : { videoIds }),
      ...metadata,
    };
  }
  if (value.type === 'add_youtube_batch') {
    if (
      !hasExactKeys(value, ['type', 'items']) ||
      !Array.isArray(value.items) ||
      value.items.length === 0 ||
      value.items.length > DEVELOPER_YOUTUBE_BATCH_MAX_ITEMS
    ) {
      return null;
    }
    const items = value.items.map((item) => {
      if (
        !hasExactKeys(
          item,
          ['videoId', 'name'],
          ['playlistId', 'videoIds', 'title', 'artist', 'thumbnail'],
        ) ||
        typeof item.videoId !== 'string' ||
        !YOUTUBE_VIDEO_ID_RE.test(item.videoId) ||
        (item.playlistId !== undefined &&
          (typeof item.playlistId !== 'string' || !YOUTUBE_PLAYLIST_ID_RE.test(item.playlistId)))
      ) {
        return null;
      }
      const metadata = parseDeveloperMetadata(item);
      const videoIds = parseYouTubeVideoIds(item.videoIds, item.videoId, item.playlistId);
      return metadata && videoIds !== null
        ? {
            videoId: item.videoId,
            ...(item.playlistId === undefined ? {} : { playlistId: item.playlistId }),
            ...(videoIds === undefined ? {} : { videoIds }),
            ...metadata,
          }
        : null;
    });
    if (items.some((item) => item === null)) return null;
    const validItems = items.filter((item): item is DeveloperYouTubeItem => item !== null);
    const canonicalItems = canonicalizeDeveloperYouTubeBatchItems(validItems);
    return canonicalItems === null ? null : { type: 'add_youtube_batch', items: canonicalItems };
  }
  if (value.type === 'remove') {
    return hasExactKeys(value, ['type', 'queueItemId'], ['playlist']) &&
      typeof value.queueItemId === 'string' &&
      QUEUE_ITEM_ID_RE.test(value.queueItemId) &&
      (value.playlist === undefined || isDeveloperPlaylistNumber(value.playlist))
      ? {
          type: 'remove',
          queueItemId: value.queueItemId,
          ...(value.playlist === undefined ? {} : { playlist: value.playlist }),
        }
      : null;
  }
  if (value.type === 'remove_many') {
    if (
      !hasExactKeys(value, ['type', 'queueItemIds'], ['playlist']) ||
      (value.playlist !== undefined && !isDeveloperPlaylistNumber(value.playlist)) ||
      !Array.isArray(value.queueItemIds) ||
      value.queueItemIds.length < 1 ||
      value.queueItemIds.length > DEVELOPER_REMOVE_MANY_MAX_ITEMS ||
      !isStringArray(value.queueItemIds) ||
      value.queueItemIds.some((queueItemId) => !QUEUE_ITEM_ID_RE.test(queueItemId)) ||
      new Set(value.queueItemIds).size !== value.queueItemIds.length
    ) {
      return null;
    }
    return {
      type: 'remove_many',
      queueItemIds: [...value.queueItemIds],
      ...(isDeveloperPlaylistNumber(value.playlist) ? { playlist: value.playlist } : {}),
    };
  }
  if (value.type === 'clear') {
    return hasExactKeys(value, ['type']) ? { type: 'clear' } : null;
  }
  if (value.type === 'clear_owned') {
    return hasExactKeys(value, ['type']) ? { type: 'clear_owned' } : null;
  }
  if (value.type === 'reorder') {
    if (
      !hasExactKeys(value, ['type', 'basePlaylistRevision', 'queueItemIds']) ||
      !isSafeNonNegativeInteger(value.basePlaylistRevision) ||
      !Array.isArray(value.queueItemIds) ||
      value.queueItemIds.length > PLAYLIST_MAX_ITEMS ||
      !isStringArray(value.queueItemIds) ||
      value.queueItemIds.some((queueItemId) => !QUEUE_ITEM_ID_RE.test(queueItemId)) ||
      new Set(value.queueItemIds).size !== value.queueItemIds.length
    ) {
      return null;
    }
    return {
      type: 'reorder',
      basePlaylistRevision: value.basePlaylistRevision,
      queueItemIds: [...value.queueItemIds],
    };
  }
  return null;
}

function parseBotPlan(value: unknown): BotPlan | null {
  if (
    !hasExactKeys(
      value,
      ['intent'],
      [
        'trackQueries',
        'playAddedIndex',
        'queueItemId',
        'youtubeSubItemNumber',
        'queueItemIds',
        'basePlaylistRevision',
        'playlist',
        'playbackCommand',
        'repeatMode',
        'shuffleEnabled',
        'virtualTrebleEnabled',
        'answer',
      ],
    ) ||
    // Only additions, selections, removals and playback commands carry the
    // playlist their request named.
    (value.playlist !== undefined &&
      (!isDeveloperPlaylistNumber(value.playlist) ||
        (value.intent !== 'add_youtube' &&
          value.intent !== 'play_existing' &&
          value.intent !== 'remove_items' &&
          value.intent !== 'playback'))) ||
    ![
      'add_youtube',
      'play_existing',
      'remove_items',
      'clear_queue',
      'playback',
      'queue_mode',
      'virtual_treble',
      'answer',
    ].includes(typeof value.intent === 'string' ? value.intent : '')
  ) {
    return null;
  }
  const answer = value.answer === undefined ? undefined : boundedString(value.answer, 240, true);
  if (value.answer !== undefined && answer === null) return null;
  if (value.intent === 'add_youtube') {
    if (
      !Array.isArray(value.trackQueries) ||
      value.trackQueries.length < 1 ||
      value.trackQueries.length > BOT_MAX_TRACK_ITEMS ||
      value.trackQueries.some((query) => boundedString(query, 160) === null)
    ) {
      return null;
    }
    const playAddedIndex = value.playAddedIndex === undefined ? -1 : value.playAddedIndex;
    if (
      !isSafeInteger(playAddedIndex) ||
      playAddedIndex < -1 ||
      playAddedIndex >= value.trackQueries.length
    ) {
      return null;
    }
    return {
      intent: value.intent,
      trackQueries: value.trackQueries.map((query) => boundedString(query, 160)).filter(isString),
      playAddedIndex,
      ...(isDeveloperPlaylistNumber(value.playlist) ? { playlist: value.playlist } : {}),
      ...(answer ? { answer } : {}),
    };
  }
  if (value.intent === 'play_existing') {
    if (
      typeof value.queueItemId !== 'string' ||
      !QUEUE_ITEM_ID_RE.test(value.queueItemId) ||
      (value.youtubeSubItemNumber !== undefined &&
        (!isSafeInteger(value.youtubeSubItemNumber) ||
          value.youtubeSubItemNumber < 1 ||
          value.youtubeSubItemNumber > YOUTUBE_PLAYLIST_MANIFEST_MAX_ITEMS)) ||
      (value.youtubeSubItemNumber === undefined) !== (value.basePlaylistRevision === undefined) ||
      (value.basePlaylistRevision !== undefined &&
        !isSafeNonNegativeInteger(value.basePlaylistRevision)) ||
      // An inner YouTube item is chosen in the current, active playlist only.
      (value.youtubeSubItemNumber !== undefined && value.playlist !== undefined)
    ) {
      return null;
    }
    const playlist = isDeveloperPlaylistNumber(value.playlist) ? { playlist: value.playlist } : {};
    if (value.youtubeSubItemNumber === undefined) {
      return {
        intent: value.intent,
        queueItemId: value.queueItemId,
        ...playlist,
        ...(answer ? { answer } : {}),
      };
    }
    return {
      intent: value.intent,
      queueItemId: value.queueItemId,
      youtubeSubItemNumber: value.youtubeSubItemNumber,
      basePlaylistRevision: value.basePlaylistRevision as number,
      ...(answer ? { answer } : {}),
    };
  }
  if (value.intent === 'remove_items') {
    if (
      !hasExactKeys(value, ['intent', 'queueItemIds'], ['playlist', 'answer']) ||
      !Array.isArray(value.queueItemIds) ||
      value.queueItemIds.length < 1 ||
      value.queueItemIds.length > DEVELOPER_REMOVE_MANY_MAX_ITEMS ||
      !isStringArray(value.queueItemIds) ||
      value.queueItemIds.some((queueItemId) => !QUEUE_ITEM_ID_RE.test(queueItemId)) ||
      new Set(value.queueItemIds).size !== value.queueItemIds.length
    ) {
      return null;
    }
    return {
      intent: value.intent,
      queueItemIds: [...value.queueItemIds],
      ...(isDeveloperPlaylistNumber(value.playlist) ? { playlist: value.playlist } : {}),
      ...(answer ? { answer } : {}),
    };
  }
  if (value.intent === 'clear_queue') {
    return hasExactKeys(value, ['intent', 'basePlaylistRevision'], ['answer']) &&
      isSafeNonNegativeInteger(value.basePlaylistRevision)
      ? {
          intent: value.intent,
          basePlaylistRevision: value.basePlaylistRevision,
          ...(answer ? { answer } : {}),
        }
      : null;
  }
  if (value.intent === 'playback') {
    return value.playbackCommand === 'play' ||
      value.playbackCommand === 'pause' ||
      value.playbackCommand === 'next'
      ? {
          intent: value.intent,
          playbackCommand: value.playbackCommand,
          ...(isDeveloperPlaylistNumber(value.playlist) ? { playlist: value.playlist } : {}),
          ...(answer ? { answer } : {}),
        }
      : null;
  }
  if (value.intent === 'queue_mode') {
    if (
      (value.repeatMode === undefined && value.shuffleEnabled === undefined) ||
      (value.repeatMode !== undefined &&
        value.repeatMode !== 'off' &&
        value.repeatMode !== 'all' &&
        value.repeatMode !== 'one') ||
      (value.shuffleEnabled !== undefined && typeof value.shuffleEnabled !== 'boolean')
    ) {
      return null;
    }
    return {
      intent: value.intent,
      ...(value.repeatMode === undefined ? {} : { repeatMode: value.repeatMode }),
      ...(value.shuffleEnabled === undefined ? {} : { shuffleEnabled: value.shuffleEnabled }),
      ...(answer ? { answer } : {}),
    };
  }
  if (value.intent === 'virtual_treble') {
    return hasExactKeys(value, ['intent', 'virtualTrebleEnabled'], ['answer']) &&
      typeof value.virtualTrebleEnabled === 'boolean'
      ? {
          intent: value.intent,
          virtualTrebleEnabled: value.virtualTrebleEnabled,
          ...(answer ? { answer } : {}),
        }
      : null;
  }
  return answer && value.intent === 'answer' ? { intent: 'answer', answer } : null;
}

function parseBotTracks(value: unknown) {
  if (!Array.isArray(value) || value.length < 1 || value.length > BOT_MAX_TRACK_ITEMS) return null;
  const mutation = parseDeveloperQueueMutation({ type: 'add_youtube_batch', items: value });
  return mutation?.type === 'add_youtube_batch' ? mutation.items : null;
}

function botDestructiveSummary(action: string, removedCount: number, languageHint = '') {
  if (action !== 'clear_queue') return botAnswer(languageHint, 'removed', removedCount);
  return removedCount === 0
    ? botAnswer(languageHint, 'list_empty')
    : botAnswer(languageHint, 'cleared', removedCount);
}

function botDestructiveResult(
  action: string,
  removedCount: number,
  playbackChanged: boolean,
  languageHint = '',
) {
  return {
    ok: true,
    summary: botDestructiveSummary(action, removedCount, languageHint),
    addedCount: 0,
    playbackChanged,
  };
}

function isDeveloperAudioCandidate(name: string, mime: string) {
  if (typeof name !== 'string' || typeof mime !== 'string') return false;
  if (isUnplayableAudioType(mime.toLowerCase())) return false;
  if (/^audio\//i.test(mime) || mime.toLowerCase() === 'application/ogg') return true;
  if (mime.toLowerCase() !== 'application/octet-stream') return false;
  const extension = name.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1] || '';
  return DEVELOPER_AUDIO_EXTENSIONS.has(extension);
}

function parseDeveloperMediaUpload(value: unknown): DeveloperMediaUpload | null {
  if (
    !hasExactKeys(
      value,
      ['name', 'byteLength', 'mime'],
      ['sha256', 'title', 'artist', 'thumbnail'],
    ) ||
    !isSafeInteger(value.byteLength) ||
    value.byteLength <= 0 ||
    value.byteLength > ASSET_MAX_BYTES ||
    typeof value.mime !== 'string' ||
    !MIME_RE.test(value.mime) ||
    (value.sha256 !== undefined &&
      (typeof value.sha256 !== 'string' || !SHA256_RE.test(value.sha256)))
  ) {
    return null;
  }
  const metadata = parseDeveloperMetadata(value);
  if (!metadata || !isDeveloperAudioCandidate(metadata.name, value.mime)) return null;
  return {
    ...metadata,
    byteLength: value.byteLength,
    mime: value.mime,
    ...(value.sha256 === undefined ? {} : { sha256: value.sha256 }),
  };
}

function publicDeveloperCommand(record: DeveloperCommandRecord) {
  return {
    schemaVersion: receiptSchema.command,
    roomCode: record.roomCode,
    commandId: record.commandId,
    status: record.status,
    createdAtMs: record.createdAtMs,
    expiresAtMs: record.expiresAtMs,
    ...(Number.isSafeInteger(record.completedAtMs) ? { completedAtMs: record.completedAtMs } : {}),
    ...(typeof record.resultCode === 'string' ? { resultCode: record.resultCode } : {}),
  };
}

async function readResponseBytesLimited(response: Response, maxBytes: number, signal: AbortSignal) {
  const declared = response.headers.get('content-length');
  if (declared !== null && (!/^\d+$/.test(declared.trim()) || Number(declared) > maxBytes)) {
    cancelReadableBody(response, 'INTERNAL_RESPONSE_TOO_LARGE');
    throw new Error('INTERNAL_RESPONSE_TOO_LARGE');
  }
  if (!response.body) return new Uint8Array();

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  type ResponseReadOutcome =
    | { kind: 'read'; value: ReadableStreamReadResult<Uint8Array> }
    | { kind: 'invalid' }
    | { kind: 'aborted' };
  let stop!: (outcome: ResponseReadOutcome) => void;
  const stopped = new Promise<ResponseReadOutcome>((resolve) => {
    stop = resolve;
  });
  const abortReason = () =>
    signal.reason instanceof Error ? signal.reason : new Error('INTERNAL_RESPONSE_TIMEOUT');
  const abort = () => {
    stop({ kind: 'aborted' });
    cancelReadableBody(reader, abortReason());
  };
  if (signal.aborted) abort();
  else signal.addEventListener('abort', abort, { once: true });

  try {
    while (true) {
      const outcome: ResponseReadOutcome = await Promise.race([
        reader.read().then(
          (value): ResponseReadOutcome => ({ kind: 'read', value }),
          (): ResponseReadOutcome => ({ kind: 'invalid' }),
        ),
        stopped,
      ]);
      if (outcome.kind === 'aborted') throw abortReason();
      if (outcome.kind !== 'read') throw new Error('INTERNAL_RESPONSE_INVALID');
      const { done, value } = outcome.value;
      if (done) break;
      if (!value) continue;
      const bytes = value instanceof Uint8Array ? value : new Uint8Array(value);
      totalBytes += bytes.byteLength;
      if (totalBytes > maxBytes) {
        cancelReadableBody(reader, 'INTERNAL_RESPONSE_TOO_LARGE');
        throw new Error('INTERNAL_RESPONSE_TOO_LARGE');
      }
      chunks.push(bytes);
    }
  } finally {
    signal.removeEventListener('abort', abort);
    try {
      reader.releaseLock();
    } catch {
      // A non-cooperative stream may retain the timed-out pending read.
    }
  }

  const bytes = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

/**
 * Says which stage of a bounded internal fetch failed. The message stays the
 * generic one every existing caller already treats as unavailable.
 */
class BoundedFetchError extends Error {
  constructor(
    readonly stage: 'fetch' | 'body' | 'timeout',
    /** The response status when headers arrived before the failure. */
    readonly status: number | null,
  ) {
    super('INTERNAL_RESPONSE_UNAVAILABLE');
    this.name = 'BoundedFetchError';
  }
}

async function fetchWithDeadline(
  fetcher: FetchOperation,
  request: Request,
  timeoutMs: number,
  maxBytes = INTERNAL_SERVICE_RESPONSE_MAX_BYTES,
): Promise<{ response: Response; bytes: Uint8Array }> {
  const controller = new AbortController();
  let timeoutId: ReturnType<typeof setTimeout> | null = null;
  let timedOut = false;
  const observed: { status: number | null } = { status: null };
  const operation = Promise.resolve()
    .then(() => fetcher(new Request(request, { signal: controller.signal })))
    .then(async (response) => {
      if (timedOut) {
        cancelReadableBody(response, 'INTERNAL_RESPONSE_TIMEOUT');
        return null;
      }
      observed.status = response.status;
      const bytes = await readResponseBytesLimited(response, maxBytes, controller.signal);
      return timedOut ? null : { response, bytes };
    })
    // Normalize both an early dependency failure and a rejection that arrives
    // after the timeout so neither can surface as an unhandled rejection.
    .catch(() => null);
  const timeout = new Promise<null>((resolve) => {
    timeoutId = setTimeout(() => {
      timedOut = true;
      controller.abort(new Error('INTERNAL_RESPONSE_TIMEOUT'));
      resolve(null);
    }, timeoutMs);
  });
  try {
    const result = await Promise.race([operation, timeout]);
    if (!result) {
      // Only the deadline aborts this controller.
      throw new BoundedFetchError(
        controller.signal.aborted ? 'timeout' : observed.status === null ? 'fetch' : 'body',
        observed.status,
      );
    }
    return result;
  } finally {
    if (timeoutId !== null) clearTimeout(timeoutId);
  }
}

function parseInternalJsonResponse(bytes: Uint8Array) {
  if (!(bytes instanceof Uint8Array) || bytes.byteLength === 0) return null;
  try {
    return JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: false }).decode(bytes));
  } catch {
    return null;
  }
}

function parsePlaylistItem(value: unknown): PlaylistItem | null {
  if (!hasExactKeys(value, ['queueItemId', 'source', 'name'], ['title', 'artist', 'thumbnail']))
    return null;
  if (typeof value.queueItemId !== 'string' || !QUEUE_ITEM_ID_RE.test(value.queueItemId))
    return null;
  // The name is kept as sent, so its whole length counts: the App refuses a
  // room snapshot that carries a longer one.
  const name = boundedString(value.name, MAX_TEXT_LENGTH);
  if (!name || typeof value.name !== 'string' || value.name.length > MAX_TEXT_LENGTH) return null;
  const optional: Pick<PlaylistItem, 'title' | 'artist' | 'thumbnail'> = {};
  for (const key of ['title', 'artist', 'thumbnail'] as const) {
    if (value[key] !== undefined) {
      if (
        typeof value[key] !== 'string' ||
        value[key].length === 0 ||
        value[key].length > MAX_TEXT_LENGTH
      )
        return null;
      optional[key] = value[key];
    }
  }
  const source = value.source;
  if (
    hasExactKeys(source, ['kind', 'videoId'], ['playlistId', 'videoIds']) &&
    source.kind === 'youtube'
  ) {
    if (typeof source.videoId !== 'string' || !YOUTUBE_VIDEO_ID_RE.test(source.videoId))
      return null;
    if (
      source.playlistId !== undefined &&
      (typeof source.playlistId !== 'string' || !YOUTUBE_PLAYLIST_ID_RE.test(source.playlistId))
    )
      return null;
    const videoIds = parseYouTubeVideoIds(source.videoIds, source.videoId, source.playlistId);
    if (videoIds === null) return null;
    return {
      queueItemId: value.queueItemId,
      name: value.name,
      ...optional,
      source: {
        kind: 'youtube',
        videoId: source.videoId,
        ...(source.playlistId === undefined ? {} : { playlistId: source.playlistId }),
        ...(videoIds === undefined ? {} : { videoIds }),
      },
    };
  }
  if (
    hasExactKeys(source, ['kind', 'assetId', 'version', 'byteLength', 'mime'], ['sha256']) &&
    source.kind === 'pro-r2'
  ) {
    if (
      typeof source.assetId !== 'string' ||
      !OPAQUE_ID_RE.test(source.assetId) ||
      !isSafeInteger(source.version) ||
      source.version <= 0 ||
      !isSafeInteger(source.byteLength) ||
      source.byteLength <= 0 ||
      source.byteLength > ASSET_MAX_BYTES ||
      typeof source.mime !== 'string' ||
      !MIME_RE.test(source.mime) ||
      (source.sha256 !== undefined &&
        (typeof source.sha256 !== 'string' || !SHA256_RE.test(source.sha256)))
    ) {
      return null;
    }
    return {
      queueItemId: value.queueItemId,
      name: value.name,
      ...optional,
      source: {
        kind: 'pro-r2',
        assetId: source.assetId,
        version: source.version,
        byteLength: source.byteLength,
        mime: source.mime,
        ...(source.sha256 === undefined ? {} : { sha256: source.sha256 }),
      },
    };
  }
  return null;
}

function parsePlaylist(value: unknown): PlaylistItem[] | null {
  if (!Array.isArray(value) || value.length > PLAYLIST_MAX_ITEMS) return null;
  const result: PlaylistItem[] = [];
  const ids = new Set<string>();
  for (const raw of value) {
    const item = parsePlaylistItem(raw);
    if (!item || ids.has(item.queueItemId)) return null;
    ids.add(item.queueItemId);
    result.push(item);
  }
  return result;
}

function preservesImmutableYouTubeManifest(
  previous: PlaylistItem | null | undefined,
  next: PlaylistItem | null | undefined,
) {
  const previousVideoIds =
    previous?.source.kind === 'youtube' ? previous.source.videoIds : undefined;
  const nextVideoIds = next?.source.kind === 'youtube' ? next.source.videoIds : undefined;
  if (previousVideoIds === undefined && nextVideoIds === undefined) return true;
  // A legacy playlist row may be enriched exactly once after the client has
  // resolved its canonical ordered manifest. The queue item and source
  // identity must not change during that bounded upgrade.
  if (previousVideoIds === undefined && Array.isArray(nextVideoIds)) {
    return (
      previous?.source.kind === 'youtube' &&
      next?.source.kind === 'youtube' &&
      previous.source.playlistId !== undefined &&
      previous.source.playlistId === next.source.playlistId &&
      previous.source.videoId === next.source.videoId
    );
  }
  return (
    previous?.source.kind === 'youtube' &&
    next?.source.kind === 'youtube' &&
    previous.source.playlistId === next.source.playlistId &&
    previous.source.videoId === next.source.videoId &&
    Array.isArray(previousVideoIds) &&
    Array.isArray(nextVideoIds) &&
    previousVideoIds.length === nextVideoIds.length &&
    previousVideoIds.every((videoId, index) => videoId === nextVideoIds[index])
  );
}

function playbackMatchesYouTubeManifest(playback: PlaybackState, item: PlaylistItem) {
  if (item?.source.kind !== 'youtube' || item.source.videoIds === undefined) return true;
  return (
    isSafeNonNegativeInteger(playback.youtubeSubIndex) &&
    playback.youtubeSubIndex < item.source.videoIds.length &&
    item.source.videoIds[playback.youtubeSubIndex] === playback.youtubeVideoId
  );
}

function playbackMediaIdentity(playback: PlaybackState): PlaybackMediaIdentity | null {
  return playback.youtubeVideoId === null || playback.youtubeSubIndex === null
    ? null
    : { youtubeVideoId: playback.youtubeVideoId, youtubeSubIndex: playback.youtubeSubIndex };
}

function samePlaybackMedia(left: PlaybackState, right: PlaybackState) {
  return (
    left.queueItemId === right.queueItemId &&
    left.youtubeVideoId === right.youtubeVideoId &&
    left.youtubeSubIndex === right.youtubeSubIndex
  );
}

function playbackSemanticallyEqual(left: PlaybackState, right: PlaybackState) {
  return (
    left.coordinatorEpoch === right.coordinatorEpoch &&
    left.state === right.state &&
    left.queueItemId === right.queueItemId &&
    left.positionSeconds === right.positionSeconds &&
    left.youtubeVideoId === right.youtubeVideoId &&
    left.youtubeSubIndex === right.youtubeSubIndex
  );
}

function playbackOrigin(playback: PlaybackState): PlaybackOrigin | null {
  const { queueItemId, youtubeVideoId, youtubeSubIndex } = playback;
  return queueItemId === null ? null : { queueItemId, youtubeVideoId, youtubeSubIndex };
}

function isPreviousWalk(value: unknown): value is PreviousWalk {
  if (!hasExactKeys(value, ['revision', 'origin']) || !isSafeNonNegativeInteger(value.revision)) {
    return false;
  }
  const { origin } = value;
  return (
    origin === null ||
    (hasExactKeys(origin, ['queueItemId', 'youtubeVideoId', 'youtubeSubIndex']) &&
      typeof origin.queueItemId === 'string' &&
      (origin.youtubeVideoId === null
        ? origin.youtubeSubIndex === null
        : typeof origin.youtubeVideoId === 'string' &&
          isSafeNonNegativeInteger(origin.youtubeSubIndex)))
  );
}

function parsePlaybackCandidate(
  value: unknown,
  playlistById: Map<string, PlaylistItem>,
  currentQueueItemId: string | null,
  coordinatorEpoch: number,
): PlaybackState | null {
  if (
    !hasExactKeys(value, [
      'coordinatorEpoch',
      'revision',
      'state',
      'queueItemId',
      'positionSeconds',
      'updatedAtMs',
      'youtubeVideoId',
      'youtubeSubIndex',
    ]) ||
    value.coordinatorEpoch !== coordinatorEpoch ||
    !isSafeNonNegativeInteger(value.revision) ||
    typeof value.positionSeconds !== 'number' ||
    !Number.isFinite(value.positionSeconds) ||
    value.positionSeconds < 0 ||
    value.positionSeconds > PLAYBACK_MAX_POSITION_SECONDS ||
    !isSafeNonNegativeInteger(value.updatedAtMs)
  ) {
    return null;
  }
  if (value.state === 'idle') {
    if (
      value.queueItemId !== null ||
      currentQueueItemId !== null ||
      value.positionSeconds !== 0 ||
      value.youtubeVideoId !== null ||
      value.youtubeSubIndex !== null
    )
      return null;
    return {
      coordinatorEpoch,
      revision: value.revision,
      state: 'idle',
      queueItemId: null,
      positionSeconds: value.positionSeconds,
      updatedAtMs: value.updatedAtMs,
      youtubeVideoId: null,
      youtubeSubIndex: null,
    };
  }
  if (typeof value.queueItemId !== 'string') return null;
  const currentItem = playlistById.get(value.queueItemId);
  {
    if (
      (value.state !== 'playing' && value.state !== 'paused') ||
      !QUEUE_ITEM_ID_RE.test(value.queueItemId) ||
      value.queueItemId !== currentQueueItemId ||
      !currentItem
    ) {
      return null;
    }
    if (currentItem.source.kind === 'youtube') {
      if (
        typeof value.youtubeVideoId !== 'string' ||
        !YOUTUBE_VIDEO_ID_RE.test(value.youtubeVideoId) ||
        !isSafeNonNegativeInteger(value.youtubeSubIndex) ||
        value.youtubeSubIndex > 100_000 ||
        (currentItem.source.videoIds !== undefined &&
          (value.youtubeSubIndex >= currentItem.source.videoIds.length ||
            currentItem.source.videoIds[value.youtubeSubIndex] !== value.youtubeVideoId))
      ) {
        return null;
      }
    } else if (value.youtubeVideoId !== null || value.youtubeSubIndex !== null) {
      return null;
    }
  }
  return {
    coordinatorEpoch,
    revision: value.revision,
    state: value.state,
    queueItemId: value.queueItemId,
    positionSeconds: value.positionSeconds,
    updatedAtMs: value.updatedAtMs,
    youtubeVideoId: currentItem.source.kind === 'youtube' ? value.youtubeVideoId : null,
    youtubeSubIndex: currentItem.source.kind === 'youtube' ? value.youtubeSubIndex : null,
  };
}

function playbackPositionAt(playback: PlaybackState, nowMs: number) {
  if (
    playback.state !== 'playing' ||
    !Number.isSafeInteger(playback.updatedAtMs) ||
    playback.updatedAtMs <= 0 ||
    nowMs <= playback.updatedAtMs
  ) {
    return playback.positionSeconds;
  }
  return Math.min(
    PLAYBACK_MAX_POSITION_SECONDS,
    playback.positionSeconds + (nowMs - playback.updatedAtMs) / 1_000,
  );
}

function playbackDurationIdentityKey(identity: PlaybackDurationIdentity) {
  return identity.mediaKind === 'file'
    ? `${identity.queueItemId}:file:${identity.assetId}:${identity.assetVersion}:${identity.byteLength}`
    : `${identity.queueItemId}:youtube:${identity.youtubeSubIndex}:${identity.youtubeVideoId}`;
}

function playbackDurationEvidenceExpiresAtMs(evidence: PlaybackDurationEvidence) {
  return evidence.identity.mediaKind === 'file'
    ? Number.MAX_SAFE_INTEGER
    : evidence.checkedAtMs +
        (evidence.durationSeconds === null
          ? PLAYBACK_DURATION_UNKNOWN_RETRY_MS
          : PLAYBACK_DURATION_YOUTUBE_TTL_MS);
}

function parsePlaybackDurationIdentity(value: unknown): PlaybackDurationIdentity | null {
  if (!isRecord(value) || !matchesPattern(value.queueItemId, QUEUE_ITEM_ID_RE)) return null;
  if (value.mediaKind === 'file') {
    return hasExactKeys(value, [
      'queueItemId',
      'mediaKind',
      'assetId',
      'assetVersion',
      'byteLength',
    ]) &&
      matchesPattern(value.assetId, /^[A-Za-z0-9_-]{16,128}$/) &&
      isSafeNonNegativeInteger(value.assetVersion) &&
      isSafeInteger(value.byteLength) &&
      value.byteLength > 0
      ? {
          queueItemId: value.queueItemId as string,
          mediaKind: 'file',
          assetId: value.assetId as string,
          assetVersion: value.assetVersion,
          byteLength: value.byteLength,
        }
      : null;
  }
  return value.mediaKind === 'youtube' &&
    hasExactKeys(value, ['queueItemId', 'mediaKind', 'youtubeVideoId', 'youtubeSubIndex']) &&
    matchesPattern(value.youtubeVideoId, YOUTUBE_VIDEO_ID_RE) &&
    isSafeNonNegativeInteger(value.youtubeSubIndex) &&
    value.youtubeSubIndex <= 100_000
    ? {
        queueItemId: value.queueItemId as string,
        mediaKind: 'youtube',
        youtubeVideoId: value.youtubeVideoId as string,
        youtubeSubIndex: value.youtubeSubIndex,
      }
    : null;
}

function playbackTraversalOrder(room: ProRoomState) {
  return room.queueMode.shuffleEnabled
    ? [...room.queueMode.shuffleOrder]
    : room.playlist.map((item: PlaylistItem) => item.queueItemId);
}

function adjacentQueueItemId(
  room: ProRoomState,
  direction: string,
  current: string | null = room.currentQueueItemId,
): string | null {
  const order = playbackTraversalOrder(room);
  if (order.length === 0) return null;
  const index = current ? order.indexOf(current) : -1;
  if (direction === 'next') {
    const nextIndex = index < 0 ? 0 : index + 1;
    if (nextIndex < order.length) return order[nextIndex] ?? null;
    return room.queueMode.repeatMode === 1 ? (order[0] ?? null) : null;
  }
  if (index > 0) return order[index - 1] ?? null;
  // With nothing selected, Previous under repeat-all goes back to the last row,
  // as it does from the first one.
  if ((index === 0 || !current) && room.queueMode.repeatMode === 1 && order.length > 1) {
    return order[order.length - 1] ?? null;
  }
  return current || order[0] || null;
}

function playlistVideoShuffle(room: ProRoomState): PlaylistVideoShuffle {
  const pending = room.pendingPlaybackTransition;
  return (room.playlistVideoShuffle ??= newPlaylistVideoShuffle(
    room.playback,
    pending
      ? {
          transitionId: pending.transitionId,
          startIndex: pending.target.youtubeSubIndex ?? 0,
        }
      : null,
  ));
}

/** Shuffle was switched: the video that plays now is the first of a new order. */
function restartPlaylistVideoShuffle(room: ProRoomState) {
  delete room.playlistVideoShuffle;
  if (room.queueMode.shuffleEnabled) playlistVideoShuffle(room);
}

/** The videos of a playlist row and its linked one, or null for a row without a known list. */
function knownPlaylistVideos(room: ProRoomState, queueItemId: string) {
  const source = room.playlist.find((item) => item.queueItemId === queueItemId)?.source;
  if (source?.kind !== 'youtube' || !source.videoIds?.length) return null;
  const { videoIds, videoId } = source;
  return { videoIds, entryIndex: Math.max(0, videoIds.indexOf(videoId)) };
}

/**
 * The video that the pass of a playback state began with. The start being
 * prepared has a pass of its own until it commits; a state that has none stays
 * in the committed pass of its row.
 */
function playlistVideoPassStart(room: ProRoomState, playback: PlaybackState): number {
  const shuffle = playlistVideoShuffle(room);
  const pending = room.pendingPlaybackTransition;
  if (playback === pending?.target && shuffle.prepared?.transitionId === pending.transitionId) {
    return shuffle.prepared.startIndex;
  }
  return playback.queueItemId === shuffle.queueItemId
    ? shuffle.startIndex
    : (playback.youtubeSubIndex ?? 0);
}

/** Record the committed target before it replaces the room's playback. */
function commitPlaylistVideoStart(
  room: ProRoomState,
  target: PlaybackState,
  startIndex: number | null,
) {
  if (!room.queueMode.shuffleEnabled) return;
  const shuffle = playlistVideoShuffle(room);
  const leavesPlaylist =
    shuffle.queueItemId !== null &&
    shuffle.queueItemId !== target.queueItemId &&
    knownPlaylistVideos(room, shuffle.queueItemId) !== null;
  const left = leavesPlaylist
    ? { queueItemId: shuffle.queueItemId!, startIndex: shuffle.startIndex }
    : shuffle.left;
  room.playlistVideoShuffle = {
    seed: shuffle.seed,
    queueItemId: target.queueItemId,
    startIndex: startIndex ?? playlistVideoPassStart(room, target),
    ...(left ? { left } : {}),
    prepared: null,
  };
}

/** The video before or after the one of a playback state, or null when its row ends there. */
function adjacentPlaylistVideoIndex(
  room: ProRoomState,
  playback: PlaybackState,
  videoCount: number,
  step: 1 | -1,
): number | null {
  const { queueItemId, youtubeSubIndex: index } = playback;
  if (queueItemId === null || index === null) return null;
  if (!room.queueMode.shuffleEnabled) {
    return index + step >= 0 && index + step < videoCount ? index + step : null;
  }
  const order = playlistVideoOrder(
    playlistVideoShuffle(room).seed,
    queueItemId,
    videoCount,
    playlistVideoPassStart(room, playback),
  );
  return order[order.indexOf(index) + step] ?? null;
}

/** The playlist rows that a first round does not start at their first video. */
function rowsLinkedPastFirstVideo(room: ProRoomState): string[] {
  return room.playlist
    .map((item) => item.queueItemId)
    .filter((queueItemId) => (knownPlaylistVideos(room, queueItemId)?.entryIndex ?? 0) > 0);
}

/**
 * Where the queue enters a row in a later repeat-all round, or null for the
 * video that its link names. A shuffled round plays every video either way.
 */
function laterRoundStart(
  room: ProRoomState,
  queueItemId: string | null,
  laterRoundRows = room.laterRoundRows,
): PlaybackMediaIdentity | null {
  if (!queueItemId || room.queueMode.shuffleEnabled || !laterRoundRows?.includes(queueItemId)) {
    return null;
  }
  const youtubeVideoId = knownPlaylistVideos(room, queueItemId)?.videoIds[0];
  return youtubeVideoId === undefined ? null : { youtubeVideoId, youtubeSubIndex: 0 };
}

/**
 * The video that Previous lands on when it goes back into a row, which is the
 * one that Next leaves the row from, and the video that its pass starts with.
 * Null for a row that has no known list of videos.
 */
function playlistRowEnd(
  room: ProRoomState,
  queueItemId: string,
): { mediaIdentity: PlaybackMediaIdentity; videoStartIndex: number } | null {
  const videos = knownPlaylistVideos(room, queueItemId);
  if (!videos) return null;
  const { videoIds, entryIndex } = videos;
  let youtubeSubIndex = videoIds.length - 1;
  let videoStartIndex = youtubeSubIndex;
  if (room.queueMode.shuffleEnabled) {
    const shuffle = playlistVideoShuffle(room);
    videoStartIndex =
      [shuffle, shuffle.left].find((pass) => pass?.queueItemId === queueItemId)?.startIndex ??
      entryIndex;
    const order = playlistVideoOrder(shuffle.seed, queueItemId, videoIds.length, videoStartIndex);
    youtubeSubIndex = order.at(-1) ?? youtubeSubIndex;
  }
  const youtubeVideoId = videoIds[youtubeSubIndex];
  return youtubeVideoId === undefined
    ? null
    : { mediaIdentity: { youtubeVideoId, youtubeSubIndex }, videoStartIndex };
}

function isOptionalPlaybackTransitionId(value: unknown): value is string | undefined {
  return (
    value === undefined || (typeof value === 'string' && PLAYBACK_TRANSITION_ID_RE.test(value))
  );
}

function parsePlaybackAuthorityCommand(value: unknown): PlaybackAuthorityCommand | null {
  if (!isRecord(value)) return null;
  if (!isSafeNonNegativeInteger(value.baseRevision)) return null;
  if (value.type === 'play' || value.type === 'pause' || value.type === 'stop') {
    return hasExactKeys(value, ['type', 'baseRevision'])
      ? { type: value.type, baseRevision: value.baseRevision }
      : null;
  }
  if (value.type === 'next' || value.type === 'previous') {
    return hasExactKeys(
      value,
      ['type', 'baseRevision'],
      ['pendingTransitionId', ...(value.type === 'next' ? ['automatic'] : [])],
    ) &&
      isOptionalPlaybackTransitionId(value.pendingTransitionId) &&
      (value.automatic === undefined ||
        (value.automatic === true && value.pendingTransitionId === undefined))
      ? {
          type: value.type,
          baseRevision: value.baseRevision,
          ...(value.pendingTransitionId === undefined
            ? {}
            : { pendingTransitionId: value.pendingTransitionId }),
          ...(value.automatic === true ? { automatic: true } : {}),
        }
      : null;
  }
  if (value.type === 'seek') {
    return hasExactKeys(
      value,
      ['type', 'baseRevision', 'positionSeconds'],
      ['pendingTransitionId'],
    ) &&
      isFiniteNumber(value.positionSeconds) &&
      value.positionSeconds >= 0 &&
      value.positionSeconds <= PLAYBACK_MAX_POSITION_SECONDS &&
      isOptionalPlaybackTransitionId(value.pendingTransitionId)
      ? {
          type: 'seek',
          baseRevision: value.baseRevision,
          positionSeconds: value.positionSeconds,
          ...(value.pendingTransitionId === undefined
            ? {}
            : { pendingTransitionId: value.pendingTransitionId }),
        }
      : null;
  }
  if (value.type === 'select') {
    if (
      !hasExactKeys(
        value,
        ['type', 'baseRevision', 'queueItemId'],
        ['state', 'positionSeconds', 'youtubeVideoId', 'youtubeSubIndex'],
      ) ||
      typeof value.queueItemId !== 'string' ||
      !QUEUE_ITEM_ID_RE.test(value.queueItemId) ||
      (value.state !== undefined && value.state !== 'playing' && value.state !== 'paused') ||
      (value.positionSeconds !== undefined &&
        (!isFiniteNumber(value.positionSeconds) ||
          value.positionSeconds < 0 ||
          value.positionSeconds > PLAYBACK_MAX_POSITION_SECONDS)) ||
      (value.youtubeVideoId !== undefined &&
        (typeof value.youtubeVideoId !== 'string' ||
          !YOUTUBE_VIDEO_ID_RE.test(value.youtubeVideoId))) ||
      (value.youtubeSubIndex !== undefined &&
        (!isSafeNonNegativeInteger(value.youtubeSubIndex) || value.youtubeSubIndex > 100_000))
    ) {
      return null;
    }
    if ((value.youtubeVideoId === undefined) !== (value.youtubeSubIndex === undefined)) return null;
    const selectCommand: Extract<PlaybackAuthorityCommand, { type: 'select' }> = {
      type: 'select',
      baseRevision: value.baseRevision,
      queueItemId: value.queueItemId,
      state: value.state || 'playing',
      positionSeconds: value.positionSeconds || 0,
    };
    if (value.youtubeVideoId === undefined) return selectCommand;
    if (!isSafeNonNegativeInteger(value.youtubeSubIndex)) return null;
    return {
      ...selectCommand,
      youtubeVideoId: value.youtubeVideoId,
      youtubeSubIndex: value.youtubeSubIndex,
    };
  }
  if (value.type === 'ended' || value.type === 'unavailable') {
    if (
      !hasExactKeys(
        value,
        [
          'type',
          'baseRevision',
          'queueItemId',
          'mediaKind',
          'observedPositionSeconds',
          'durationSeconds',
        ],
        ['youtubeVideoId', 'youtubeSubIndex'],
      ) ||
      typeof value.queueItemId !== 'string' ||
      !QUEUE_ITEM_ID_RE.test(value.queueItemId) ||
      (value.mediaKind !== 'file' && value.mediaKind !== 'youtube') ||
      !isFiniteNumber(value.observedPositionSeconds) ||
      value.observedPositionSeconds < 0 ||
      value.observedPositionSeconds > PLAYBACK_MAX_POSITION_SECONDS ||
      (value.durationSeconds !== null &&
        (!isFiniteNumber(value.durationSeconds) ||
          value.durationSeconds <= 0 ||
          value.durationSeconds > PLAYBACK_MAX_POSITION_SECONDS)) ||
      (value.youtubeVideoId !== undefined &&
        (typeof value.youtubeVideoId !== 'string' ||
          !YOUTUBE_VIDEO_ID_RE.test(value.youtubeVideoId))) ||
      (value.youtubeSubIndex !== undefined &&
        (!isSafeNonNegativeInteger(value.youtubeSubIndex) || value.youtubeSubIndex > 100_000)) ||
      (value.youtubeVideoId === undefined) !== (value.youtubeSubIndex === undefined)
    ) {
      return null;
    }
    const observationCommand: Extract<PlaybackAuthorityCommand, { type: 'ended' | 'unavailable' }> =
      {
        type: value.type,
        baseRevision: value.baseRevision,
        queueItemId: value.queueItemId,
        mediaKind: value.mediaKind,
        observedPositionSeconds: value.observedPositionSeconds,
        durationSeconds: value.durationSeconds,
      };
    if (value.youtubeVideoId === undefined) return observationCommand;
    if (!isSafeNonNegativeInteger(value.youtubeSubIndex)) return null;
    return {
      ...observationCommand,
      youtubeVideoId: value.youtubeVideoId,
      youtubeSubIndex: value.youtubeSubIndex,
    };
  }
  return null;
}

function isPlaybackTimingMode(value: unknown): value is ProRoomPlaybackTimingMode {
  return value === 'zero-start' || value === 'scheduled-control';
}

/**
 * The start kind of a stored transition: the kind it names (this Worker
 * stores it on every transition), else scheduled-control. Only a PRO Worker
 * before PRO snapshot schemaVersion 2 stored a transition without a kind, and
 * marked a zero-start one by a deadline one millisecond short of the barrier.
 * This Worker no longer reads that deadline: such a transition still loads and
 * commits, as a scheduled control.
 */
function playbackTransitionTimingMode(pending: PlaybackTransition): ProRoomPlaybackTimingMode {
  return pending.timingMode ?? 'scheduled-control';
}

function normalizeStoredPlaybackTransition(
  value: unknown,
  room: ProRoomState,
): PlaybackTransition | null {
  if (value === null || value === undefined) return null;
  if (
    !hasExactKeys(
      value,
      [
        'transitionId',
        'coordinatorEpoch',
        'basePlaybackRevision',
        'createdAtMs',
        'deadlineAtMs',
        'target',
        'cohort',
        'ready',
        'developerCommandId',
      ],
      ['resumeFromSleep', 'timingMode'],
    ) ||
    typeof value.transitionId !== 'string' ||
    !PLAYBACK_TRANSITION_ID_RE.test(value.transitionId) ||
    value.coordinatorEpoch !== room.presence.coordinatorEpoch ||
    value.basePlaybackRevision !== room.playback.revision ||
    !isSafeNonNegativeInteger(value.createdAtMs) ||
    !isSafeNonNegativeInteger(value.deadlineAtMs) ||
    value.deadlineAtMs < value.createdAtMs ||
    value.deadlineAtMs - value.createdAtMs > PRO_ROOM_PLAYBACK_TRANSITION_DEADLINE_MS ||
    (value.resumeFromSleep !== undefined && value.resumeFromSleep !== true) ||
    (value.timingMode !== undefined && !isPlaybackTimingMode(value.timingMode)) ||
    (value.developerCommandId !== null &&
      (typeof value.developerCommandId !== 'string' ||
        !DEVELOPER_COMMAND_ID_RE.test(value.developerCommandId)))
  ) {
    return null;
  }
  const cohort = value.cohort;
  const storedReady = value.ready;
  if (
    !isStringArray(cohort) ||
    cohort.length > PRESENCE_MAX_ITEMS ||
    new Set(cohort).size !== cohort.length ||
    cohort.some((incarnationId) => !OPAQUE_ID_RE.test(incarnationId)) ||
    !isRecord(storedReady) ||
    Object.keys(storedReady).some(
      (incarnationId) =>
        !cohort.includes(incarnationId) ||
        (storedReady[incarnationId] !== 'ready' && storedReady[incarnationId] !== 'failed'),
    )
  ) {
    return null;
  }
  const target = parsePlaybackCandidate(
    value.target,
    new Map(room.playlist.map((item: PlaylistItem) => [item.queueItemId, item])),
    isRecord(value.target) && typeof value.target.queueItemId === 'string'
      ? value.target.queueItemId
      : null,
    room.presence.coordinatorEpoch,
  );
  if (!target || target.revision !== room.playback.revision + 1) return null;
  const ready: Record<string, 'ready' | 'failed'> = {};
  for (const incarnationId of Object.keys(storedReady)) {
    const status = storedReady[incarnationId];
    if (status === 'ready' || status === 'failed') ready[incarnationId] = status;
  }
  return {
    transitionId: value.transitionId,
    coordinatorEpoch: room.presence.coordinatorEpoch,
    basePlaybackRevision: room.playback.revision,
    createdAtMs: value.createdAtMs,
    deadlineAtMs: value.deadlineAtMs,
    target,
    cohort: [...cohort],
    ready,
    developerCommandId: value.developerCommandId,
    ...(value.resumeFromSleep === true ? { resumeFromSleep: true } : {}),
    ...(isPlaybackTimingMode(value.timingMode) ? { timingMode: value.timingMode } : {}),
  };
}

function playbackTransitionCohortIsTerminal(pending: PlaybackTransition) {
  return pending.cohort.every(
    (incarnationId: string) =>
      pending.ready[incarnationId] === 'ready' || pending.ready[incarnationId] === 'failed',
  );
}

function normalizeStoredPlaybackBroadcastRecord(
  value: unknown,
  room: ProRoomState,
): PlaybackBroadcastRecord | null {
  if (
    !hasExactKeys(value, [
      'kind',
      'coordinatorEpoch',
      'transitionId',
      'basePlaybackRevision',
      'playbackRevision',
      'targets',
      'event',
      'createdAtMs',
      'attempts',
      'retryAtMs',
    ]) ||
    (value.kind !== 'prepare' && value.kind !== 'cancel' && value.kind !== 'commit') ||
    value.coordinatorEpoch !== room.presence.coordinatorEpoch ||
    (value.transitionId !== null &&
      (typeof value.transitionId !== 'string' ||
        !PLAYBACK_TRANSITION_ID_RE.test(value.transitionId))) ||
    !isSafeNonNegativeInteger(value.basePlaybackRevision) ||
    !isSafeNonNegativeInteger(value.playbackRevision) ||
    value.playbackRevision !== value.basePlaybackRevision + 1 ||
    !isStringArray(value.targets) ||
    value.targets.length === 0 ||
    value.targets.length > PRESENCE_MAX_ITEMS ||
    new Set(value.targets).size !== value.targets.length ||
    value.targets.some((target) => !OPAQUE_ID_RE.test(target)) ||
    !isSafeNonNegativeInteger(value.createdAtMs) ||
    !isSafeNonNegativeInteger(value.attempts) ||
    value.attempts > SIGNALING_BROADCAST_RETRY_MAX_ATTEMPTS ||
    !isSafeInteger(value.retryAtMs) ||
    value.retryAtMs <= 0 ||
    !isRecord(value.event)
  ) {
    return null;
  }

  const event = value.event;
  // This Worker names the start kind (`timingMode`) on every PREPARE and
  // transition COMMIT, and its new records pass this same check
  // (playbackBroadcastRecord). The key stays optional: a record that a PRO
  // Worker before PRO snapshot schemaVersion 2 left behind has none. A direct
  // COMMIT never names a kind; reading one there too keeps a stray key from
  // dropping the whole outbox.
  if (value.kind === 'prepare') {
    if (
      !hasExactKeys(
        event,
        ['type', 'transitionId', 'serverTimeMs', 'deadlineAtMs', 'basePlaybackRevision', 'target'],
        ['timingMode'],
      ) ||
      event.type !== 'pro-playback-prepare' ||
      event.transitionId !== value.transitionId ||
      event.basePlaybackRevision !== value.basePlaybackRevision ||
      (event.timingMode !== undefined && !isPlaybackTimingMode(event.timingMode)) ||
      !isSafeNonNegativeInteger(event.serverTimeMs) ||
      !isSafeNonNegativeInteger(event.deadlineAtMs) ||
      event.deadlineAtMs < event.serverTimeMs ||
      event.deadlineAtMs - event.serverTimeMs > PRO_ROOM_PLAYBACK_TRANSITION_DEADLINE_MS
    ) {
      return null;
    }
    const target = parsePlaybackCandidate(
      event.target,
      new Map(room.playlist.map((item: PlaylistItem) => [item.queueItemId, item])),
      isRecord(event.target) && typeof event.target.queueItemId === 'string'
        ? event.target.queueItemId
        : null,
      value.coordinatorEpoch,
    );
    if (!target || target.revision !== value.playbackRevision) return null;
  } else if (value.kind === 'cancel') {
    if (
      !hasExactKeys(event, ['type', 'transitionId', 'serverTimeMs', 'reason']) ||
      event.type !== 'pro-playback-cancel' ||
      event.transitionId !== value.transitionId ||
      !isSafeNonNegativeInteger(event.serverTimeMs) ||
      typeof event.reason !== 'string' ||
      event.reason.length === 0 ||
      event.reason.length > 64
    ) {
      return null;
    }
  } else {
    if (
      !hasExactKeys(
        event,
        ['type', 'transitionId', 'serverTimeMs', 'executeAtMs', 'playback'],
        ['timingMode'],
      ) ||
      event.type !== 'pro-playback-commit' ||
      event.transitionId !== value.transitionId ||
      (event.timingMode !== undefined && !isPlaybackTimingMode(event.timingMode)) ||
      !isSafeNonNegativeInteger(event.serverTimeMs) ||
      !isSafeNonNegativeInteger(event.executeAtMs)
    ) {
      return null;
    }
    const playback = parsePlaybackCandidate(
      event.playback,
      new Map(room.playlist.map((item: PlaylistItem) => [item.queueItemId, item])),
      isRecord(event.playback) && typeof event.playback.queueItemId === 'string'
        ? event.playback.queueItemId
        : null,
      value.coordinatorEpoch,
    );
    if (
      !playback ||
      playback.revision !== value.playbackRevision ||
      playback.updatedAtMs !== event.executeAtMs
    ) {
      return null;
    }
  }
  return {
    kind: value.kind,
    coordinatorEpoch: room.presence.coordinatorEpoch,
    transitionId: value.transitionId,
    basePlaybackRevision: value.basePlaybackRevision,
    playbackRevision: value.playbackRevision,
    targets: [...value.targets],
    event: structuredClone(event),
    createdAtMs: value.createdAtMs,
    attempts: value.attempts,
    retryAtMs: value.retryAtMs,
  };
}

function normalizeStoredPlaybackBroadcasts(
  value: unknown,
  room: ProRoomState,
): PlaybackBroadcastRecord[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value) || value.length > PLAYBACK_BROADCAST_OUTBOX_MAX_ITEMS) return [];
  const records = value.map((record) => normalizeStoredPlaybackBroadcastRecord(record, room));
  if (records.some((record) => record === null)) return [];
  const validRecords = records.filter(
    (record): record is PlaybackBroadcastRecord => record !== null,
  );
  if (validRecords.length === 2) {
    const [first, second] = validRecords;
    if (!first || !second) return [];
    const commitThenSuccessor =
      first.kind === 'commit' &&
      second.kind !== 'commit' &&
      first.playbackRevision === second.basePlaybackRevision;
    const cancelThenTransition =
      first.kind === 'cancel' &&
      second.kind !== 'cancel' &&
      first.basePlaybackRevision === second.basePlaybackRevision &&
      first.playbackRevision === second.playbackRevision;
    if (!commitThenSuccessor && !cancelThenTransition) return [];
  }
  return validRecords;
}

function hex(bytes: Uint8Array) {
  return [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

async function sha256Hex(value: unknown): Promise<string> {
  return hex(await sha256Bytes(value));
}

async function botDerivedIdempotencyKey(requestId: string, operation: string) {
  const candidate = `${requestId}.${operation}`;
  if (IDEMPOTENCY_KEY_RE.test(candidate)) return candidate;
  return `bot-${operation}-${await sha256Hex(requestId)}`;
}

function awsEncode(value: string) {
  return encodeURIComponent(value).replace(
    /[!'()*]/g,
    (character) => `%${character.charCodeAt(0).toString(16).toUpperCase()}`,
  );
}

function encodeObjectPath(path: string) {
  return path.split('/').map(awsEncode).join('/');
}

function canonicalQuery(parameters: Array<[string, string]>) {
  return [...parameters]
    .sort(([leftKey, leftValue], [rightKey, rightValue]) =>
      leftKey === rightKey ? leftValue.localeCompare(rightValue) : leftKey.localeCompare(rightKey),
    )
    .map(([key, value]) => `${awsEncode(key)}=${awsEncode(value)}`)
    .join('&');
}

function amzDateParts(now: Date) {
  const value = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  return { amzDate: value, dateStamp: value.slice(0, 8) };
}

function r2S3Config(env: ProRoomEnvPort) {
  const accountId = String(env.R2_ACCOUNT_ID || '').trim();
  const accessKeyId = String(env.R2_ACCESS_KEY_ID || '').trim();
  const secretAccessKey = String(env.R2_SECRET_ACCESS_KEY || '').trim();
  const bucketName = String(env.R2_BUCKET_NAME || 'musixquare-pro-media').trim();
  return accountId && accessKeyId && secretAccessKey && bucketName
    ? { accountId, accessKeyId, secretAccessKey, bucketName }
    : null;
}

interface R2PresignOptions {
  env: ProRoomEnvPort;
  method: string;
  objectKey: string;
  headers?: HeaderRecord;
  expiresInSeconds: number;
  now: Date;
}

async function createR2PresignedUrl({
  env,
  method,
  objectKey,
  headers = {},
  expiresInSeconds,
  now,
}: R2PresignOptions) {
  const config = r2S3Config(env);
  if (!config) return null;
  const host = `${config.accountId}.r2.cloudflarestorage.com`;
  const { amzDate, dateStamp } = amzDateParts(now);
  const scope = `${dateStamp}/auto/s3/aws4_request`;
  const canonicalUri = `/${awsEncode(config.bucketName)}/${encodeObjectPath(objectKey)}`;
  const normalizedHeaders: HeaderRecord = { ...headers, host };
  const signedHeaderNames = Object.keys(normalizedHeaders)
    .map((name) => name.toLowerCase())
    .sort();
  const signedHeaders = signedHeaderNames.join(';');
  const canonicalHeaders = signedHeaderNames
    .map((name) => `${name}:${String(normalizedHeaders[name]).trim().replace(/\s+/g, ' ')}\n`)
    .join('');
  const queryParameters: Array<[string, string]> = [
    ['X-Amz-Algorithm', 'AWS4-HMAC-SHA256'],
    ['X-Amz-Content-Sha256', 'UNSIGNED-PAYLOAD'],
    ['X-Amz-Credential', `${config.accessKeyId}/${scope}`],
    ['X-Amz-Date', amzDate],
    ['X-Amz-Expires', String(expiresInSeconds)],
    ['X-Amz-SignedHeaders', signedHeaders],
  ];
  const query = canonicalQuery(queryParameters);
  const canonicalRequest = [
    method,
    canonicalUri,
    query,
    canonicalHeaders,
    signedHeaders,
    'UNSIGNED-PAYLOAD',
  ].join('\n');
  const stringToSign = ['AWS4-HMAC-SHA256', amzDate, scope, await sha256Hex(canonicalRequest)].join(
    '\n',
  );
  const dateKey = await hmacBytes(encoder.encode(`AWS4${config.secretAccessKey}`), dateStamp);
  const regionKey = await hmacBytes(dateKey, 'auto');
  const serviceKey = await hmacBytes(regionKey, 's3');
  const signingKey = await hmacBytes(serviceKey, 'aws4_request');
  const signature = hex(await hmacBytes(signingKey, stringToSign));
  return `https://${host}${canonicalUri}?${query}&X-Amz-Signature=${signature}`;
}

function isCopySourceEtag(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{1,256}$/.test(value);
}

// CopyObject may report an error inside a 200 response, so only a
// CopyObjectResult root with exactly one ETag counts as a result. The rest is
// tolerated because R2's S3 output has no production history here: any XML
// declaration, namespace or attributes, unknown child elements (checksums, for
// example), &quot; or &#34; quotes, or none. The final HEAD must still show
// this ETag together with the reserved and pinned metadata.
function copyObjectResultEtag(bytes: Uint8Array): string | null {
  let xml;
  try {
    xml = new TextDecoder('utf-8', { fatal: true, ignoreBOM: false }).decode(bytes);
  } catch {
    return null;
  }
  const root =
    /^\s*(?:<\?xml\s[^>]*\?>\s*)?<CopyObjectResult(\s[^>]*)?>([\s\S]*)<\/CopyObjectResult>\s*$/.exec(
      xml,
    );
  if (!root || root[1]?.trimEnd().endsWith('/')) return null;
  const etags = [...root[2]!.matchAll(/<ETag>([^<]*)<\/ETag>/g)];
  if (etags.length !== 1) return null;
  const value = etags[0]![1]!.replace(/&quot;|&#34;|&#x22;/gi, '"').trim();
  const etag = /^"([^"]*)"$/.exec(value)?.[1] ?? value;
  return isCopySourceEtag(etag) ? etag : null;
}

type MediaCopyReason = ProRoomDiagnosticEventReason<'media_copy'>;
type MediaCopyFallbackReason = ProRoomDiagnosticEventReason<'media_copy_fallback'>;
type MediaCopyResult =
  | { readonly ok: true; readonly etag: string }
  | { readonly ok: false; readonly reason: MediaCopyReason; readonly status: number | null };

function mediaCopyStatusReason(status: number): MediaCopyReason {
  if (status === 412) return 'precondition';
  if (status >= 400 && status <= 499) return 'status_4xx';
  if (status >= 500 && status <= 599) return 'status_5xx';
  return 'status_other';
}

/** The file size as a power-of-two MiB bucket for diagnostics, never the byte count. */
function mediaSizeBucketMiB(byteLength: number) {
  let bucket = 1;
  while (bucket * 1024 * 1024 < byteLength) bucket *= 2;
  return bucket;
}

// Never throws. Every way the presigned copy can fail is classified for the
// binding fallback and its bounded diagnostic; none of them decides on its own
// that the pinned source changed.
async function copyReservedMediaObject(
  env: ProRoomEnvPort,
  asset: RoomAsset,
  metadata: Record<string, string>,
): Promise<MediaCopyResult> {
  const config = r2S3Config(env);
  // The caller has already checked the staging key and the durable pin.
  if (!config || !asset.stagingObjectKey || !isCopySourceEtag(asset.completionSourceEtag)) {
    return { ok: false, reason: 'unconfigured', status: null };
  }
  const headers: HeaderRecord = {
    'content-type': asset.mime,
    'x-amz-copy-source': `/${awsEncode(config.bucketName)}/${encodeObjectPath(asset.stagingObjectKey)}`,
    'x-amz-copy-source-if-match': `"${asset.completionSourceEtag}"`,
    'x-amz-metadata-directive': 'REPLACE',
    ...Object.fromEntries(
      Object.entries(metadata).map(([key, value]) => [`x-amz-meta-${key}`, value]),
    ),
  };
  const url = await createR2PresignedUrl({
    env,
    method: 'PUT',
    objectKey: asset.objectKey,
    headers,
    expiresInSeconds: Math.ceil(PRO_ROOM_MEDIA_COPY_TIMEOUT_MS / 1000),
    now: new Date(),
  });
  if (!url) return { ok: false, reason: 'unconfigured', status: null };
  let response;
  let bytes;
  try {
    ({ response, bytes } = await fetchWithDeadline(
      (request) => fetch(request),
      new Request(url, { method: 'PUT', headers }),
      PRO_ROOM_MEDIA_COPY_TIMEOUT_MS,
    ));
  } catch (error) {
    const failure = error instanceof BoundedFetchError ? error : null;
    return {
      ok: false,
      reason:
        failure?.stage === 'timeout' ? 'timeout' : failure?.stage === 'body' ? 'body' : 'network',
      status: failure?.status ?? null,
    };
  }
  if (response.status !== 200) {
    return { ok: false, reason: mediaCopyStatusReason(response.status), status: response.status };
  }
  const etag = copyObjectResultEtag(bytes);
  return etag ? { ok: true, etag } : { ok: false, reason: 'parse', status: 200 };
}

/**
 * The binding promotion that browser completion used through 9.0.16: stream the
 * staging object into the final key through the Worker. It runs only after the
 * presigned copy left no verified final object, writes the same key with the
 * same pinned metadata, and, as before, has no deadline of its own.
 */
async function promoteStagedMediaThroughBinding(
  bucket: R2BucketPort,
  source: { readonly stagingObjectKey: string; readonly sourceEtag: string },
  asset: RoomAsset,
  metadata: Record<string, string>,
  verify: (object: R2ObjectPort | null) => boolean,
): Promise<
  | { readonly reason: 'ok'; readonly finalObject: R2ObjectPort | null }
  | { readonly reason: Exclude<MediaCopyFallbackReason, 'ok'> }
> {
  let staged;
  try {
    staged = await bucket.get(source.stagingObjectKey);
  } catch {
    return { reason: 'storage' };
  }
  if (!staged?.body) return { reason: 'source_missing' };
  // One read returns one object version, so this ETag names the bytes streamed
  // below. Bytes that replaced the pinned upload are never promoted.
  if (staged.etag !== source.sourceEtag) {
    cancelReadableBody(staged.body, 'MEDIA_COPY_SOURCE_CHANGED');
    return { reason: 'source_mismatch' };
  }
  let finalObject;
  try {
    await bucket.put(asset.objectKey, staged.body, {
      httpMetadata: { contentType: asset.mime },
      customMetadata: metadata,
    });
    finalObject = await bucket.head(asset.objectKey);
  } catch {
    // R2 PUT is atomic, so a retry can verify an object this write created.
    return { reason: 'storage' };
  }
  if (!verify(finalObject)) {
    await bucket.delete(asset.objectKey).catch(() => {});
    return { reason: 'verify' };
  }
  return { reason: 'ok', finalObject };
}

// The `state_capacity` reason of a refused commit. A full receipt ledger names
// its ledger, `playlist_budget` is a playlist's own length or bytes, which only
// removing tracks frees, and `core` is every other bound of the room.
type RoomStateCapacityReason =
  | 'core'
  | 'session_receipt'
  | 'presence_close_receipt'
  | 'browser_receipt'
  | 'developer_receipt'
  | 'playlist_budget';

class RoomStateCapacityError extends Error {
  constructor(readonly diagnosticReason: RoomStateCapacityReason = 'core') {
    super('PRO room state exceeds its bounded storage budget');
    this.name = 'RoomStateCapacityError';
  }
}

class RoomStateStorageCommitError extends Error {
  constructor(cause: unknown) {
    const detail = cause instanceof Error && cause.message ? `: ${cause.message}` : '';
    super(`PRO room state storage transaction failed${detail}`, { cause });
    this.name = 'RoomStateStorageCommitError';
  }
}

function playlistItemSignature(item: PlaylistItem) {
  return JSON.stringify(item);
}

function parseStoredPlaylistItem(value: unknown) {
  if (!isRecord(value)) return null;
  const { developerOwnerKeyId, ...publicValue } = value;
  // Names longer than the limit only by outer spaces were accepted before. The
  // room must still load, with a name the App can read.
  if (typeof publicValue.name === 'string' && publicValue.name.length > MAX_TEXT_LENGTH) {
    publicValue.name = publicValue.name.trim();
  }
  const parsed = parsePlaylistItem(publicValue);
  if (!parsed) return null;
  if (developerOwnerKeyId === undefined) return parsed;
  return typeof developerOwnerKeyId === 'string' &&
    DEVELOPER_API_KEY_ID_RE.test(developerOwnerKeyId)
    ? { ...parsed, developerOwnerKeyId }
    : null;
}

function splitPersistentRoomState(room: ProRoomState) {
  const { playlist: _playlist, playlistSlots: _playlistSlots, ...core } = room;
  return {
    schemaVersion: roomStorage.coreSchema,
    core,
    playlistOrder: room.playlist.map((item: PlaylistItem) => item.queueItemId),
  };
}

function serializedCoreStateByteLength(room: ProRoomState) {
  return encoder.encode(JSON.stringify(splitPersistentRoomState(room))).byteLength;
}

function serializedPlaylistStateByteLength(room: ProRoomState) {
  return encoder.encode(JSON.stringify(room.playlist)).byteLength;
}

function validStoredRoomCore(value: unknown): value is StoredRoomEnvelope {
  if (
    !isRecord(value) ||
    value.schemaVersion !== roomStorage.coreSchema ||
    !isRecord(value.core) ||
    !Array.isArray(value.playlistOrder) ||
    value.playlistOrder.length > PLAYLIST_MAX_ITEMS
  ) {
    return false;
  }
  const ids = new Set<string>();
  for (const queueItemId of value.playlistOrder) {
    if (
      typeof queueItemId !== 'string' ||
      !QUEUE_ITEM_ID_RE.test(queueItemId) ||
      ids.has(queueItemId)
    ) {
      return false;
    }
    ids.add(queueItemId);
  }
  return true;
}

async function putStorageEntries(
  storage: DurableObjectStoragePort,
  entries: Array<[string, unknown]>,
) {
  for (let offset = 0; offset < entries.length; offset += 128) {
    const batch = Object.fromEntries(entries.slice(offset, offset + 128));
    if (Object.keys(batch).length > 0) await storage.put(batch);
  }
}

async function getStorageEntries(
  storage: DurableObjectStoragePort,
  keys: string[],
): Promise<Map<string, unknown>> {
  const values = new Map<string, unknown>();
  for (let offset = 0; offset < keys.length; offset += 128) {
    const batch = keys.slice(offset, offset + 128);
    if (batch.length === 0) continue;
    if (batch.length === 1) {
      const key = batch[0];
      if (key !== undefined) values.set(key, await storage.get(key));
      continue;
    }
    const loaded = await storage.get(batch);
    if (!(loaded instanceof Map)) throw new Error(roomStorage.invalid.batch);
    for (const key of batch) values.set(key, loaded.get(key));
  }
  return values;
}

async function deleteStorageKeys(storage: DurableObjectStoragePort, keys: string[]) {
  for (let offset = 0; offset < keys.length; offset += 128) {
    const batch = keys.slice(offset, offset + 128);
    if (batch.length > 0) await storage.delete(batch);
  }
}

const IPV4_ADDRESS_RE =
  /^(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(?:\.(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/;
const IPV6_HEXTET_RE = /^[0-9a-f]{1,4}$/;

function ipv4AsHextets(value: string): string[] | null {
  if (!IPV4_ADDRESS_RE.test(value)) return null;
  const [a = 0, b = 0, c = 0, d = 0] = value.split('.').map(Number);
  return [((a << 8) | b).toString(16), ((c << 8) | d).toString(16)];
}

/**
 * Admission throttling groups the address block one client controls: one IPv4
 * address, or one IPv6 /64 (the smallest prefix routinely delegated to a
 * subscriber, inside which a client can rotate addresses freely). An
 * IPv4-mapped IPv6 address is its IPv4 address. A value that cannot be parsed
 * keeps its own exact bucket.
 */
function proRoomAdmissionAddressPrefix(rawIp: string): string {
  const raw = `raw:${rawIp}`;
  const value = rawIp.trim().toLowerCase();
  if (IPV4_ADDRESS_RE.test(value)) return `ipv4:${value}`;
  const address = value.replace(/^\[(.*)\]$/, '$1').replace(/%.*$/, '');
  if (!address.includes(':')) return raw;
  const halves = address.split('::');
  if (halves.length > 2) return raw;
  const groups = (part: string | undefined) => (part ? part.split(':') : []);
  const head = groups(halves[0]);
  const tail = halves.length === 2 ? groups(halves[1]) : [];
  const last = halves.length === 2 ? tail : head;
  const embedded = last[last.length - 1];
  if (embedded?.includes('.')) {
    const hextets = ipv4AsHextets(embedded);
    if (!hextets) return raw;
    last.splice(last.length - 1, 1, ...hextets);
  }
  const elided = 8 - head.length - tail.length;
  if (halves.length === 2 ? elided < 1 : elided !== 0) return raw;
  const hextets = [...head, ...Array<string>(Math.max(0, elided)).fill('0'), ...tail];
  if (hextets.length !== 8 || !hextets.every((hextet) => IPV6_HEXTET_RE.test(hextet))) {
    return raw;
  }
  const numbers = hextets.map((hextet) => Number.parseInt(hextet, 16));
  if (numbers.slice(0, 5).every((number) => number === 0) && numbers[5] === 0xffff) {
    const high = numbers[6] ?? 0;
    const low = numbers[7] ?? 0;
    return `ipv4:${high >> 8}.${high & 0xff}.${low >> 8}.${low & 0xff}`;
  }
  return `ipv6:${numbers
    .slice(0, 4)
    .map((number) => number.toString(16))
    .join(':')}::/64`;
}

// Two stages that pass and refuse the same states as one check, on load as on
// every commit; they only name the reason. The room's own bounds come first,
// so a state past both kinds keeps the neutral `core` answer.
function assertBoundedRoomState(room: ProRoomState) {
  if (
    Object.keys(room.presence.participants).length > PRESENCE_MAX_ITEMS ||
    Object.keys(room.sessions).length > SESSION_MAX_ITEMS ||
    Object.keys(room.accountMembers || {}).length > ACCOUNT_MEMBER_MAX_ITEMS ||
    Object.keys(room.anonymousAdministrators || {}).length > ANONYMOUS_ADMIN_MAX_ITEMS ||
    Object.keys(room.accountDeletionTombstones || {}).length >
      ACCOUNT_DELETION_TOMBSTONE_MAX_ITEMS ||
    Object.keys(room.assets).length > ASSET_MAX_ITEMS ||
    (room.pendingAssetDurationProbes !== undefined &&
      (!Array.isArray(room.pendingAssetDurationProbes) ||
        room.pendingAssetDurationProbes.length > ASSET_MAX_ITEMS ||
        room.pendingAssetDurationProbes.some(
          (id) => typeof id !== 'string' || !OPAQUE_ID_RE.test(id),
        ))) ||
    Object.keys(room.assets).length + Object.keys(room.stagingTombstones || {}).length >
      ASSET_MAX_ITEMS ||
    Object.keys(room.idempotency).length > IDEMPOTENCY_MAX_ITEMS ||
    Object.keys(room.developerMutationIdempotency || {}).length >
      DEVELOPER_MUTATION_IDEMPOTENCY_MAX_ITEMS ||
    Object.keys(room.sessionCreateIdempotency || {}).length >
      SESSION_CREATE_IDEMPOTENCY_MAX_ITEMS ||
    Object.keys(room.presenceCloseIdempotency || {}).length >
      PRESENCE_CLOSE_IDEMPOTENCY_MAX_ITEMS ||
    Object.keys(room.sessionRevocationNotices || {}).length > SESSION_REVOCATION_NOTICE_MAX_ITEMS ||
    Object.keys(room.rateLimits).length > RATE_LIMIT_MAX_ITEMS ||
    Object.keys(room.botRateLimits || {}).length > BOT_RATE_LIMIT_MAX_ITEMS ||
    Object.keys(room.consumedRecoveryNonces || {}).length > RECOVERY_NONCE_MAX_ITEMS ||
    Object.keys(room.consumedOwnershipTransferClaims || {}).length >
      OWNER_TRANSFER_NONCE_MAX_ITEMS ||
    Object.keys(room.stagingTombstones || {}).length > STAGING_TOMBSTONE_MAX_ITEMS ||
    Object.keys(room.developerCommands || {}).length > DEVELOPER_COMMAND_MAX_ITEMS ||
    Object.keys(room.developerCommandIdempotency || {}).length >
      DEVELOPER_COMMAND_IDEMPOTENCY_MAX_ITEMS ||
    serializedCoreStateByteLength(room) > STATE_MAX_BYTES ||
    !wellFormedPlaylistSlots(room)
  ) {
    throw new RoomStateCapacityError('core');
  }
  if (
    serializedPlaylistStateByteLength(room) > PLAYLIST_STATE_MAX_BYTES ||
    !room.playlist.every(playlistItemWithinBudget) ||
    !boundedPlaylistSlots(room)
  ) {
    throw new RoomStateCapacityError('playlist_budget');
  }
}

// Queue item IDs are unique across every playlist. The stored record is
// rejected on load otherwise, so no commit may persist a collision.
function wellFormedPlaylistSlots(room: ProRoomState) {
  const slots = room.playlistSlots;
  if (!slots) return true;
  const ids = [...room.playlist, ...inactivePlaylistItems(slots)].map((item) => item.queueItemId);
  return (
    new Set(ids).size === ids.length &&
    isPlaylistSlot(slots.activeSlot) &&
    slots.inactive.length === PRO_ROOM_PLAYLIST_SLOT_COUNT &&
    slots.inactive[slots.activeSlot]?.length === 0
  );
}

// Each inactive playlist has the active playlist's bounds. Keeping its order
// out of the core record keeps the 1.2 MiB core budget unchanged.
function boundedPlaylistSlots(room: ProRoomState) {
  const slots = room.playlistSlots;
  if (!slots) return true;
  return slots.inactive.every(
    (items) =>
      items.length <= PLAYLIST_MAX_ITEMS &&
      encoder.encode(JSON.stringify(items)).byteLength <= PLAYLIST_STATE_MAX_BYTES &&
      items.every(playlistItemWithinBudget),
  );
}

function playlistItemWithinBudget(item: PlaylistItem) {
  return encoder.encode(playlistItemSignature(item)).byteLength <= PLAYLIST_ITEM_MAX_BYTES;
}

export default {
  async fetch(
    request: Request,
    env: ProRoomEnvPort,
    context?: ProRoomExecutionContext,
  ): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === '/health' && request.method === 'GET') {
      const workerVersionId = env?.CF_VERSION_METADATA?.id;
      return jsonResponse({
        ok: true,
        service: 'musixquare-pro-room',
        ...(typeof workerVersionId === 'string' && workerVersionId ? { workerVersionId } : {}),
      });
    }
    // Fail-static: the last known state decides without waiting on the
    // control read, and the App's own gate stays in front of this one.
    const maintenance = await readFailStaticServiceMaintenance(env, { context });
    const maintenanceDiagnostic = maintenanceGateDiagnostic(maintenance, 503);
    if (maintenanceDiagnostic) {
      const code = proRoomCodeFromPath(url.pathname);
      reportProRoomFrontDiagnostic(
        {
          scope: 'front',
          roomCode: isProRoomCode(code) ? code : null,
          versionId: env.CF_VERSION_METADATA?.id,
        },
        maintenanceDiagnostic.event,
        maintenanceDiagnostic.detail,
      );
    }
    if (maintenance.state.enabled) {
      return serviceMaintenanceResponse(request, maintenance.state, { format: 'json' });
    }
    const origin = allowedOrigin(request, env);
    if (request.method === 'OPTIONS') {
      return origin
        ? new Response(null, {
            status: 204,
            headers: { ...SECURITY_HEADERS, ...corsHeaders(origin) },
          })
        : errorResponse('FORBIDDEN_ORIGIN', 403);
    }
    if (!origin) return errorResponse('FORBIDDEN_ORIGIN', 403);
    if (url.search || url.hash || request.url.length > 8192) {
      return withPublicHeaders(errorResponse('INVALID_REQUEST', 400), origin);
    }
    const routeCode = proRoomCodeFromPath(url.pathname);
    if (!isProRoomCode(routeCode)) {
      return withPublicHeaders(errorResponse('ROOM_NOT_FOUND', 404), origin);
    }
    const roomBase = proRoomPath(routeCode);
    if (url.pathname.startsWith(`${roomBase}/internal/`)) {
      return withPublicHeaders(errorResponse('ROOM_NOT_FOUND', 404), origin);
    }
    const ownerTransferPreparePath =
      request.method === 'POST' && url.pathname === `${roomBase}/owner-transfer/prepare`;
    const bootstrapPath = request.method === 'GET' && url.pathname === `${roomBase}/bootstrap`;
    // App build floor: only the three entry paths are checked, so a live
    // presence survives a floor change. Claim links run after a gated
    // bootstrap in the same flow; every other path is in-session.
    if (
      bootstrapPath ||
      (request.method === 'POST' &&
        (url.pathname === `${roomBase}/sessions` || url.pathname === `${roomBase}/presence/enter`))
    ) {
      const floor = (await readAppBuildFloor(env, { context })).effectiveMinAppBuild;
      if (floor > 0 && (parseAppBuild(request.headers.get(APP_BUILD_HEADER)) ?? 0) < floor) {
        return withPublicHeaders(
          jsonResponse({ error: APP_UPDATE_REQUIRED_CODE, minAppBuild: floor }, 426),
          origin,
        );
      }
    }
    // A browser that holds a session of this room asks as somebody who was in
    // it. The room object tells it that the room is suspended, and a room that
    // the registry no longer lists is closed for good. Everybody else gets the
    // one answer for a code that no open room has.
    const holdsRoomSession = !bootstrapPath && Boolean(requestSessionToken(request, routeCode));
    const roomGeneration = await frontProvisionedRoomGeneration(
      routeCode,
      env,
      Date.now(),
      ownerTransferPreparePath || bootstrapPath || holdsRoomSession,
      context,
    );
    if (roomGeneration === null) {
      return withPublicHeaders(
        holdsRoomSession ? errorResponse('ROOM_CLOSED', 410) : errorResponse('ROOM_NOT_FOUND', 404),
        origin,
      );
    }
    // Closed as well, but never as an unknown room: a right code must not be
    // called wrong because the registry gave no answer.
    if (roomGeneration === 'unavailable') {
      return withPublicHeaders(errorResponse('PRO_ROOM_REGISTRY_UNAVAILABLE', 503), origin);
    }
    if (!env.PRO_ROOMS || typeof env.PRO_ROOMS.idFromName !== 'function') {
      return withPublicHeaders(errorResponse('SERVICE_NOT_CONFIGURED', 503), origin);
    }
    const rateSecret = String(env.PRO_ROOM_RATE_LIMIT_SECRET || env.PRO_ROOM_SESSION_SECRET || '');
    if (rateSecret.length < 32) {
      return withPublicHeaders(errorResponse('SERVICE_NOT_CONFIGURED', 503), origin);
    }
    const rawIp =
      request.headers.get('cf-connecting-ip') ||
      request.headers.get('x-forwarded-for') ||
      'unknown';
    // Start the public-body deadline before the asynchronous IP HMAC. A slow
    // sender must not gain extra unbounded time merely because the facade is
    // completing unrelated control-plane work before forwarding the request.
    const bodyReadPromise =
      request.method === 'GET' || request.method === 'HEAD'
        ? Promise.resolve({ body: null })
        : readBodyBytesLimited(request, REQUEST_MAX_BYTES, PUBLIC_MUTATION_BODY_TIMEOUT_MS);
    const ipHash = await hmacBase64Url(rateSecret, `pro-room-rate:${rawIp}`);
    const headers = new Headers(request.headers);
    headers.set('x-mxqr-pro-room-code', routeCode);
    headers.set(PRO_ROOM_GENERATION_HEADER, proRoomGenerationHeaderValue(roomGeneration));
    headers.set('x-mxqr-pro-ip-hash', ipHash);
    // Only this front door assigns the admission throttle key. Never forward a
    // caller-supplied value; session creation receives a keyed digest of the
    // client's IPv4 address or IPv6 /64 rather than of the exact address.
    headers.delete(PRO_ROOM_ADMISSION_KEY_HEADER);
    if (request.method === 'POST' && url.pathname === `${roomBase}/sessions`) {
      headers.set(
        PRO_ROOM_ADMISSION_KEY_HEADER,
        await hmacBase64Url(
          rateSecret,
          `pro-room-admission:${proRoomAdmissionAddressPrefix(rawIp)}`,
        ),
      );
    }
    headers.delete('cf-connecting-ip');
    headers.delete('x-forwarded-for');
    let body = null;
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      const buffered = await bodyReadPromise;
      if ('error' in buffered && buffered.error === 'too-large') {
        return withPublicHeaders(errorResponse('PRO_ROOM_REQUEST_BODY_TOO_LARGE', 413), origin);
      }
      if ('error' in buffered && (buffered.error === 'timeout' || buffered.error === 'aborted')) {
        return withPublicHeaders(errorResponse('PRO_ROOM_REQUEST_BODY_TIMEOUT', 408), origin);
      }
      if ('error' in buffered) {
        return withPublicHeaders(errorResponse('INVALID_REQUEST', 400), origin);
      }
      body = buffered.body;
    }
    const stub = env.PRO_ROOMS.get(
      env.PRO_ROOMS.idFromName(proRoomObjectName(routeCode, roomGeneration)),
    );
    const upstreamInit: RequestInit = { method: request.method, headers, signal: request.signal };
    if (body !== null) upstreamInit.body = body;
    const response = await stub.fetch(new Request(request.url, upstreamInit));
    return withPublicHeaders(response, origin);
  },
} satisfies ProRoomWorkerHandler;

export class MusixquareProRoom {
  private readonly diagnostics = new ProRoomDiagnostics(() => ({
    scope: 'room',
    roomCode: this.room?.roomCode,
    roomGeneration: this.room?.roomGeneration,
    versionId: this.env.CF_VERSION_METADATA?.id,
  }));
  // Lets concurrent requests share one maintenance refresh. The object's own
  // I/O context keeps that read alive; waitUntil is a no-op here.
  private readonly maintenanceReadOwner = {
    waitUntil: (promise: Promise<unknown>) => {
      this.state.waitUntil?.(promise);
    },
  };
  readonly state: DurableObjectStatePort;
  readonly storage: DurableObjectStoragePort;
  readonly env: ProRoomEnvPort;
  room: ProRoomState | null;
  mutationTail: Promise<unknown>;
  /** Set while the queued mutation only copies a file, see `duringMediaCopy`. */
  mediaCopy: object | null = null;
  systemAudioMigrationPending: boolean;
  // Why this instance ended the share before the idle generation it names.
  // Not stored: the sharer reads it within seconds, or gets no reason.
  systemAudioEnd: { generation: number; reason: SystemAudioEndReason } | null;
  effectsMigrationPending: boolean;
  queueModeMigrationPending: boolean;
  accountIdentityMigrationPending: boolean;
  developerCommandMigrationPending: boolean;
  playbackAuthorityMigrationPending: boolean;
  assetDeletionMigrationPending: boolean;
  playlistSlotsMigrationPending: boolean;
  persistedPlaylistSignatures: Map<string, string>;
  // Inactive playlist rows and the stored slots record, as last committed.
  persistedSlotItemSignatures: Map<string, string>;
  persistedSlotsSignature: string | null;
  persistedPresenceLastSeenAtMs: Map<string, number>;
  hasPersistedCore: boolean;
  heartbeatDurabilityDirty: boolean;
  lastHeartbeatDurabilityPersistedAtMs: number | null;
  heartbeatFlushGeneration: number;
  pendingHeartbeatFlushGeneration: number | null;
  pendingHeartbeatFlushTimer: ReturnType<typeof setTimeout> | null;
  stateStorageRollbackDepth: number;
  alarmMaintenanceDirty: boolean;
  alarmMaintenanceRetryAttempt: number;
  alarmMaintenanceRetryTimer: ReturnType<typeof setTimeout> | null;
  scheduledAlarmMs: number | null | undefined;
  sessionAdmissionThrottle: SessionAdmissionThrottle | null;
  ownerAccountReadHeldUntilMs: number;
  // In-flight duration lookups (RO-08); a playback one holds the R2 slot for a file.
  playbackDurationLookup: {
    key: string;
    mediaKind: PlaybackDurationIdentity['mediaKind'];
    promise: Promise<void>;
  } | null;
  assetDurationLookup: { assetId: string; promise: Promise<void> } | null;
  // Reads that playback queued for an unmeasured controller length in this
  // instance, by asset version: Infinity while queued or once answered,
  // otherwise when a read that got no answer or was refused is due again.
  assetDurationReads: Map<string, { retryAtMs: number; attempts: number }>;
  naturalAdvanceRetry: { revision: number; updatedAtMs: number; retryAtMs: number } | null;
  // The devices that said they cannot play the media of this committed revision.
  unavailableReports: { revision: number; incarnations: Set<string> } | null;
  // Numbers of people who just left, the longest-held one first. Losing them
  // with the instance only means that the next person may get such a number.
  departedMemberNumbers: Map<number, { memberId: string; untilMs: number }>;
  // A backoff the stored probe could not record: the probe it belongs to
  // (identity key, attempts and stored retry time) and the time it holds.
  playbackDurationRetry: {
    key: string;
    attempts: number;
    probeRetryAtMs: number;
    retryAtMs: number;
  } | null;
  ready: Promise<void> | undefined;

  private get activeRoom(): ProRoomState {
    if (!this.room) throw new Error('PRO_ROOM_STATE_UNAVAILABLE');
    return this.room;
  }

  constructor(state: DurableObjectStatePort, env: ProRoomEnvPort = {}) {
    this.state = state;
    this.storage = state.storage;
    this.env = env;
    this.room = null;
    this.mutationTail = Promise.resolve();
    this.systemAudioMigrationPending = false;
    this.systemAudioEnd = null;
    this.effectsMigrationPending = false;
    this.queueModeMigrationPending = false;
    this.accountIdentityMigrationPending = false;
    this.developerCommandMigrationPending = false;
    this.playbackAuthorityMigrationPending = false;
    this.assetDeletionMigrationPending = false;
    this.playlistSlotsMigrationPending = false;
    this.persistedPlaylistSignatures = new Map();
    this.persistedSlotItemSignatures = new Map();
    this.persistedSlotsSignature = null;
    this.persistedPresenceLastSeenAtMs = new Map();
    this.hasPersistedCore = false;
    this.heartbeatDurabilityDirty = false;
    this.lastHeartbeatDurabilityPersistedAtMs = null;
    this.heartbeatFlushGeneration = 0;
    this.pendingHeartbeatFlushGeneration = null;
    this.pendingHeartbeatFlushTimer = null;
    this.stateStorageRollbackDepth = 0;
    this.alarmMaintenanceDirty = false;
    this.alarmMaintenanceRetryAttempt = 0;
    this.alarmMaintenanceRetryTimer = null;
    // `undefined` means a restarted instance has not yet reconciled the
    // storage alarm; `null` means it has authoritatively removed one.
    this.scheduledAlarmMs = undefined;
    this.sessionAdmissionThrottle = null;
    this.ownerAccountReadHeldUntilMs = 0;
    this.departedMemberNumbers = new Map();
    this.playbackDurationLookup = null;
    this.assetDurationLookup = null;
    this.assetDurationReads = new Map();
    // Instance memory only: eviction costs at most one immediate retry, which
    // records a new backoff if the refusal persists.
    this.naturalAdvanceRetry = null;
    // Also memory only: a device that still cannot play reports again on its
    // next heartbeat retry.
    this.unavailableReports = null;
    // Same for a metadata backoff that even a probe-only write could not store.
    this.playbackDurationRetry = null;
    const load = async () => {
      await this.loadRoomFromStorage();
      this.normalizeLoadedSystemAudio();
      this.normalizeLoadedEffects();
      this.normalizeLoadedQueueMode();
      this.normalizeLoadedOwnershipTransfer();
      this.normalizeLoadedAccountIdentity();
      this.normalizeLoadedDeveloperCommands();
      this.normalizeLoadedSecurityLedgers();
      this.normalizeLoadedPlaybackAuthority();
      this.normalizeLoadedSignalingOutbox();
      this.normalizeLoadedAssetDeletions();
      this.normalizeLoadedPlaylistSlots();
    };
    if (typeof state.blockConcurrencyWhile === 'function') {
      this.ready = state.blockConcurrencyWhile(load);
    } else this.ready = load();
  }

  async ensureReady(request: Request): Promise<boolean> {
    if (this.ready) await this.ready;
    const roomCode =
      request.headers.get('x-mxqr-pro-room-code') ||
      new URL(request.url).pathname.split('/')[3] ||
      '';
    if (!isProRoomCode(roomCode)) return false;
    const generationHeader = request.headers.get(PRO_ROOM_GENERATION_HEADER);
    const roomGeneration =
      generationHeader === null || generationHeader === '' ? NaN : Number(generationHeader);
    if (!isProRoomGeneration(roomGeneration)) return false;
    if (!this.room) {
      this.room = initialRoomState(
        roomCode,
        roomGeneration === INITIAL_PRO_ROOM_GENERATION && INITIAL_PRO_ROOM_CODES.has(roomCode),
        roomGeneration,
      );
    }
    if (!isProRoomGeneration(this.activeRoom.roomGeneration)) return false;
    // Only an explicit, durable opt-out opens admission. Historical null PINs
    // also represent unactivated, detached, or transferring owner authority.
    if (typeof this.activeRoom.passwordRequired !== 'boolean') {
      this.activeRoom.passwordRequired = true;
    }
    if (!Number.isSafeInteger(this.activeRoom.activationClaimGeneration)) {
      this.activeRoom.activationClaimGeneration = 0;
    }
    if (!isSafeNonNegativeInteger(this.activeRoom.ownershipTransferClaimGeneration)) {
      this.activeRoom.ownershipTransferClaimGeneration = 0;
    }
    if (!isSafeNonNegativeInteger(this.activeRoom.ownerAuthorityEpoch)) {
      this.activeRoom.ownerAuthorityEpoch = isSafeNonNegativeInteger(this.activeRoom.authEpoch)
        ? this.activeRoom.authEpoch
        : 0;
    }
    if (!isSafeNonNegativeInteger(this.activeRoom.developerAuthorityEpoch)) {
      this.activeRoom.developerAuthorityEpoch = 0;
    }
    if (!this.activeRoom.consumedRecoveryNonces) this.activeRoom.consumedRecoveryNonces = {};
    if (
      !this.activeRoom.consumedOwnershipTransferClaims ||
      typeof this.activeRoom.consumedOwnershipTransferClaims !== 'object' ||
      Array.isArray(this.activeRoom.consumedOwnershipTransferClaims)
    ) {
      this.activeRoom.consumedOwnershipTransferClaims = {};
    }
    if (!this.activeRoom.stagingTombstones) this.activeRoom.stagingTombstones = {};
    this.normalizeLoadedSystemAudio();
    this.normalizeLoadedEffects();
    this.normalizeLoadedQueueMode();
    this.normalizeLoadedOwnershipTransfer();
    this.normalizeLoadedAccountIdentity();
    this.normalizeLoadedDeveloperCommands();
    this.normalizeLoadedSecurityLedgers();
    this.normalizeLoadedPlaybackAuthority();
    this.normalizeLoadedSignalingOutbox();
    this.normalizeLoadedAssetDeletions();
    this.normalizeLoadedPlaylistSlots();
    this.reconcileMemberAuthoritySessions();
    if (!Object.prototype.hasOwnProperty.call(this.activeRoom.playback, 'youtubeVideoId')) {
      this.activeRoom.playback.youtubeVideoId = null;
      this.activeRoom.playback.youtubeSubIndex = null;
    }
    for (const session of Object.values(this.activeRoom.sessions)) {
      if (!Number.isSafeInteger(session.signalingTicketSequence)) {
        session.signalingTicketSequence = 0;
      }
    }
    return (
      this.activeRoom.roomCode === roomCode && this.activeRoom.roomGeneration === roomGeneration
    );
  }

  normalizeLoadedSystemAudio() {
    if (!this.room) return;
    const stored = this.activeRoom.systemAudio;
    const normalizedSystemAudio = normalizeStoredSystemAudio(stored);
    if (normalizedSystemAudio) {
      // A live LAN-direct that a PRO Worker before PRO snapshot schemaVersion
      // 2 stored with a numeric compatibility deadline stays the same live
      // share, now without one. The mark makes the first prune store that.
      if (normalizedSystemAudio.liveExpiresAt !== stored.liveExpiresAt) {
        this.systemAudioMigrationPending = true;
      }
      this.activeRoom.systemAudio = normalizedSystemAudio;
    } else {
      const storedGeneration = isSafeNonNegativeInteger(this.activeRoom.systemAudio?.generation)
        ? this.activeRoom.systemAudio.generation
        : 0;
      const mustFenceMalformedLease =
        this.activeRoom.systemAudio && this.activeRoom.systemAudio.status !== 'idle';
      this.activeRoom.systemAudio = initialSystemAudioState(
        mustFenceMalformedLease && storedGeneration < Number.MAX_SAFE_INTEGER
          ? storedGeneration + 1
          : storedGeneration,
      );
      this.systemAudioMigrationPending = true;
    }
  }

  normalizeLoadedEffects() {
    if (!this.room) return;
    const normalized = normalizeStoredEffects(this.activeRoom.effects);
    if (normalized) {
      this.activeRoom.effects = normalized.state;
      this.effectsMigrationPending = this.effectsMigrationPending || normalized.migrated;
      return;
    }
    // Effects predate this dedicated resource. An old room starts from the
    // same neutral DSP state as a fresh client; the snapshot carries only
    // effectsRevision, never the effects themselves.
    this.activeRoom.effects = initialEffectsState();
    this.effectsMigrationPending = true;
  }

  normalizeLoadedQueueMode() {
    if (!this.room) return;
    const normalized = normalizeStoredQueueMode(
      this.activeRoom.queueMode,
      this.activeRoom.playlist || [],
    );
    if (
      !normalized?.shuffleEnabled ||
      !isPlaylistVideoShuffle(this.activeRoom.playlistVideoShuffle)
    ) {
      delete this.activeRoom.playlistVideoShuffle;
    }
    if (!isStringArray(this.activeRoom.laterRoundRows)) delete this.activeRoom.laterRoundRows;
    if (!isPreviousWalk(this.activeRoom.previousWalk)) delete this.activeRoom.previousWalk;
    if (normalized) {
      this.activeRoom.queueMode = normalized;
      return;
    }
    // Queue behavior predates this rolling-deploy-safe resource. Preserve the
    // old product default until an authorized participant explicitly changes it.
    this.activeRoom.queueMode = initialQueueModeState();
    this.queueModeMigrationPending = true;
  }

  normalizeLoadedOwnershipTransfer(nowMs = Date.now()) {
    if (!this.room) return;
    const rawClaims = this.activeRoom.consumedOwnershipTransferClaims;
    const normalizedClaims: ProRoomState['consumedOwnershipTransferClaims'] = {};
    if (rawClaims && typeof rawClaims === 'object' && !Array.isArray(rawClaims)) {
      for (const [nonceHash, record] of Object.entries(rawClaims)) {
        if (
          Object.keys(normalizedClaims).length >= OWNER_TRANSFER_NONCE_MAX_ITEMS ||
          !/^[A-Za-z0-9_-]{43}$/.test(nonceHash) ||
          !hasExactKeys(record, ['requestId', 'expiresAtMs']) ||
          typeof record.requestId !== 'string' ||
          !OWNER_TRANSFER_REQUEST_ID_RE.test(record.requestId) ||
          !isSafeInteger(record.expiresAtMs) ||
          record.expiresAtMs <= nowMs
        ) {
          continue;
        }
        normalizedClaims[nonceHash] = {
          requestId: record.requestId,
          expiresAtMs: record.expiresAtMs,
        };
      }
    }
    this.activeRoom.consumedOwnershipTransferClaims = normalizedClaims;
    const allowedReasons = new Set([
      'operator_suspended',
      'owner_account_deleted',
      'ownership_transfer_pending',
    ]);
    this.activeRoom.suspensionReason =
      this.activeRoom.status === 'suspended'
        ? typeof this.activeRoom.suspensionReason === 'string' &&
          allowedReasons.has(this.activeRoom.suspensionReason)
          ? this.activeRoom.suspensionReason
          : 'operator_suspended'
        : null;

    const pending = this.activeRoom.pendingOwnershipTransfer;
    // A PRO Worker before 9.0.4 also stored the PIN the new owner chose.
    // Nothing clears a pending record when its claim expires: it stays until
    // a new PREPARE replaces it or a commit finishes it, and it carries the
    // previous owner's edge into the next transfer. So such a record stays
    // valid, and its PIN is dropped unread (stored-state compatibility only;
    // no request can write it).
    const validPending =
      pending &&
      typeof pending === 'object' &&
      !Array.isArray(pending) &&
      hasExactKeys(
        pending,
        [
          'transferId',
          'requestId',
          'targetAccountId',
          'targetDisplayName',
          'previousOwnerAccountId',
          'preservedOwnerMemberId',
          'claimNonceHash',
          'claimGeneration',
          'ownerAuthorityEpoch',
          'preparedAtMs',
          'expiresAtMs',
          'devicePlatform',
          'commitProofHash',
        ],
        ['pin'],
      ) &&
      OWNER_TRANSFER_ID_RE.test(pending.transferId || '') &&
      OWNER_TRANSFER_REQUEST_ID_RE.test(pending.requestId || '') &&
      ACCOUNT_ID_RE.test(pending.targetAccountId || '') &&
      validDeveloperActorName(pending.targetDisplayName) &&
      (pending.previousOwnerAccountId === null ||
        ACCOUNT_ID_RE.test(pending.previousOwnerAccountId || '')) &&
      OPAQUE_ID_RE.test(pending.preservedOwnerMemberId || '') &&
      this.activeRoom.ownerMemberId === pending.preservedOwnerMemberId &&
      /^[A-Za-z0-9_-]{43}$/.test(pending.claimNonceHash || '') &&
      isSafeNonNegativeInteger(pending.claimGeneration) &&
      isSafeNonNegativeInteger(pending.ownerAuthorityEpoch) &&
      Number.isSafeInteger(pending.preparedAtMs) &&
      pending.preparedAtMs >= 0 &&
      Number.isSafeInteger(pending.expiresAtMs) &&
      pending.expiresAtMs > pending.preparedAtMs &&
      DEVICE_PLATFORMS.includes(pending.devicePlatform) &&
      /^[A-Za-z0-9_-]{43}$/.test(pending.commitProofHash || '');
    if (validPending) delete (pending as { pin?: unknown }).pin;
    this.activeRoom.pendingOwnershipTransfer = validPending ? pending : null;

    const completed = this.activeRoom.completedOwnershipTransfer;
    const validCompleted =
      completed &&
      typeof completed === 'object' &&
      !Array.isArray(completed) &&
      hasExactKeys(completed, [
        'transferId',
        'requestId',
        'targetAccountId',
        'previousOwnerAccountId',
        'preservedOwnerMemberId',
        'claimNonceHash',
        'commitProofHash',
        'revocationReceiptHash',
        'ownerAuthorityEpoch',
        'authEpoch',
        'preparedAtMs',
        'expiresAtMs',
        'committedAtMs',
        'replayUntilMs',
        'sessionTokenHash',
        'ownerCredentialHash',
      ]) &&
      OWNER_TRANSFER_ID_RE.test(completed.transferId || '') &&
      OWNER_TRANSFER_REQUEST_ID_RE.test(completed.requestId || '') &&
      ACCOUNT_ID_RE.test(completed.targetAccountId || '') &&
      (completed.previousOwnerAccountId === null ||
        ACCOUNT_ID_RE.test(completed.previousOwnerAccountId || '')) &&
      OPAQUE_ID_RE.test(completed.preservedOwnerMemberId || '') &&
      this.activeRoom.ownerMemberId === completed.preservedOwnerMemberId &&
      /^[A-Za-z0-9_-]{43}$/.test(completed.claimNonceHash || '') &&
      /^[A-Za-z0-9_-]{43}$/.test(completed.commitProofHash || '') &&
      /^[A-Za-z0-9_-]{43}$/.test(completed.revocationReceiptHash || '') &&
      isSafeNonNegativeInteger(completed.ownerAuthorityEpoch) &&
      isSafeNonNegativeInteger(completed.authEpoch) &&
      Number.isSafeInteger(completed.preparedAtMs) &&
      completed.preparedAtMs >= 0 &&
      Number.isSafeInteger(completed.expiresAtMs) &&
      completed.expiresAtMs > completed.preparedAtMs &&
      Number.isSafeInteger(completed.committedAtMs) &&
      completed.committedAtMs >= 0 &&
      Number.isSafeInteger(completed.replayUntilMs) &&
      completed.replayUntilMs > completed.committedAtMs &&
      completed.replayUntilMs - completed.committedAtMs <=
        OWNER_TRANSFER_COMPLETED_REPLAY_MAX_LIFETIME_MS &&
      /^[A-Za-z0-9_-]{43}$/.test(completed.sessionTokenHash || '') &&
      /^[A-Za-z0-9_-]{43}$/.test(completed.ownerCredentialHash || '');
    this.activeRoom.completedOwnershipTransfer = validCompleted ? completed : null;

    const removal = this.activeRoom.ownerAuthorityRemoval;
    const validLegacyRemoval =
      removal &&
      typeof removal === 'object' &&
      !Array.isArray(removal) &&
      hasExactKeys(removal, ['accountId', 'removedAtMs', 'ownerAuthorityEpoch']) &&
      ACCOUNT_ID_RE.test(removal.accountId || '') &&
      Number.isSafeInteger(removal.removedAtMs) &&
      removal.removedAtMs >= 0 &&
      isSafeNonNegativeInteger(removal.ownerAuthorityEpoch);
    const validRemovalWithoutCoordinatorEpoch =
      removal &&
      typeof removal === 'object' &&
      !Array.isArray(removal) &&
      hasExactKeys(removal, [
        'accountId',
        'removalId',
        'removedAtMs',
        'ownerAuthorityEpoch',
        'projectionAcked',
      ]) &&
      ACCOUNT_ID_RE.test(removal.accountId || '') &&
      OWNER_AUTHORITY_REMOVAL_ID_RE.test(removal.removalId || '') &&
      Number.isSafeInteger(removal.removedAtMs) &&
      removal.removedAtMs >= 0 &&
      isSafeNonNegativeInteger(removal.ownerAuthorityEpoch) &&
      typeof removal.projectionAcked === 'boolean';
    const validRemoval =
      removal &&
      typeof removal === 'object' &&
      !Array.isArray(removal) &&
      hasExactKeys(removal, [
        'accountId',
        'removalId',
        'removedAtMs',
        'ownerAuthorityEpoch',
        'fencedCoordinatorEpoch',
        'projectionAcked',
      ]) &&
      ACCOUNT_ID_RE.test(removal.accountId || '') &&
      OWNER_AUTHORITY_REMOVAL_ID_RE.test(removal.removalId || '') &&
      Number.isSafeInteger(removal.removedAtMs) &&
      removal.removedAtMs >= 0 &&
      isSafeNonNegativeInteger(removal.ownerAuthorityEpoch) &&
      isSafeNonNegativeInteger(removal.fencedCoordinatorEpoch) &&
      typeof removal.projectionAcked === 'boolean';
    if (validRemoval) {
      this.activeRoom.ownerAuthorityRemoval = removal;
    } else if (validRemovalWithoutCoordinatorEpoch || validLegacyRemoval) {
      // A legacy single-phase purge cannot prove that its App-side D1
      // projection completed. Give it a stable reconciliation identity and
      // require the deletion saga to replay + acknowledge it before a new
      // owner may be installed. The first projection-saga format already has
      // that identity; preserve its acknowledgement while binding it to the
      // room's current monotonic signaling epoch during this one-time upgrade.
      this.activeRoom.ownerAuthorityRemoval = {
        accountId: removal.accountId,
        removalId: validRemovalWithoutCoordinatorEpoch
          ? removal.removalId
          : `removal_${randomToken(16)}`,
        removedAtMs: removal.removedAtMs,
        ownerAuthorityEpoch: removal.ownerAuthorityEpoch,
        fencedCoordinatorEpoch: this.activeRoom.presence.coordinatorEpoch,
        projectionAcked: validRemovalWithoutCoordinatorEpoch ? removal.projectionAcked : false,
      };
      this.accountIdentityMigrationPending = true;
    } else {
      this.activeRoom.ownerAuthorityRemoval = null;
    }
  }

  normalizeLoadedAccountDeletionTombstones() {
    if (!this.room) return;
    const stored = this.activeRoom.accountDeletionTombstones;
    if (!stored || typeof stored !== 'object' || Array.isArray(stored)) {
      this.activeRoom.accountDeletionTombstones = {};
      return;
    }
    const normalized: Record<string, number> = {};
    const entries = Object.entries(stored)
      .filter(
        ([accountId, expiresAtMs]) =>
          /^acct_[A-Za-z0-9_-]{22}$/.test(accountId) &&
          isSafeInteger(expiresAtMs) &&
          expiresAtMs > 0,
      )
      // If a legacy/corrupt single-record state exceeds the current bound,
      // retain the tombstones that protect accounts for the longest period.
      .sort(([, left], [, right]) => right - left)
      .slice(0, ACCOUNT_DELETION_TOMBSTONE_MAX_ITEMS);
    for (const [accountId, expiresAtMs] of entries) normalized[accountId] = expiresAtMs;
    this.activeRoom.accountDeletionTombstones = normalized;
  }

  normalizeLoadedAccountIdentity() {
    if (!this.room) return;
    const canFenceAnonymousIdentityMigration =
      this.activeRoom.revision < Number.MAX_SAFE_INTEGER &&
      this.activeRoom.presence.revision < Number.MAX_SAFE_INTEGER;
    let anonymousIdentityChanged = false;
    this.normalizeLoadedAccountDeletionTombstones();
    if (
      !this.activeRoom.accountMembers ||
      typeof this.activeRoom.accountMembers !== 'object' ||
      Array.isArray(this.activeRoom.accountMembers)
    ) {
      this.activeRoom.accountMembers = {};
    }
    const normalizedMembers: Record<string, AccountMember> = {};
    let highestDisplayNumber = 0;
    for (const [accountId, member] of Object.entries(this.activeRoom.accountMembers)) {
      const permissions =
        member?.role === 'owner'
          ? clonePermissionSet(OWNER_PERMISSIONS)
          : member?.role === 'controller'
            ? normalizePermissionSet(member.permissions, DELEGATED_ADMIN_PERMISSIONS)
            : member?.role === 'member'
              ? clonePermissionSet(MEMBER_PERMISSIONS)
              : null;
      const valid =
        /^acct_[A-Za-z0-9_-]{22}$/.test(accountId) &&
        member &&
        typeof member === 'object' &&
        !Array.isArray(member) &&
        OPAQUE_ID_RE.test(member.memberId || '') &&
        validDeveloperActorName(member.displayName) &&
        Number.isSafeInteger(member.displayNumber) &&
        member.displayNumber >= 0 &&
        member.displayNumber <= SESSION_MAX_ITEMS &&
        (member.role === 'owner' || member.role === 'controller' || member.role === 'member') &&
        permissions !== null &&
        Number.isSafeInteger(member.createdAtMs) &&
        member.createdAtMs >= 0 &&
        Number.isSafeInteger(member.updatedAtMs) &&
        member.updatedAtMs >= member.createdAtMs;
      if (!valid || Object.keys(normalizedMembers).length >= ACCOUNT_MEMBER_MAX_ITEMS) continue;
      normalizedMembers[accountId] = {
        memberId: member.memberId,
        displayName: member.displayName,
        displayNumber: member.displayNumber,
        role: member.role,
        permissions,
        createdAtMs: member.createdAtMs,
        updatedAtMs: member.updatedAtMs,
      };
      highestDisplayNumber = Math.max(highestDisplayNumber, member.displayNumber);
    }
    this.activeRoom.accountMembers = normalizedMembers;
    const normalizedOwner =
      typeof this.activeRoom.ownerAccountId === 'string'
        ? normalizedMembers[this.activeRoom.ownerAccountId]
        : undefined;
    if (!normalizedOwner || normalizedOwner.role !== 'owner') {
      this.activeRoom.ownerAccountId = null;
    }
    if (
      typeof this.activeRoom.ownerDisplayName !== 'string' ||
      !validDeveloperActorName(this.activeRoom.ownerDisplayName)
    ) {
      this.activeRoom.ownerDisplayName = this.activeRoom.ownerAccountId
        ? normalizedMembers[this.activeRoom.ownerAccountId]?.displayName || 'Owner'
        : Object.values(this.activeRoom.sessions || {}).find((session) => session.role === 'owner')
            ?.displayName || 'Owner';
    }
    if (
      !this.activeRoom.anonymousAdministrators ||
      typeof this.activeRoom.anonymousAdministrators !== 'object' ||
      Array.isArray(this.activeRoom.anonymousAdministrators)
    ) {
      this.activeRoom.anonymousAdministrators = {};
    }
    const normalizedAnonymousAdministrators: Record<string, AnonymousAdministrator> = {};
    for (const [memberId, administrator] of Object.entries(
      this.activeRoom.anonymousAdministrators,
    )) {
      const permissions = normalizePermissionSet(
        administrator?.permissions,
        DELEGATED_ADMIN_PERMISSIONS,
      );
      const valid =
        OPAQUE_ID_RE.test(memberId) &&
        administrator &&
        typeof administrator === 'object' &&
        !Array.isArray(administrator) &&
        administrator.memberId === memberId &&
        validDeveloperActorName(administrator.displayName) &&
        Number.isSafeInteger(administrator.displayNumber) &&
        administrator.displayNumber > 0 &&
        administrator.displayNumber <= SESSION_MAX_ITEMS &&
        permissions !== null &&
        Number.isSafeInteger(administrator.createdAtMs) &&
        administrator.createdAtMs >= 0 &&
        Number.isSafeInteger(administrator.updatedAtMs) &&
        administrator.updatedAtMs >= administrator.createdAtMs;
      if (
        !valid ||
        Object.keys(normalizedAnonymousAdministrators).length >= ANONYMOUS_ADMIN_MAX_ITEMS
      ) {
        continue;
      }
      normalizedAnonymousAdministrators[memberId] = {
        memberId,
        displayName: administrator.displayName,
        displayNumber: administrator.displayNumber,
        permissions,
        createdAtMs: administrator.createdAtMs,
        updatedAtMs: administrator.updatedAtMs,
      };
      highestDisplayNumber = Math.max(highestDisplayNumber, administrator.displayNumber);
    }
    this.activeRoom.anonymousAdministrators = normalizedAnonymousAdministrators;
    const storedNext = this.activeRoom.nextMemberDisplayNumber;
    this.activeRoom.nextMemberDisplayNumber =
      Number.isSafeInteger(storedNext) &&
      storedNext >= 1 &&
      storedNext <= SESSION_MAX_ITEMS + 1 &&
      storedNext > highestDisplayNumber
        ? storedNext
        : Math.min(SESSION_MAX_ITEMS + 1, highestDisplayNumber + 1);

    for (const session of Object.values(this.activeRoom.sessions || {})) {
      if (
        session.accountId ||
        !OPAQUE_ID_RE.test(session.detachedAccountMemberId || '') ||
        !Object.values(normalizedMembers).some(
          (member) => member.memberId === session.detachedAccountMemberId,
        )
      ) {
        if (session.detachedAccountMemberId !== undefined) {
          this.accountIdentityMigrationPending = true;
        }
        delete session.detachedAccountMemberId;
      }
      if (typeof session.accountId !== 'string') {
        delete session.accountId;
        delete session.accountLeaseExpiresAtMs;
        if (session.role !== 'owner' && !canFenceAnonymousIdentityMigration) continue;
        const fallbackDisplayNumber =
          session.role === 'owner'
            ? 0
            : isSafeInteger(session.memberDisplayNumber)
              ? session.memberDisplayNumber
              : isSafeInteger(session.peerOrdinal)
                ? session.peerOrdinal
                : this.nextAccountMemberDisplayNumber();
        if (isSafeInteger(fallbackDisplayNumber)) {
          session.memberDisplayNumber = fallbackDisplayNumber;
        }
        continue;
      }
      const member = normalizedMembers[session.accountId];
      if (!member || session.memberId !== member.memberId) {
        delete session.accountId;
        delete session.accountLeaseExpiresAtMs;
        delete session.memberDisplayNumber;
        continue;
      }
      // Account authority is renewable proof, not a property of the long-lived
      // room cookie. Sessions written before this field existed fail closed on
      // the first prune and can immediately reattach from a still-valid App
      // account session without disturbing room playback.
      if (!isSafeInteger(session.accountLeaseExpiresAtMs) || session.accountLeaseExpiresAtMs <= 0) {
        session.accountLeaseExpiresAtMs = 0;
      }
      session.displayName = member.displayName;
      session.memberDisplayNumber = member.displayNumber;
      session.role = member.role;
    }
    // A member number identifies a person, while `peerOrdinal` reserves each
    // physical device's admission slot. Rebuild missing/duplicate legacy
    // reservations deterministically so an account with three devices keeps
    // member #1 while the next member starts at #4 after an isolate restart.
    anonymousIdentityChanged =
      this.normalizeLoadedPhysicalSlotAssignments(canFenceAnonymousIdentityMigration) ||
      anonymousIdentityChanged;
    for (const participant of Object.values(this.activeRoom.presence?.participants || {})) {
      const session = this.activeRoom.sessions?.[participant.sessionHash];
      if (!session?.accountId) {
        if (session?.role !== 'owner' && !canFenceAnonymousIdentityMigration) {
          continue;
        }
        if (
          session?.role !== 'owner' &&
          session &&
          (participant.accountId !== undefined ||
            participant.memberId !== session.memberId ||
            participant.displayName !== session.displayName ||
            participant.role !== session.role ||
            participant.memberDisplayNumber !== session.memberDisplayNumber)
        ) {
          anonymousIdentityChanged = true;
        }
        delete participant.accountId;
        if (session) {
          participant.memberId = session.memberId;
          participant.displayName = session.displayName;
          participant.role = session.role;
        }
        if (session && isSafeInteger(session.memberDisplayNumber)) {
          participant.memberDisplayNumber = session.memberDisplayNumber;
        } else {
          delete participant.memberDisplayNumber;
        }
        continue;
      }
      participant.accountId = session.accountId;
      participant.memberId = session.memberId;
      participant.displayName = session.displayName;
      if (isSafeInteger(session.memberDisplayNumber)) {
        participant.memberDisplayNumber = session.memberDisplayNumber;
      } else {
        delete participant.memberDisplayNumber;
      }
      participant.role = session.role;
    }
    if (anonymousIdentityChanged) {
      this.activeRoom.presence.revision += 1;
      this.activeRoom.revision += 1;
      this.accountIdentityMigrationPending = true;
    }
  }

  reconcileMemberAuthoritySessions() {
    for (const session of Object.values(this.activeRoom.sessions || {})) {
      if (session.role === 'owner' || session.memberId === this.activeRoom.ownerMemberId) {
        session.role = 'owner';
      } else if (session.accountId) {
        session.role = this.activeRoom.accountMembers?.[session.accountId]?.role || 'member';
      } else {
        session.role = this.activeRoom.anonymousAdministrators?.[session.memberId]
          ? 'controller'
          : 'member';
      }
      const participant = this.activeRoom.presence?.participants?.[session.participantId];
      if (participant) participant.role = session.role;
    }
  }

  normalizeLoadedDeveloperCommands() {
    if (!this.room) return;
    if (
      !this.activeRoom.developerCommands ||
      typeof this.activeRoom.developerCommands !== 'object' ||
      Array.isArray(this.activeRoom.developerCommands)
    ) {
      this.activeRoom.developerCommands = {};
      this.developerCommandMigrationPending = true;
    }
    if (
      !this.activeRoom.developerCommandIdempotency ||
      typeof this.activeRoom.developerCommandIdempotency !== 'object' ||
      Array.isArray(this.activeRoom.developerCommandIdempotency)
    ) {
      this.activeRoom.developerCommandIdempotency = {};
      this.developerCommandMigrationPending = true;
    }
  }

  normalizeLoadedSecurityLedgers() {
    if (!this.room) return;
    if (!isSafeNonNegativeInteger(this.activeRoom.developerAuthorityEpoch)) {
      this.activeRoom.developerAuthorityEpoch = 0;
      this.developerCommandMigrationPending = true;
    }
    if (
      !this.activeRoom.developerMutationIdempotency ||
      typeof this.activeRoom.developerMutationIdempotency !== 'object' ||
      Array.isArray(this.activeRoom.developerMutationIdempotency)
    ) {
      this.activeRoom.developerMutationIdempotency = {};
      this.developerCommandMigrationPending = true;
    }
    if (
      !this.activeRoom.botRateLimits ||
      typeof this.activeRoom.botRateLimits !== 'object' ||
      Array.isArray(this.activeRoom.botRateLimits)
    ) {
      this.activeRoom.botRateLimits = {};
      this.developerCommandMigrationPending = true;
    }
    if (
      !this.activeRoom.sessionCreateIdempotency ||
      typeof this.activeRoom.sessionCreateIdempotency !== 'object' ||
      Array.isArray(this.activeRoom.sessionCreateIdempotency)
    ) {
      this.activeRoom.sessionCreateIdempotency = {};
      this.developerCommandMigrationPending = true;
    }
    if (
      !this.activeRoom.presenceCloseIdempotency ||
      typeof this.activeRoom.presenceCloseIdempotency !== 'object' ||
      Array.isArray(this.activeRoom.presenceCloseIdempotency)
    ) {
      this.activeRoom.presenceCloseIdempotency = {};
      this.developerCommandMigrationPending = true;
    }
    if (
      !this.activeRoom.sessionRevocationNotices ||
      typeof this.activeRoom.sessionRevocationNotices !== 'object' ||
      Array.isArray(this.activeRoom.sessionRevocationNotices)
    ) {
      this.activeRoom.sessionRevocationNotices = {};
      this.developerCommandMigrationPending = true;
    }
  }

  normalizeLoadedPlaybackAuthority() {
    if (!this.room?.presence || !this.activeRoom.playback) return;
    let changed = false;
    // A PRO room has no browser coordinator. A room stored before the server
    // took room authority (2026-07-20) may still name one: clear it and
    // advance the room-incarnation fence once, so it never identifies or
    // grants authority to a participant.
    const storedCoordinator: unknown = this.activeRoom.presence.coordinatorParticipantId;
    if (storedCoordinator !== null) {
      this.activeRoom.presence.coordinatorParticipantId = null;
      if (this.activeRoom.presence.coordinatorEpoch < Number.MAX_SAFE_INTEGER) {
        this.activeRoom.presence.coordinatorEpoch += 1;
      }
      changed = true;
    }
    if (this.activeRoom.playback.coordinatorEpoch !== this.activeRoom.presence.coordinatorEpoch) {
      this.activeRoom.playback.coordinatorEpoch = this.activeRoom.presence.coordinatorEpoch;
      if (this.activeRoom.playback.revision < Number.MAX_SAFE_INTEGER) {
        this.activeRoom.playback.revision += 1;
      }
      changed = true;
    }
    const pending = normalizeStoredPlaybackTransition(
      this.activeRoom.pendingPlaybackTransition,
      this.activeRoom,
    );
    if (pending === null && this.activeRoom.pendingPlaybackTransition !== null) changed = true;
    this.activeRoom.pendingPlaybackTransition = pending;
    const storedDurations = this.activeRoom.playbackDurations;
    const durations: Record<string, PlaybackDurationEvidence> = {};
    if (isRecord(storedDurations)) {
      for (const [key, raw] of Object.entries(storedDurations).slice(
        -PLAYBACK_DURATION_CACHE_MAX_ITEMS,
      )) {
        const identity = isRecord(raw) ? parsePlaybackDurationIdentity(raw.identity) : null;
        if (
          identity &&
          isRecord(raw) &&
          key === playbackDurationIdentityKey(identity) &&
          ((isFiniteNumber(raw.durationSeconds) &&
            raw.durationSeconds > 0 &&
            raw.durationSeconds <= MEDIA_MAX_DURATION_SECONDS) ||
            (raw.durationSeconds === null && identity.mediaKind === 'youtube')) &&
          isSafeNonNegativeInteger(raw.checkedAtMs)
        ) {
          // An older file reader or a client upload probe may have stored a
          // too-short length. Drop it; playback re-measures the file.
          const source =
            identity.mediaKind === 'file' && raw.source === 'controller' ? 'controller' : 'server';
          const current = raw.source === source && raw.reader === PRO_ROOM_FILE_DURATION_READER;
          if (identity.mediaKind === 'file' && source === 'server' && !current) continue;
          durations[key] = {
            identity,
            durationSeconds: raw.durationSeconds,
            checkedAtMs: raw.checkedAtMs,
            source,
            ...(identity.mediaKind === 'file' && source === 'server'
              ? { reader: PRO_ROOM_FILE_DURATION_READER }
              : {}),
          };
        }
      }
    }
    if (JSON.stringify(storedDurations) !== JSON.stringify(durations)) changed = true;
    this.activeRoom.playbackDurations = durations;
    // Upgrade only the bounded, already-verified queue cache. Existing libraries
    // are otherwise learned lazily, rather than probed en masse at deployment.
    for (const evidence of Object.values(durations)) {
      if (evidence.identity.mediaKind !== 'file' || evidence.durationSeconds === null) continue;
      const asset = this.durationAsset(evidence.identity);
      if (asset)
        changed =
          this.storeAssetDuration(
            asset,
            evidence.durationSeconds,
            evidence.source,
            evidence.checkedAtMs,
          ) || changed;
    }
    const pendingAssets = this.activeRoom.pendingAssetDurationProbes;
    if (pendingAssets !== undefined) {
      const normalized = Array.isArray(pendingAssets)
        ? [...new Set(pendingAssets.filter((id): id is string => typeof id === 'string'))]
            .slice(0, ASSET_MAX_ITEMS)
            .filter((id) => {
              const asset = this.activeRoom.assets[id];
              return (
                asset?.status === 'ready' &&
                !asset.deletionPending &&
                asset.roomGeneration === this.activeRoom.roomGeneration &&
                this.assetDurationProbeNeeded(asset)
              );
            })
        : [];
      if (JSON.stringify(pendingAssets) !== JSON.stringify(normalized)) changed = true;
      this.activeRoom.pendingAssetDurationProbes = normalized;
    }
    if (!isSafeNonNegativeInteger(this.activeRoom.automaticUnavailableSkips)) {
      this.activeRoom.automaticUnavailableSkips = 0;
      changed = true;
    }
    const probe = this.activeRoom.playbackDurationProbe;
    const identity = isRecord(probe) ? parsePlaybackDurationIdentity(probe.identity) : null;
    if (
      !identity ||
      !isRecord(probe) ||
      !isSafeNonNegativeInteger(probe.attempts) ||
      !isSafeNonNegativeInteger(probe.retryAtMs)
    ) {
      if (probe !== null) changed = true;
      this.activeRoom.playbackDurationProbe = null;
    } else if (
      probe.notFoundAtMs !== undefined &&
      (identity.mediaKind !== 'youtube' ||
        !isSafeNonNegativeInteger(probe.notFoundAtMs) ||
        probe.notFoundAtMs > Date.now())
    ) {
      // A malformed confirmation only restarts the two-answer rule; it never
      // invalidates the probe or counts toward a skip.
      delete probe.notFoundAtMs;
      changed = true;
    }
    this.playbackAuthorityMigrationPending = this.playbackAuthorityMigrationPending || changed;
  }

  playbackDurationIdentity(playback = this.activeRoom.playback): PlaybackDurationIdentity | null {
    if (!playback.queueItemId || playback.state === 'idle') return null;
    const item = this.activeRoom.playlist.find((row) => row.queueItemId === playback.queueItemId);
    if (!item) return null;
    if (item.source.kind === 'pro-r2') {
      return {
        queueItemId: item.queueItemId,
        mediaKind: 'file',
        assetId: item.source.assetId,
        assetVersion: item.source.version,
        byteLength: item.source.byteLength,
      };
    }
    if (playback.youtubeVideoId === null || playback.youtubeSubIndex === null) return null;
    return {
      queueItemId: item.queueItemId,
      mediaKind: 'youtube',
      youtubeVideoId: playback.youtubeVideoId,
      youtubeSubIndex: playback.youtubeSubIndex,
    };
  }

  /** A file or a video of known length. A live cannot go back to its start. */
  canStartAgain(playback: PlaybackState): boolean {
    const identity = this.playbackDurationIdentity(playback);
    if (!identity || !this.playbackDurationIdentityExists(identity)) return false;
    if (identity.mediaKind === 'file') return true;
    const evidence = this.activeRoom.playbackDurations[playbackDurationIdentityKey(identity)];
    return typeof evidence?.durationSeconds === 'number';
  }

  playbackDurationIdentityExists(identity: PlaybackDurationIdentity) {
    const item = this.activeRoom.playlist.find((row) => row.queueItemId === identity.queueItemId);
    if (!item) return false;
    if (identity.mediaKind === 'file') {
      return (
        item.source.kind === 'pro-r2' &&
        item.source.assetId === identity.assetId &&
        item.source.version === identity.assetVersion &&
        item.source.byteLength === identity.byteLength
      );
    }
    if (item.source.kind !== 'youtube') return false;
    if (item.source.videoIds)
      return item.source.videoIds[identity.youtubeSubIndex] === identity.youtubeVideoId;
    if (!item.source.playlistId)
      return identity.youtubeSubIndex === 0 && item.source.videoId === identity.youtubeVideoId;
    // Legacy playlist rows have no complete manifest. Only a currently accepted
    // target may supply the occurrence identity; a cached row cannot invent it.
    return [this.activeRoom.playback, this.activeRoom.pendingPlaybackTransition?.target].some(
      (target) =>
        target?.queueItemId === identity.queueItemId &&
        target.youtubeVideoId === identity.youtubeVideoId &&
        target.youtubeSubIndex === identity.youtubeSubIndex,
    );
  }

  desiredPlaybackDurationIdentity() {
    if (
      this.activeRoom.status !== 'active' ||
      this.activeRoom.runtime !== 'awake' ||
      this.activeRoom.systemAudio.status !== 'idle' ||
      Object.keys(this.activeRoom.presence.participants).length === 0
    )
      return null;
    const playback = this.activeRoom.pendingPlaybackTransition?.target ?? this.activeRoom.playback;
    return playback.state === 'playing' ? this.playbackDurationIdentity(playback) : null;
  }

  durationAsset(identity: Extract<PlaybackDurationIdentity, { mediaKind: 'file' }>) {
    const asset = this.activeRoom.assets[identity.assetId];
    return asset?.status === 'ready' &&
      !asset.deletionPending &&
      asset.version === identity.assetVersion &&
      asset.byteLength === identity.byteLength &&
      asset.roomGeneration === this.activeRoom.roomGeneration
      ? asset
      : null;
  }

  assetDurationEvidence(asset: RoomAsset): AssetDurationEvidence | null {
    const raw = asset.duration;
    return raw &&
      isRecord(raw) &&
      raw.assetVersion === asset.version &&
      raw.byteLength === asset.byteLength &&
      raw.roomGeneration === asset.roomGeneration &&
      asset.roomGeneration === this.activeRoom.roomGeneration &&
      isFiniteNumber(raw.durationSeconds) &&
      raw.durationSeconds > 0 &&
      raw.durationSeconds <= MEDIA_MAX_DURATION_SECONDS &&
      isSafeNonNegativeInteger(raw.checkedAtMs) &&
      // Server lengths from an older reader, and client-supplied 'upload'
      // lengths (8.9.5-8.10.0), may be too short: treat them as absent so a
      // current server read replaces them. Decoded controller lengths stay.
      (raw.source === 'controller' ||
        (raw.source === 'server' && raw.reader === PRO_ROOM_FILE_DURATION_READER))
      ? raw
      : null;
  }

  /** Current-reader server length that bounds later controller reports. */
  measuredAssetDurationSeconds(evidence: AssetDurationEvidence | null) {
    const measured =
      evidence?.source === 'controller'
        ? evidence.reader === PRO_ROOM_FILE_DURATION_READER
          ? evidence.measuredSeconds
          : undefined
        : evidence?.durationSeconds;
    return isFiniteNumber(measured) && measured > 0 && measured <= MEDIA_MAX_DURATION_SECONDS
      ? measured
      : null;
  }

  /**
   * The current reader has not read this asset yet: it has no trusted length,
   * or only a controller decode that still lacks a measured floor.
   */
  assetDurationProbeNeeded(asset: RoomAsset) {
    const evidence = this.assetDurationEvidence(asset);
    return (
      !evidence ||
      (evidence.source === 'controller' && evidence.reader !== PRO_ROOM_FILE_DURATION_READER)
    );
  }

  controllerDurationContradictsMeasurement(asset: RoomAsset, durationSeconds: number) {
    const measured = this.measuredAssetDurationSeconds(this.assetDurationEvidence(asset));
    return measured !== null && durationSeconds < measured * PLAYBACK_CONTROLLER_DURATION_MIN_RATIO;
  }

  storeAssetDuration(
    asset: RoomAsset,
    durationSeconds: number,
    source: PlaybackDurationEvidence['source'],
    nowMs = Date.now(),
  ) {
    const previous = this.assetDurationEvidence(asset);
    const measuredSeconds = this.measuredAssetDurationSeconds(previous);
    // A server length, or the floor a controller value inherits from it,
    // carries the reader version that measured it.
    const reader = { reader: PRO_ROOM_FILE_DURATION_READER };
    if (
      source === 'server' &&
      previous?.source === 'controller' &&
      previous.durationSeconds >= durationSeconds * PLAYBACK_CONTROLLER_DURATION_MIN_RATIO
    ) {
      // A measurement after a decode it confirms becomes that decode's floor.
      if (measuredSeconds === durationSeconds) return false;
      return this.replaceAssetDuration(asset, {
        ...this.assetDurationIdentity(asset),
        durationSeconds: previous.durationSeconds,
        checkedAtMs: previous.checkedAtMs,
        source: 'controller',
        measuredSeconds: durationSeconds,
        ...reader,
      });
    }
    if (
      previous &&
      // A decode far below a later measurement is refused retroactively, as
      // it would have been on arrival: the measurement replaces it.
      !(source === 'server' && previous.source === 'controller') &&
      (durationSourcePriority(previous.source) > durationSourcePriority(source) ||
        (source === 'controller' &&
          this.controllerDurationContradictsMeasurement(asset, durationSeconds)) ||
        (previous.source === source &&
          (previous.checkedAtMs > nowMs || previous.durationSeconds === durationSeconds)))
    )
      return false;
    // A controller value keeps the floor, or the unknown result, of the
    // current reader's earlier read of this asset.
    const probed = previous?.source === 'server' || previous?.reader === reader.reader;
    return this.replaceAssetDuration(asset, {
      ...this.assetDurationIdentity(asset),
      durationSeconds,
      checkedAtMs: nowMs,
      source,
      ...(source === 'server'
        ? reader
        : probed
          ? { ...(measuredSeconds === null ? {} : { measuredSeconds }), ...reader }
          : {}),
    });
  }

  /** The current reader found no length for an asset only a controller decoded. */
  markAssetDurationProbed(asset: RoomAsset) {
    const previous = this.assetDurationEvidence(asset);
    if (previous?.source !== 'controller' || previous.reader === PRO_ROOM_FILE_DURATION_READER)
      return false;
    return this.replaceAssetDuration(asset, {
      ...this.assetDurationIdentity(asset),
      durationSeconds: previous.durationSeconds,
      checkedAtMs: previous.checkedAtMs,
      source: 'controller',
      reader: PRO_ROOM_FILE_DURATION_READER,
    });
  }

  assetDurationIdentity(asset: RoomAsset) {
    return {
      assetVersion: asset.version,
      byteLength: asset.byteLength,
      roomGeneration: asset.roomGeneration,
    };
  }

  replaceAssetDuration(asset: RoomAsset, evidence: AssetDurationEvidence) {
    const before = asset.duration;
    asset.duration = evidence;
    // Optional timing evidence must never make a previously valid room unloadable
    // or consume the headroom needed by an unrelated authoritative mutation.
    if (serializedCoreStateByteLength(this.activeRoom) > STATE_MAX_BYTES - 8 * 1024) {
      if (before === undefined) delete asset.duration;
      else asset.duration = before;
      return false;
    }
    return true;
  }

  /**
   * The desired file when its only length is a controller decode the current
   * reader has not read (8.10.0 stored such decodes without a floor).
   */
  unmeasuredControllerAsset(identity = this.desiredPlaybackDurationIdentity()) {
    if (identity?.mediaKind !== 'file') return null;
    const asset = this.durationAsset(identity);
    const evidence = asset && this.assetDurationEvidence(asset);
    return asset &&
      evidence?.source === 'controller' &&
      evidence.reader !== PRO_ROOM_FILE_DURATION_READER
      ? asset
      : null;
  }

  assetDurationReadKey(asset: RoomAsset) {
    return `${asset.assetId}:${asset.version}:${asset.byteLength}:${asset.roomGeneration}`;
  }

  /** A read with no answer: queue it again on FILE_DURATION_READ_RETRY_MS. */
  deferAssetDurationRead(read: string, nowMs: number) {
    const attempts = this.assetDurationReads.get(read)?.attempts ?? 0;
    this.assetDurationReads.set(read, {
      retryAtMs: nowMs + fileDurationReadRetryDelayMs(attempts),
      attempts: Math.min(attempts + 1, FILE_DURATION_READ_RETRY_MS.length - 1),
    });
  }

  enqueueAssetDurationProbe(asset: RoomAsset) {
    if (!this.assetDurationProbeNeeded(asset)) return false;
    const before = this.activeRoom.pendingAssetDurationProbes;
    const queue = before ?? [];
    if (queue.includes(asset.assetId) || queue.length >= ASSET_MAX_ITEMS) return false;
    this.activeRoom.pendingAssetDurationProbes = [...queue, asset.assetId];
    if (serializedCoreStateByteLength(this.activeRoom) > STATE_MAX_BYTES - 8 * 1024) {
      if (before === undefined) delete this.activeRoom.pendingAssetDurationProbes;
      else this.activeRoom.pendingAssetDurationProbes = before;
      return false;
    }
    return true;
  }

  storePlaybackDurationEvidence(
    identity: PlaybackDurationIdentity,
    durationSeconds: number | null,
    source: PlaybackDurationEvidence['source'],
    nowMs = Date.now(),
  ) {
    if (identity.mediaKind === 'file' && durationSeconds !== null) {
      const asset = this.durationAsset(identity);
      if (asset) {
        // A refused controller report must not reach the queue cache either;
        // the cache then mirrors the measured asset evidence it contradicted.
        const refused =
          source === 'controller' &&
          this.controllerDurationContradictsMeasurement(asset, durationSeconds);
        const stored = !refused && this.storeAssetDuration(asset, durationSeconds, source, nowMs);
        const best = this.assetDurationEvidence(asset);
        if (
          best &&
          (stored ||
            refused ||
            durationSourcePriority(best.source) > durationSourcePriority(source) ||
            (best.source === source && best.checkedAtMs > nowMs))
        ) {
          durationSeconds = best.durationSeconds;
          source = best.source;
          nowMs = best.checkedAtMs;
        }
      }
    }
    const key = playbackDurationIdentityKey(identity);
    const entries = Object.entries(this.activeRoom.playbackDurations)
      .filter(([existingKey]) => existingKey !== key)
      .sort((left, right) => left[1].checkedAtMs - right[1].checkedAtMs);
    while (entries.length >= PLAYBACK_DURATION_CACHE_MAX_ITEMS) {
      const oldest = entries.shift();
      if (oldest) delete this.activeRoom.playbackDurations[oldest[0]];
    }
    this.activeRoom.playbackDurations[key] = {
      identity,
      durationSeconds,
      checkedAtMs: nowMs,
      source,
      // Every server file length reaching the cache was read (or re-read
      // through asset evidence) by this Worker's reader.
      ...(identity.mediaKind === 'file' && source === 'server'
        ? { reader: PRO_ROOM_FILE_DURATION_READER }
        : {}),
    };
    if (
      this.activeRoom.playbackDurationProbe &&
      playbackDurationIdentityKey(this.activeRoom.playbackDurationProbe.identity) === key
    ) {
      this.activeRoom.playbackDurationProbe = null;
    }
  }

  /** A cached controller decode that a later measurement of its asset refuted. */
  refutedPlaybackDuration(evidence: PlaybackDurationEvidence) {
    if (
      evidence.identity.mediaKind !== 'file' ||
      evidence.source !== 'controller' ||
      evidence.durationSeconds === null
    )
      return false;
    const asset = this.durationAsset(evidence.identity);
    return (
      asset !== null &&
      this.controllerDurationContradictsMeasurement(asset, evidence.durationSeconds)
    );
  }

  reconcilePlaybackDurationProbe(nowMs = Date.now()) {
    let changed = false;
    for (const [key, evidence] of Object.entries(this.activeRoom.playbackDurations)) {
      if (this.refutedPlaybackDuration(evidence)) {
        // The occurrence is rebuilt below from the asset's measured length.
        delete this.activeRoom.playbackDurations[key];
        changed = true;
        continue;
      }
      if (evidence.identity.mediaKind === 'file' && evidence.durationSeconds !== null) {
        const asset = this.durationAsset(evidence.identity);
        if (asset)
          changed =
            this.storeAssetDuration(
              asset,
              evidence.durationSeconds,
              evidence.source,
              evidence.checkedAtMs,
            ) || changed;
      }
      if (!this.playbackDurationIdentityExists(evidence.identity)) {
        delete this.activeRoom.playbackDurations[key];
        changed = true;
      }
    }
    const identity = this.desiredPlaybackDurationIdentity();
    const key = identity ? playbackDurationIdentityKey(identity) : null;
    if (identity?.mediaKind === 'file' && key) {
      const asset = this.durationAsset(identity);
      const durable = asset && this.assetDurationEvidence(asset);
      const cached = this.activeRoom.playbackDurations[key];
      if (
        durable &&
        (!cached ||
          durationSourcePriority(durable.source) > durationSourcePriority(cached.source) ||
          (durable.source === cached.source && durable.checkedAtMs >= cached.checkedAtMs)) &&
        (!cached ||
          cached.durationSeconds !== durable.durationSeconds ||
          cached.source !== durable.source)
      ) {
        this.storePlaybackDurationEvidence(
          identity,
          durable.durationSeconds,
          durable.source,
          durable.checkedAtMs,
        );
        changed = true;
      }
      // A decode without a current-reader measurement (8.10.0 kept none) is
      // otherwise read only when a controller reports it again. Queue one
      // bounded read for the playing or target file only, not as a sweep. An
      // answer is final for this instance. A read that got no answer, or that
      // the queue refused or lost to a rolled-back write, is queued again on
      // FILE_DURATION_READ_RETRY_MS (5 s, 30 s, then every 5 minutes; the alarm
      // wakes an idle room for it), never at once on the next persist.
      const unmeasured = this.unmeasuredControllerAsset(identity);
      if (unmeasured) {
        const read = this.assetDurationReadKey(unmeasured);
        const memo = this.assetDurationReads.get(read);
        if (this.fileDurationQueuedForRegistration(unmeasured.assetId)) {
          // Queued, perhaps by a decode report: its completion decides.
          this.assetDurationReads.set(read, { retryAtMs: Infinity, attempts: memo?.attempts ?? 0 });
        } else if (memo?.retryAtMs === Infinity) {
          this.deferAssetDurationRead(read, nowMs);
        } else if (!memo || nowMs >= memo.retryAtMs) {
          if (this.enqueueAssetDurationProbe(unmeasured)) {
            this.assetDurationReads.set(read, {
              retryAtMs: Infinity,
              attempts: memo?.attempts ?? 0,
            });
            changed = true;
          } else this.deferAssetDurationRead(read, nowMs);
        }
      }
    }
    const evidence = key ? this.activeRoom.playbackDurations[key] : null;
    const fresh = evidence && playbackDurationEvidenceExpiresAtMs(evidence) > nowMs;
    // A removed or replaced probe leaves any memory-held backoff in place: it
    // applies only to the exact stored probe it shadows (identity, attempts and
    // retry time), so a fresh probe starts its own schedule, while a refused
    // command that restores the stored probe also keeps its backoff.
    if (!identity || fresh) {
      if (this.activeRoom.playbackDurationProbe) changed = true;
      this.activeRoom.playbackDurationProbe = null;
    } else if (
      !this.activeRoom.playbackDurationProbe ||
      playbackDurationIdentityKey(this.activeRoom.playbackDurationProbe.identity) !== key
    ) {
      this.activeRoom.playbackDurationProbe = { identity, attempts: 0, retryAtMs: nowMs };
      changed = true;
    }
    return changed;
  }

  /**
   * A playing YouTube video asked for a position after its end. No player can
   * prepare that, so the room treats it as this video's natural end. The two
   * seconds cover a rounded API length, as in naturalPlaybackEndAtMs.
   */
  seekPassesYouTubeEnd(playback: PlaybackState, positionSeconds: number, nowMs: number) {
    const identity = playback.state === 'playing' ? this.playbackDurationIdentity(playback) : null;
    if (identity?.mediaKind !== 'youtube' || !this.playbackDurationIdentityExists(identity)) {
      return false;
    }
    const evidence = this.activeRoom.playbackDurations[playbackDurationIdentityKey(identity)];
    return (
      !!evidence &&
      evidence.durationSeconds !== null &&
      playbackDurationEvidenceExpiresAtMs(evidence) > nowMs &&
      positionSeconds >= evidence.durationSeconds + 2
    );
  }

  naturalPlaybackEndAtMs(nowMs = Date.now()) {
    const playback = this.activeRoom.playback;
    if (
      this.activeRoom.pendingPlaybackTransition ||
      playback.state !== 'playing' ||
      playback.revision >= Number.MAX_SAFE_INTEGER ||
      this.activeRoom.status !== 'active' ||
      this.activeRoom.runtime !== 'awake' ||
      this.activeRoom.systemAudio.status !== 'idle' ||
      Object.keys(this.activeRoom.presence.participants).length === 0
    )
      return null;
    const identity = this.playbackDurationIdentity(playback);
    const evidence = identity
      ? this.activeRoom.playbackDurations[playbackDurationIdentityKey(identity)]
      : null;
    if (!identity || !evidence || !this.playbackDurationIdentityExists(identity)) return null;
    if (playbackDurationEvidenceExpiresAtMs(evidence) <= nowMs) return null;
    if (this.refutedPlaybackDuration(evidence)) return null;
    // The YouTube API duration may be rounded. Never schedule before the real
    // endpoint; native ENDED may still settle the exact boundary sooner.
    const graceMs = identity.mediaKind === 'file' && evidence.source === 'controller' ? 0 : 2_000;
    const deadline =
      evidence.durationSeconds === null
        ? playback.updatedAtMs
        : Math.ceil(
            playback.updatedAtMs +
              Math.max(0, evidence.durationSeconds - playback.positionSeconds) * 1_000 +
              graceMs,
          );
    if (!Number.isSafeInteger(deadline)) return null;
    // A refused advance applies only to the exact checkpoint it was tried on;
    // any committed playback change (seek, select, pause) supersedes it.
    const retry = this.naturalAdvanceRetry;
    return retry &&
      retry.revision === playback.revision &&
      retry.updatedAtMs === playback.updatedAtMs &&
      retry.retryAtMs > deadline
      ? retry.retryAtMs
      : deadline;
  }

  /**
   * Count one skipped occurrence. True when the whole queue was passed over: a
   * repeat-all queue of inaccessible media must not circulate forever. Count
   * occurrences (including duplicate playlist video IDs), and stop after one
   * uninterrupted pass without any playable media completion.
   */
  countUnavailableSkip() {
    this.activeRoom.automaticUnavailableSkips += 1;
    const occurrenceCount = this.activeRoom.playlist.reduce(
      (total, item) =>
        total +
        (item.source.kind === 'youtube' && item.source.videoIds ? item.source.videoIds.length : 1),
      0,
    );
    return this.activeRoom.automaticUnavailableSkips >= Math.max(1, occurrenceCount);
  }

  /** Nothing in the queue plays. The room stops, and the next round is a first one. */
  stopAfterFullPass(nowMs: number) {
    const idle = this.targetPlayback(null, 'idle', 0, nowMs);
    if (!idle) return null;
    delete this.activeRoom.previousWalk;
    delete this.activeRoom.laterRoundRows;
    return this.directPlaybackCommit(idle, nowMs);
  }

  /**
   * Note one device's report, and say whether the room goes on without the
   * media. A video is passed over once every device that may control playback
   * reported it, a file once every device in the room did. Until then the
   * others keep playing it.
   */
  noteUnavailableReport(mediaKind: 'file' | 'youtube', incarnationId: string) {
    const revision = this.activeRoom.playback.revision;
    if (this.unavailableReports?.revision !== revision) {
      this.unavailableReports = { revision, incarnations: new Set() };
    }
    const reported = this.unavailableReports.incarnations;
    reported.add(incarnationId);
    const participants = Object.values(this.activeRoom.presence.participants);
    const controllers = participants.filter((participant) => {
      const session = this.activeRoom.sessions[participant.sessionHash];
      return session !== undefined && this.sessionHasPermission(session, 'playback.control');
    });
    return (
      controllers.length > 0 &&
      (mediaKind === 'file' ? participants : controllers).every((participant) =>
        reported.has(participant.presenceIncarnationId),
      )
    );
  }

  advanceCompletedPlayback(nowMs = Date.now()) {
    const deadline = this.naturalPlaybackEndAtMs(nowMs);
    if (deadline === null || deadline > nowMs) return null;
    const playback = this.activeRoom.playback;
    const identity = this.playbackDurationIdentity(playback);
    if (!identity) return null;
    const evidence = this.activeRoom.playbackDurations[playbackDurationIdentityKey(identity)];
    if (!evidence) return null;
    if (evidence.durationSeconds === null) {
      if (this.countUnavailableSkip()) return this.stopAfterFullPass(nowMs);
    } else {
      this.activeRoom.automaticUnavailableSkips = 0;
    }
    const result = this.applyPlaybackAuthorityCommand(
      {
        type: evidence.durationSeconds === null ? 'unavailable' : 'ended',
        baseRevision: playback.revision,
        queueItemId: identity.queueItemId,
        mediaKind: identity.mediaKind,
        observedPositionSeconds: playbackPositionAt(playback, nowMs),
        durationSeconds: evidence.durationSeconds,
        ...(identity.mediaKind === 'youtube'
          ? { youtubeVideoId: identity.youtubeVideoId, youtubeSubIndex: identity.youtubeSubIndex }
          : {}),
      },
      nowMs,
      null,
      true,
    );
    if (!result.error) return result;
    // The advance was refused. End accurately rather than repeatedly waking the
    // alarm or claiming playback continues.
    const target = this.targetPlayback(
      playback.queueItemId,
      'paused',
      evidence.durationSeconds ?? playbackPositionAt(playback, nowMs),
      nowMs,
      identity.mediaKind === 'youtube'
        ? { youtubeVideoId: identity.youtubeVideoId, youtubeSubIndex: identity.youtubeSubIndex }
        : null,
    );
    return target ? this.directPlaybackCommit(target, nowMs) : null;
  }

  // Duration reads (registry RO-08): the registration and playback probes share one R2
  // slot (RO-32). Each completion keeps its own guarded restart, so one that stores
  // nothing (maintenance, a changed generation) never starts its read again.

  /** The R2 slot is taken: a registration read, or a playback read of a file. */
  fileDurationReadInFlight() {
    return this.assetDurationLookup !== null || this.playbackDurationLookup?.mediaKind === 'file';
  }

  /** The registration queue owns this asset, read or not; playback yields to it. */
  fileDurationQueuedForRegistration(assetId: string) {
    return this.activeRoom.pendingAssetDurationProbes?.includes(assetId) === true;
  }

  /** The playback probe cannot start: its own slot or, for a file, the R2 slot is taken. */
  playbackDurationProbeBlocked(probe: PlaybackDurationProbe) {
    return (
      this.playbackDurationLookup !== null ||
      (probe.identity.mediaKind === 'file' &&
        (this.fileDurationReadInFlight() ||
          this.fileDurationQueuedForRegistration(probe.identity.assetId)))
    );
  }

  /** The plain start after every persist and in the alarm: playback first. */
  startDurationWork() {
    this.startPlaybackDurationProbe();
    this.startAssetDurationProbe();
  }

  /**
   * The one duration alarm candidate: a YouTube length's expiry, the playback probe's
   * retry (a blocked probe waits for the watchdog), an unanswered decode read, and a queued
   * registration read (next tick, or the watchdog while any lookup is in flight).
   */
  durationWorkAlarmAtMs(nowMs: number) {
    const identity = this.desiredPlaybackDurationIdentity();
    const evidence =
      identity?.mediaKind === 'youtube'
        ? this.activeRoom.playbackDurations[playbackDurationIdentityKey(identity)]
        : null;
    const expiresAtMs = evidence ? playbackDurationEvidenceExpiresAtMs(evidence) : null;
    const watchdogAtMs = nowMs + PLAYBACK_DURATION_PROBE_WATCHDOG_MS;
    const probe = this.activeRoom.playbackDurationProbe;
    const unmeasured = this.unmeasuredControllerAsset();
    return earliestAlarmAtMs(
      [
        expiresAtMs !== null && expiresAtMs > nowMs ? expiresAtMs : null,
        probe &&
          (this.playbackDurationProbeBlocked(probe)
            ? Math.max(this.playbackDurationProbeRetryAtMs(probe), watchdogAtMs)
            : this.playbackDurationProbeRetryAtMs(probe)),
        unmeasured && this.assetDurationReads.get(this.assetDurationReadKey(unmeasured))?.retryAtMs,
        this.activeRoom.pendingAssetDurationProbes?.length
          ? this.assetDurationLookup || this.playbackDurationLookup
            ? watchdogAtMs
            : nowMs + 1
          : null,
      ],
      nowMs,
    );
  }

  startAssetDurationProbe() {
    const queue = this.room?.pendingAssetDurationProbes;
    if (!queue?.length || this.fileDurationReadInFlight()) return;
    const desired = this.desiredPlaybackDurationIdentity();
    const assetId =
      desired?.mediaKind === 'file' && queue.includes(desired.assetId) ? desired.assetId : queue[0];
    if (!assetId) return;
    const asset = this.activeRoom.assets[assetId];
    const roomGeneration = this.activeRoom.roomGeneration;
    const objectKey = asset?.objectKey;
    const version = asset?.version;
    const byteLength = asset?.byteLength;
    const read = asset ? this.assetDurationReadKey(asset) : null;
    let finished = false;
    const lookup = (async () => {
      let duration: number | null = null;
      // The reader answered: a length, or no trustworthy one in these bytes.
      // A failed object read or the lookup deadline is no answer.
      let answered = false;
      if (
        asset?.status === 'ready' &&
        !asset.deletionPending &&
        asset.roomGeneration === roomGeneration &&
        this.env.PRO_MEDIA_BUCKET &&
        this.assetDurationProbeNeeded(asset)
      ) {
        try {
          duration = await readProRoomFileDuration(
            this.env.PRO_MEDIA_BUCKET,
            asset.objectKey,
            asset.byteLength,
          );
          answered = true;
        } catch {
          // No answer: the evidence stays as it was for a later report.
        }
      }
      // Background work waits for a maintenance read only outside the queue;
      // inside it, the newest settled answer decides without waiting.
      if ((await readServiceMaintenance(this.env)).enabled) return;
      await this.withMutation(async () => {
        if (
          !this.room ||
          this.activeRoom.roomGeneration !== roomGeneration ||
          !this.activeRoom.pendingAssetDurationProbes?.includes(assetId)
        )
          return;
        if (readSettledServiceMaintenance(this.env).enabled) return;
        // Before this completion's persist reconciles: playback may queue a
        // read with no answer again only after a backoff.
        if (!answered && read) this.deferAssetDurationRead(read, Date.now());
        await this.withStateCapacityRollback(
          async () => {
            const current = this.activeRoom.assets[assetId];
            if (
              current?.status === 'ready' &&
              !current.deletionPending &&
              current.roomGeneration === roomGeneration &&
              current.objectKey === objectKey &&
              current.version === version &&
              current.byteLength === byteLength
            ) {
              if (
                isFiniteNumber(duration) &&
                duration > 0 &&
                duration <= MEDIA_MAX_DURATION_SECONDS
              )
                this.storeAssetDuration(current, duration, 'server');
              // A decoded length keeps working without a floor; do not read
              // the same unsupported object again on every later report. A
              // failed read is not recorded, so a later report reads again.
              else if (answered) this.markAssetDurationProbed(current);
            }
            // One bounded registration attempt. Unsupported headers remain unknown;
            // a later controller decode or active playback probe can fill the gap.
            this.activeRoom.pendingAssetDurationProbes = (
              this.activeRoom.pendingAssetDurationProbes ?? []
            ).filter((id) => id !== assetId);
            await this.persist();
            finished = true;
          },
          { rollbackStorageFailure: true },
        );
      });
    })()
      .catch(() => undefined)
      .finally(() => {
        if (this.assetDurationLookup?.assetId === assetId) this.assetDurationLookup = null;
        if (finished)
          void this.withMutation(() => {
            this.startPlaybackDurationProbe();
            this.startAssetDurationProbe();
          }).catch(() => undefined);
      });
    this.assetDurationLookup = { assetId, promise: lookup };
    this.state.waitUntil?.(lookup);
  }

  /**
   * The probe's stored retry time, or a later one held after a refused write.
   * The held time applies only to the exact stored probe it could not update;
   * a probe recreated for the same occurrence starts its own schedule.
   */
  playbackDurationProbeRetryAtMs(probe: PlaybackDurationProbe) {
    const retry = this.playbackDurationRetry;
    return retry &&
      retry.key === playbackDurationIdentityKey(probe.identity) &&
      retry.attempts === probe.attempts &&
      retry.probeRetryAtMs === probe.retryAtMs &&
      retry.retryAtMs > probe.retryAtMs
      ? retry.retryAtMs
      : probe.retryAtMs;
  }

  startPlaybackDurationProbe() {
    const probe = this.room?.playbackDurationProbe;
    if (
      !probe ||
      this.playbackDurationProbeRetryAtMs(probe) > Date.now() ||
      this.playbackDurationProbeBlocked(probe)
    )
      return;
    const identity = structuredClone(probe.identity);
    const key = playbackDurationIdentityKey(identity);
    const roomGeneration = this.activeRoom.roomGeneration;
    const sourceAsset =
      identity.mediaKind === 'file' ? this.activeRoom.assets[identity.assetId] : null;
    const objectKey =
      identity.mediaKind === 'file' &&
      sourceAsset?.status === 'ready' &&
      !sourceAsset.deletionPending &&
      sourceAsset.version === identity.assetVersion &&
      sourceAsset.byteLength === identity.byteLength &&
      sourceAsset.roomGeneration === roomGeneration
        ? sourceAsset.objectKey
        : null;
    // Metadata I/O is outside the room mutation lane. A slow provider cannot
    // block joins, pause/seek, heartbeats or an ordinary authority command.
    const lookup = (async () => {
      let durationSeconds: number | null = null;
      let unplayable = false;
      // Only a provider "not found" answer counts toward a confirmed skip. A
      // failed lookup carries no answer: it neither counts nor clears one.
      let notFound = false;
      let unanswered = false;
      // Every unresolved YouTube answer costs provider quota. Back off live,
      // unavailable and repeatedly failed lookups exponentially up to 15 minutes.
      let retryMs = Math.min(
        PLAYBACK_DURATION_YOUTUBE_RETRY_MAX_MS,
        PLAYBACK_DURATION_UNKNOWN_RETRY_MS * 2 ** Math.min(probe.attempts, 4),
      );
      let diagnostic: string | null = null;
      try {
        if (identity.mediaKind === 'file') {
          // A failed read or the lookup deadline throws: it is retried like a
          // failed metadata lookup, after 5 s and 30 s, not as an unknown file.
          durationSeconds =
            objectKey && this.env.PRO_MEDIA_BUCKET
              ? await readProRoomFileDuration(
                  this.env.PRO_MEDIA_BUCKET,
                  objectKey,
                  identity.byteLength,
                )
              : null;
          retryMs = PLAYBACK_DURATION_FILE_RETRY_MS;
          if (durationSeconds === null) diagnostic = 'FILE_DURATION_UNAVAILABLE';
        } else {
          const result = await resolveProYouTubeDuration(this.env, identity.youtubeVideoId);
          if (result.kind === 'finite') durationSeconds = result.durationSeconds;
          unplayable = result.kind === 'unplayable';
          notFound = result.kind === 'unavailable' && result.reason === 'not-found';
          unanswered = result.kind === 'retry';
          if (result.kind === 'unavailable') diagnostic = 'YOUTUBE_METADATA_UNAVAILABLE';
          if (result.kind === 'retry') diagnostic = 'YOUTUBE_METADATA_RETRY';
        }
      } catch {
        unanswered = true;
        if (identity.mediaKind === 'file') retryMs = fileDurationReadRetryDelayMs(probe.attempts);
        diagnostic = 'METADATA_LOOKUP_FAILED';
      }
      // A failed YouTube lookup is not an answer about the video. Keep the quick
      // first retries so one transient provider error does not leave the track
      // without a deadline for minutes; repeated failures join the backoff.
      const youtubeQuickRetryMs = PLAYBACK_DURATION_YOUTUBE_QUICK_RETRY_MS[probe.attempts];
      if (identity.mediaKind === 'youtube' && unanswered && youtubeQuickRetryMs !== undefined)
        retryMs = youtubeQuickRetryMs;
      // Background work waits for a maintenance read only outside the queue;
      // inside it, the newest settled answer decides without waiting.
      if ((await readServiceMaintenance(this.env)).enabled) return;
      await this.withMutation(async () => {
        if (!this.room || this.activeRoom.roomGeneration !== roomGeneration) return;
        const currentProbe = this.activeRoom.playbackDurationProbe;
        const currentAsset = identity.mediaKind === 'file' ? this.durationAsset(identity) : null;
        const matchesAsset = currentAsset && currentAsset.objectKey === objectKey;
        // A file whose asset failed the identity check at lookup start read no
        // bytes and has no evidence to store, but still owes the queue its
        // retry backoff; otherwise the overdue probe re-arms the alarm at once.
        const appliesToQueue =
          currentProbe &&
          playbackDurationIdentityKey(currentProbe.identity) === key &&
          this.playbackDurationIdentityExists(identity) &&
          (identity.mediaKind === 'youtube' || matchesAsset || objectKey === null);
        const appliesToAsset =
          matchesAsset &&
          isFiniteNumber(durationSeconds) &&
          durationSeconds > 0 &&
          durationSeconds <= MEDIA_MAX_DURATION_SECONDS;
        if (!appliesToQueue && !appliesToAsset) return;
        if (readSettledServiceMaintenance(this.env).enabled) return;
        const applied = await this.withStateCapacityRollback(
          async () => {
            const nowMs = Date.now();
            if (appliesToAsset && currentAsset && durationSeconds !== null)
              this.storeAssetDuration(currentAsset, durationSeconds, 'server', nowMs);
            const firstNotFoundAtMs = currentProbe?.notFoundAtMs;
            const confirmedNotFound =
              notFound &&
              firstNotFoundAtMs !== undefined &&
              nowMs - firstNotFoundAtMs >= PLAYBACK_DURATION_NOT_FOUND_CONFIRM_MS;
            if (
              appliesToQueue &&
              (unplayable ||
                confirmedNotFound ||
                (isFiniteNumber(durationSeconds) &&
                  durationSeconds > 0 &&
                  durationSeconds <= MEDIA_MAX_DURATION_SECONDS))
            ) {
              this.storePlaybackDurationEvidence(identity, durationSeconds, 'server', nowMs);
            } else if (appliesToQueue) {
              // Live/unknown/unavailable is not authority to skip a track. Retry
              // metadata without accepting ordinary members' declared duration.
              // A first "not found" stays durable until a second, separate
              // answer confirms it; any other provider answer withdraws it.
              const notFoundAtMs = notFound
                ? (firstNotFoundAtMs ?? nowMs)
                : unanswered
                  ? firstNotFoundAtMs
                  : undefined;
              delete this.activeRoom.playbackDurations[key];
              this.activeRoom.playbackDurationProbe = {
                identity,
                attempts: Math.min(100, probe.attempts + 1),
                retryAtMs: nowMs + retryMs,
                ...(notFoundAtMs === undefined ? {} : { notFoundAtMs }),
              };
            }
            await this.persist();
            if (
              appliesToQueue &&
              diagnostic &&
              probe.attempts === 0 &&
              (identity.mediaKind === 'file' || this.env.PRO_YOUTUBE_METADATA)
            ) {
              console.warn('[PRO Playback] Automatic completion metadata unavailable', {
                mediaKind: identity.mediaKind,
                reason: diagnostic,
              });
            }
            return true;
          },
          { rollbackStorageFailure: true },
        );
        if (!appliesToQueue) return;
        if (applied === true) {
          this.playbackDurationRetry = null;
          return;
        }
        // Room state capacity refused the answer. The queue still owes its
        // backoff; otherwise the overdue probe repeats this lookup, and a full
        // core rewrite, on every watchdog. Record the attempt alone: no
        // evidence, and only a not-found answer that was already stored and
        // that this answer did not withdraw (it was "not found" or none).
        // Instance memory holds the same backoff for the stored probe in case
        // even that is refused.
        const retryAtMs = Date.now() + retryMs;
        await this.withStateCapacityRollback(
          async () => {
            const current = this.activeRoom.playbackDurationProbe;
            if (!current || playbackDurationIdentityKey(current.identity) !== key) return;
            this.playbackDurationRetry = {
              key,
              attempts: current.attempts,
              probeRetryAtMs: current.retryAtMs,
              retryAtMs,
            };
            this.activeRoom.playbackDurationProbe = {
              identity: current.identity,
              attempts: Math.min(100, probe.attempts + 1),
              retryAtMs,
              ...(current.notFoundAtMs !== undefined && (notFound || unanswered)
                ? { notFoundAtMs: current.notFoundAtMs }
                : {}),
            };
            await this.persist();
          },
          { rollbackStorageFailure: true },
        );
      });
    })()
      .catch(() => undefined)
      .finally(() => {
        if (this.playbackDurationLookup?.key === key) this.playbackDurationLookup = null;
        // A selection made while this lookup was pending may already have its
        // own durable probe. Start it immediately instead of waiting its watchdog.
        void this.withMutation(() => {
          const nextProbe = this.room?.playbackDurationProbe;
          if (nextProbe && playbackDurationIdentityKey(nextProbe.identity) !== key)
            this.startPlaybackDurationProbe();
          this.startAssetDurationProbe();
        }).catch(() => undefined);
      });
    this.playbackDurationLookup = { key, mediaKind: identity.mediaKind, promise: lookup };
    this.state.waitUntil?.(lookup);
  }

  /**
   * RO-07 load normalizer: drops a record outside the frozen shapes or a playback record
   * of another epoch, so it runs after normalizeLoadedPlaybackAuthority (an epoch writer).
   */
  normalizeLoadedSignalingOutbox() {
    if (!this.room) return;
    const raw = this.activeRoom.pendingPlaybackBroadcasts;
    const normalized = normalizeStoredPlaybackBroadcasts(raw, this.activeRoom);
    if (JSON.stringify(raw ?? []) !== JSON.stringify(normalized)) {
      this.playbackAuthorityMigrationPending = true;
    }
    this.activeRoom.pendingPlaybackBroadcasts = normalized;
    const pending = this.activeRoom.pendingPresenceBroadcast;
    if (
      pending === undefined ||
      pending === null ||
      !hasExactKeys(pending, [
        'coordinatorEpoch',
        'presenceRevision',
        'roomRevision',
        'retryAtMs',
        'attempts',
      ]) ||
      !isSafeNonNegativeInteger(pending.coordinatorEpoch) ||
      !isSafeNonNegativeInteger(pending.presenceRevision) ||
      !isSafeNonNegativeInteger(pending.roomRevision) ||
      !Number.isSafeInteger(pending.retryAtMs) ||
      pending.retryAtMs <= 0 ||
      !isSafeNonNegativeInteger(pending.attempts) ||
      pending.attempts > SIGNALING_BROADCAST_RETRY_MAX_ATTEMPTS
    ) {
      this.activeRoom.pendingPresenceBroadcast = null;
    }
  }

  // A Worker that predates multiple playlists collects files only the active
  // playlist references. After a rollback and forward deploy, an inactive
  // item can therefore name an asset that is gone or already being deleted.
  // Such an item can never play, and once its playlist is active every edit
  // fails asset validation, so it is dropped instead (letting a stalled
  // deletion finish).
  isUnavailableFileItem(item: PlaylistItem) {
    if (item.source.kind !== 'pro-r2') return false;
    const asset = this.activeRoom.assets?.[item.source.assetId];
    return !asset || asset.status !== 'ready' || asset.deletionPending !== undefined;
  }

  normalizeLoadedPlaylistSlots() {
    const slots = this.room?.playlistSlots;
    if (!slots) return;
    for (const [slot, items] of slots.inactive.entries()) {
      const kept = items.filter((item) => !this.isUnavailableFileItem(item));
      if (kept.length === items.length) continue;
      slots.inactive[slot] = kept;
      this.playlistSlotsMigrationPending = true;
    }
  }

  normalizeLoadedAssetDeletions() {
    if (!this.room) return;
    const expectedReceipts = new Map<string, { assetId: string; request: AssetDeletionRequest }>();
    const duplicateReceiptKeys = new Set<string>();
    for (const [assetId, asset] of Object.entries(this.activeRoom.assets || {})) {
      const pending = asset.deletionPending as unknown;
      if (pending === undefined) {
        if (asset.status === 'deleting') {
          // A deleting sentinel without a usable intent cannot be executed
          // safely. Restore access non-destructively using the persisted asset
          // shape rather than guessing that its bytes should be removed.
          asset.status = isSafeNonNegativeInteger(asset.completedAtMs) ? 'ready' : 'reserved';
          this.assetDeletionMigrationPending = true;
        }
        continue;
      }
      const request = isRecord(pending) ? pending.request : undefined;
      const validRequest =
        isRecord(request) &&
        typeof request.scope === 'string' &&
        /^participant:[A-Za-z0-9][A-Za-z0-9_-]{15,127}:delete$/.test(request.scope) &&
        typeof request.key === 'string' &&
        IDEMPOTENCY_KEY_RE.test(request.key) &&
        typeof request.fingerprint === 'string' &&
        /^[A-Za-z0-9_-]{43}$/.test(request.fingerprint);
      const storedOriginalStatus = isRecord(pending) ? pending.originalStatus : undefined;
      const originalStatus =
        storedOriginalStatus === 'reserved' || storedOriginalStatus === 'ready'
          ? storedOriginalStatus
          : asset.status === 'reserved' || asset.status === 'ready'
            ? asset.status
            : null;
      const validPending =
        isRecord(pending) &&
        originalStatus !== null &&
        ['explicit', 'reservation-expired', 'orphan-gc'].includes(String(pending.reason)) &&
        isSafeNonNegativeInteger(pending.requestedAtMs) &&
        isSafeNonNegativeInteger(pending.retryAtMs) &&
        (pending.reason === 'explicit' ||
          (pending.reason === 'reservation-expired' && originalStatus === 'reserved') ||
          (pending.reason === 'orphan-gc' && originalStatus === 'ready')) &&
        ((pending.reason === 'explicit' && validRequest) ||
          (pending.reason !== 'explicit' && request === undefined)) &&
        (asset.status === 'deleting' || asset.status === originalStatus);
      if (validPending && originalStatus) {
        if (storedOriginalStatus !== originalStatus) {
          (asset.deletionPending as AssetDeletionPending).originalStatus = originalStatus;
          this.assetDeletionMigrationPending = true;
        }
        if (asset.status !== 'deleting') {
          // `deleting` is intentionally unknown to the previous Worker. Its
          // exact reserved/ready checks therefore fail closed during rollback.
          asset.status = 'deleting';
          this.assetDeletionMigrationPending = true;
        }
        if (validRequest && isRecord(request)) {
          const typedRequest: AssetDeletionRequest = {
            scope: String(request.scope),
            key: String(request.key),
            fingerprint: String(request.fingerprint),
          };
          const storageKey = `${typedRequest.scope}:${typedRequest.key}`;
          if (expectedReceipts.has(storageKey)) duplicateReceiptKeys.add(storageKey);
          else expectedReceipts.set(storageKey, { assetId, request: typedRequest });
        }
        continue;
      }
      // Older rows have no marker and future formats may add fields, so the
      // validator is deliberately additive. A genuinely malformed marker is
      // removed instead of being converted into a destructive cleanup intent:
      // deleting a referenced ready asset from corrupt metadata would be the
      // less recoverable outcome.
      const fallbackStatus =
        storedOriginalStatus === 'reserved' || storedOriginalStatus === 'ready'
          ? storedOriginalStatus
          : isSafeNonNegativeInteger(asset.completedAtMs)
            ? 'ready'
            : 'reserved';
      asset.status = fallbackStatus;
      delete asset.deletionPending;
      this.assetDeletionMigrationPending = true;
    }

    if (duplicateReceiptKeys.size > 0) {
      for (const asset of Object.values(this.activeRoom.assets)) {
        const pending = asset.deletionPending;
        const request = pending?.request;
        if (!request || !duplicateReceiptKeys.has(`${request.scope}:${request.key}`)) continue;
        asset.status = pending.originalStatus;
        delete asset.deletionPending;
        this.assetDeletionMigrationPending = true;
      }
      for (const storageKey of duplicateReceiptKeys) expectedReceipts.delete(storageKey);
    }

    for (const [storageKey, record] of Object.entries(this.activeRoom.idempotency)) {
      if (record.kind !== 'asset-delete-pending') continue;
      const expected = expectedReceipts.get(storageKey);
      if (!expected || !constantTimeEqual(record.fingerprint, expected.request.fingerprint)) {
        delete this.activeRoom.idempotency[storageKey];
        this.assetDeletionMigrationPending = true;
        continue;
      }
      const canonical = this.assetDeletePendingReceipt(expected.request);
      if (JSON.stringify(record) !== JSON.stringify(canonical)) {
        this.activeRoom.idempotency[storageKey] = canonical;
        this.assetDeletionMigrationPending = true;
      }
      expectedReceipts.delete(storageKey);
    }
    for (const [storageKey, record] of Object.entries(
      this.activeRoom.developerMutationIdempotency,
    )) {
      if (record.kind !== 'asset-delete-pending') continue;
      delete this.activeRoom.developerMutationIdempotency[storageKey];
      this.assetDeletionMigrationPending = true;
    }
    for (const { request: missingRequest } of expectedReceipts.values()) {
      try {
        const records = this.reserveIdempotencySlot(missingRequest.scope, missingRequest.key);
        records[`${missingRequest.scope}:${missingRequest.key}`] =
          this.assetDeletePendingReceipt(missingRequest);
        this.assetDeletionMigrationPending = true;
      } catch (error) {
        if (!(error instanceof RoomStateCapacityError)) throw error;
        // The marker itself remains an authoritative same-key fence. Retry
        // receipt repair after ordinary idempotency records expire.
      }
    }
  }

  async withMutation<T>(callback: () => T | Promise<T>): Promise<T> {
    let release!: () => void;
    const previous = this.mutationTail;
    this.mutationTail = new Promise<void>((resolve) => {
      release = resolve;
    });
    await previous;
    const runtimeBefore = this.room?.runtime;
    try {
      const result = await callback();
      if (runtimeBefore && this.room?.runtime !== runtimeBefore) {
        const sleeping = this.room?.runtime === 'sleeping';
        this.recordDiagnostic(sleeping ? 'room_sleep' : 'room_wake');
        if (sleeping) this.diagnostics.flush('sleep');
      }
      return result;
    } finally {
      this.diagnostics.flushIfDue();
      release();
    }
  }

  captureInMemoryState(): InMemoryCheckpoint {
    return {
      room: structuredClone(this.room),
      persistedPlaylistSignatures: new Map(this.persistedPlaylistSignatures),
      persistedSlotItemSignatures: new Map(this.persistedSlotItemSignatures),
      persistedSlotsSignature: this.persistedSlotsSignature,
      persistedPresenceLastSeenAtMs: new Map(this.persistedPresenceLastSeenAtMs),
      hasPersistedCore: this.hasPersistedCore,
      heartbeatDurabilityDirty: this.heartbeatDurabilityDirty,
      lastHeartbeatDurabilityPersistedAtMs: this.lastHeartbeatDurabilityPersistedAtMs,
      heartbeatFlushGeneration: this.heartbeatFlushGeneration,
      pendingHeartbeatFlushGeneration: this.pendingHeartbeatFlushGeneration,
      pendingHeartbeatFlushTimer: this.pendingHeartbeatFlushTimer,
      scheduledAlarmMs: this.scheduledAlarmMs,
      systemAudioMigrationPending: this.systemAudioMigrationPending,
      effectsMigrationPending: this.effectsMigrationPending,
      queueModeMigrationPending: this.queueModeMigrationPending,
      accountIdentityMigrationPending: this.accountIdentityMigrationPending,
      developerCommandMigrationPending: this.developerCommandMigrationPending,
      playbackAuthorityMigrationPending: this.playbackAuthorityMigrationPending,
      assetDeletionMigrationPending: this.assetDeletionMigrationPending,
      playlistSlotsMigrationPending: this.playlistSlotsMigrationPending,
      alarmMaintenanceDirty: this.alarmMaintenanceDirty,
      alarmMaintenanceRetryAttempt: this.alarmMaintenanceRetryAttempt,
      alarmMaintenanceRetryTimer: this.alarmMaintenanceRetryTimer,
    };
  }

  restoreInMemoryState(checkpoint: InMemoryCheckpoint) {
    if (
      this.pendingHeartbeatFlushTimer !== null &&
      this.pendingHeartbeatFlushTimer !== checkpoint.pendingHeartbeatFlushTimer
    ) {
      clearTimeout(this.pendingHeartbeatFlushTimer);
    }
    if (
      this.alarmMaintenanceRetryTimer !== null &&
      this.alarmMaintenanceRetryTimer !== checkpoint.alarmMaintenanceRetryTimer
    ) {
      clearTimeout(this.alarmMaintenanceRetryTimer);
    }
    this.room = checkpoint.room;
    this.persistedPlaylistSignatures = checkpoint.persistedPlaylistSignatures;
    this.persistedSlotItemSignatures = checkpoint.persistedSlotItemSignatures;
    this.persistedSlotsSignature = checkpoint.persistedSlotsSignature;
    this.persistedPresenceLastSeenAtMs = checkpoint.persistedPresenceLastSeenAtMs;
    this.hasPersistedCore = checkpoint.hasPersistedCore;
    this.heartbeatDurabilityDirty = checkpoint.heartbeatDurabilityDirty;
    this.lastHeartbeatDurabilityPersistedAtMs = checkpoint.lastHeartbeatDurabilityPersistedAtMs;
    this.heartbeatFlushGeneration = checkpoint.heartbeatFlushGeneration;
    this.pendingHeartbeatFlushGeneration = checkpoint.pendingHeartbeatFlushGeneration;
    this.pendingHeartbeatFlushTimer = checkpoint.pendingHeartbeatFlushTimer;
    this.scheduledAlarmMs = checkpoint.scheduledAlarmMs;
    this.systemAudioMigrationPending = checkpoint.systemAudioMigrationPending;
    this.effectsMigrationPending = checkpoint.effectsMigrationPending;
    this.queueModeMigrationPending = checkpoint.queueModeMigrationPending;
    this.accountIdentityMigrationPending = checkpoint.accountIdentityMigrationPending;
    this.developerCommandMigrationPending = checkpoint.developerCommandMigrationPending;
    this.playbackAuthorityMigrationPending = checkpoint.playbackAuthorityMigrationPending;
    this.assetDeletionMigrationPending = checkpoint.assetDeletionMigrationPending;
    this.playlistSlotsMigrationPending = checkpoint.playlistSlotsMigrationPending;
    this.alarmMaintenanceDirty = checkpoint.alarmMaintenanceDirty;
    this.alarmMaintenanceRetryAttempt = checkpoint.alarmMaintenanceRetryAttempt;
    this.alarmMaintenanceRetryTimer = checkpoint.alarmMaintenanceRetryTimer;
  }

  async withStateCapacityRollback<T>(
    callback: () => T | Promise<T>,
    options: {
      rollbackStorageFailure?: boolean;
      // The answer when a playlist's own budget refused the commit. Only the
      // browser room routes pass it: every App from the 787 floor shows it as
      // a full playlist, while the Developer API and BOT keep their answers.
      playlistBudgetCode?: 'PLAYLIST_CAPACITY_EXCEEDED';
      // The refused operation, for the diagnostic's detail line.
      operation?: NonNullable<ProRoomDiagnosticDetail['operation']>;
    } = {},
  ): Promise<T | Response> {
    const checkpoint = this.captureInMemoryState();
    const rollbackStorageFailure = options.rollbackStorageFailure === true;
    if (rollbackStorageFailure) this.stateStorageRollbackDepth += 1;
    try {
      return await callback();
    } catch (error) {
      if (error instanceof RoomStateCapacityError) {
        this.restoreInMemoryState(checkpoint);
        await this.persist();
        this.recordDiagnostic('state_capacity', {
          reason: error.diagnosticReason,
          status: 409,
          ...(options.operation === undefined ? {} : { operation: options.operation }),
        });
        return errorResponse(
          error.diagnosticReason === 'playlist_budget' && options.playlistBudgetCode
            ? options.playlistBudgetCode
            : 'ROOM_STATE_CAPACITY_EXCEEDED',
          409,
        );
      }
      if (rollbackStorageFailure && error instanceof RoomStateStorageCommitError) {
        // The SQLite transaction failed atomically, so the durable state still
        // matches this checkpoint. Restore every cache/fence alongside `room`
        // and let the caller observe the original storage failure. In
        // particular, a pending heartbeat retry must never persist the aborted
        // mutation later as a ghost commit.
        this.restoreInMemoryState(checkpoint);
      }
      throw error;
    } finally {
      if (rollbackStorageFailure) this.stateStorageRollbackDepth -= 1;
    }
  }

  async loadRoomFromStorage() {
    const storedRoom = await this.storage.get(roomStorage.core);
    if (storedRoom !== undefined && storedRoom !== null) {
      if (!validStoredRoomCore(storedRoom)) {
        throw new Error(roomStorage.invalid.core);
      }
      const playlistKeys = storedRoom.playlistOrder.map(roomStorage.playlistItem);
      const storedPlaylist = await getStorageEntries(this.storage, playlistKeys);
      const playlist = [];
      for (const queueItemId of storedRoom.playlistOrder) {
        const item = parseStoredPlaylistItem(
          storedPlaylist.get(roomStorage.playlistItem(queueItemId)),
        );
        if (!item || item.queueItemId !== queueItemId) {
          throw new Error(roomStorage.invalid.playlist);
        }
        playlist.push(item);
      }
      const room: ProRoomState = { ...storedRoom.core, playlist };
      const storedSlots = await this.storage.get(roomStorage.slots);
      let slotsSignature: string | null = null;
      if (storedSlots !== undefined && storedSlots !== null) {
        room.playlistSlots = await this.loadPlaylistSlots(storedSlots, storedRoom.playlistOrder);
        slotsSignature = JSON.stringify(storedPlaylistSlots(room.playlistSlots));
      }
      assertBoundedRoomState(room);
      this.room = room;
      this.persistedPlaylistSignatures = new Map(
        playlist.map((item) => [item.queueItemId, playlistItemSignature(item)]),
      );
      this.persistedSlotItemSignatures = new Map(
        inactivePlaylistItems(room.playlistSlots).map((item) => [
          item.queueItemId,
          playlistItemSignature(item),
        ]),
      );
      this.persistedSlotsSignature = slotsSignature;
      this.persistedPresenceLastSeenAtMs = new Map(
        Object.values(room.presence.participants).map((participant) => [
          participant.participantId,
          participant.lastSeenAtMs,
        ]),
      );
      this.hasPersistedCore = true;
      return;
    }

    this.room = null;
    this.persistedPlaylistSignatures = new Map();
    this.persistedSlotItemSignatures = new Map();
    this.persistedSlotsSignature = null;
    this.persistedPresenceLastSeenAtMs = new Map();
    this.hasPersistedCore = false;
  }

  // Inactive playlists fail closed exactly like the core record: a room whose
  // stored playlists cannot be read must not load as if they were empty, or
  // the next garbage collection would delete their files.
  async loadPlaylistSlots(
    value: unknown,
    activeOrder: string[],
  ): Promise<ProRoomPlaylistSlots<PlaylistItem>> {
    const stored = parseStoredPlaylistSlots(value, PLAYLIST_MAX_ITEMS, (queueItemId) =>
      QUEUE_ITEM_ID_RE.test(queueItemId),
    );
    const activeIds = new Set(activeOrder);
    if (!stored || stored.orders.some((order) => order.some((id) => activeIds.has(id)))) {
      throw new Error(roomStorage.invalid.slots);
    }
    const rows = await getStorageEntries(
      this.storage,
      stored.orders.flat().map(roomStorage.slotItem),
    );
    const inactive = stored.orders.map((order) =>
      order.map((queueItemId) => {
        const item = parseStoredPlaylistItem(rows.get(roomStorage.slotItem(queueItemId)));
        if (!item || item.queueItemId !== queueItemId) {
          throw new Error(roomStorage.invalid.slots);
        }
        return item;
      }),
    );
    return { activeSlot: stored.activeSlot, inactive };
  }

  invalidatePendingHeartbeatFlush() {
    if (this.pendingHeartbeatFlushTimer !== null) {
      clearTimeout(this.pendingHeartbeatFlushTimer);
      this.pendingHeartbeatFlushTimer = null;
    }
    if (this.pendingHeartbeatFlushGeneration === null) return;
    this.pendingHeartbeatFlushGeneration = null;
    this.heartbeatFlushGeneration += 1;
  }

  async scheduleHeartbeatPersistRetryAlarm() {
    if (typeof this.storage.setAlarm !== 'function') return;
    const retryAtMs = Date.now() + PRESENCE_HEARTBEAT_PERSIST_RETRY_MS;
    if (
      isSafeInteger(this.scheduledAlarmMs) &&
      this.scheduledAlarmMs > Date.now() &&
      this.scheduledAlarmMs <= retryAtMs
    ) {
      return;
    }
    try {
      await this.storage.setAlarm(retryAtMs);
      this.scheduledAlarmMs = retryAtMs;
    } catch {
      // The next ordinary heartbeat can install another coalesced flush. A
      // storage outage must never escape the timer callback as an unhandled
      // rejection merely because even the recovery alarm could not be set.
    }
  }

  async flushHeartbeatDurability(generation: number) {
    if (this.pendingHeartbeatFlushGeneration !== generation) return;
    if (!this.heartbeatDurabilityDirty) return;
    try {
      await this.persist({
        retainEarlierAlarm: true,
        heartbeatFlushGeneration: generation,
      });
    } catch {
      // Keep the dirty bit set. A later heartbeat will schedule a fresh
      // generation, while the retry alarm lets an otherwise-idle room recover
      // without producing an unhandled timer-callback rejection.
      if (this.pendingHeartbeatFlushGeneration === generation) {
        this.pendingHeartbeatFlushGeneration = null;
        this.pendingHeartbeatFlushTimer = null;
        this.heartbeatFlushGeneration += 1;
      }
      await this.scheduleHeartbeatPersistRetryAlarm();
    }
  }

  scheduleHeartbeatDurability(nowMs: number) {
    this.heartbeatDurabilityDirty = true;
    if (this.pendingHeartbeatFlushGeneration !== null) return true;
    if (!isSafeInteger(this.lastHeartbeatDurabilityPersistedAtMs)) return false;
    const windowEndsAtMs =
      this.lastHeartbeatDurabilityPersistedAtMs + PRESENCE_HEARTBEAT_PERSIST_COALESCE_MS;
    if (nowMs >= windowEndsAtMs) return false;
    const generation = this.heartbeatFlushGeneration + 1;
    this.heartbeatFlushGeneration = generation;
    this.pendingHeartbeatFlushGeneration = generation;
    // DurableObjectState.waitUntil() is a compatibility no-op. A timer keeps
    // the object non-hibernateable, so only dense traffic pays this cost: the
    // first heartbeat after a quiet period persists inline, and a second one
    // inside its one-second window opens the timer for the remaining duration.
    this.pendingHeartbeatFlushTimer = setTimeout(
      () => {
        if (this.pendingHeartbeatFlushGeneration === generation) {
          this.pendingHeartbeatFlushTimer = null;
        }
        readServiceMaintenance(this.env)
          .then((maintenance) => {
            if (maintenance.enabled) return undefined;
            return this.withMutation(async () => {
              // Never wait for a read inside the queue: heartbeats queue here.
              if (readSettledServiceMaintenance(this.env).enabled) return;
              await this.flushHeartbeatDurability(generation);
            });
          })
          .catch(() => undefined);
      },
      Math.max(0, windowEndsAtMs - nowMs),
    );
    return true;
  }

  async persist(options: PersistOptions = {}) {
    const heartbeatFlushGeneration = options.heartbeatFlushGeneration;
    if (
      heartbeatFlushGeneration !== undefined &&
      this.pendingHeartbeatFlushGeneration !== heartbeatFlushGeneration
    ) {
      return false;
    }
    try {
      await this.persistRoom(options);
    } catch (error) {
      // Do not absorb the pending generation until the full transaction and
      // alarm maintenance have both succeeded. If this was the only pending
      // heartbeat work, leave a short recovery alarm before propagating the
      // original mutation failure to its caller.
      if (
        !(error instanceof RoomStateStorageCommitError && this.stateStorageRollbackDepth > 0) &&
        this.heartbeatDurabilityDirty &&
        this.pendingHeartbeatFlushGeneration === null
      ) {
        await this.scheduleHeartbeatPersistRetryAlarm();
      }
      throw error;
    }
    if (this.heartbeatDurabilityDirty) {
      this.lastHeartbeatDurabilityPersistedAtMs = Date.now();
    }
    this.heartbeatDurabilityDirty = false;
    this.invalidatePendingHeartbeatFlush();
    if (options.flushPlaybackOutbox !== false) {
      // The canonical mutation and its playback event are now durable. Only at
      // this point may the cross-Worker dispatch begin.
      await this.flushPendingPlaybackBroadcasts(Date.now());
    }
    this.startDurationWork();
    return true;
  }

  async persistRoom(options: PersistOptions = {}) {
    this.reconcilePlaybackDurationProbe(Date.now());
    assertBoundedRoomState(this.activeRoom);
    const storedCore = splitPersistentRoomState(this.activeRoom);
    const nextSignatures = new Map(
      this.activeRoom.playlist.map((item) => [item.queueItemId, playlistItemSignature(item)]),
    );
    const changedEntries = this.activeRoom.playlist
      .filter(
        (item) =>
          !this.hasPersistedCore ||
          this.persistedPlaylistSignatures.get(item.queueItemId) !==
            nextSignatures.get(item.queueItemId),
      )
      .map((item): [string, unknown] => [roomStorage.playlistItem(item.queueItemId), item]);
    const removedKeys = [...this.persistedPlaylistSignatures.keys()]
      .filter((queueItemId) => !nextSignatures.has(queueItemId))
      .map(roomStorage.playlistItem);
    // Inactive playlists share the transaction, so a switch that moves rows
    // between the two key families is atomic with the core record.
    const inactiveItems = inactivePlaylistItems(this.activeRoom.playlistSlots);
    const nextSlotItemSignatures = new Map(
      inactiveItems.map((item) => [item.queueItemId, playlistItemSignature(item)]),
    );
    for (const item of inactiveItems) {
      if (
        !this.hasPersistedCore ||
        this.persistedSlotItemSignatures.get(item.queueItemId) !==
          nextSlotItemSignatures.get(item.queueItemId)
      ) {
        changedEntries.push([roomStorage.slotItem(item.queueItemId), item]);
      }
    }
    for (const queueItemId of this.persistedSlotItemSignatures.keys()) {
      if (!nextSlotItemSignatures.has(queueItemId))
        removedKeys.push(roomStorage.slotItem(queueItemId));
    }
    const nextSlotsRecord = storedPlaylistSlots(this.activeRoom.playlistSlots);
    const nextSlotsSignature = nextSlotsRecord ? JSON.stringify(nextSlotsRecord) : null;
    if (nextSlotsSignature !== this.persistedSlotsSignature) {
      if (nextSlotsRecord) changedEntries.push([roomStorage.slots, nextSlotsRecord]);
      else removedKeys.push(roomStorage.slots);
    }
    const write = async (storage: DurableObjectStoragePort) => {
      await putStorageEntries(storage, changedEntries);
      await deleteStorageKeys(storage, removedKeys);
      await storage.put(roomStorage.core, storedCore);
    };
    try {
      if (typeof this.storage.transaction === 'function') {
        await this.storage.transaction((transaction) => write(transaction));
      } else {
        // Unit-test and local compatibility fallback. Production SQLite-backed
        // Durable Objects provide transaction(), which makes row/core changes
        // atomic.
        await write(this.storage);
      }
    } catch (error) {
      throw new RoomStateStorageCommitError(error);
    }
    this.persistedPlaylistSignatures = nextSignatures;
    this.persistedSlotItemSignatures = nextSlotItemSignatures;
    this.persistedSlotsSignature = nextSlotsSignature;
    this.persistedPresenceLastSeenAtMs = new Map(
      Object.values(this.activeRoom.presence.participants).map((participant) => [
        participant.participantId,
        participant.lastSeenAtMs,
      ]),
    );
    this.hasPersistedCore = true;
    // The room transaction above is already authoritative. Alarm maintenance
    // is a post-commit scheduling concern: a transient setAlarm/deleteAlarm
    // failure must not turn a committed mutation into an apparent failed one.
    // Retry it independently without rolling the canonical state back.
    await this.maintainAlarm({ retainEarlier: options.retainEarlierAlarm === true });
  }

  clearAlarmMaintenanceRetry() {
    if (this.alarmMaintenanceRetryTimer !== null) {
      clearTimeout(this.alarmMaintenanceRetryTimer);
      this.alarmMaintenanceRetryTimer = null;
    }
  }

  scheduleAlarmMaintenanceRetry() {
    if (this.alarmMaintenanceRetryTimer !== null) return;
    const delay = Math.min(
      ALARM_MAINTENANCE_RETRY_MAX_MS,
      PRESENCE_HEARTBEAT_PERSIST_RETRY_MS * 2 ** Math.min(this.alarmMaintenanceRetryAttempt, 6),
    );
    this.alarmMaintenanceRetryAttempt += 1;
    this.alarmMaintenanceRetryTimer = setTimeout(() => {
      this.alarmMaintenanceRetryTimer = null;
      readServiceMaintenance(this.env)
        .then((maintenance) => {
          if (maintenance.enabled) return undefined;
          return this.withMutation(async () => {
            // Never wait for a read inside the queue: heartbeats queue here.
            if (readSettledServiceMaintenance(this.env).enabled) return;
            if (!this.room || !this.alarmMaintenanceDirty) return;
            await this.maintainAlarm();
          });
        })
        .catch(() => {
          // maintainAlarm absorbs storage scheduling failures. Keep this guard
          // for an unexpected mutation-queue failure so a timer callback never
          // becomes an unhandled rejection and the maintenance work is retried.
          this.alarmMaintenanceDirty = true;
          this.scheduleAlarmMaintenanceRetry();
        });
    }, delay);
  }

  async maintainAlarm(options: AlarmScheduleOptions = {}) {
    try {
      await this.scheduleAlarm(options);
      this.alarmMaintenanceDirty = false;
      this.alarmMaintenanceRetryAttempt = 0;
      this.clearAlarmMaintenanceRetry();
      return true;
    } catch {
      this.alarmMaintenanceDirty = true;
      this.scheduleAlarmMaintenanceRetry();
      return false;
    }
  }

  async scheduleAlarm(options: AlarmScheduleOptions = {}) {
    if (typeof this.storage.setAlarm !== 'function') return;
    const nowMs = Date.now();
    const candidates: Array<number | null | undefined> = [];
    if (this.activeRoom.status === 'decommissioning') {
      candidates.push(this.activeRoom.decommission?.retryAtMs);
      const purgeAfterMs = this.activeRoom.decommission?.purgeAfterMs;
      // The original purge boundary remains stored through the final quiet
      // window. Once due, retryAtMs owns subsequent cleanup attempts.
      if (isSafeInteger(purgeAfterMs) && purgeAfterMs > nowMs) candidates.push(purgeAfterMs);
    } else if (this.activeRoom.status === 'decommissioned') {
      candidates.push(this.activeRoom.decommission?.maintenanceAtMs);
    }
    for (const session of Object.values(this.activeRoom.sessions)) {
      candidates.push(session.expiresAtMs);
      if (session.accountId) candidates.push(this.accountLeaseEndsAtMs(session));
    }
    for (const participant of Object.values(this.activeRoom.presence.participants)) {
      candidates.push(this.presenceLapsesAtMs(participant));
    }
    if (this.activeRoom.systemAudio.status === 'preparing') {
      candidates.push(this.activeRoom.systemAudio.claimExpiresAt);
    } else if (
      this.activeRoom.systemAudio.status === 'live' &&
      this.activeRoom.systemAudio.publication &&
      !('transport' in this.activeRoom.systemAudio.publication)
    ) {
      // Only an SFU publication has a metered-media deadline; a direct one has
      // none (liveExpiresAt null), so it never wakes the Durable Object.
      candidates.push(this.activeRoom.systemAudio.liveExpiresAt);
    }
    for (const asset of Object.values(this.activeRoom.assets)) {
      if (asset.deletionPending) {
        const retryAtMs = asset.deletionPending.retryAtMs;
        candidates.push(retryAtMs <= nowMs ? nowMs + 1 : retryAtMs);
        continue;
      }
      if (asset.status === 'reserved') candidates.push(asset.expiresAtMs);
      if (Number.isSafeInteger(asset.stagingCleanupAfterMs)) {
        candidates.push(asset.stagingCleanupAfterMs);
      }
      if (asset.status === 'ready' && Number.isSafeInteger(asset.gcAfterMs)) {
        candidates.push(asset.gcAfterMs);
      }
    }
    for (const expiresAtMs of Object.values(this.activeRoom.consumedRecoveryNonces || {})) {
      candidates.push(expiresAtMs);
    }
    for (const record of Object.values(this.activeRoom.consumedOwnershipTransferClaims || {})) {
      candidates.push(record.expiresAtMs);
    }
    for (const expiresAtMs of Object.values(this.activeRoom.accountDeletionTombstones || {})) {
      candidates.push(expiresAtMs);
    }
    for (const tombstone of Object.values(this.activeRoom.stagingTombstones || {})) {
      candidates.push(tombstone.cleanupAfterMs);
    }
    for (const command of Object.values(this.activeRoom.developerCommands || {})) {
      if (command.status === 'pending' || command.status === 'dispatched') {
        candidates.push(command.expiresAtMs);
        if (
          isSafeInteger(command.attempts) &&
          command.attempts < DEVELOPER_COMMAND_MAX_ATTEMPTS &&
          isSafeInteger(command.nextAttemptAtMs) &&
          command.nextAttemptAtMs > nowMs
        ) {
          candidates.push(command.nextAttemptAtMs);
        }
      } else {
        candidates.push(command.retainUntilMs);
      }
    }
    for (const record of Object.values(this.activeRoom.developerCommandIdempotency || {})) {
      candidates.push(record.expiresAtMs);
    }
    for (const record of Object.values(this.activeRoom.idempotency || {})) {
      candidates.push(this.idempotencyExpiresAt(record));
    }
    for (const record of Object.values(this.activeRoom.developerMutationIdempotency || {})) {
      candidates.push(record.expiresAtMs);
    }
    for (const record of Object.values(this.activeRoom.sessionCreateIdempotency || {})) {
      candidates.push(record.expiresAtMs);
    }
    for (const record of Object.values(this.activeRoom.presenceCloseIdempotency || {})) {
      candidates.push(record.expiresAtMs);
    }
    for (const notice of Object.values(this.activeRoom.sessionRevocationNotices || {})) {
      candidates.push(notice?.expiresAtMs);
    }
    for (const record of Object.values(this.activeRoom.rateLimits || {})) {
      candidates.push(record.resetAtMs);
    }
    for (const record of Object.values(this.activeRoom.botRateLimits || {})) {
      candidates.push(record.resetAtMs);
    }
    candidates.push(this.signalingOutboxDueAtMs(nowMs));
    if (this.activeRoom.pendingPlaybackTransition) {
      const deadlineAtMs = this.activeRoom.pendingPlaybackTransition.deadlineAtMs;
      // Persistence can begin before the rendezvous deadline and finish after
      // it. Cloudflare removes due alarms before invoking them, so dropping an
      // already-due deadline here would strand PREPARE until unrelated traffic
      // wakes the object. Install a next-tick alarm instead.
      candidates.push(deadlineAtMs <= nowMs ? nowMs + 1 : deadlineAtMs);
    }
    candidates.push(this.naturalPlaybackEndAtMs(nowMs));
    candidates.push(this.durationWorkAlarmAtMs(nowMs));
    const next = earliestAlarmAtMs(candidates, nowMs);
    // An earlier alarm is safe: it will wake, find that a renewed lease has
    // not expired, and schedule the later deadline. Avoid moving the alarm
    // forward on every heartbeat, which otherwise turns presence liveness
    // into an extra Durable Object write every 15 seconds.
    if (next) {
      if (
        options.retainEarlier === true &&
        isSafeInteger(this.scheduledAlarmMs) &&
        this.scheduledAlarmMs > nowMs &&
        this.scheduledAlarmMs <= next
      ) {
        return;
      }
      await this.storage.setAlarm(next);
      this.scheduledAlarmMs = next;
    } else if (typeof this.storage.deleteAlarm === 'function') {
      if (this.scheduledAlarmMs !== null) await this.storage.deleteAlarm();
      this.scheduledAlarmMs = null;
    }
  }

  presenceTtlMs() {
    return configuredNumber(this.env.PRESENCE_TTL_SECONDS, PRESENCE_TTL_SECONDS, 15, 300) * 1000;
  }

  /**
   * The room takes no request during maintenance, so silence then says nothing
   * about a device. A limit that would end since is counted again from the end
   * of the maintenance.
   */
  silenceEndsAtMs(endsAtMs: number, afterMaintenanceMs: number) {
    const maintenanceEndedAtMs = serviceMaintenanceEndedAtMs(this.env);
    return maintenanceEndedAtMs === null
      ? endsAtMs
      : Math.max(endsAtMs, maintenanceEndedAtMs + afterMaintenanceMs);
  }

  presenceLapsesAtMs(participant: PresenceParticipant) {
    const ttlMs = this.presenceTtlMs();
    return this.silenceEndsAtMs(
      participant.lastSeenAtMs + ttlMs,
      ttlMs + MAINTENANCE_END_REFUSED_HEARTBEATS_MS,
    );
  }

  /** 0 for a session whose lease was never valid. */
  accountLeaseEndsAtMs(session: RoomSession) {
    const expiresAtMs = session.accountLeaseExpiresAtMs;
    return isSafeInteger(expiresAtMs) && expiresAtMs > 0
      ? this.silenceEndsAtMs(expiresAtMs, ACCOUNT_IDENTITY_LEASE_TTL_MS)
      : 0;
  }

  sessionTtlSeconds() {
    return configuredNumber(
      this.env.SESSION_TTL_SECONDS,
      SESSION_TTL_SECONDS,
      300,
      90 * 24 * 60 * 60,
    );
  }

  renewSession(session: RoomSession, usedAtMs: number) {
    session.expiresAtMs = Math.max(session.expiresAtMs, usedAtMs + this.sessionTtlSeconds() * 1000);
  }

  sessionRenewalDue(session: RoomSession, nowMs: number) {
    const ttlMs = this.sessionTtlSeconds() * 1000;
    return session.expiresAtMs - nowMs <= ttlMs - Math.min(SESSION_RENEW_INTERVAL_MS, ttlMs / 2);
  }

  /** True while a renewed session's browser has not shown the renewed cookie. */
  renewedSessionCookieMissing(request: Request, session: RoomSession) {
    return (
      session.expiresAtMs > session.createdAtMs + this.sessionTtlSeconds() * 1000 &&
      cookieValue(request, renewedSessionCookieName(this.activeRoom.roomCode)) !==
        requestSessionToken(request, this.activeRoom.roomCode)
    );
  }

  /** The browser drops a cookie at its own Max-Age, so the renewed end is sent too. */
  withRenewedSessionCookie(
    response: Response,
    request: Request,
    session: RoomSession,
    nowMs: number,
  ) {
    response.headers.append(
      'set-cookie',
      renewedSessionCookie(
        this.activeRoom.roomCode,
        requestSessionToken(request, this.activeRoom.roomCode),
        Math.max(1, Math.ceil((session.expiresAtMs - nowMs) / 1000)),
      ),
    );
    return response;
  }

  accountIdentityLeaseExpiresAt(nowMs = Date.now()) {
    return nowMs + ACCOUNT_IDENTITY_LEASE_TTL_MS;
  }

  reservationTtlSeconds() {
    return configuredNumber(
      this.env.RESERVATION_TTL_SECONDS,
      RESERVATION_TTL_SECONDS,
      60,
      RESERVATION_MAX_TTL_SECONDS,
    );
  }

  uploadReservationTtlMs(byteLength: number) {
    const uploadSeconds = Math.ceil(byteLength / RESERVATION_MIN_UPLOAD_BYTES_PER_SECOND);
    return (
      Math.max(this.reservationTtlSeconds(), Math.min(uploadSeconds, RESERVATION_MAX_TTL_SECONDS)) *
      1000
    );
  }

  assetGcGraceMs() {
    return (
      configuredNumber(this.env.ASSET_GC_GRACE_SECONDS, ASSET_GC_GRACE_SECONDS, 60, 24 * 60 * 60) *
      1000
    );
  }

  // Every playlist keeps its files: a file only an inactive playlist uses is
  // still referenced, and copies share one asset.
  referencedAssetIds() {
    return referencedPlaylistAssetIds(this.activeRoom.playlist, this.activeRoom.playlistSlots);
  }

  reconcileAssetGarbageCollection(nowMs: number, referenced = this.referencedAssetIds()) {
    let changed = false;
    for (const asset of Object.values(this.activeRoom.assets)) {
      if (asset.status !== 'ready' || asset.deletionPending) continue;
      if (referenced.has(asset.assetId)) {
        if (asset.gcAfterMs !== undefined) {
          delete asset.gcAfterMs;
          changed = true;
        }
      } else if (!Number.isSafeInteger(asset.gcAfterMs)) {
        asset.gcAfterMs = nowMs + this.assetGcGraceMs();
        changed = true;
      }
    }
    // A named asset's completion, and the reservation of an asset that left
    // `reserved`, can no longer be retried (RO-53). Both releases always run.
    const releasedCompletions = this.releaseSettledCompletionReceipts(referenced);
    const releasedReservations = this.releaseSettledReserveReceipts();
    return releasedCompletions || releasedReservations || changed;
  }

  retainStagingTombstone(asset: RoomAsset, nowMs = Date.now()) {
    if (!asset.stagingObjectKey || !isSafeInteger(asset.uploadExpiresAtMs)) return;
    const uploadExpiresAtMs = asset.uploadExpiresAtMs;
    const cleanupAfterMs = Math.max(
      uploadExpiresAtMs + 5_000,
      isSafeInteger(asset.stagingCleanupAfterMs) ? asset.stagingCleanupAfterMs : nowMs + 5_000,
    );
    this.activeRoom.stagingTombstones[asset.assetId] = {
      objectKey: asset.stagingObjectKey,
      ...(asset.completionSourceEtag ? { finalObjectKey: asset.objectKey } : {}),
      cleanupAfterMs,
    };
  }

  assetDeletionResponse(assetId: string) {
    return { ok: true, assetId, quota: { ...this.activeRoom.quota } };
  }

  assetDeletePendingReceipt(request: AssetDeletionRequest): IdempotencyRecord {
    return {
      fingerprint: request.fingerprint,
      kind: 'asset-delete-pending',
      status: 503,
      body: { error: 'MEDIA_STORAGE_UNAVAILABLE' },
      // The matching deletion marker, rather than wall-clock time, owns this
      // fence, and the commit that finishes the delete releases it.
      // Normalization removes a dangling receipt once no marker points at it,
      // so an interrupted deletion cannot lose exactly-once protection and a
      // corrupt receipt cannot leak capacity forever.
      expiresAtMs: ASSET_DELETE_PENDING_EXPIRES_AT_MS,
    };
  }

  findAssetDeletionRequest(scope: string, key: string) {
    for (const [assetId, asset] of Object.entries(this.activeRoom.assets)) {
      const request = asset.deletionPending?.request;
      if (request?.scope === scope && request.key === key) {
        return { assetId, request };
      }
    }
    return null;
  }

  async beginAssetDeletion(
    asset: RoomAsset,
    pending: Omit<AssetDeletionPending, 'originalStatus'>,
  ) {
    if (asset.deletionPending) return;
    if (asset.status !== 'reserved' && asset.status !== 'ready') {
      throw new Error('PRO_ROOM_ASSET_DELETION_STATUS_INVALID');
    }
    const originalStatus = asset.status;
    const deletionPending: AssetDeletionPending = { ...pending, originalStatus };
    const request = pending.request;
    const storageKey = request ? `${request.scope}:${request.key}` : null;
    const records = request ? this.idempotencyLedger(request.scope).records : null;
    const previousRecord =
      storageKey && records?.[storageKey] ? structuredClone(records[storageKey]) : undefined;
    const pendingRecords = request ? this.reserveIdempotencySlot(request.scope, request.key) : null;
    asset.status = 'deleting';
    asset.deletionPending = structuredClone(deletionPending);
    try {
      if (request && pendingRecords) {
        pendingRecords[`${request.scope}:${request.key}`] = this.assetDeletePendingReceipt(request);
      }
      // The intent and any explicit-request replay fence must be durable before
      // either object is touched. A restart can then resume from this marker.
      await this.persist({ retainEarlierAlarm: true });
    } catch (error) {
      asset.status = originalStatus;
      delete asset.deletionPending;
      if (storageKey && records) {
        if (previousRecord) records[storageKey] = previousRecord;
        else delete records[storageKey];
      }
      await this.scheduleHeartbeatPersistRetryAlarm();
      throw error;
    }
  }

  async continueAssetDeletion(assetId: string, nowMs: number) {
    const asset = this.activeRoom.assets[assetId];
    const pending = asset?.deletionPending;
    if (!asset || !pending) return null;
    // beginAssetDeletion() (or an earlier retry) has already committed this
    // exact pending state. Keep it as the canonical rollback point for the
    // post-R2 finalization commit.
    const pendingCheckpoint = this.captureInMemoryState();
    const bucket = this.env.PRO_MEDIA_BUCKET;
    if (!bucket) {
      this.recordDiagnostic('media_storage', { operation: 'media_delete', reason: 'delete' });
      pending.retryAtMs = nowMs + ASSET_GC_RETRY_SECONDS * 1000;
      try {
        await this.persist({ retainEarlierAlarm: true });
      } catch (error) {
        await this.scheduleHeartbeatPersistRetryAlarm();
        throw error;
      }
      return null;
    }
    const objectKeys = [...new Set([asset.stagingObjectKey, asset.objectKey])].filter(
      (key): key is string => typeof key === 'string' && key.length > 0,
    );
    try {
      // R2 deletion is idempotent. If the first key succeeds and the second
      // fails, the durable marker and full quota charge remain for a retry.
      for (const objectKey of objectKeys) await bucket.delete(objectKey);
    } catch {
      this.recordDiagnostic('media_storage', { operation: 'media_delete', reason: 'delete' });
      pending.retryAtMs = nowMs + ASSET_GC_RETRY_SECONDS * 1000;
      try {
        await this.persist({ retainEarlierAlarm: true });
      } catch (error) {
        await this.scheduleHeartbeatPersistRetryAlarm();
        throw error;
      }
      return null;
    }

    try {
      if (pending.originalStatus === 'reserved') {
        this.activeRoom.quota.reservedBytes -= asset.byteLength;
      } else {
        this.activeRoom.quota.usedBytes -= asset.byteLength;
      }
      this.retainStagingTombstone(asset, nowMs);
      this.releaseDeveloperReserveReceipt(asset);
      const request = pending.request;
      delete this.activeRoom.assets[assetId];
      this.activeRoom.revision += 1;
      const responseBody = this.assetDeletionResponse(assetId);
      if (request) this.releaseIdempotencyRecord(request.scope, request.key);
      // Only this commit releases quota and removes the ledger row. It stores
      // no final receipt (RO-53): the asset ID is never reused, so a same-key
      // resend finds no asset and answers ASSET_NOT_FOUND, and a delete holds
      // a receipt slot only while its R2 objects are deleted. If it fails, the
      // previously committed marker survives restart and R2 deletion is
      // safely replayed until this canonical transition lands.
      await this.persist();
      return responseBody;
    } catch (error) {
      // R2 bytes cannot be restored, but R2 delete is idempotent. Put memory
      // back on the already-durable marker/quota/pending-receipt state so a
      // same-isolate request retries finalization instead of replaying a
      // success that never reached durable storage.
      this.restoreInMemoryState(pendingCheckpoint);
      await this.scheduleHeartbeatPersistRetryAlarm();
      throw error;
    }
  }

  async advanceStagingObjectCleanup(
    record: StagingTombstone | RoomAsset,
    objectKey: string | string[],
    nowMs: number,
    cleanupField: 'cleanupAfterMs' | 'stagingCleanupAfterMs' = 'cleanupAfterMs',
    emptyField: 'emptySinceMs' | 'stagingEmptySinceMs' = 'emptySinceMs',
  ) {
    const bucket = this.env.PRO_MEDIA_BUCKET;
    if (!bucket) throw new Error('PRO_ROOM_MEDIA_BUCKET_NOT_CONFIGURED');
    let foundObject = false;
    let storageStep: 'check' | 'delete' = 'check';
    try {
      for (const key of new Set(Array.isArray(objectKey) ? objectKey : [objectKey])) {
        storageStep = 'check';
        if (!(await bucket.head(key))) continue;
        foundObject = true;
        storageStep = 'delete';
        await bucket.delete(key);
      }
    } catch (error) {
      this.recordDiagnostic('media_storage', { operation: 'media_cleanup', reason: storageStep });
      throw error;
    }
    if (foundObject) {
      // A late completion resets the continuous-empty proof even when this
      // cleanup successfully removed it.
      if (emptyField === 'emptySinceMs') record.emptySinceMs = nowMs;
      else record.stagingEmptySinceMs = nowMs;
    } else if (
      !isSafeInteger(
        emptyField === 'emptySinceMs' ? record.emptySinceMs : record.stagingEmptySinceMs,
      )
    ) {
      if (emptyField === 'emptySinceMs') record.emptySinceMs = nowMs;
      else record.stagingEmptySinceMs = nowMs;
    } else {
      const emptySinceMs =
        emptyField === 'emptySinceMs' ? record.emptySinceMs : record.stagingEmptySinceMs;
      if (isSafeInteger(emptySinceMs) && emptySinceMs + STAGING_OBJECT_EMPTY_WINDOW_MS <= nowMs) {
        return true;
      }
    }
    if (cleanupField === 'cleanupAfterMs')
      record.cleanupAfterMs = nowMs + STAGING_OBJECT_RECHECK_MS;
    else record.stagingCleanupAfterMs = nowMs + STAGING_OBJECT_RECHECK_MS;
    return false;
  }

  async fetch(request: Request) {
    const maintenance = await readFailStaticServiceMaintenance(this.env, {
      context: this.maintenanceReadOwner,
    });
    const maintenanceDiagnostic = maintenanceGateDiagnostic(maintenance, 503);
    // Initialization has not necessarily run yet. The diagnostic provider
    // leaves room fields null until this object has an established identity.
    if (maintenanceDiagnostic) {
      this.diagnostics.record(maintenanceDiagnostic.event, maintenanceDiagnostic.detail);
    }
    if (maintenance.state.enabled) {
      return serviceMaintenanceResponse(request, maintenance.state, { format: 'json' });
    }
    if (this.mediaCopy && new URL(request.url).pathname === '/internal/authority/check') {
      const answer = await this.authorityCheckDuringMediaCopy(request);
      if (answer) return answer;
    }
    // Normalization replaces mutable records, so it must share the same
    // serialization boundary as requests awaiting external service responses.
    if (!(await this.withMutation(() => this.ensureReady(request)))) {
      return errorResponse('ROOM_NOT_FOUND', 404);
    }
    const url = new URL(request.url);
    if (url.search || url.hash || request.url.length > 8192) {
      return errorResponse('INVALID_REQUEST', 400);
    }
    if (url.pathname === '/internal/authority/check') {
      if (request.method !== 'POST') return errorResponse('NOT_FOUND', 404);
      return this.withMutation(async () => {
        const accountDeletionResponse = await this.enforceOwnerAccountDeletionFence();
        if (accountDeletionResponse) return accountDeletionResponse;
        await this.prune(Date.now());
        return this.handleInternalAuthorityCheck(request);
      });
    }
    if (url.pathname.startsWith('/internal/bot/')) {
      if (request.method !== 'POST') return errorResponse('NOT_FOUND', 404);
      return this.withMutation(async () => {
        const accountDeletionResponse = await this.enforceOwnerAccountDeletionFence();
        if (accountDeletionResponse) return accountDeletionResponse;
        await this.prune(Date.now());
        if (url.pathname === '/internal/bot/context') {
          return this.withStateCapacityRollback(() => this.handleInternalBotContext(request), {
            rollbackStorageFailure: true,
            operation: 'bot',
          });
        }
        // Each execution stage owns its rollback boundary. A later failure
        // must preserve queue/playback operations that already committed.
        if (url.pathname === '/internal/bot/execute') return this.handleInternalBotExecute(request);
        return errorResponse('NOT_FOUND', 404);
      });
    }
    if (url.pathname.startsWith('/internal/admin/')) {
      if (request.method === 'POST' && url.pathname === '/internal/admin/status/project') {
        return this.withMutation(async () => {
          const accountDeletionResponse = await this.enforceOwnerAccountDeletionFence();
          if (accountDeletionResponse && accountDeletionResponse.status !== 423) {
            return accountDeletionResponse;
          }
          return this.handleInternalStatusProjection(request);
        });
      }
      if (request.method === 'GET' && url.pathname === '/internal/admin/status') {
        return this.withMutation(async () => {
          const accountDeletionResponse = await this.enforceOwnerAccountDeletionFence();
          // A terminal deletion may make this very status request perform the
          // durable self-suspension. Return that new state to the control plane;
          // an unverifiable Auth D1 verdict remains fail-closed.
          if (accountDeletionResponse && accountDeletionResponse.status !== 423) {
            return accountDeletionResponse;
          }
          return jsonResponse({
            roomCode: this.activeRoom.roomCode,
            roomGeneration: this.activeRoom.roomGeneration,
            provisioned: this.activeRoom.provisioned,
            status: this.activeRoom.status,
            suspensionReason: this.activeRoom.suspensionReason,
            ownerAccountLinked: typeof this.activeRoom.ownerAccountId === 'string',
            ownerAccountId: ACCOUNT_ID_RE.test(this.activeRoom.ownerAccountId || '')
              ? this.activeRoom.ownerAccountId
              : null,
            ownerAuthorityEpoch: this.activeRoom.ownerAuthorityEpoch,
            developerAuthorityEpoch: this.activeRoom.developerAuthorityEpoch,
            ownerAuthorityRemoval: internalOwnerAuthorityRemoval(this.activeRoom),
            ownerTransferReconciliation: internalOwnerTransferReconciliation(this.activeRoom),
          });
        });
      }
      if (request.method === 'POST' && url.pathname === '/internal/admin/provision') {
        return this.withMutation(async () => {
          return this.withStateCapacityRollback(
            async () => {
              if (
                this.activeRoom.status === 'decommissioning' ||
                this.activeRoom.status === 'decommissioned'
              ) {
                return errorResponse('PRO_ROOM_PERMANENTLY_DECOMMISSIONED', 410);
              }
              if (!this.activeRoom.provisioned) {
                this.activeRoom.provisioned = true;
                await this.persist();
              }
              return jsonResponse({
                ok: true,
                roomCode: this.activeRoom.roomCode,
                roomGeneration: this.activeRoom.roomGeneration,
                status: this.activeRoom.status,
                suspensionReason: this.activeRoom.suspensionReason,
              });
            },
            { rollbackStorageFailure: true },
          );
        });
      }
      if (request.method === 'POST' && url.pathname === '/internal/admin/activation-claim') {
        return this.withMutation(() =>
          this.withStateCapacityRollback(() => this.handleInternalActivationClaim(request), {
            rollbackStorageFailure: true,
          }),
        );
      }
      if (request.method === 'POST' && url.pathname === '/internal/admin/owner-recovery-claim') {
        // Serialize issuance with suspend/decommission and other room
        // mutations. A recovery URL must reflect one stable canonical status,
        // never an in-flight pre-mutation snapshot.
        return this.withMutation(async () => {
          const accountDeletionResponse = await this.enforceOwnerAccountDeletionFence();
          if (accountDeletionResponse) return accountDeletionResponse;
          return this.handleInternalOwnerRecoveryClaim();
        });
      }
      if (request.method === 'POST' && url.pathname === '/internal/admin/owner-transfer-claim') {
        return this.withMutation(async () => {
          const accountDeletionResponse = await this.enforceOwnerAccountDeletionFence();
          if (accountDeletionResponse) return accountDeletionResponse;
          return this.withStateCapacityRollback(
            () => this.handleInternalOwnerTransferClaim(request),
            {
              rollbackStorageFailure: true,
            },
          );
        });
      }
      if (request.method === 'POST' && url.pathname === '/internal/admin/owner-transfer/commit') {
        // The commit's snapshot becomes the transfer link's answer, with the
        // entry policy and playlist summaries every snapshot carries.
        return this.withMutation(() =>
          this.withStateCapacityRollback(() => this.handleInternalOwnerTransferCommit(request), {
            rollbackStorageFailure: true,
          }),
        );
      }
      if (
        request.method === 'POST' &&
        url.pathname === '/internal/admin/owner-transfer/reconcile'
      ) {
        return this.withMutation(() =>
          this.withStateCapacityRollback(
            () => this.handleInternalOwnerTransferCommit(request, { reconcile: true }),
            {
              rollbackStorageFailure: true,
            },
          ),
        );
      }
      if (request.method === 'POST' && url.pathname === '/internal/admin/suspend') {
        return this.withMutation(() =>
          this.withStateCapacityRollback(() => this.handleInternalSuspend(), {
            rollbackStorageFailure: true,
          }),
        );
      }
      if (request.method === 'POST' && url.pathname === '/internal/admin/resume') {
        return this.withMutation(() =>
          this.withStateCapacityRollback(() => this.handleInternalResume(), {
            rollbackStorageFailure: true,
          }),
        );
      }
      if (request.method === 'POST' && url.pathname === '/internal/admin/decommission') {
        return this.withMutation(() => this.handleInternalDecommission(request));
      }
      if (request.method === 'POST' && url.pathname === '/internal/admin/owner-authority/detach') {
        return this.withMutation(() =>
          this.withStateCapacityRollback(() => this.handleInternalOwnerAuthorityDetach(request), {
            rollbackStorageFailure: true,
          }),
        );
      }
      if (
        request.method === 'POST' &&
        url.pathname === '/internal/admin/owner-authority/detach/ack'
      ) {
        return this.withMutation(() =>
          this.withStateCapacityRollback(
            () => this.handleInternalOwnerAuthorityDetachAck(request),
            { rollbackStorageFailure: true },
          ),
        );
      }
      if (request.method === 'POST' && url.pathname === '/internal/admin/account-authority/purge') {
        return this.withMutation(() =>
          this.withStateCapacityRollback(() => this.handleInternalAccountAuthorityPurge(request), {
            rollbackStorageFailure: true,
          }),
        );
      }
      if (
        request.method === 'POST' &&
        url.pathname === '/internal/admin/account-authority/classify'
      ) {
        return this.withMutation(() => this.handleInternalAccountAuthorityClassify(request));
      }
      if (
        request.method === 'POST' &&
        url.pathname === '/internal/admin/account-authority/purge/ack'
      ) {
        return this.withMutation(() =>
          this.withStateCapacityRollback(
            () => this.handleInternalAccountAuthorityPurgeAck(request),
            { rollbackStorageFailure: true },
          ),
        );
      }
      return errorResponse('NOT_FOUND', 404);
    }
    if (url.pathname.startsWith('/internal/developer/')) {
      if (request.method !== 'POST') {
        return errorResponse('NOT_FOUND', 404);
      }
      return this.withMutation(async () => {
        const accountDeletionResponse = await this.enforceOwnerAccountDeletionFence();
        if (accountDeletionResponse) return accountDeletionResponse;
        await this.prune(Date.now());
        // Authenticated projections are read-only. Keep them behind the
        // mutation queue for an atomic view, but do not clone the bounded
        // multi-megabyte room merely to prepare a capacity rollback that can
        // never be used by this route.
        if (url.pathname === roomRoutes.read) {
          return this.handleInternalDeveloperRead(request);
        }
        return this.withStateCapacityRollback(
          async () => {
            if (url.pathname === roomRoutes.commands.create) {
              return this.handleInternalDeveloperCommandCreate(request);
            }
            if (url.pathname === roomRoutes.commands.status) {
              return this.handleInternalDeveloperCommandStatus(request);
            }
            if (url.pathname === roomRoutes.queue.mutate) {
              return this.handleInternalDeveloperQueueMutation(request);
            }
            if (url.pathname === roomRoutes.queue.updateMode) {
              return this.handleInternalDeveloperQueueModeUpdate(request);
            }
            if (url.pathname === roomRoutes.media.reserve) {
              return this.handleInternalDeveloperMediaUploadCreate(request);
            }
            if (url.pathname === roomRoutes.media.complete) {
              return this.handleInternalDeveloperMediaUploadComplete(request);
            }
            return errorResponse('NOT_FOUND', 404);
          },
          {
            // Completion can recover from its verified immutable final R2
            // object. Restore the durable reservation after a failed state
            // transaction so same-isolate retries cannot replay a ghost receipt.
            rollbackStorageFailure: true,
            operation: 'developer',
          },
        );
      });
    }
    const prefix = proRoomPath(this.activeRoom.roomCode);
    if (!url.pathname.startsWith(`${prefix}/`)) return errorResponse('ROOM_NOT_FOUND', 404);
    const isBootstrap = request.method === 'GET' && url.pathname === `${prefix}/bootstrap`;
    if (!this.activeRoom.provisioned) {
      // Deleted while the front door still lists it: the same two answers.
      return !isBootstrap &&
        this.activeRoom.decommission &&
        requestSessionToken(request, this.activeRoom.roomCode)
        ? errorResponse('ROOM_CLOSED', 410)
        : errorResponse('ROOM_NOT_FOUND', 404);
    }
    if (isBootstrap) {
      return this.withMutation(async () => {
        const accountDeletionResponse = await this.enforceOwnerAccountDeletionFence(request);
        // If this read discovered a terminal owner deletion, the room is
        // already durably suspended. Expose that canonical bootstrap state so
        // the browser renders the inactive-room UX instead of a one-off link
        // or transport error. A pending account deletion stays closed.
        if (accountDeletionResponse && accountDeletionResponse.status !== 423) {
          return accountDeletionResponse;
        }
        return this.handleBootstrap();
      });
    }
    return this.withMutation(() =>
      this.withAdmissionDiagnostics(request, async () => {
        const accountDeletionResponse = await this.enforceOwnerAccountDeletionFence(request);
        if (accountDeletionResponse) return accountDeletionResponse;
        await this.prune(Date.now());
        if (request.method === 'GET') {
          if (url.pathname === `${prefix}/snapshot`) return this.handleGetSnapshot(request);
          if (url.pathname === `${prefix}/administrators`)
            return this.handleGetAdministrators(request);
          if (url.pathname === `${prefix}/settings-sync`)
            return this.handleGetSettingsSync(request);
          if (url.pathname === `${prefix}/queue-mode`) return this.handleGetQueueMode(request);
          if (url.pathname === `${prefix}/system-audio`) return this.handleGetSystemAudio(request);
          const readDownload = url.pathname.match(
            new RegExp(`^${prefix}/media/([A-Za-z0-9_-]{16,128})/download$`),
          );
          const readDownloadAssetId = readDownload?.[1];
          if (readDownloadAssetId) return this.handleDownloadMedia(request, readDownloadAssetId);
        }
        const completeMediaMatch = url.pathname.match(
          new RegExp(`^${prefix}/media/([A-Za-z0-9_-]{16,128})/complete$`),
        );
        const deleteMediaMatch = url.pathname.match(
          new RegExp(`^${prefix}/media/([A-Za-z0-9_-]{16,128})$`),
        );
        const completedAssetId = completeMediaMatch?.[1];
        const durationAssetId = url.pathname.match(
          new RegExp(`^${prefix}/media/([A-Za-z0-9_-]{16,128})/duration$`),
        )?.[1];
        const deletedAssetId = deleteMediaMatch?.[1];
        // Completion checkpoints its source pin before copying, then handles
        // final commit rollback internally so this outer checkpoint cannot
        // rewind past that durable identity. Deletion is different: its
        // helper restores the already-durable pending marker after a post-R2
        // commit failure, and the outer checkpoint must not rewind past that
        // intent into the pre-deletion state.
        const hasIrreversibleMediaDelete = request.method === 'DELETE' && deleteMediaMatch !== null;
        // The operation a capacity refusal's diagnostic names. Admission routes
        // keep the names withAdmissionDiagnostics gives them.
        const capacityOperation =
          url.pathname === `${prefix}/snapshot/compact`
            ? 'snapshot'
            : url.pathname === `${prefix}/media/reservations`
              ? 'media_reserve'
              : completedAssetId
                ? 'media_complete'
                : (admissionOperation(url.pathname.slice(prefix.length)) ?? 'other');
        return this.withStateCapacityRollback(
          async () => {
            const administratorMatch = url.pathname.match(
              new RegExp(`^${prefix}/administrators/([A-Za-z0-9][A-Za-z0-9_-]{15,127})$`),
            );
            const administratorMemberId = administratorMatch?.[1];
            if (request.method === 'POST' && url.pathname === `${prefix}/activation`)
              return this.handleActivation(request);
            if (request.method === 'POST' && url.pathname === `${prefix}/owner-recovery`)
              return this.handleOwnerRecovery(request);
            if (request.method === 'POST' && url.pathname === `${prefix}/owner-transfer/prepare`)
              return this.handleOwnerTransferPrepare(request);
            if (request.method === 'POST' && url.pathname === `${prefix}/sessions`)
              return this.handleCreateSession(request);
            if (request.method === 'POST' && url.pathname === `${prefix}/sessions/current/account`)
              return this.handleAttachCurrentAccount(request);
            if (
              request.method === 'POST' &&
              url.pathname === `${prefix}/sessions/current/account/lease`
            )
              return this.handleRenewCurrentAccountLease(request);
            if (
              request.method === 'DELETE' &&
              url.pathname === `${prefix}/sessions/current/account`
            )
              return this.handleDetachCurrentAccount(request);
            if (request.method === 'POST' && url.pathname === `${prefix}/sessions/current/close`)
              return this.handleCloseSessionFenced(request);
            if (request.method === 'POST' && url.pathname === `${prefix}/pin`)
              return this.handleChangePin(request);
            if (request.method === 'POST' && url.pathname === `${prefix}/presence/heartbeat`)
              return this.handleHeartbeat(request);
            if (request.method === 'POST' && url.pathname === `${prefix}/presence/enter`)
              return this.handleEnterPresence(request);
            if (request.method === 'POST' && url.pathname === `${prefix}/presence/close`)
              return this.handleClosePresence(request);
            if (request.method === 'POST' && url.pathname === `${prefix}/presence/kick-device`)
              return this.handleKickPhysicalPresence(request);
            if (request.method === 'POST' && url.pathname === `${prefix}/presence/kick`)
              return this.handleKickPresence(request);
            if (request.method === 'PUT' && administratorMemberId)
              return this.handlePutAdministrator(request, administratorMemberId);
            if (request.method === 'DELETE' && administratorMemberId)
              return this.handleDeleteAdministrator(request, administratorMemberId);
            if (request.method === 'DELETE' && url.pathname === `${prefix}/presence/current`)
              return this.handleLeavePresence(request);
            if (request.method === 'POST' && url.pathname === `${prefix}/signaling-tickets`)
              return this.handleSignalingTicket(request);
            if (request.method === 'POST' && url.pathname === `${prefix}/playback/commands`)
              return this.handlePlaybackCommand(request);
            const playbackReady = url.pathname.match(
              new RegExp(`^${prefix}/playback/transitions/(transition_[A-Za-z0-9_-]{22})/ready$`),
            );
            const playbackTransitionId = playbackReady?.[1];
            if (request.method === 'POST' && playbackTransitionId) {
              return this.handlePlaybackTransitionReady(request, playbackTransitionId);
            }
            if (request.method === 'PUT' && url.pathname === `${prefix}/settings-sync`)
              return this.handleUpdateSettingsSync(request);
            if (request.method === 'PUT' && url.pathname === `${prefix}/queue-mode`)
              return this.handleUpdateQueueMode(request);
            if (request.method === 'POST' && url.pathname === `${prefix}/system-audio/acquire`)
              return this.handleAcquireSystemAudio(request);
            if (request.method === 'POST' && url.pathname === `${prefix}/system-audio/commit`)
              return this.handleCommitSystemAudio(request);
            if (request.method === 'POST' && url.pathname === `${prefix}/system-audio/heartbeat`)
              return this.handleHeartbeatSystemAudio(request);
            if (request.method === 'POST' && url.pathname === `${prefix}/system-audio/release`)
              return this.handleReleaseSystemAudio(request);
            if (request.method === 'POST' && url.pathname === `${prefix}/snapshot/compact`)
              return this.handleCompactSnapshotMutation(request);
            if (request.method === 'POST' && url.pathname === `${prefix}/playlists/switch`)
              return this.handlePlaylistSwitch(request);
            if (request.method === 'POST' && url.pathname === `${prefix}/playlists/transfer`)
              return this.handlePlaylistTransfer(request);
            if (request.method === 'POST' && url.pathname === `${prefix}/media/reservations`)
              return this.handleCreateReservation(request);
            if (request.method === 'POST' && completedAssetId)
              return this.handleCompleteMedia(request, completedAssetId);
            if (request.method === 'POST' && durationAssetId)
              return this.handleMediaDuration(request, durationAssetId);
            if (request.method === 'DELETE' && deletedAssetId)
              return this.handleDeleteMedia(request, deletedAssetId);
            return errorResponse('NOT_FOUND', 404);
          },
          {
            rollbackStorageFailure: !hasIrreversibleMediaDelete,
            playlistBudgetCode: 'PLAYLIST_CAPACITY_EXCEEDED',
            operation: capacityOperation,
          },
        );
      }),
    );
  }

  private recordDiagnostic(event: ProRoomDiagnosticEvent, detail: ProRoomDiagnosticDetail = {}) {
    try {
      if (!this.room) return;
      const observedAtMs = Date.now();
      const participants = Object.values(this.room.presence.participants).filter((participant) =>
        this.isPresenceCurrent(participant, observedAtMs),
      );
      this.diagnostics.record(event, {
        livePresence: participants.length,
        residentPresence: Object.keys(this.room.presence.participants).length,
        nonOwnerPresence: participants.filter(
          (p) => this.room?.sessions[p.sessionHash]?.role !== 'owner',
        ).length,
        storedSessions: Object.keys(this.room.sessions).length,
        sessionReceipts: Object.keys(this.room.sessionCreateIdempotency).length,
        maxPeerOrdinal: participants.reduce(
          (max, p) => Math.max(max, this.room?.sessions[p.sessionHash]?.peerOrdinal || 0),
          0,
        ),
        ...detail,
      });
    } catch {
      /* Observability is never part of admission authority. */
    }
  }

  private async withAdmissionDiagnostics(request: Request, task: () => Promise<Response>) {
    const suffix = new URL(request.url).pathname.slice(
      proRoomPath(this.activeRoom.roomCode).length,
    );
    const operation = admissionOperation(suffix);
    if (!operation) return task();
    // Only admission needs an identity comparison. Heartbeats have no success
    // log or snapshot scan; existing traffic merely flushes a pending summary.
    const entering =
      request.method === 'POST' && (operation === 'sessions' || operation === 'presence_enter');
    const beforeAtMs = Date.now();
    const before = entering
      ? new Map(
          Object.values(this.activeRoom.presence.participants)
            .filter((participant) => this.isPresenceCurrent(participant, beforeAtMs))
            .map((p) => [p.participantId, p.presenceIncarnationId]),
        )
      : null;
    const stored = entering
      ? new Set(Object.values(this.activeRoom.sessions).map((s) => s.participantId))
      : null;
    const response = await task();
    try {
      if (!response.ok) {
        // These handlers generate small, fixed error objects themselves. Never
        // inspect request bodies/cookies or log the response's arbitrary text.
        const body: unknown = await response.clone().json();
        const code = body && typeof body === 'object' && 'error' in body ? body.error : null;
        const event: ProRoomDiagnosticEvent | null =
          code === 'ROOM_FULL'
            ? 'room_full'
            : code === 'PRESENCE_ACTIVE_ELSEWHERE'
              ? 'presence_active_elsewhere'
              : code === 'PRESENCE_IDENTITY_MISMATCH'
                ? 'presence_identity_mismatch'
                : code === 'ACCOUNT_MEMBER_CAPACITY_EXCEEDED'
                  ? 'state_capacity'
                  : null;
        if (event)
          this.recordDiagnostic(event, {
            operation,
            status: response.status,
            ...(code === 'ACCOUNT_MEMBER_CAPACITY_EXCEEDED'
              ? { reason: 'member_limit' as const }
              : {}),
          });
      } else if (before && stored) {
        const participants = Object.values(this.activeRoom.presence.participants);
        const added = participants.find((p) => !before.has(p.participantId));
        const replaced = participants.some(
          (p) =>
            before.has(p.participantId) && before.get(p.participantId) !== p.presenceIncarnationId,
        );
        this.recordDiagnostic(
          added
            ? stored.has(added.participantId)
              ? 'presence_reenter'
              : 'presence_join'
            : replaced
              ? 'presence_takeover'
              : 'presence_replay',
          { operation, status: response.status },
        );
        // Observe only numeric fields used by the server's public projection.
        // This is evidence of an incompatible response, not browser telemetry.
        const validNumber = (value: unknown, owner: boolean) =>
          typeof value === 'number' &&
          Number.isSafeInteger(value) &&
          value >= (owner ? 0 : 1) &&
          value <= PRESENCE_MAX_ITEMS;
        if (
          participants.some((p) => {
            const session = this.activeRoom.sessions[p.sessionHash];
            const projected =
              p.memberDisplayNumber ??
              session?.memberDisplayNumber ??
              session?.peerOrdinal ??
              (p.role === 'owner' ? 0 : null);
            return !validNumber(projected, p.role === 'owner');
          })
        )
          this.recordDiagnostic('snapshot_contract_invalid', {
            operation,
            reason: 'member_display_number',
            status: response.status,
          });
        if (
          participants.some((p) => {
            const session = this.activeRoom.sessions[p.sessionHash];
            return session && session.role !== 'owner' && !validNumber(session.peerOrdinal, false);
          })
        )
          this.recordDiagnostic('snapshot_contract_invalid', {
            operation,
            reason: 'peer_ordinal',
            status: response.status,
          });
      } else if (response.ok && (operation === 'presence_close' || operation === 'session_close')) {
        this.recordDiagnostic(
          operation === 'session_close' || suffix === '/presence/current'
            ? 'presence_leave'
            : 'presence_close',
          { operation, status: response.status },
        );
        this.diagnostics.flush('close');
      }
    } catch {
      /* Keep the original response even if diagnostic parsing fails. */
    }
    return response;
  }

  handleBootstrap() {
    const status =
      this.activeRoom.status === 'unactivated'
        ? 'activation_required'
        : this.activeRoom.status === 'suspended'
          ? 'suspended'
          : this.activeRoom.passwordRequired
            ? 'pin_required'
            : 'open';
    return jsonResponse({
      roomCode: this.activeRoom.roomCode,
      status,
      passwordRequired: this.activeRoom.passwordRequired,
    });
  }

  botRateLimitResponse(key: string, limit: number, nowMs: number) {
    const current = this.activeRoom.botRateLimits[key];
    if (!current || current.resetAtMs <= nowMs || current.count < limit) return null;
    return errorResponse('RATE_LIMITED', 429, {
      'retry-after': String(Math.max(1, Math.ceil((current.resetAtMs - nowMs) / 1000))),
    });
  }

  pruneRateLimitLedger(records: Record<string, RateLimitRecord>, nowMs: number) {
    let changed = false;
    for (const [key, record] of Object.entries(records)) {
      if (record.resetAtMs > nowMs) continue;
      delete records[key];
      changed = true;
    }
    return changed;
  }

  rateLimitCapacityResponse(
    records: Record<string, RateLimitRecord>,
    keys: string[],
    maxItems: number,
    nowMs: number,
  ) {
    this.pruneRateLimitLedger(records, nowMs);
    const missing = new Set(keys.filter((key: string) => records[key] === undefined));
    if (Object.keys(records).length + missing.size <= maxItems) return null;
    const retryAtMs = Math.min(
      ...Object.values(records)
        .map((record) => record.resetAtMs)
        .filter((value) => Number.isSafeInteger(value) && value > nowMs),
    );
    const retryAfterSeconds = Number.isFinite(retryAtMs)
      ? Math.max(1, Math.ceil((retryAtMs - nowMs) / 1000))
      : 60;
    this.recordDiagnostic('rate_limited', {
      reason: 'ledger_capacity',
      status: 429,
      retryAfterSeconds,
    });
    return errorResponse('RATE_LIMITED', 429, {
      'retry-after': String(retryAfterSeconds),
    });
  }

  recordBotRateLimit(key: string, windowMs: number, nowMs: number) {
    const current = this.activeRoom.botRateLimits[key];
    if (!current || current.resetAtMs <= nowMs) {
      this.activeRoom.botRateLimits[key] = { count: 1, resetAtMs: nowMs + windowMs };
      return;
    }
    current.count += 1;
  }

  publicBotContext(auth: AuthenticatedSession) {
    // BOT finds a track by its number or "last", so every item is listed. The
    // labels stop after the first 100 to keep the response under its limit.
    const botItems = (items: PlaylistItem[]) =>
      items.map((item, index) => ({
        queueItemId: item.queueItemId,
        ...(index < 100 || item.queueItemId === this.activeRoom.currentQueueItemId
          ? botItemLabels(item)
          : {}),
      }));
    const botItemLabels = (item: PlaylistItem) => ({
      kind: item.source.kind === 'youtube' ? 'youtube' : 'audio',
      name: item.name.slice(0, 160),
      ...(typeof item.title === 'string' ? { title: item.title.slice(0, 160) } : {}),
      ...(typeof item.artist === 'string' ? { artist: item.artist.slice(0, 160) } : {}),
      ...(item.source.kind === 'youtube' && item.source.videoIds !== undefined
        ? { youtubeSubItemCount: item.source.videoIds.length }
        : {}),
    });
    const playlist = botItems(this.activeRoom.playlist);
    const activeSlot = this.activePlaylistSlot();
    // Ordinals resolve per playlist: "track 34 of playlist 2" is the 34th
    // item of slot 1, whichever playlist is active.
    const playlists = Array.from({ length: PRO_ROOM_PLAYLIST_SLOT_COUNT }, (_, slot) => {
      const items = playlistItemsAt(this.activeRoom.playlist, this.activeRoom.playlistSlots, slot);
      return {
        playlist: slot + 1,
        active: slot === activeSlot,
        itemCount: items.length,
        items: slot === activeSlot ? playlist : botItems(items),
      };
    });
    return {
      actorName: queueAdditionActorName(auth.session.displayName, 'Peer'),
      room: {
        playlistRevision: this.activeRoom.playlistRevision,
        currentQueueItemId: this.activeRoom.currentQueueItemId,
        playbackState: this.activeRoom.playback.state,
        systemAudioShared: this.activeRoom.systemAudio.status === 'live',
        currentYoutubeSubItemNumber:
          this.activeRoom.playback.youtubeSubIndex === null
            ? null
            : this.activeRoom.playback.youtubeSubIndex + 1,
        repeatMode:
          this.activeRoom.queueMode.repeatMode === 2
            ? 'one'
            : this.activeRoom.queueMode.repeatMode === 1
              ? 'all'
              : 'off',
        shuffleEnabled: this.activeRoom.queueMode.shuffleEnabled,
        effects: structuredClone(this.activeRoom.effects.effects),
        playlist,
        activePlaylist: activeSlot + 1,
        playlists,
      },
    };
  }

  async handleInternalBotContext(request: Request) {
    if (!this.activeRoom.provisioned || this.activeRoom.status !== 'active') {
      return errorResponse('BOT_ROOM_ONLY', 400);
    }
    const auth = await this.requireSession(request, { activePresence: true });
    if (auth.response) return auth.response;
    if (auth.session.role === 'member') {
      return errorResponse('ADMINISTRATOR_REQUIRED', 403);
    }
    const parsed = await this.parseBody(request, 2 * 1024);
    if (
      parsed.response ||
      !hasExactKeys(parsed.value, ['roomCode', 'roomGeneration', 'requestId', 'prompt']) ||
      parsed.value.roomCode !== this.activeRoom.roomCode ||
      exactInternalRoomGeneration(request, parsed.value) !== this.activeRoom.roomGeneration ||
      !matchesPattern(parsed.value.requestId, BOT_REQUEST_ID_RE) ||
      boundedString(parsed.value.prompt, 500) === null
    ) {
      return parsed.response || errorResponse('INVALID_REQUEST', 400);
    }

    const prompt = boundedString(parsed.value.prompt, 500);
    if (prompt === null) return errorResponse('INVALID_REQUEST', 400);
    const scope = `bot-context:${auth.tokenHash}`;
    const fingerprint = await this.idempotencyFingerprint(scope, {
      roomCode: this.activeRoom.roomCode,
      prompt,
    });
    const storageKey = `${scope}:${parsed.value.requestId}`;
    const receipt = this.activeRoom.idempotency[storageKey];
    if (receipt && !constantTimeEqual(receipt.fingerprint, fingerprint)) {
      return errorResponse('IDEMPOTENCY_CONFLICT', 409);
    }
    const nowMs = Date.now();
    if (receipt) {
      const executeReceipt =
        this.activeRoom.idempotency[`bot-execute:${auth.tokenHash}:${parsed.value.requestId}`];
      if (executeReceipt?.body) return jsonResponse({ replay: executeReceipt.body });
      const leaseExpiresAtMs = receipt.body?.leaseExpiresAtMs;
      return errorResponse(
        isSafeInteger(leaseExpiresAtMs) && leaseExpiresAtMs > nowMs
          ? 'BOT_REQUEST_IN_PROGRESS'
          : 'BOT_REQUEST_EXPIRED',
        409,
        isSafeInteger(leaseExpiresAtMs) && leaseExpiresAtMs > nowMs
          ? { 'retry-after': String(Math.max(1, Math.ceil((leaseExpiresAtMs - nowMs) / 1000))) }
          : {},
      );
    }

    const leaseToken = randomToken(24);
    {
      const minuteKey = `bot-minute:${auth.tokenHash}`;
      const hourKey = roomStorage.botRoomHour(this.activeRoom.roomCode);
      const minuteLimit = this.botRateLimitResponse(minuteKey, BOT_MEMBER_MINUTE_LIMIT, nowMs);
      if (minuteLimit) return minuteLimit;
      const hourLimit = this.botRateLimitResponse(hourKey, BOT_ROOM_HOUR_LIMIT, nowMs);
      if (hourLimit) return hourLimit;
      const capacityError = this.rateLimitCapacityResponse(
        this.activeRoom.botRateLimits,
        [minuteKey, hourKey],
        BOT_RATE_LIMIT_MAX_ITEMS,
        nowMs,
      );
      if (capacityError) return capacityError;
      this.recordBotRateLimit(minuteKey, BOT_MEMBER_MINUTE_MS, nowMs);
      this.recordBotRateLimit(hourKey, BOT_ROOM_HOUR_MS, nowMs);
      // The former daily policy used a different key. Remove its inert room
      // state as soon as the new policy records a request.
      delete this.activeRoom.botRateLimits[`bot-day:${this.activeRoom.roomCode}`];
      this.storeIdempotency(
        scope,
        parsed.value.requestId,
        fingerprint,
        {
          leaseToken,
          leaseExpiresAtMs: nowMs + PRO_ROOM_BOT_REQUEST_LEASE_MS,
          playlistRevision: this.activeRoom.playlistRevision,
          playing: playbackOrigin(this.upcomingPlayback()),
        },
        200,
      );
      await this.persist();
    }
    return jsonResponse({ leaseToken, ...this.publicBotContext(auth) });
  }

  /** What the room plays, or the start that it is preparing, which BOT's Next steps on from. */
  upcomingPlayback(): PlaybackState {
    return this.activeRoom.pendingPlaybackTransition?.target ?? this.activeRoom.playback;
  }

  /**
   * What BOT says when the room went on to another track or video while it was
   * thinking, or null when the media is still the one that somebody asked to
   * skip. A pause, a seek and a repeat keep it.
   */
  botAnswerForMovedOnRoom(receipt: JsonRecord | null | undefined, answer: string): string | null {
    // A receipt that an older version stored does not name the media.
    if (receipt?.playing === undefined) return null;
    const upcoming = this.upcomingPlayback();
    const before = isRecord(receipt.playing) ? receipt.playing : null;
    const sameRow = (before?.queueItemId ?? null) === upcoming.queueItemId;
    if (sameRow && (before?.youtubeSubIndex ?? null) === upcoming.youtubeSubIndex) return null;
    if (this.activeRoom.playlist.length === 0) return botAnswer(answer, 'no_tracks');
    if (upcoming.queueItemId === null) return botAnswer(answer, 'list_ended');
    if (upcoming.state !== 'playing') return botAnswer(answer, 'not_run');
    if (sameRow) return botAnswer(answer, 'playing_item', (upcoming.youtubeSubIndex ?? 0) + 1);
    const index = this.activeRoom.playlist.findIndex(
      (item) => item.queueItemId === upcoming.queueItemId,
    );
    return botAnswer(answer, 'playing_track', index + 1);
  }

  /** Whether the command runs, or 'no_media' when nothing is there to play or pause. */
  async runBotDeveloperCommand(
    requestId: string,
    command: DeveloperControlCommand,
  ): Promise<boolean | 'no_media'> {
    const idempotencyKey = await botDerivedIdempotencyKey(requestId, 'command');
    const response = await this.withStateCapacityRollback(
      () =>
        this.handleInternalDeveloperCommandCreate(
          new Request('https://pro-room.internal' + roomRoutes.commands.create, {
            method: 'POST',
            headers: {
              'content-type': 'application/json',
              ...proRoomGenerationWireHeaders(this.activeRoom.roomGeneration),
            },
            body: JSON.stringify({
              roomCode: this.activeRoom.roomCode,
              ...proRoomGenerationWireFields(this.activeRoom.roomGeneration),
              keyId: BOT_DEVELOPER_KEY_ID,
              developerAuthorityEpoch: this.activeRoom.developerAuthorityEpoch,
              idempotencyKey,
              command,
            }),
          }),
          true,
        ),
      { rollbackStorageFailure: true, operation: 'bot' },
    );
    if (!response.ok) return false;
    const result = await response
      .clone()
      .json()
      .catch(() => null);
    // Command creation intentionally stays HTTP 202 for the public async API,
    // even when the Durable Object can already determine a terminal result.
    // BOT is an in-process caller, so it must inspect that terminal body rather
    // than treating every 202 as a successful action. The same check applies to
    // idempotent replays of a previously rejected command.
    if (!isRecord(result)) return false;
    if (result.status === 'rejected' && result.resultCode === 'no_media') return 'no_media';
    return (
      result.status === 'pending' || result.status === 'dispatched' || result.status === 'applied'
    );
  }

  /**
   * BOT is only an alternate command surface; it never widens the calling
   * room member's authority. In particular, a delegated administrator whose
   * playback toggle was revoked may still converse with BOT or add media,
   * but cannot smuggle a play/pause/next/item-selection action through the
   * internal Developer-command executor.
   */
  missingBotPermission(session: RoomSession, plan: BotPlan): BotAnswerCode | null {
    const changesMedia =
      plan.intent === 'add_youtube' ||
      plan.intent === 'remove_items' ||
      plan.intent === 'clear_queue' ||
      plan.intent === 'queue_mode' ||
      // Playing from another playlist switches the room's queue first.
      (plan.intent === 'play_existing' &&
        plan.playlist !== undefined &&
        plan.playlist - 1 !== this.activePlaylistSlot());
    if (changesMedia && !this.sessionHasPermission(session, 'media.add')) {
      return 'media_permission';
    }
    const controlsPlayback =
      plan.intent === 'playback' ||
      plan.intent === 'play_existing' ||
      (plan.intent === 'add_youtube' && plan.playAddedIndex >= 0);
    return controlsPlayback && !this.sessionHasPermission(session, 'playback.control')
      ? 'playback_permission'
      : null;
  }

  async handleInternalBotExecute(request: Request) {
    if (!this.activeRoom.provisioned || this.activeRoom.status !== 'active') {
      return errorResponse('BOT_ROOM_ONLY', 400);
    }
    const auth = await this.requireSession(request, { activePresence: true });
    if (auth.response) return auth.response;
    if (auth.session.role === 'member') {
      return errorResponse('ADMINISTRATOR_REQUIRED', 403);
    }
    const parsed = await this.parseBody(request, 64 * 1024);
    if (
      parsed.response ||
      !hasExactKeys(parsed.value, [
        'roomCode',
        'roomGeneration',
        'requestId',
        'leaseToken',
        'plan',
        'tracks',
      ]) ||
      parsed.value.roomCode !== this.activeRoom.roomCode ||
      exactInternalRoomGeneration(request, parsed.value) !== this.activeRoom.roomGeneration ||
      !matchesPattern(parsed.value.requestId, BOT_REQUEST_ID_RE) ||
      !matchesPattern(parsed.value.leaseToken, BOT_LEASE_TOKEN_RE) ||
      !Array.isArray(parsed.value.tracks)
    ) {
      return parsed.response || errorResponse('INVALID_REQUEST', 400);
    }
    const requested = parseBotPlan(parsed.value.plan);
    if (!requested) return errorResponse('INVALID_REQUEST', 400);
    // A refused action never runs: BOT only says which permission it needs, and
    // the room keeps that like any other answer.
    const missingPermission = this.missingBotPermission(auth.session, requested);
    const plan: BotPlan = missingPermission
      ? { intent: 'answer', answer: botAnswer(requested.answer || '', missingPermission) }
      : requested;
    // The capability the effect settings themselves ask for.
    if (
      plan.intent === 'virtual_treble' &&
      !sessionCapabilities(this.activeRoom, auth.session).includes('effects.control')
    ) {
      return errorResponse('CAPABILITY_REQUIRED', 403);
    }
    const tracks =
      plan.intent === 'add_youtube'
        ? parseBotTracks(parsed.value.tracks)
        : missingPermission || parsed.value.tracks.length === 0
          ? []
          : null;
    if (!tracks) return errorResponse('INVALID_REQUEST', 400);

    const contextScope = `bot-context:${auth.tokenHash}`;
    const contextReceipt = this.activeRoom.idempotency[`${contextScope}:${parsed.value.requestId}`];
    if (
      !contextReceipt ||
      !constantTimeEqual(contextReceipt.body?.leaseToken, parsed.value.leaseToken)
    ) {
      return errorResponse('BOT_CONTEXT_REQUIRED', 409);
    }

    const scope = `bot-execute:${auth.tokenHash}`;
    const fingerprint = await this.idempotencyFingerprint(scope, { plan, tracks });
    const replay = this.replayIdempotency(scope, parsed.value.requestId, fingerprint);
    if (replay) return replay;
    const revisionFencedPlan =
      plan.intent === 'clear_queue' ||
      (plan.intent === 'play_existing' && plan.youtubeSubItemNumber !== undefined);
    if (
      revisionFencedPlan &&
      (contextReceipt.body?.playlistRevision !== plan.basePlaylistRevision ||
        this.activeRoom.playlistRevision !== plan.basePlaylistRevision)
    ) {
      return errorResponse('BOT_CONTEXT_STALE', 409);
    }
    const contextLeaseExpiresAtMs = contextReceipt.body?.leaseExpiresAtMs;
    if (!isSafeInteger(contextLeaseExpiresAtMs) || contextLeaseExpiresAtMs <= Date.now()) {
      return errorResponse('BOT_CONTEXT_REQUIRED', 409);
    }
    // Another administrator can switch playlists while BOT plans and searches.
    // A plan runs on the playlist its request named: selecting or removing an
    // existing item reaches it while inactive, but an addition or a playback
    // command acts on the active playlist, so that must still be the named one.
    if (
      (plan.intent === 'add_youtube' || plan.intent === 'playback') &&
      plan.playlist !== undefined &&
      plan.playlist - 1 !== this.activePlaylistSlot()
    ) {
      return errorResponse('BOT_ACTION_FAILED', 409);
    }

    // The terminal browser receipt has a separate ledger from Developer
    // operations. Check its slot before publishing any intermediate commit.
    try {
      this.reserveIdempotencySlot(scope, parsed.value.requestId);
    } catch (error) {
      if (!(error instanceof RoomStateCapacityError)) throw error;
      this.recordDiagnostic('state_capacity', {
        reason: error.diagnosticReason,
        status: 409,
        operation: 'bot',
      });
      return errorResponse('ROOM_STATE_CAPACITY_EXCEEDED', 409);
    }
    const mutateQueue = (input: Request, terminal: BotTerminalOptions | null = null) =>
      this.withStateCapacityRollback(
        () => this.handleInternalDeveloperQueueMutation(input, terminal, true),
        {
          rollbackStorageFailure: true,
          operation: 'bot',
        },
      );

    let addedCount = 0;
    let playbackChanged = false;
    // What the room found instead of the planned outcome, when it can say it.
    let outcome: BotAnswerCode | null = null;
    // The track that somebody asked to skip is over. Next would skip the new one.
    const movedOn =
      plan.intent === 'playback' && plan.playbackCommand === 'next'
        ? this.botAnswerForMovedOnRoom(contextReceipt.body, plan.answer || '')
        : null;
    let destructiveResponseBody: JsonRecord | null = null;
    if (plan.intent === 'add_youtube') {
      const queueIdempotencyKey = await botDerivedIdempotencyKey(parsed.value.requestId, 'queue');
      const queueResponse = await mutateQueue(
        new Request('https://pro-room.internal' + roomRoutes.queue.mutate, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            ...proRoomGenerationWireHeaders(this.activeRoom.roomGeneration),
          },
          body: JSON.stringify({
            roomCode: this.activeRoom.roomCode,
            ...proRoomGenerationWireFields(this.activeRoom.roomGeneration),
            keyId: BOT_DEVELOPER_KEY_ID,
            developerAuthorityEpoch: this.activeRoom.developerAuthorityEpoch,
            idempotencyKey: queueIdempotencyKey,
            actorName: queueAdditionActorName(`${auth.session.displayName} · BOT`, 'BOT'),
            mutation: { type: 'add_youtube_batch', items: tracks },
          }),
        }),
      );
      if (!queueResponse.ok) {
        const queueError = await queueResponse
          .clone()
          .json()
          .catch(() => null);
        if (!isRecord(queueError) || queueError.error !== 'PLAYLIST_CAPACITY_EXCEEDED') {
          return errorResponse('BOT_ACTION_FAILED', 409);
        }
        outcome = 'playlist_full';
      } else {
        addedCount = tracks.length;
      }
      if (addedCount > 0 && plan.playAddedIndex >= 0) {
        const targetVideoId = tracks[plan.playAddedIndex]?.videoId;
        const target = [...this.activeRoom.playlist]
          .reverse()
          .find(
            (item) =>
              item.source.kind === 'youtube' &&
              item.source.videoId === targetVideoId &&
              item.developerOwnerKeyId === BOT_DEVELOPER_KEY_ID,
          );
        if (target) {
          const played = await this.runBotDeveloperCommand(parsed.value.requestId, {
            type: 'play_item',
            queueItemId: target.queueItemId,
          });
          playbackChanged = played === true;
        }
      }
    } else if (plan.intent === 'play_existing') {
      const targetPlaylist =
        plan.playlist === undefined
          ? this.activeRoom.playlist
          : playlistItemsAt(
              this.activeRoom.playlist,
              this.activeRoom.playlistSlots,
              plan.playlist - 1,
            );
      const target = targetPlaylist.find((item) => item.queueItemId === plan.queueItemId);
      if (!target) {
        return errorResponse('QUEUE_ITEM_NOT_FOUND', 404);
      }
      const youtubeSubIndex =
        plan.youtubeSubItemNumber === undefined ? undefined : plan.youtubeSubItemNumber - 1;
      if (
        youtubeSubIndex !== undefined &&
        (target.source.kind !== 'youtube' ||
          target.source.videoIds === undefined ||
          youtubeSubIndex >= target.source.videoIds.length)
      ) {
        return errorResponse('INVALID_REQUEST', 400);
      }
      const played = await this.runBotDeveloperCommand(parsed.value.requestId, {
        type: 'play_item',
        queueItemId: plan.queueItemId,
        ...(youtubeSubIndex === undefined ? {} : { youtubeSubIndex }),
        ...(plan.playlist === undefined ? {} : { playlist: plan.playlist }),
      });
      playbackChanged = played === true;
      if (!playbackChanged) return errorResponse('BOT_ACTION_FAILED', 409);
    } else if (plan.intent === 'remove_items' || plan.intent === 'clear_queue') {
      const queueIdempotencyKey = await botDerivedIdempotencyKey(parsed.value.requestId, 'queue');
      const queueResponse = await mutateQueue(
        new Request('https://pro-room.internal' + roomRoutes.queue.mutate, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            ...proRoomGenerationWireHeaders(this.activeRoom.roomGeneration),
          },
          body: JSON.stringify({
            roomCode: this.activeRoom.roomCode,
            ...proRoomGenerationWireFields(this.activeRoom.roomGeneration),
            keyId: BOT_DEVELOPER_KEY_ID,
            developerAuthorityEpoch: this.activeRoom.developerAuthorityEpoch,
            idempotencyKey: queueIdempotencyKey,
            mutation:
              plan.intent === 'remove_items'
                ? {
                    type: 'remove_many',
                    queueItemIds: plan.queueItemIds,
                    ...(plan.playlist === undefined ? {} : { playlist: plan.playlist }),
                  }
                : { type: 'clear' },
          }),
        }),
        {
          action: plan.intent,
          languageHint: plan.answer || '',
          ...(plan.intent === 'clear_queue'
            ? { expectedPlaylistRevision: plan.basePlaylistRevision }
            : {}),
          terminalScope: scope,
          terminalKey: parsed.value.requestId,
          terminalFingerprint: fingerprint,
        },
      );
      if (!queueResponse.ok) {
        const queueError = await queueResponse
          .clone()
          .json()
          .catch(() => null);
        if (isRecord(queueError) && queueError.error === 'BOT_CONTEXT_STALE') return queueResponse;
        return errorResponse('BOT_ACTION_FAILED', 409);
      }
      destructiveResponseBody =
        this.activeRoom.idempotency[`${scope}:${parsed.value.requestId}`]?.body || null;
      if (!destructiveResponseBody) return errorResponse('BOT_ACTION_FAILED', 409);
    } else if (plan.intent === 'playback' && movedOn === null) {
      const playbackRevision = this.activeRoom.playback.revision;
      const controlled = await this.runBotDeveloperCommand(parsed.value.requestId, {
        type: plan.playbackCommand,
      });
      if (!controlled) return errorResponse('BOT_ACTION_FAILED', 409);
      const { playlist, playback, pendingPlaybackTransition, systemAudio } = this.activeRoom;
      if (
        plan.playbackCommand === 'pause' &&
        systemAudio.status === 'live' &&
        playback.revision === playbackRevision
      ) {
        // Nothing was left to pause, but everyone still hears the share.
        return errorResponse('BOT_ACTION_FAILED', 409);
      }
      const silent = playback.state === 'idle' && !pendingPlaybackTransition;
      if (playlist.length === 0) {
        outcome = 'no_tracks';
      } else if (controlled === 'no_media') {
        // Shared system audio plays although no track does.
        if (systemAudio.status !== 'idle') return errorResponse('BOT_ACTION_FAILED', 409);
        outcome = 'nothing_playing';
      } else {
        playbackChanged = true;
        if (silent && plan.playbackCommand === 'next') outcome = 'list_ended';
      }
    } else if (plan.intent === 'queue_mode') {
      const modeIdempotencyKey = await botDerivedIdempotencyKey(parsed.value.requestId, 'mode');
      const queueModeResponse = await this.withStateCapacityRollback(
        () =>
          this.handleInternalDeveloperQueueModeUpdate(
            new Request('https://pro-room.internal' + roomRoutes.queue.updateMode, {
              method: 'POST',
              headers: {
                'content-type': 'application/json',
                ...proRoomGenerationWireHeaders(this.activeRoom.roomGeneration),
              },
              body: JSON.stringify({
                roomCode: this.activeRoom.roomCode,
                ...proRoomGenerationWireFields(this.activeRoom.roomGeneration),
                keyId: BOT_DEVELOPER_KEY_ID,
                developerAuthorityEpoch: this.activeRoom.developerAuthorityEpoch,
                idempotencyKey: modeIdempotencyKey,
                queueMode: {
                  baseRevision: this.activeRoom.queueMode.revision,
                  repeatMode:
                    plan.repeatMode ||
                    (this.activeRoom.queueMode.repeatMode === 2
                      ? 'one'
                      : this.activeRoom.queueMode.repeatMode === 1
                        ? 'all'
                        : 'off'),
                  shuffleEnabled:
                    plan.shuffleEnabled === undefined
                      ? this.activeRoom.queueMode.shuffleEnabled
                      : plan.shuffleEnabled,
                },
              }),
            }),
            true,
          ),
        { rollbackStorageFailure: true, operation: 'bot' },
      );
      if (!queueModeResponse.ok) return errorResponse('BOT_ACTION_FAILED', 409);
    } else if (plan.intent === 'virtual_treble') {
      const effectsChanged = await this.runBotDeveloperCommand(parsed.value.requestId, {
        type: 'set_effects',
        effects: { virtualTreble: { enabled: plan.virtualTrebleEnabled } },
      });
      if (effectsChanged !== true) return errorResponse('BOT_ACTION_FAILED', 409);
    }

    if (destructiveResponseBody) return jsonResponse(destructiveResponseBody);

    const fallbackSummary =
      addedCount > 0
        ? `Added ${addedCount} track${addedCount === 1 ? '' : 's'}${playbackChanged ? ' and started playback' : ''}.`
        : playbackChanged
          ? 'Playback updated.'
          : 'Done.';
    const responseBody = {
      ok: true,
      summary:
        movedOn ??
        (outcome
          ? botAnswer(plan.answer || '', outcome)
          : addedCount > 0
            ? fallbackSummary
            : plan.answer || fallbackSummary),
      addedCount,
      playbackChanged,
    };
    const requestId = parsed.value.requestId;
    return this.withStateCapacityRollback(
      async () => {
        this.storeIdempotency(scope, requestId, fingerprint, responseBody);
        await this.persist();
        return jsonResponse(responseBody);
      },
      { rollbackStorageFailure: true, operation: 'bot' },
    );
  }

  developerAuthorityEpochError(value: unknown) {
    if (value === undefined) {
      return this.activeRoom.developerAuthorityEpoch === 0
        ? null
        : errorResponse('DEVELOPER_API_AUTHORITY_STALE', 409);
    }
    if (!isSafeNonNegativeInteger(value)) return errorResponse('INVALID_REQUEST', 400);
    return value === this.activeRoom.developerAuthorityEpoch
      ? null
      : errorResponse('DEVELOPER_API_AUTHORITY_STALE', 409);
  }

  async developerMutationCredentialError(keyId: string, requiredScope: number, trustedBot = false) {
    // Only in-process BOT calls can opt out of the external API credential
    // check. A caller-selected key id or JSON field cannot grant this flag.
    if (trustedBot && keyId === BOT_DEVELOPER_KEY_ID) return null;
    const error = await checkDeveloperMutationCredential(
      this.env.DEVELOPER_API_DB,
      keyId,
      this.activeRoom.roomCode,
      this.activeRoom.roomGeneration,
      this.activeRoom.developerAuthorityEpoch,
      requiredScope,
    );
    return error
      ? errorResponse(
          error,
          error === 'BACKEND_UNAVAILABLE' ? 503 : error === 'FORBIDDEN' ? 403 : 401,
        )
      : null;
  }

  async handleInternalDeveloperRead(request: Request) {
    if (!this.activeRoom.provisioned || this.activeRoom.status !== 'active') {
      return errorResponse('ROOM_NOT_FOUND', 404);
    }
    const parsed = await this.parseBody(request);
    if (parsed.response) return parsed.response;
    if (
      !hasExactKeys(
        parsed.value,
        ['projection'],
        ['keyId', 'effectsVersion', 'playlist', 'roomGeneration', 'developerAuthorityEpoch'],
      ) ||
      exactInternalRoomGeneration(request, parsed.value) !== this.activeRoom.roomGeneration ||
      (parsed.value.keyId !== undefined &&
        !matchesPattern(parsed.value.keyId, DEVELOPER_API_KEY_ID_RE)) ||
      (parsed.value.projection === 'effects'
        ? parsed.value.effectsVersion !== projectionSchema.effects
        : parsed.value.effectsVersion !== undefined) ||
      (parsed.value.projection === 'playlist-queue'
        ? !isDeveloperPlaylistNumber(parsed.value.playlist)
        : parsed.value.playlist !== undefined) ||
      typeof parsed.value.projection !== 'string' ||
      ![
        'room',
        'playback',
        'queue',
        'effects',
        'queue-mode',
        'playlists',
        'playlist-queue',
      ].includes(parsed.value.projection)
    ) {
      return errorResponse('INVALID_REQUEST', 400);
    }
    const authorityError = this.developerAuthorityEpochError(parsed.value.developerAuthorityEpoch);
    if (authorityError) return authorityError;
    if (isDeveloperPlaylistNumber(parsed.value.playlist)) {
      return jsonResponse(
        developerPlaylistQueue(this.activeRoom, parsed.value.playlist - 1, parsed.value.keyId),
      );
    }
    const projection = developerProjection(
      this.activeRoom,
      parsed.value.projection,
      Date.now(),
      parsed.value.keyId,
    );
    return projection ? jsonResponse(projection) : errorResponse('ROOM_STATE_INVALID', 503);
  }

  async handleInternalDeveloperCommandCreate(request: Request, trustedBot = false) {
    if (!this.activeRoom.provisioned || this.activeRoom.status !== 'active') {
      return errorResponse('ROOM_NOT_FOUND', 404);
    }
    const parsed = await this.parseBody(request, 1024);
    if (parsed.response) return parsed.response;
    if (
      !hasExactKeys(
        parsed.value,
        ['roomCode', 'keyId', 'idempotencyKey', 'command'],
        ['roomGeneration', 'developerAuthorityEpoch'],
      ) ||
      exactInternalRoomGeneration(request, parsed.value) !== this.activeRoom.roomGeneration ||
      parsed.value.roomCode !== this.activeRoom.roomCode ||
      !matchesPattern(parsed.value.keyId, DEVELOPER_API_KEY_ID_RE) ||
      !matchesPattern(parsed.value.idempotencyKey, IDEMPOTENCY_KEY_RE)
    ) {
      return errorResponse('INVALID_REQUEST', 400);
    }
    const authorityError = this.developerAuthorityEpochError(parsed.value.developerAuthorityEpoch);
    if (authorityError) return authorityError;
    const command = parseDeveloperCommand(parsed.value.command);
    if (!command) return errorResponse('INVALID_REQUEST', 400);

    const scope = `developer:${parsed.value.keyId}:playback`;
    const fingerprint = await this.idempotencyFingerprint(scope, command);
    const credentialError = await this.developerMutationCredentialError(
      parsed.value.keyId,
      command.type === 'set_effects'
        ? developerMutationScopes.effects
        : developerMutationScopes.playback,
      trustedBot,
    );
    if (credentialError) return credentialError;
    const replay = this.replayDeveloperCommandIdempotency(
      scope,
      parsed.value.idempotencyKey,
      fingerprint,
    );
    if (replay) return replay;

    let playItemYoutubeVideoId: string | undefined;
    // A play_item naming another playlist first switches to it, which stops
    // playback, and then plays the item there. Both commit together.
    const commandPlaylist =
      command.type === 'switch_playlist' || command.type === 'play_item'
        ? command.playlist
        : undefined;
    const switchSlot = commandPlaylist === undefined ? null : commandPlaylist - 1;
    const switchesPlaylist = switchSlot !== null && switchSlot !== this.activePlaylistSlot();
    if (command.type === 'play_item') {
      const target = (
        switchSlot === null
          ? this.activeRoom.playlist
          : playlistItemsAt(this.activeRoom.playlist, this.activeRoom.playlistSlots, switchSlot)
      ).find((item) => item.queueItemId === command.queueItemId);
      if (!target) {
        return errorResponse('QUEUE_ITEM_NOT_FOUND', 404);
      }
      if (command.youtubeSubIndex !== undefined) {
        if (
          target.source.kind !== 'youtube' ||
          target.source.videoIds === undefined ||
          command.youtubeSubIndex >= target.source.videoIds.length
        ) {
          return errorResponse('INVALID_REQUEST', 400);
        }
        playItemYoutubeVideoId = target.source.videoIds[command.youtubeSubIndex];
        if (playItemYoutubeVideoId === undefined) return errorResponse('INVALID_REQUEST', 400);
      }
    }

    const activeCount = Object.values(this.activeRoom.developerCommands).filter(
      (record) => record.status === 'pending' || record.status === 'dispatched',
    ).length;
    if (activeCount >= DEVELOPER_COMMAND_MAX_ACTIVE_ITEMS) {
      return errorResponse('COMMAND_CAPACITY_EXCEEDED', 409);
    }
    const idempotencyStorageKey = this.developerCommandIdempotencyStorageKey(
      scope,
      parsed.value.idempotencyKey,
    );
    if (!this.reserveDeveloperCommandIdempotencySlot(idempotencyStorageKey)) {
      return errorResponse('COMMAND_CAPACITY_EXCEEDED', 409);
    }
    if (!this.reserveDeveloperCommandSlot()) {
      return errorResponse('COMMAND_CAPACITY_EXCEEDED', 409);
    }

    const nowMs = Date.now();
    const commandId = `cmd_${randomToken(16)}`;
    const record: DeveloperCommandRecord = {
      roomCode: this.activeRoom.roomCode,
      commandId,
      keyId: parsed.value.keyId,
      idempotencyKey: parsed.value.idempotencyKey,
      command,
      createdAtMs: nowMs,
      expiresAtMs: nowMs + DEVELOPER_COMMAND_TTL_MS,
      retainUntilMs: nowMs + DEVELOPER_COMMAND_RETENTION_MS,
      coordinatorEpoch: this.activeRoom.presence.coordinatorEpoch,
      expected: {
        queueItemId: this.activeRoom.currentQueueItemId,
        playlistRevision: this.activeRoom.playlistRevision,
        playbackRevision: this.activeRoom.playback.revision,
      },
      status: 'pending',
    };
    this.activeRoom.developerCommands[commandId] = record;
    const responseBody = publicDeveloperCommand(record);
    this.activeRoom.developerCommandIdempotency[idempotencyStorageKey] = {
      idempotencyKey: parsed.value.idempotencyKey,
      fingerprint,
      commandId,
      body: responseBody,
      status: 202,
      expiresAtMs: nowMs + DEVELOPER_COMMAND_RETENTION_MS,
    };

    let authorityResult: PlaybackAuthorityResult | null = null;
    let playlistSwitch: ReturnType<MusixquareProRoom['applyPlaylistSwitch']> | null = null;
    if (switchesPlaylist) {
      playlistSwitch = this.applyPlaylistSwitch(switchSlot, nowMs);
      if (playlistSwitch.error === undefined) {
        this.enqueuePlaylistPlaybackEvents(
          playlistSwitch.cancelEvent,
          playlistSwitch.playbackCleared,
          nowMs,
        );
      }
    }
    if (playlistSwitch?.error !== undefined) {
      this.completeDeveloperCommand(record, 'rejected', 'execution_failed', nowMs);
    } else if (command.type === 'switch_playlist') {
      this.completeDeveloperCommand(
        record,
        'applied',
        switchesPlaylist ? 'applied' : 'already_applied',
        nowMs,
      );
    } else if (command.type === 'set_effects') {
      if (this.activeRoom.effects.revision >= Number.MAX_SAFE_INTEGER) {
        this.completeDeveloperCommand(record, 'rejected', 'execution_failed', nowMs);
      } else {
        const effects = mergeRoomEffectsPatch(this.activeRoom.effects.effects, command.effects);
        const changesEffects =
          JSON.stringify(effects) !== JSON.stringify(this.activeRoom.effects.effects);
        if (changesEffects) {
          this.activeRoom.effects = {
            revision: this.activeRoom.effects.revision + 1,
            updatedAtMs: nowMs,
            masterVolume: this.activeRoom.effects.masterVolume ?? 1,
            effects,
          };
          this.activeRoom.revision += 1;
        }
        this.completeDeveloperCommand(
          record,
          'applied',
          changesEffects ? 'applied' : 'already_applied',
          nowMs,
        );
      }
    } else {
      const baseRevision = this.activeRoom.playback.revision;
      const authorityCommand: PlaybackAuthorityCommand =
        command.type === 'play_item'
          ? {
              type: 'select',
              baseRevision,
              queueItemId: command.queueItemId,
              state: 'playing',
              positionSeconds: 0,
              ...(command.youtubeSubIndex === undefined
                ? {}
                : {
                    youtubeVideoId: playItemYoutubeVideoId as string,
                    youtubeSubIndex: command.youtubeSubIndex,
                  }),
            }
          : command.type === 'seek'
            ? { type: 'seek', baseRevision, positionSeconds: command.positionSeconds }
            : { type: command.type, baseRevision };
      authorityResult = this.applyPlaybackAuthorityCommand(authorityCommand, nowMs, commandId);
      if (authorityResult.error) {
        this.completeDeveloperCommand(
          record,
          'rejected',
          authorityResult.error === 'NO_MEDIA'
            ? 'no_media'
            : authorityResult.error === 'PLAYBACK_REVISION_CONFLICT'
              ? 'stale_queue'
              : authorityResult.error === 'SYSTEM_AUDIO_ACTIVE'
                ? 'unsupported_mode'
                : 'execution_failed',
          nowMs,
        );
      } else if (authorityResult.status === 'unchanged') {
        this.completeDeveloperCommand(record, 'applied', 'already_applied', nowMs);
      }
    }
    this.syncDeveloperCommandIdempotency(record);
    this.enqueuePlaybackOutcome(authorityResult, nowMs);
    await this.persist();
    if (command.type === 'set_effects' && record.resultCode === 'applied') {
      await this.broadcastServerEvent(
        this.invalidationEvent({ effectsRevision: this.activeRoom.effects.revision }),
      );
    }
    if (playlistSwitch && playlistSwitch.error === undefined) {
      await this.broadcastServerEvent(
        this.invalidationEvent({
          playlistRevision: this.activeRoom.playlistRevision,
          playbackRevision: this.activeRoom.playback.revision,
        }),
      );
    }
    return jsonResponse(publicDeveloperCommand(record), 202);
  }

  async handleInternalDeveloperCommandStatus(request: Request) {
    if (!this.activeRoom.provisioned || this.activeRoom.status !== 'active') {
      return errorResponse('ROOM_NOT_FOUND', 404);
    }
    const parsed = await this.parseBody(request, 1024);
    if (parsed.response) return parsed.response;
    if (
      !hasExactKeys(
        parsed.value,
        ['roomCode', 'keyId', 'commandId'],
        ['roomGeneration', 'developerAuthorityEpoch'],
      ) ||
      exactInternalRoomGeneration(request, parsed.value) !== this.activeRoom.roomGeneration ||
      parsed.value.roomCode !== this.activeRoom.roomCode ||
      !matchesPattern(parsed.value.keyId, DEVELOPER_API_KEY_ID_RE) ||
      !matchesPattern(parsed.value.commandId, DEVELOPER_COMMAND_ID_RE)
    ) {
      return errorResponse('INVALID_REQUEST', 400);
    }
    const authorityError = this.developerAuthorityEpochError(parsed.value.developerAuthorityEpoch);
    if (authorityError) return authorityError;
    const commandId = parsed.value.commandId;
    const developerKeyId = parsed.value.keyId;
    const record = this.activeRoom.developerCommands[commandId];
    // A command created by another API key is deliberately indistinguishable
    // from an unknown ID.
    if (record && !constantTimeEqual(record.keyId, developerKeyId)) {
      return errorResponse('COMMAND_NOT_FOUND', 404);
    }
    if (record) return jsonResponse(publicDeveloperCommand(record));

    // Terminal command records may leave the 64-slot polling ledger before
    // their ten-minute contract window under sustained use. The separate,
    // larger idempotency ledger retains the sanitized terminal body and is
    // still strictly key-bound.
    const prefix = `developer:${developerKeyId}:playback:`;
    const retained = Object.entries(this.activeRoom.developerCommandIdempotency).find(
      ([storageKey, candidate]) =>
        storageKey.startsWith(prefix) &&
        candidate.commandId === commandId &&
        candidate.body?.commandId === commandId &&
        (candidate.body.status === 'applied' ||
          candidate.body.status === 'rejected' ||
          candidate.body.status === 'expired'),
    )?.[1];
    return retained ? jsonResponse(retained.body) : errorResponse('COMMAND_NOT_FOUND', 404);
  }

  async handleInternalDeveloperQueueMutation(
    request: Request,
    botTerminal: BotTerminalOptions | null = null,
    trustedBot = false,
  ) {
    if (!this.activeRoom.provisioned || this.activeRoom.status !== 'active') {
      return errorResponse('ROOM_NOT_FOUND', 404);
    }
    const parsed = await this.parseBody(request, DEVELOPER_QUEUE_MUTATION_REQUEST_MAX_BYTES);
    if (parsed.response) return parsed.response;
    if (
      !hasExactKeys(
        parsed.value,
        ['roomCode', 'keyId', 'idempotencyKey', 'mutation'],
        ['actorName', 'roomGeneration', 'developerAuthorityEpoch'],
      ) ||
      exactInternalRoomGeneration(request, parsed.value) !== this.activeRoom.roomGeneration ||
      parsed.value.roomCode !== this.activeRoom.roomCode ||
      !matchesPattern(parsed.value.keyId, DEVELOPER_API_KEY_ID_RE) ||
      !matchesPattern(parsed.value.idempotencyKey, IDEMPOTENCY_KEY_RE) ||
      (parsed.value.actorName !== undefined &&
        boundedString(parsed.value.actorName, MAX_DISPLAY_NAME_LENGTH) === null)
    ) {
      return errorResponse('INVALID_REQUEST', 400);
    }
    const authorityError = this.developerAuthorityEpochError(parsed.value.developerAuthorityEpoch);
    if (authorityError) return authorityError;
    const developerKeyId = parsed.value.keyId;
    const idempotencyKey = parsed.value.idempotencyKey;
    const actorName = parsed.value.actorName;
    const mutation = parseDeveloperQueueMutation(parsed.value.mutation);
    if (!mutation) return errorResponse('INVALID_REQUEST', 400);
    const botTerminalAction =
      mutation.type === 'remove_many'
        ? 'remove_items'
        : mutation.type === 'clear'
          ? 'clear_queue'
          : null;
    if (
      botTerminal !== null &&
      (botTerminalAction === null ||
        botTerminal.action !== botTerminalAction ||
        !/^bot-execute:[A-Za-z0-9_-]{43}$/u.test(botTerminal.terminalScope || '') ||
        !BOT_REQUEST_ID_RE.test(botTerminal.terminalKey || '') ||
        !SHA256_RE.test(botTerminal.terminalFingerprint || '') ||
        (botTerminalAction === 'clear_queue' &&
          !isSafeNonNegativeInteger(botTerminal.expectedPlaylistRevision)) ||
        (botTerminalAction === 'remove_items' &&
          botTerminal.expectedPlaylistRevision !== undefined) ||
        (botTerminal.languageHint !== undefined &&
          boundedString(botTerminal.languageHint, 240, true) === null))
    ) {
      return errorResponse('INVALID_REQUEST', 400);
    }
    const scope = `developer:${developerKeyId}:queue:${mutation.type}`;
    const fingerprint = await this.idempotencyFingerprint(scope, mutation);
    const credentialError = await this.developerMutationCredentialError(
      developerKeyId,
      developerMutationScopes.queue,
      trustedBot,
    );
    if (credentialError) return credentialError;
    const replay = this.replayIdempotency(scope, idempotencyKey, fingerprint, null, developerKeyId);
    if (replay) return replay;
    // A removal naming a playlist answers with that playlist's queue; one
    // naming an inactive playlist leaves the active queue and playback alone.
    const removalIds =
      mutation.type === 'remove'
        ? [mutation.queueItemId]
        : mutation.type === 'remove_many'
          ? mutation.queueItemIds
          : null;
    const removalPlaylist =
      mutation.type === 'remove' || mutation.type === 'remove_many' ? mutation.playlist : undefined;
    const playlistSlot = removalPlaylist === undefined ? null : removalPlaylist - 1;
    if (removalIds && playlistSlot !== null && playlistSlot !== this.activePlaylistSlot()) {
      return this.removeInactivePlaylistItems({
        slot: playlistSlot,
        queueItemIds: removalIds,
        scope,
        idempotencyKey,
        fingerprint,
        developerKeyId,
        botTerminal,
      });
    }

    const nowMs = Date.now();
    let playlistChanged = false;
    let removedCount = null;
    let destructivePlaybackChanged = false;
    let playbackRemoval: AppliedPlaybackRemoval | null = null;
    // The public developer clear remains intentionally unfenced. BOT clear is
    // destructive and is therefore bound to the exact queue revision shown to
    // the model. Recheck here, after every parser/fingerprint await and directly
    // before mutation, so a stale plan cannot clear newly-added tracks.
    if (
      botTerminal !== null &&
      botTerminalAction === 'clear_queue' &&
      this.activeRoom.playlistRevision !== botTerminal.expectedPlaylistRevision
    ) {
      return errorResponse('BOT_CONTEXT_STALE', 409);
    }
    if (mutation.type === 'add_youtube') {
      if (this.activeRoom.playlist.length >= PLAYLIST_MAX_ITEMS) {
        return errorResponse('PLAYLIST_CAPACITY_EXCEEDED', 409);
      }
      const queueItemId = randomQueueItemId();
      const item: PlaylistItem = {
        queueItemId,
        name: mutation.name,
        ...(mutation.title === undefined ? {} : { title: mutation.title }),
        ...(mutation.artist === undefined ? {} : { artist: mutation.artist }),
        ...(mutation.thumbnail === undefined ? {} : { thumbnail: mutation.thumbnail }),
        source: {
          kind: 'youtube',
          videoId: mutation.videoId,
          ...(mutation.playlistId === undefined ? {} : { playlistId: mutation.playlistId }),
          ...(mutation.videoIds === undefined ? {} : { videoIds: [...mutation.videoIds] }),
        },
        developerOwnerKeyId: developerKeyId,
      };
      if (this.reusesInactiveQueueItemId([item])) {
        return errorResponse('QUEUE_ITEM_ID_CONFLICT', 409);
      }
      this.activeRoom.playlist.push(item);
      playlistChanged = true;
    } else if (mutation.type === 'add_youtube_batch') {
      if (this.activeRoom.playlist.length + mutation.items.length > PLAYLIST_MAX_ITEMS) {
        return errorResponse('PLAYLIST_CAPACITY_EXCEEDED', 409);
      }
      if (
        this.activeRoom.playlistRevision >= Number.MAX_SAFE_INTEGER ||
        this.activeRoom.revision >= Number.MAX_SAFE_INTEGER
      ) {
        return errorResponse('ROOM_STATE_CAPACITY_EXCEEDED', 409);
      }
      const items = mutation.items.map((candidate): PlaylistItem => ({
        queueItemId: randomQueueItemId(),
        name: candidate.name,
        ...(candidate.title === undefined ? {} : { title: candidate.title }),
        ...(candidate.artist === undefined ? {} : { artist: candidate.artist }),
        ...(candidate.thumbnail === undefined ? {} : { thumbnail: candidate.thumbnail }),
        source: {
          kind: 'youtube',
          videoId: candidate.videoId,
          ...(candidate.playlistId === undefined ? {} : { playlistId: candidate.playlistId }),
          ...(candidate.videoIds === undefined ? {} : { videoIds: [...candidate.videoIds] }),
        },
        developerOwnerKeyId: developerKeyId,
      }));
      if (this.reusesInactiveQueueItemId(items)) {
        return errorResponse('QUEUE_ITEM_ID_CONFLICT', 409);
      }
      this.activeRoom.playlist.push(...items);
      playlistChanged = true;
    } else if (mutation.type === 'remove') {
      const index = this.activeRoom.playlist.findIndex(
        (item) => item.queueItemId === mutation.queueItemId,
      );
      if (index === -1) return errorResponse('QUEUE_ITEM_NOT_FOUND', 404);
      const removed = new Set([mutation.queueItemId]);
      const removesPlayback = this.removalEndsPlayback(removed);
      if (removesPlayback && this.activeRoom.playback.revision >= Number.MAX_SAFE_INTEGER) {
        return errorResponse('PLAYBACK_REVISION_EXHAUSTED', 409);
      }
      const next = removesPlayback ? this.playbackAfterRemoval(removed) : null;
      this.activeRoom.playlist.splice(index, 1);
      playlistChanged = true;
      if (removesPlayback) {
        destructivePlaybackChanged = true;
        playbackRemoval = this.applyPlaybackAfterRemoval(next, nowMs);
      }
    } else if (mutation.type === 'remove_many') {
      const queueItemIds = new Set(mutation.queueItemIds);
      if (
        mutation.queueItemIds.some(
          (queueItemId) =>
            !this.activeRoom.playlist.some((item) => item.queueItemId === queueItemId),
        )
      ) {
        return errorResponse('QUEUE_ITEM_NOT_FOUND', 404);
      }
      if (
        this.activeRoom.playlistRevision >= Number.MAX_SAFE_INTEGER ||
        this.activeRoom.revision >= Number.MAX_SAFE_INTEGER
      ) {
        return errorResponse('ROOM_STATE_CAPACITY_EXCEEDED', 409);
      }
      const removesPlayback = this.removalEndsPlayback(queueItemIds);
      if (removesPlayback && this.activeRoom.playback.revision >= Number.MAX_SAFE_INTEGER) {
        return errorResponse('PLAYBACK_REVISION_EXHAUSTED', 409);
      }
      const next = removesPlayback ? this.playbackAfterRemoval(queueItemIds) : null;
      removedCount = queueItemIds.size;
      this.activeRoom.playlist = this.activeRoom.playlist.filter(
        (item) => !queueItemIds.has(item.queueItemId),
      );
      playlistChanged = true;
      if (removesPlayback) {
        destructivePlaybackChanged = true;
        playbackRemoval = this.applyPlaybackAfterRemoval(next, nowMs);
      }
    } else if (mutation.type === 'clear') {
      removedCount = this.activeRoom.playlist.length;
      if (this.activeRoom.playlist.length > 0) {
        if (
          this.activeRoom.playlistRevision >= Number.MAX_SAFE_INTEGER ||
          this.activeRoom.revision >= Number.MAX_SAFE_INTEGER
        ) {
          return errorResponse('ROOM_STATE_CAPACITY_EXCEEDED', 409);
        }
        const clearCurrentPlayback =
          this.activeRoom.currentQueueItemId !== null ||
          this.activeRoom.playback.queueItemId !== null ||
          this.activeRoom.playback.state !== 'idle';
        if (clearCurrentPlayback && this.activeRoom.playback.revision >= Number.MAX_SAFE_INTEGER) {
          return errorResponse('PLAYBACK_REVISION_EXHAUSTED', 409);
        }
        this.activeRoom.playlist = [];
        playlistChanged = true;
        if (clearCurrentPlayback) {
          destructivePlaybackChanged = true;
          this.activeRoom.currentQueueItemId = null;
          this.activeRoom.playback = {
            coordinatorEpoch: this.activeRoom.playback.coordinatorEpoch,
            revision: this.activeRoom.playback.revision + 1,
            state: 'idle',
            queueItemId: null,
            positionSeconds: 0,
            updatedAtMs: Math.max(this.activeRoom.playback.updatedAtMs, nowMs),
            youtubeVideoId: null,
            youtubeSubIndex: null,
          };
        }
      }
    } else if (mutation.type === 'clear_owned') {
      const ownedQueueItemIds = new Set(
        this.activeRoom.playlist
          .filter((item) => item.developerOwnerKeyId === developerKeyId)
          .map((item) => item.queueItemId),
      );
      if (ownedQueueItemIds.size > 0) {
        if (
          this.activeRoom.playlistRevision >= Number.MAX_SAFE_INTEGER ||
          this.activeRoom.revision >= Number.MAX_SAFE_INTEGER
        ) {
          return errorResponse('ROOM_STATE_CAPACITY_EXCEEDED', 409);
        }
        const clearCurrentPlayback =
          (this.activeRoom.currentQueueItemId !== null &&
            ownedQueueItemIds.has(this.activeRoom.currentQueueItemId)) ||
          (this.activeRoom.playback.queueItemId !== null &&
            ownedQueueItemIds.has(this.activeRoom.playback.queueItemId));
        if (clearCurrentPlayback && this.activeRoom.playback.revision >= Number.MAX_SAFE_INTEGER) {
          return errorResponse('PLAYBACK_REVISION_EXHAUSTED', 409);
        }
        this.activeRoom.playlist = this.activeRoom.playlist.filter(
          (item) => !ownedQueueItemIds.has(item.queueItemId),
        );
        playlistChanged = true;
        if (clearCurrentPlayback) {
          destructivePlaybackChanged = true;
          this.activeRoom.currentQueueItemId = null;
          this.activeRoom.playback = {
            coordinatorEpoch: this.activeRoom.playback.coordinatorEpoch,
            revision: this.activeRoom.playback.revision + 1,
            state: 'idle',
            queueItemId: null,
            positionSeconds: 0,
            updatedAtMs: Math.max(this.activeRoom.playback.updatedAtMs, nowMs),
            youtubeVideoId: null,
            youtubeSubIndex: null,
          };
        }
      }
    } else {
      if (mutation.basePlaylistRevision !== this.activeRoom.playlistRevision) {
        return errorResponse('PLAYLIST_REVISION_CONFLICT', 409);
      }
      const currentIds = this.activeRoom.playlist.map((item) => item.queueItemId);
      const requested = new Set(mutation.queueItemIds);
      if (
        currentIds.length !== mutation.queueItemIds.length ||
        currentIds.some((queueItemId) => !requested.has(queueItemId))
      ) {
        return errorResponse('PLAYLIST_REVISION_CONFLICT', 409);
      }
      playlistChanged = currentIds.some(
        (queueItemId, index) => queueItemId !== mutation.queueItemIds[index],
      );
      if (playlistChanged) {
        const itemById = new Map(this.activeRoom.playlist.map((item) => [item.queueItemId, item]));
        const reordered = mutation.queueItemIds.map((queueItemId) => itemById.get(queueItemId));
        if (reordered.some((item) => item === undefined)) {
          return errorResponse('PLAYLIST_REVISION_CONFLICT', 409);
        }
        this.activeRoom.playlist = reordered.filter(
          (item): item is PlaylistItem => item !== undefined,
        );
      }
    }

    if (playlistChanged) {
      reconcileQueueModePlaylist(this.activeRoom, nowMs);
      this.activeRoom.playlistRevision += 1;
      this.activeRoom.revision += 1;
      this.reconcileAssetGarbageCollection(nowMs);
    }
    let playbackCancelEvent: JsonRecord | null = null;
    const pendingTargetQueueItemId = this.activeRoom.pendingPlaybackTransition?.target.queueItemId;
    if (
      (destructivePlaybackChanged && !playbackRemoval) ||
      (pendingTargetQueueItemId != null &&
        !this.activeRoom.playlist.some((item) => item.queueItemId === pendingTargetQueueItemId))
    ) {
      playbackCancelEvent = this.cancelPendingPlayback('queue-item-removed', nowMs);
    }
    const responseBody =
      playlistSlot === null
        ? developerProjection(this.activeRoom, 'queue', nowMs, developerKeyId)
        : developerPlaylistQueue(this.activeRoom, playlistSlot, developerKeyId);
    const responseStatus =
      mutation.type === 'add_youtube' || mutation.type === 'add_youtube_batch' ? 201 : 200;
    this.storeDeveloperQueueIdempotency(
      scope,
      idempotencyKey,
      fingerprint,
      responseStatus,
      playlistSlot,
    );
    if (botTerminal !== null && botTerminalAction !== null && removedCount !== null) {
      this.storeIdempotency(
        botTerminal.terminalScope,
        botTerminal.terminalKey,
        botTerminal.terminalFingerprint,
        botDestructiveResult(
          botTerminalAction,
          removedCount,
          destructivePlaybackChanged,
          botTerminal.languageHint,
        ),
      );
    }
    if (playbackCancelEvent) this.enqueuePlaybackBroadcast(playbackCancelEvent);
    if (playbackRemoval) this.enqueuePlaybackRemoval(playbackRemoval, nowMs);
    else if (destructivePlaybackChanged) {
      this.enqueuePlaybackBroadcast(
        this.playbackCommitEvent(null, this.activeRoom.playback.updatedAtMs, nowMs),
      );
    }
    const addedCount =
      mutation.type === 'add_youtube'
        ? 1
        : mutation.type === 'add_youtube_batch'
          ? mutation.items.length
          : 0;
    const firstAddedTitle =
      mutation.type === 'add_youtube'
        ? mutation.title || mutation.name
        : mutation.type === 'add_youtube_batch'
          ? mutation.items[0]?.title || mutation.items[0]?.name
          : undefined;
    await this.persist();
    if (playlistChanged) {
      this.scheduleDeveloperInvalidationHint(
        addedCount > 0
          ? {
              actorName,
              fallback: 'API',
              count: addedCount,
              ...(firstAddedTitle === undefined ? {} : { firstTitle: firstAddedTitle }),
            }
          : null,
      );
    }
    return jsonResponse(responseBody, responseStatus);
  }

  async removeInactivePlaylistItems({
    slot,
    queueItemIds,
    scope,
    idempotencyKey,
    fingerprint,
    developerKeyId,
    botTerminal,
  }: {
    slot: number;
    queueItemIds: string[];
    scope: string;
    idempotencyKey: string;
    fingerprint: string;
    developerKeyId: string;
    botTerminal: BotTerminalOptions | null;
  }) {
    const room = this.activeRoom;
    const slots = room.playlistSlots ?? emptyPlaylistSlots<PlaylistItem>();
    const items = slots.inactive[slot] ?? [];
    const present = new Set(items.map((item) => item.queueItemId));
    if (queueItemIds.some((queueItemId) => !present.has(queueItemId))) {
      return errorResponse('QUEUE_ITEM_NOT_FOUND', 404);
    }
    if (
      room.playlistRevision >= Number.MAX_SAFE_INTEGER ||
      room.revision >= Number.MAX_SAFE_INTEGER
    ) {
      return errorResponse('ROOM_STATE_CAPACITY_EXCEEDED', 409);
    }
    const removed = new Set(queueItemIds);
    room.playlistSlots = {
      activeSlot: slots.activeSlot,
      inactive: slots.inactive.map((list, index) =>
        index === slot ? list.filter((item) => !removed.has(item.queueItemId)) : [...list],
      ),
    };
    // Summaries count every playlist, so clients refresh on this revision.
    room.playlistRevision += 1;
    room.revision += 1;
    this.reconcileAssetGarbageCollection(Date.now());
    const responseBody = developerPlaylistQueue(room, slot, developerKeyId);
    this.storeDeveloperQueueIdempotency(scope, idempotencyKey, fingerprint, 200, slot);
    if (botTerminal !== null) {
      this.storeIdempotency(
        botTerminal.terminalScope,
        botTerminal.terminalKey,
        botTerminal.terminalFingerprint,
        botDestructiveResult('remove_items', removed.size, false, botTerminal.languageHint),
      );
    }
    await this.persist();
    this.scheduleDeveloperInvalidationHint(null);
    return jsonResponse(responseBody);
  }

  async handleInternalDeveloperQueueModeUpdate(request: Request, trustedBot = false) {
    if (!this.activeRoom.provisioned || this.activeRoom.status !== 'active') {
      return errorResponse('ROOM_NOT_FOUND', 404);
    }
    const parsed = await this.parseBody(request, 4 * 1024);
    if (parsed.response) return parsed.response;
    if (
      !hasExactKeys(
        parsed.value,
        ['roomCode', 'keyId', 'idempotencyKey', 'queueMode'],
        ['roomGeneration', 'developerAuthorityEpoch'],
      ) ||
      exactInternalRoomGeneration(request, parsed.value) !== this.activeRoom.roomGeneration ||
      parsed.value.roomCode !== this.activeRoom.roomCode ||
      !matchesPattern(parsed.value.keyId, DEVELOPER_API_KEY_ID_RE) ||
      !matchesPattern(parsed.value.idempotencyKey, IDEMPOTENCY_KEY_RE) ||
      !parsed.value.queueMode ||
      typeof parsed.value.queueMode !== 'object' ||
      Array.isArray(parsed.value.queueMode) ||
      !hasExactKeys(parsed.value.queueMode, ['baseRevision', 'repeatMode', 'shuffleEnabled']) ||
      !isSafeNonNegativeInteger(parsed.value.queueMode.baseRevision) ||
      (parsed.value.queueMode.repeatMode !== 'off' &&
        parsed.value.queueMode.repeatMode !== 'all' &&
        parsed.value.queueMode.repeatMode !== 'one') ||
      typeof parsed.value.queueMode.shuffleEnabled !== 'boolean'
    ) {
      return errorResponse('INVALID_REQUEST', 400);
    }
    const authorityError = this.developerAuthorityEpochError(parsed.value.developerAuthorityEpoch);
    if (authorityError) return authorityError;

    const mutation = parsed.value.queueMode;
    const developerKeyId = parsed.value.keyId;
    const idempotencyKey = parsed.value.idempotencyKey;
    const shuffleEnabled = mutation.shuffleEnabled === true;
    const scope = `developer:${developerKeyId}:queue-mode:update`;
    const fingerprint = await this.idempotencyFingerprint(scope, mutation);
    const credentialError = await this.developerMutationCredentialError(
      developerKeyId,
      developerMutationScopes.playback,
      trustedBot,
    );
    if (credentialError) return credentialError;
    const replay = this.replayIdempotency(scope, idempotencyKey, fingerprint);
    if (replay) return replay;
    if (mutation.baseRevision !== this.activeRoom.queueMode.revision) {
      return errorResponse('QUEUE_MODE_REVISION_CONFLICT', 409);
    }

    const repeatMode = mutation.repeatMode === 'one' ? 2 : mutation.repeatMode === 'all' ? 1 : 0;
    const changed =
      repeatMode !== this.activeRoom.queueMode.repeatMode ||
      shuffleEnabled !== this.activeRoom.queueMode.shuffleEnabled;
    if (
      changed &&
      (this.activeRoom.queueMode.revision >= Number.MAX_SAFE_INTEGER ||
        this.activeRoom.revision >= Number.MAX_SAFE_INTEGER)
    ) {
      return errorResponse('ROOM_STATE_CAPACITY_EXCEEDED', 409);
    }

    if (changed) {
      const nowMs = Date.now();
      const shuffleSwitched = shuffleEnabled !== this.activeRoom.queueMode.shuffleEnabled;
      this.activeRoom.queueMode = {
        revision: this.activeRoom.queueMode.revision + 1,
        updatedAtMs: nowMs,
        repeatMode,
        shuffleEnabled,
        shuffleOrder: shuffleEnabled
          ? this.activeRoom.queueMode.shuffleEnabled
            ? [...this.activeRoom.queueMode.shuffleOrder]
            : shuffleOrderStartingAt(
                shuffledQueueItemIds(this.activeRoom.playlist),
                selectedQueueItemIds(this.activeRoom),
              )
          : [],
      };
      if (shuffleSwitched) restartPlaylistVideoShuffle(this.activeRoom);
      this.activeRoom.revision += 1;
    }

    const responseBody: JsonRecord = { ...developerQueueMode(this.activeRoom) };
    this.storeIdempotency(scope, idempotencyKey, fingerprint, responseBody);
    await this.persist();
    if (changed) {
      this.scheduleServerEvent(
        this.invalidationEvent({ queueModeRevision: this.activeRoom.queueMode.revision }),
      );
    }
    return jsonResponse(responseBody);
  }

  async handleInternalDeveloperMediaUploadCreate(request: Request) {
    if (!this.activeRoom.provisioned || this.activeRoom.status !== 'active') {
      return errorResponse('ROOM_NOT_FOUND', 404);
    }
    const parsed = await this.parseBody(request, 16 * 1024);
    if (parsed.response) return parsed.response;
    if (
      !hasExactKeys(
        parsed.value,
        ['roomCode', 'keyId', 'idempotencyKey', 'media'],
        ['roomGeneration', 'developerAuthorityEpoch'],
      ) ||
      exactInternalRoomGeneration(request, parsed.value) !== this.activeRoom.roomGeneration ||
      parsed.value.roomCode !== this.activeRoom.roomCode ||
      !matchesPattern(parsed.value.keyId, DEVELOPER_API_KEY_ID_RE) ||
      !matchesPattern(parsed.value.idempotencyKey, IDEMPOTENCY_KEY_RE)
    ) {
      return errorResponse('INVALID_REQUEST', 400);
    }
    const authorityError = this.developerAuthorityEpochError(parsed.value.developerAuthorityEpoch);
    if (authorityError) return authorityError;
    const developerKeyId = parsed.value.keyId;
    const idempotencyKey = parsed.value.idempotencyKey;
    const media = parseDeveloperMediaUpload(parsed.value.media);
    if (!media) return errorResponse('INVALID_MEDIA', 400);
    const scope = `developer:${developerKeyId}:media:reserve`;
    const fingerprint = await this.idempotencyFingerprint(scope, media);
    const credentialError = await this.developerMutationCredentialError(
      developerKeyId,
      developerMutationScopes.media,
    );
    if (credentialError) return credentialError;
    const replay = this.replayIdempotency(scope, idempotencyKey, fingerprint);
    if (replay) return replay;
    if (!this.env.PRO_MEDIA_BUCKET || !r2S3Config(this.env)) {
      return errorResponse('MEDIA_NOT_CONFIGURED', 503);
    }
    if (this.activeRoom.playlist.length >= PLAYLIST_MAX_ITEMS) {
      return errorResponse('PLAYLIST_CAPACITY_EXCEEDED', 409);
    }
    const assets = Object.values(this.activeRoom.assets);
    const reservations = assets.filter((asset) => asset.status === 'reserved');
    if (assets.length + Object.keys(this.activeRoom.stagingTombstones).length >= ASSET_MAX_ITEMS) {
      return errorResponse('ASSET_CAPACITY_EXCEEDED', 409);
    }
    if (reservations.length >= RESERVED_ASSET_MAX_ITEMS) {
      return errorResponse('RESERVATION_CAPACITY_EXCEEDED', 409);
    }
    if (
      reservations.filter((asset) => asset.reservedByDeveloperKeyId === developerKeyId).length >=
      RESERVED_ASSET_MAX_ITEMS_PER_DEVELOPER_KEY
    ) {
      return errorResponse('RESERVATION_CAPACITY_EXCEEDED', 409);
    }
    if (
      this.activeRoom.quota.usedBytes + this.activeRoom.quota.reservedBytes + media.byteLength >
      ROOM_QUOTA_BYTES
    ) {
      return errorResponse('ROOM_QUOTA_EXCEEDED', 409);
    }

    const nowMs = Date.now();
    const assetId = `asset_${randomToken(24)}`;
    const queueItemId = randomQueueItemId();
    const version = INITIAL_MEDIA_ASSET_VERSION;
    const objectPrefix = `${proRoomMediaPrefix(
      this.activeRoom.roomCode,
      this.activeRoom.roomGeneration,
    )}/assets/${assetId}/v${version}`;
    const stagingObjectKey = `${objectPrefix}/staging_${randomToken(18)}`;
    const objectKey = `${objectPrefix}/object_${randomToken(24)}`;
    const uploadHeaders = {
      'content-length': String(media.byteLength),
      'content-type': media.mime,
      'x-amz-meta-mxqr-room': this.activeRoom.roomCode,
      ...proRoomGenerationUploadMetadataHeaders(this.activeRoom.roomGeneration),
      'x-amz-meta-mxqr-asset': assetId,
      'x-amz-meta-mxqr-version': String(version),
      'x-amz-meta-mxqr-bytes': String(media.byteLength),
      ...(media.sha256 === undefined ? {} : { 'x-amz-meta-mxqr-sha256': media.sha256 }),
    };
    const presignTtl = Math.min(
      this.reservationTtlSeconds(),
      configuredNumber(this.env.PRESIGN_TTL_SECONDS, PRESIGN_TTL_SECONDS, 60, 3600),
    );
    const uploadExpiresAtMs = nowMs + presignTtl * 1000;
    // Completion keeps the original grace window: a large PUT may begin
    // before its signature expires and finish shortly afterward.
    const completionExpiresAtMs = nowMs + this.uploadReservationTtlMs(media.byteLength);
    const uploadUrl = await createR2PresignedUrl({
      env: this.env,
      method: 'PUT',
      objectKey: stagingObjectKey,
      headers: uploadHeaders,
      expiresInSeconds: presignTtl,
      now: new Date(nowMs),
    });
    if (!uploadUrl) return errorResponse('MEDIA_NOT_CONFIGURED', 503);

    const finalCredentialError = await this.developerMutationCredentialError(
      developerKeyId,
      developerMutationScopes.media,
    );
    if (finalCredentialError) return finalCredentialError;

    this.activeRoom.assets[assetId] = {
      status: 'reserved',
      assetId,
      roomGeneration: this.activeRoom.roomGeneration,
      version,
      objectKey,
      stagingObjectKey,
      uploadExpiresAtMs,
      reservedByDeveloperKeyId: parsed.value.keyId,
      developerQueueItemId: queueItemId,
      developerPlaylistSlot: this.activePlaylistSlot(),
      developerMetadata: {
        name: media.name,
        ...(media.title === undefined ? {} : { title: media.title }),
        ...(media.artist === undefined ? {} : { artist: media.artist }),
        ...(media.thumbnail === undefined ? {} : { thumbnail: media.thumbnail }),
      },
      byteLength: media.byteLength,
      name: media.name,
      mime: media.mime,
      ...(media.sha256 === undefined ? {} : { sha256: media.sha256 }),
      createdAtMs: nowMs,
      expiresAtMs: completionExpiresAtMs,
    };
    this.activeRoom.quota.reservedBytes += media.byteLength;
    this.activeRoom.revision += 1;
    const responseBody = {
      schemaVersion: receiptSchema.uploadReservation,
      roomCode: this.activeRoom.roomCode,
      assetId,
      queueItemId,
      byteLength: media.byteLength,
      uploadExpiresAtMs,
      completionExpiresAtMs,
      upload: { method: 'PUT', url: uploadUrl, headers: uploadHeaders },
      quota: { ...this.activeRoom.quota },
    };
    // Never replay an expired signed URL. The reservation itself remains
    // completable through completionExpiresAtMs when the upload started in
    // time but crossed the signing deadline.
    this.storeIdempotency(
      scope,
      parsed.value.idempotencyKey,
      fingerprint,
      responseBody,
      201,
      uploadExpiresAtMs,
    );
    await this.persist();
    return jsonResponse(responseBody, 201);
  }

  async handleInternalDeveloperMediaUploadComplete(request: Request) {
    if (!this.activeRoom.provisioned || this.activeRoom.status !== 'active') {
      return errorResponse('ROOM_NOT_FOUND', 404);
    }
    const parsed = await this.parseBody(request, 4 * 1024);
    if (parsed.response) return parsed.response;
    if (
      !hasExactKeys(
        parsed.value,
        ['roomCode', 'keyId', 'idempotencyKey', 'assetId'],
        ['actorName', 'roomGeneration', 'developerAuthorityEpoch'],
      ) ||
      exactInternalRoomGeneration(request, parsed.value) !== this.activeRoom.roomGeneration ||
      parsed.value.roomCode !== this.activeRoom.roomCode ||
      !matchesPattern(parsed.value.keyId, DEVELOPER_API_KEY_ID_RE) ||
      !matchesPattern(parsed.value.idempotencyKey, IDEMPOTENCY_KEY_RE) ||
      !matchesPattern(parsed.value.assetId, OPAQUE_ID_RE) ||
      (parsed.value.actorName !== undefined &&
        boundedString(parsed.value.actorName, MAX_DISPLAY_NAME_LENGTH) === null)
    ) {
      return errorResponse('INVALID_REQUEST', 400);
    }
    const authorityError = this.developerAuthorityEpochError(parsed.value.developerAuthorityEpoch);
    if (authorityError) return authorityError;
    const assetId = parsed.value.assetId;
    const scope = `developer:${parsed.value.keyId}:media:complete:${assetId}`;
    const fingerprint = await this.idempotencyFingerprint(scope, { assetId });
    const credentialError = await this.developerMutationCredentialError(
      parsed.value.keyId,
      developerMutationScopes.media,
    );
    if (credentialError) return credentialError;
    const replay = this.replayIdempotency(scope, parsed.value.idempotencyKey, fingerprint);
    if (replay) return replay;
    const asset = this.activeRoom.assets[assetId];
    if (!asset || asset.status !== 'reserved' || asset.deletionPending) {
      return errorResponse('ASSET_NOT_FOUND', 404);
    }
    if (!constantTimeEqual(asset.reservedByDeveloperKeyId || '', parsed.value.keyId)) {
      return errorResponse('ASSET_NOT_FOUND', 404);
    }
    const developerMetadata = parseDeveloperMetadata(asset.developerMetadata);
    const stagingObjectKey = asset.stagingObjectKey;
    if (
      !matchesPattern(asset.developerQueueItemId, QUEUE_ITEM_ID_RE) ||
      !developerMetadata ||
      typeof stagingObjectKey !== 'string'
    ) {
      return errorResponse('ROOM_STATE_INVALID', 503);
    }
    const playlistSlot = asset.developerPlaylistSlot ?? this.activePlaylistSlot();
    if (
      playlistItemsAt(this.activeRoom.playlist, this.activeRoom.playlistSlots, playlistSlot)
        .length >= PLAYLIST_MAX_ITEMS
    ) {
      return errorResponse('PLAYLIST_CAPACITY_EXCEEDED', 409);
    }
    if (!this.env.PRO_MEDIA_BUCKET) return errorResponse('MEDIA_NOT_CONFIGURED', 503);
    if (serializedCoreStateByteLength(this.activeRoom) > STATE_MAX_BYTES - 32 * 1024) {
      this.recordDiagnostic('state_capacity', {
        reason: 'core',
        status: 409,
        operation: 'developer',
      });
      return errorResponse('ROOM_STATE_CAPACITY_EXCEEDED', 409);
    }
    const assetRoomGeneration = asset.roomGeneration;
    if (assetRoomGeneration !== this.activeRoom.roomGeneration) {
      return errorResponse('ROOM_STATE_INVALID', 503);
    }
    const expectedObjectMetadata = {
      'mxqr-room': this.activeRoom.roomCode,
      'mxqr-generation': String(assetRoomGeneration),
      'mxqr-asset': asset.assetId,
      'mxqr-version': String(asset.version),
      'mxqr-bytes': String(asset.byteLength),
      ...(asset.sha256 === undefined ? {} : { 'mxqr-sha256': asset.sha256 }),
    };
    const objectMatchesReservation = (object: R2ObjectPort | null | undefined) => {
      const metadata = object?.customMetadata || {};
      return (
        object?.size === asset.byteLength &&
        object?.httpMetadata?.contentType === asset.mime &&
        Object.entries(expectedObjectMetadata).every(
          ([metadataKey, metadataValue]) => metadata[metadataKey] === metadataValue,
        ) &&
        (asset.sha256 !== undefined || metadata['mxqr-sha256'] === undefined)
      );
    };

    const bucket = this.env.PRO_MEDIA_BUCKET;
    let stagingObject: R2ObjectPort | null | undefined;
    let finalObject: R2ObjectPort | null | undefined;
    try {
      [stagingObject, finalObject] = await Promise.all([
        bucket.head(stagingObjectKey),
        bucket.head(asset.objectKey),
      ]);
    } catch {
      this.recordDiagnostic('media_storage', { operation: 'developer', reason: 'check' });
      return errorResponse('MEDIA_STORAGE_UNAVAILABLE', 503);
    }
    const preparedCredentialError = await this.developerMutationCredentialError(
      parsed.value.keyId,
      developerMutationScopes.media,
    );
    if (preparedCredentialError) return preparedCredentialError;
    // A previous attempt may have copied the final object and then lost its
    // response or been interrupted before the Durable Object commit. The
    // immutable final object is a valid recovery source when every reserved
    // property still matches; otherwise a missing staging object means the
    // client upload has not completed.
    if (!stagingObject && !objectMatchesReservation(finalObject)) {
      return errorResponse('UPLOAD_INCOMPLETE', 409);
    }
    if (stagingObject && !objectMatchesReservation(stagingObject)) {
      try {
        await bucket.delete(stagingObjectKey);
      } catch {
        this.recordDiagnostic('media_storage', { operation: 'developer', reason: 'delete' });
        asset.expiresAtMs = Date.now() + 60_000;
        await this.persist();
        return errorResponse('MEDIA_STORAGE_UNAVAILABLE', 503);
      }
      this.activeRoom.quota.reservedBytes -= asset.byteLength;
      this.retainStagingTombstone(asset);
      this.releaseDeveloperReserveReceipt(asset);
      delete this.activeRoom.assets[assetId];
      this.activeRoom.revision += 1;
      await this.persist();
      return errorResponse('UPLOAD_MISMATCH', 409);
    }

    // A finished copy is reused only while it is a copy of what is uploaded now.
    const finalObjectIsCurrent =
      !stagingObject ||
      (objectMatchesReservation(finalObject) &&
        isCopySourceEtag(stagingObject.etag) &&
        finalObject?.customMetadata?.['mxqr-copy-source-etag'] === stagingObject.etag);
    if (!finalObjectIsCurrent) {
      let storageStep: 'copy' | 'check' = 'copy';
      try {
        const staged = await bucket.get(stagingObjectKey);
        if (!staged?.body) return errorResponse('UPLOAD_INCOMPLETE', 409);
        const copyCredentialError = await this.developerMutationCredentialError(
          parsed.value.keyId,
          developerMutationScopes.media,
        );
        if (copyCredentialError) {
          cancelReadableBody(staged.body, 'developer-credential-inactive');
          return copyCredentialError;
        }
        const { body, etag } = staged;
        await this.duringMediaCopy(() =>
          bucket.put(asset.objectKey, body, {
            httpMetadata: { contentType: asset.mime },
            customMetadata: {
              ...expectedObjectMetadata,
              ...(isCopySourceEtag(etag) ? { 'mxqr-copy-source-etag': etag } : {}),
            },
          }),
        );
        storageStep = 'check';
        finalObject = await bucket.head(asset.objectKey);
        if (!objectMatchesReservation(finalObject)) {
          this.recordDiagnostic('media_storage', { operation: 'developer', reason: storageStep });
          await bucket.delete(asset.objectKey).catch(() => {});
          return errorResponse('MEDIA_STORAGE_UNAVAILABLE', 503);
        }
      } catch {
        this.recordDiagnostic('media_storage', { operation: 'developer', reason: storageStep });
        await bucket.delete(asset.objectKey).catch(() => {});
        return errorResponse('MEDIA_STORAGE_UNAVAILABLE', 503);
      }
    }

    const finalCredentialError = await this.developerMutationCredentialError(
      parsed.value.keyId,
      developerMutationScopes.media,
    );
    if (finalCredentialError) return finalCredentialError;
    const nowMs = Date.now();
    const queueItem: PlaylistItem = {
      queueItemId: asset.developerQueueItemId,
      ...developerMetadata,
      source: publicAsset(asset),
      developerOwnerKeyId: parsed.value.keyId,
    };
    asset.status = 'ready';
    delete asset.expiresAtMs;
    asset.completedAtMs = nowMs;
    this.enqueueAssetDurationProbe(asset);
    const uploadExpiresAtMs = isSafeInteger(asset.uploadExpiresAtMs)
      ? asset.uploadExpiresAtMs
      : nowMs;
    asset.stagingCleanupAfterMs = Math.max(uploadExpiresAtMs + 5_000, nowMs + 60_000);
    this.activeRoom.quota.reservedBytes -= asset.byteLength;
    this.activeRoom.quota.usedBytes += asset.byteLength;
    const addsToActivePlaylist = playlistSlot === this.activePlaylistSlot();
    if (addsToActivePlaylist) {
      this.activeRoom.playlist.push(queueItem);
      reconcileQueueModePlaylist(this.activeRoom, nowMs);
    } else {
      const slots = this.activeRoom.playlistSlots ?? emptyPlaylistSlots<PlaylistItem>();
      this.activeRoom.playlistSlots = {
        activeSlot: slots.activeSlot,
        inactive: slots.inactive.map((items, slot) =>
          slot === playlistSlot ? [...items, queueItem] : [...items],
        ),
      };
    }
    this.activeRoom.playlistRevision += 1;
    delete asset.reservedByDeveloperKeyId;
    delete asset.developerQueueItemId;
    delete asset.developerPlaylistSlot;
    delete asset.developerMetadata;
    this.reconcileAssetGarbageCollection(nowMs);
    this.activeRoom.revision += 1;
    const responseBody = {
      schemaVersion: receiptSchema.uploadCompletion,
      roomCode: this.activeRoom.roomCode,
      asset: publicAsset(asset),
      queueItem: developerQueueItem(queueItem, parsed.value.keyId),
      playlistRevision: this.activeRoom.playlistRevision,
      quota: { ...this.activeRoom.quota },
    };
    this.storeIdempotency(scope, parsed.value.idempotencyKey, fingerprint, responseBody, 201);
    await this.persist();
    // The notice about an addition speaks of the playlist that people see.
    this.scheduleDeveloperInvalidationHint(
      addsToActivePlaylist
        ? {
            actorName: parsed.value.actorName,
            fallback: 'API',
            count: 1,
            firstTitle: queueItem.title || queueItem.name,
          }
        : null,
    );
    // State is authoritative once persisted. Staging cleanup is deliberately
    // after that commit, so interruption cannot strand a reserved asset whose
    // only recoverable upload object was already deleted. The normal alarm GC
    // retries this best-effort cleanup via stagingCleanupAfterMs.
    const cleanup = bucket.delete(stagingObjectKey).catch(() => {});
    if (typeof this.state.waitUntil === 'function') this.state.waitUntil(cleanup);
    return jsonResponse(responseBody, 201);
  }

  reserveDeveloperCommandSlot() {
    const records = this.activeRoom.developerCommands;
    const ids = Object.keys(records);
    if (ids.length < DEVELOPER_COMMAND_MAX_ITEMS) return true;
    const evictable = ids
      .filter((id) => {
        const record = records[id];
        return (
          record !== undefined && record.status !== 'pending' && record.status !== 'dispatched'
        );
      })
      .sort((left, right) => {
        const leftRecord = records[left];
        const rightRecord = records[right];
        if (!leftRecord || !rightRecord) return 0;
        return (
          (leftRecord.completedAtMs || leftRecord.createdAtMs) -
          (rightRecord.completedAtMs || rightRecord.createdAtMs)
        );
      })[0];
    if (!evictable) return false;
    // Status polling may lose an old terminal record under the strict 64-item
    // state bound, but an Idempotency-Key replay must still return the exact
    // terminal result for its full retention window.
    const evictedRecord = records[evictable];
    if (!evictedRecord) return false;
    this.syncDeveloperCommandIdempotency(evictedRecord);
    delete records[evictable];
    return true;
  }

  developerCommandIdempotencyStorageKey(scope: string, key: string) {
    return `${scope}:${key}`;
  }

  reserveDeveloperCommandIdempotencySlot(storageKey: string, nowMs = Date.now()) {
    const records = this.activeRoom.developerCommandIdempotency;
    if (records[storageKey]) return true;
    for (const [key, record] of Object.entries(records)) {
      if (record.expiresAtMs <= nowMs) delete records[key];
    }
    // Never evict an unexpired record to admit a new command: doing so would
    // silently weaken exactly-once intent into best-effort deduplication.
    const storageKeys = Object.keys(records);
    if (storageKeys.length >= DEVELOPER_COMMAND_IDEMPOTENCY_MAX_ITEMS) return false;
    // Idempotency keys never contain ':', so the sender's scope ends at the last one.
    const senderOf = (key: string) => key.slice(0, key.lastIndexOf(':'));
    const counts = new Map<string, number>();
    for (const key of storageKeys) counts.set(senderOf(key), (counts.get(senderOf(key)) ?? 0) + 1);
    const ownItems = DEVELOPER_COMMAND_IDEMPOTENCY_OWN_ITEMS;
    if ((counts.get(senderOf(storageKey)) ?? 0) < ownItems) return true;
    let shared = 0;
    for (const count of counts.values()) shared += Math.max(0, count - ownItems);
    return shared < DEVELOPER_COMMAND_IDEMPOTENCY_SHARED_ITEMS;
  }

  syncDeveloperCommandIdempotency(command: DeveloperCommandRecord) {
    if (
      !command ||
      !DEVELOPER_API_KEY_ID_RE.test(command.keyId || '') ||
      !IDEMPOTENCY_KEY_RE.test(command.idempotencyKey || '')
    ) {
      return false;
    }
    const scope = `developer:${command.keyId}:playback`;
    const storageKey = this.developerCommandIdempotencyStorageKey(scope, command.idempotencyKey);
    const record = this.activeRoom.developerCommandIdempotency[storageKey];
    if (!record || record.commandId !== command.commandId) return false;
    record.body = publicDeveloperCommand(command);
    return true;
  }

  replayDeveloperCommandIdempotency(scope: string, key: string, fingerprint: string) {
    const storageKey = this.developerCommandIdempotencyStorageKey(scope, key);
    const record = this.activeRoom.developerCommandIdempotency[storageKey];
    if (!record) return null;
    if (!constantTimeEqual(record.fingerprint, fingerprint)) {
      return errorResponse('IDEMPOTENCY_CONFLICT', 409);
    }
    const commandId = record.body.commandId;
    const command =
      typeof commandId === 'string' && DEVELOPER_COMMAND_ID_RE.test(commandId)
        ? this.activeRoom.developerCommands[commandId]
        : null;
    return command
      ? jsonResponse(publicDeveloperCommand(command), 202)
      : jsonResponse(record.body, record.status);
  }

  completeDeveloperCommand(
    record: DeveloperCommandRecord,
    status: string,
    resultCode: string,
    nowMs: number,
  ) {
    delete record.dispatchCapacityReserve;
    delete record.terminalCapacityReserve;
    delete record.nextAttemptAtMs;
    record.status = status;
    record.resultCode = resultCode;
    record.completedAtMs = nowMs;
    record.retainUntilMs = nowMs + DEVELOPER_COMMAND_RETENTION_MS;
    this.syncDeveloperCommandIdempotency(record);
  }

  scheduleDeveloperInvalidationHint(addition: DeveloperInvalidationHint | null = null) {
    if (
      this.activeRoom.status !== 'active' ||
      !Number.isSafeInteger(this.activeRoom.revision) ||
      this.activeRoom.revision < 0 ||
      !Number.isSafeInteger(this.activeRoom.playlistRevision) ||
      this.activeRoom.playlistRevision < 0
    ) {
      return;
    }
    const firstTitle = queueAdditionTrackTitle(addition?.firstTitle);
    const normalizedAddition =
      addition &&
      Number.isSafeInteger(addition.count) &&
      addition.count >= 1 &&
      addition.count <= 1000
        ? {
            type: 'pro-queue-addition',
            version: QUEUE_ADDITION_HINT_VERSION,
            roomCode: this.activeRoom.roomCode,
            coordinatorEpoch: this.activeRoom.presence.coordinatorEpoch,
            playlistRevision: this.activeRoom.playlistRevision,
            eventId: `qa_${this.activeRoom.roomCode}_${this.activeRoom.playlistRevision}_${this.activeRoom.revision}`,
            actorName: queueAdditionActorName(addition.actorName, addition.fallback),
            count: addition.count,
            ...(firstTitle ? { firstTitle } : {}),
          }
        : null;
    this.scheduleServerEvent(
      this.invalidationEvent({
        playlistRevision: this.activeRoom.playlistRevision,
        ...(normalizedAddition ? { addition: normalizedAddition } : {}),
      }),
    );
  }

  async processDeveloperCommands(nowMs = Date.now(), onlyCommandId: string | null = null) {
    let changed = false;
    const onlyRecord = onlyCommandId ? this.activeRoom.developerCommands[onlyCommandId] : undefined;
    const records: DeveloperCommandRecord[] = onlyCommandId
      ? onlyRecord
        ? [onlyRecord]
        : []
      : Object.values(this.activeRoom.developerCommands);
    for (const record of records) {
      if (record.status !== 'pending' && record.status !== 'dispatched') continue;
      if (record.expiresAtMs <= nowMs) {
        this.completeDeveloperCommand(record, 'expired', 'expired', nowMs);
        if (this.activeRoom.pendingPlaybackTransition?.developerCommandId === record.commandId) {
          const cancelEvent = this.cancelPendingPlayback('command-expired', nowMs);
          if (cancelEvent) this.scheduleServerEvent(cancelEvent);
        }
        changed = true;
      }
    }
    return changed;
  }

  async handleInternalActivationClaim(request: Request) {
    if (!this.activeRoom.provisioned) return errorResponse('PRO_ROOM_NOT_FOUND', 404);
    if (this.activeRoom.status !== 'unactivated') {
      return jsonResponse(
        { error: 'PRO_ROOM_ACTIVATION_UNAVAILABLE', status: this.activeRoom.status },
        409,
      );
    }
    const secret = String(this.env.PRO_ROOM_ACTIVATION_SECRET || '');
    if (secret.length < 32) return errorResponse('SERVICE_NOT_CONFIGURED', 503);
    if (this.activeRoom.activationClaimGeneration >= Number.MAX_SAFE_INTEGER) {
      return errorResponse('ACTIVATION_CLAIM_CAPACITY_EXCEEDED', 409);
    }
    const nowMs = Date.now();
    const expiresAt = nowMs + ACTIVATION_CLAIM_MAX_LIFETIME_MS;
    let targetAccountId: string | null = null;
    if (
      String(request.headers.get('content-type') || '')
        .toLowerCase()
        .startsWith('application/json')
    ) {
      const parsed = await this.parseBody(request, 1024);
      if (parsed.response) return parsed.response;
      if (
        !hasExactKeys(parsed.value, ['roomGeneration', 'targetAccountId']) ||
        parsed.value.roomGeneration !== this.activeRoom.roomGeneration ||
        typeof parsed.value.targetAccountId !== 'string' ||
        !ACCOUNT_ID_RE.test(parsed.value.targetAccountId)
      ) {
        return errorResponse('INVALID_REQUEST', 400);
      }
      targetAccountId = parsed.value.targetAccountId;
    }
    // Nobody has activated this room, and none can while this mutation runs. A
    // reservation left by a first try that failed would keep the room for that
    // one account.
    if (
      !(await releaseProRoomActivationReservation(this.env, {
        roomCode: this.activeRoom.roomCode,
        roomGeneration: this.activeRoom.roomGeneration,
        nowMs,
      }))
    ) {
      return errorResponse('PRO_ROOM_REGISTRY_UNAVAILABLE', 503);
    }
    this.activeRoom.activationClaimGeneration += 1;
    // Persist the new generation before returning the credential. A lost
    // response may require the operator to issue again, but can never leave a
    // returned link valid without its generation being authoritative.
    await this.persist();
    const claim = await issueProRoomActivationClaim(this.activeRoom.roomCode, secret, {
      nowMs,
      expiresAtMs: expiresAt,
      generation: this.activeRoom.activationClaimGeneration,
      roomGeneration: this.activeRoom.roomGeneration,
      ...(targetAccountId === null ? {} : { targetAccountId }),
    });
    return jsonResponse({
      roomCode: this.activeRoom.roomCode,
      roomGeneration: this.activeRoom.roomGeneration,
      activationUrl: `https://musixquare.com/${this.activeRoom.roomCode}#pro-claim=${encodeURIComponent(claim)}`,
      expiresAt,
    });
  }

  async handleInternalOwnerRecoveryClaim() {
    if (!this.activeRoom.provisioned) return errorResponse('PRO_ROOM_NOT_FOUND', 404);
    if (
      this.activeRoom.status !== 'active' ||
      !ACCOUNT_ID_RE.test(this.activeRoom.ownerAccountId || '')
    ) {
      return jsonResponse(
        {
          error: 'PRO_ROOM_OWNER_RECOVERY_UNAVAILABLE',
          status: this.activeRoom.status,
          reason:
            this.activeRoom.status === 'active' ? 'owner_account_not_linked' : 'room_not_active',
        },
        409,
        { 'cache-control': 'no-store, max-age=0' },
      );
    }
    const secret = String(this.env.PRO_ROOM_ACTIVATION_SECRET || '');
    if (secret.length < 32) return errorResponse('SERVICE_NOT_CONFIGURED', 503);
    const nowMs = Date.now();
    const expiresAt = nowMs + 10 * 60 * 1000;
    const claim = await issueProRoomOwnerRecoveryClaim(this.activeRoom.roomCode, secret, {
      nowMs,
      expiresAtMs: expiresAt,
      roomGeneration: this.activeRoom.roomGeneration,
      ownerAuthorityEpoch: this.activeRoom.ownerAuthorityEpoch,
    });
    return jsonResponse(
      {
        roomCode: this.activeRoom.roomCode,
        roomGeneration: this.activeRoom.roomGeneration,
        recoveryUrl: `https://musixquare.com/${this.activeRoom.roomCode}#pro-recovery=${encodeURIComponent(claim)}`,
        expiresAt,
        ownerAccountLinked: true,
      },
      200,
      { 'cache-control': 'no-store, max-age=0' },
    );
  }

  async handleInternalOwnerTransferClaim(request: Request) {
    if (!this.activeRoom.provisioned) return errorResponse('PRO_ROOM_NOT_FOUND', 404);
    const nowMs = Date.now();
    if (
      (this.activeRoom.pendingOwnershipTransfer?.expiresAtMs || 0) > nowMs ||
      (this.activeRoom.completedOwnershipTransfer?.replayUntilMs || 0) > nowMs
    ) {
      return errorResponse('OWNER_TRANSFER_RECONCILIATION_REQUIRED', 409);
    }
    if (
      this.activeRoom.status !== 'active' &&
      !(
        this.activeRoom.status === 'suspended' &&
        (this.activeRoom.suspensionReason === 'operator_suspended' ||
          this.activeRoom.suspensionReason === 'owner_account_deleted' ||
          this.activeRoom.suspensionReason === 'ownership_transfer_pending')
      )
    ) {
      return jsonResponse(
        {
          error: 'PRO_ROOM_OWNER_TRANSFER_UNAVAILABLE',
          status: this.activeRoom.status,
          suspensionReason: this.activeRoom.suspensionReason,
        },
        409,
        { 'cache-control': 'no-store, max-age=0' },
      );
    }
    const parsed = await this.parseBody(request, 1024);
    if (
      parsed.response ||
      !hasExactKeys(parsed.value, ['targetAccountId'], ['roomGeneration']) ||
      exactInternalRoomGeneration(request, parsed.value) !== this.activeRoom.roomGeneration ||
      typeof parsed.value.targetAccountId !== 'string' ||
      !ACCOUNT_ID_RE.test(parsed.value.targetAccountId)
    ) {
      return parsed.response || errorResponse('INVALID_REQUEST', 400);
    }
    if (this.activeRoom.ownerAuthorityRemoval?.projectionAcked === false) {
      return errorResponse('OWNER_AUTHORITY_PROJECTION_PENDING', 409);
    }
    if (
      this.activeRoom.status === 'active' &&
      this.activeRoom.ownerAccountId === parsed.value.targetAccountId
    ) {
      return errorResponse('OWNER_TRANSFER_TARGET_UNCHANGED', 409);
    }
    const secret = String(this.env.PRO_ROOM_ACTIVATION_SECRET || '');
    if (secret.length < 32) return errorResponse('SERVICE_NOT_CONFIGURED', 503);
    if (this.activeRoom.ownershipTransferClaimGeneration >= Number.MAX_SAFE_INTEGER) {
      return errorResponse('OWNER_TRANSFER_CLAIM_CAPACITY_EXCEEDED', 409);
    }
    if (
      this.activeRoom.pendingOwnershipTransfer &&
      (this.activeRoom.authEpoch >= Number.MAX_SAFE_INTEGER ||
        this.activeRoom.ownerAuthorityEpoch >= Number.MAX_SAFE_INTEGER ||
        this.activeRoom.revision >= Number.MAX_SAFE_INTEGER)
    ) {
      return errorResponse('REVISION_EXHAUSTED', 409);
    }
    const expiresAt = nowMs + OWNER_TRANSFER_CLAIM_DEFAULT_LIFETIME_MS;
    if (this.activeRoom.pendingOwnershipTransfer) {
      // The old transaction has expired, but preserve its previous-owner edge
      // until the replacement PREPARE copies it. Advancing both authority
      // fences makes every captured credential/proof unambiguously obsolete.
      this.activeRoom.authEpoch += 1;
      this.activeRoom.ownerAuthorityEpoch += 1;
      this.activeRoom.revision += 1;
    }
    this.activeRoom.ownershipTransferClaimGeneration += 1;
    await this.persist();
    const claim = await issueProRoomOwnerTransferClaim(this.activeRoom.roomCode, secret, {
      nowMs,
      expiresAtMs: expiresAt,
      roomGeneration: this.activeRoom.roomGeneration,
      targetAccountId: parsed.value.targetAccountId,
      claimGeneration: this.activeRoom.ownershipTransferClaimGeneration,
      ownerAuthorityEpoch: this.activeRoom.ownerAuthorityEpoch,
    });
    return jsonResponse(
      {
        ok: true,
        roomCode: this.activeRoom.roomCode,
        roomGeneration: this.activeRoom.roomGeneration,
        status: this.activeRoom.status,
        suspensionReason: this.activeRoom.suspensionReason,
        targetAccountId: parsed.value.targetAccountId,
        claimGeneration: this.activeRoom.ownershipTransferClaimGeneration,
        transferUrl: `https://musixquare.com/${this.activeRoom.roomCode}#pro-transfer=${encodeURIComponent(claim)}`,
        expiresAt,
      },
      200,
      { 'cache-control': 'no-store, max-age=0' },
    );
  }

  markRegistryActivationActive() {
    const db = this.env?.MUSIXQUARE_ADMIN_DB || this.env?.ADMIN_METRICS_DB || null;
    if (!db?.prepare) return;
    const update = (async () => {
      if ((await readServiceMaintenance(this.env)).enabled) return;
      await db
        .prepare(
          `UPDATE mxqr_pro_room_registry
           SET activation_state = 'active', updated_at = ?3
           WHERE room_code = ?1 AND room_generation = ?2 AND status = 'registered'`,
        )
        .bind(this.activeRoom.roomCode, this.activeRoom.roomGeneration, Date.now())
        .run();
    })().catch((error) => {
      console.warn('[PRO registry] activation-state update failed', logErrorClass(error));
    });
    if (typeof this.state.waitUntil === 'function') this.state.waitUntil(update);
  }

  async parseBody(
    request: Request,
    maxBytes = SMALL_REQUEST_MAX_BYTES,
    allowSimpleText = false,
    allowEmpty = false,
  ): Promise<ParsedBodyResult> {
    const parsed = await readJsonBody(request, maxBytes, allowSimpleText, allowEmpty);
    if ('error' in parsed) {
      return { response: errorResponse(parsed.error, parsed.status || 400) };
    }
    return {
      value: 'value' in parsed ? parsed.value : undefined,
      empty: 'empty' in parsed && parsed.empty === true,
    };
  }

  rateLimitKey(request: Request, kind: string) {
    // Only session creation counts wrong PINs, and the front door sends it the
    // address-prefix digest. The other kinds count the exact address.
    if (kind === 'pin-failure') return `${kind}:${this.sessionAdmissionKey(request)}`;
    const ipHash = request.headers.get('x-mxqr-pro-ip-hash') || 'internal-test';
    return `${kind}:${ipHash}`;
  }

  readRateLimit(request: Request, kind: string, limit: number, now = Date.now()) {
    const key = this.rateLimitKey(request, kind);
    const capacityError = this.rateLimitCapacityResponse(
      this.activeRoom.rateLimits,
      [key],
      RATE_LIMIT_MAX_ITEMS,
      now,
    );
    if (capacityError) return capacityError;
    const current = this.activeRoom.rateLimits[key];
    if (current && current.resetAtMs > now && current.count >= limit) {
      const retryAfterSeconds = Math.max(1, Math.ceil((current.resetAtMs - now) / 1000));
      this.recordDiagnostic('rate_limited', {
        reason:
          kind === 'pin-failure'
            ? 'pin'
            : kind === 'owner-recovery'
              ? 'owner_recovery'
              : kind === 'owner-transfer'
                ? 'owner_transfer'
                : 'control',
        status: 429,
        retryAfterSeconds,
      });
      return errorResponse('RATE_LIMITED', 429, { 'retry-after': String(retryAfterSeconds) });
    }
    return null;
  }

  recordRateLimitHit(request: Request, kind: string, windowMs: number, now = Date.now()) {
    const key = this.rateLimitKey(request, kind);
    const current = this.activeRoom.rateLimits[key];
    if (!current || current.resetAtMs <= now) {
      this.activeRoom.rateLimits[key] = { count: 1, resetAtMs: now + windowMs };
      return;
    }
    current.count += 1;
  }

  sessionAdmissionKey(request: Request) {
    return (
      request.headers.get(PRO_ROOM_ADMISSION_KEY_HEADER) ||
      request.headers.get('x-mxqr-pro-ip-hash') ||
      'internal-test'
    );
  }

  sessionAdmissionEntries() {
    const current = this.sessionAdmissionThrottle;
    if (
      current &&
      current.authEpoch === this.activeRoom.authEpoch &&
      current.roomGeneration === this.activeRoom.roomGeneration
    ) {
      return current.entries;
    }
    const entries = new Map<string, RateLimitRecord>();
    this.sessionAdmissionThrottle = {
      authEpoch: this.activeRoom.authEpoch,
      roomGeneration: this.activeRoom.roomGeneration,
      entries,
    };
    return entries;
  }

  readSessionAdmissionLimit(request: Request, nowMs: number) {
    const current = this.sessionAdmissionEntries().get(this.sessionAdmissionKey(request));
    if (!current || current.resetAtMs <= nowMs || current.count < SESSION_ADMISSION_LIMIT) {
      return null;
    }
    const retryAfterSeconds = Math.max(1, Math.ceil((current.resetAtMs - nowMs) / 1000));
    this.recordDiagnostic('rate_limited', {
      operation: 'sessions',
      reason: 'admission',
      status: 429,
      retryAfterSeconds,
    });
    return errorResponse('RATE_LIMITED', 429, {
      'retry-after': String(retryAfterSeconds),
    });
  }

  recordSessionAdmission(request: Request, nowMs: number) {
    const entries = this.sessionAdmissionEntries();
    const key = this.sessionAdmissionKey(request);
    const current = entries.get(key);
    if (current && current.resetAtMs > nowMs) {
      current.count += 1;
      return;
    }
    entries.delete(key);
    if (entries.size >= SESSION_ADMISSION_THROTTLE_MAX_ITEMS) {
      for (const [entryKey, entry] of entries) {
        if (entry.resetAtMs <= nowMs) entries.delete(entryKey);
      }
    }
    if (entries.size >= SESSION_ADMISSION_THROTTLE_MAX_ITEMS) {
      // A soft throttle fails open: forget the bucket closest to its reset
      // rather than refusing a client merely because many others joined.
      let soonestKey: string | null = null;
      let soonestResetAtMs = Number.POSITIVE_INFINITY;
      for (const [entryKey, entry] of entries) {
        if (entry.resetAtMs >= soonestResetAtMs) continue;
        soonestKey = entryKey;
        soonestResetAtMs = entry.resetAtMs;
      }
      if (soonestKey !== null) entries.delete(soonestKey);
    }
    entries.set(key, { count: 1, resetAtMs: nowMs + SESSION_ADMISSION_WINDOW_MS });
  }

  async applyRateLimit(request: Request, kind: string, limit: number, windowMs: number) {
    const rateError = this.readRateLimit(request, kind, limit);
    if (rateError) return rateError;
    this.recordRateLimitHit(request, kind, windowMs);
    await this.persist();
    return null;
  }

  pruneAccountDeletionTombstones(nowMs: number) {
    let changed = false;
    for (const [accountId, expiresAtMs] of Object.entries(
      this.activeRoom.accountDeletionTombstones || {},
    )) {
      if (expiresAtMs > nowMs) continue;
      delete this.activeRoom.accountDeletionTombstones[accountId];
      changed = true;
    }
    return changed;
  }

  retainAccountDeletionTombstone(accountId: string, nowMs: number) {
    const pruned = this.pruneAccountDeletionTombstones(nowMs);
    const tombstones = this.activeRoom.accountDeletionTombstones;
    if (
      tombstones[accountId] === undefined &&
      Object.keys(tombstones).length >= ACCOUNT_DELETION_TOMBSTONE_MAX_ITEMS
    ) {
      // Do not evict a live deletion fence: doing so could admit an assertion
      // that was issued before account deletion but arrived afterward.
      throw new RoomStateCapacityError();
    }
    // A target deleted after transfer PREPARE must remain fenced for the
    // entire transaction lifetime. The ordinary assertion tombstone can be
    // shorter than an owner-transfer claim, and allowing it to expire first
    // would let a later internal reconciliation install a deleted account.
    const pendingTransferExpiry =
      this.activeRoom.pendingOwnershipTransfer?.targetAccountId === accountId
        ? this.activeRoom.pendingOwnershipTransfer.expiresAtMs
        : 0;
    const expiresAtMs = Math.max(
      nowMs + ACCOUNT_DELETION_TOMBSTONE_TTL_MS,
      Number.isSafeInteger(pendingTransferExpiry) ? pendingTransferExpiry : 0,
    );
    const changed = tombstones[accountId] !== expiresAtMs;
    tombstones[accountId] = expiresAtMs;
    return pruned || changed;
  }

  isAccountDeletionTombstoned(accountId: string, nowMs = Date.now()) {
    return (this.activeRoom.accountDeletionTombstones?.[accountId] || 0) > nowMs;
  }

  async accountAssertion(request: Request) {
    const token = request.headers.get(ACCOUNT_ASSERTION_HEADER);
    if (!token) return { account: null };
    const secret = String(this.env.MXQR_PRO_ROOM_ACCOUNT_ASSERTION_SECRET || '');
    if (secret.length < 32) {
      return { response: errorResponse('ACCOUNT_IDENTITY_NOT_CONFIGURED', 503) };
    }
    const account = await verifyAccountAssertion(token, secret, {
      audience: ACCOUNT_ASSERTION_AUDIENCE_PRO_ROOM,
      roomCode: this.activeRoom.roomCode,
      roomGeneration: this.activeRoom.roomGeneration,
    });
    return account && !this.isAccountDeletionTombstoned(account.accountId)
      ? { account }
      : { response: errorResponse('ACCOUNT_ASSERTION_INVALID', 401) };
  }

  physicalSlotGroupKey(session: RoomSession) {
    return typeof session.accountId === 'string'
      ? `account:${session.accountId}`
      : `member:${session.memberId}`;
  }

  normalizeLoadedPhysicalSlotAssignments(canMigrateIdentity = true) {
    if (!canMigrateIdentity) return false;
    let changed = false;
    const validOrdinal = (value: unknown): value is number =>
      isSafeInteger(value) && value >= 1 && value <= PRESENCE_MAX_ITEMS;
    const liveSessionHashes = new Set(
      Object.values(this.activeRoom.presence.participants || {}).map(
        (participant) => participant.sessionHash,
      ),
    );
    const sessions = Object.entries(this.activeRoom.sessions || {})
      .filter(([, session]) => session.role !== 'owner')
      .sort(
        ([leftHash, left], [rightHash, right]) =>
          (left.createdAtMs || 0) - (right.createdAtMs || 0) ||
          String(left.participantId || '').localeCompare(String(right.participantId || '')) ||
          leftHash.localeCompare(rightHash),
      );
    const liveGroups = new Map<string, RoomSession[]>();
    for (const [hash, session] of sessions) {
      if (!liveSessionHashes.has(hash)) continue;
      const key = this.physicalSlotGroupKey(session);
      const group = liveGroups.get(key) || [];
      group.push(session);
      liveGroups.set(key, group);
    }
    const assigned = new Map<RoomSession, number>();
    const used = new Set<number>();
    const groupNumbers = new Map<string, number>();
    const nextFree = () => {
      for (let ordinal = 1; ordinal <= PRESENCE_MAX_ITEMS; ordinal += 1) {
        if (!used.has(ordinal)) return ordinal;
      }
      return null;
    };
    // Each live member's visible number is backed by one of its live devices.
    // Reserve representatives first so another device cannot steal that number.
    // Dormant cookies and offline grants retain identity, but reserve no slots.
    for (const [key, group] of liveGroups) {
      const preferred = group[0]!.memberDisplayNumber;
      if (!validOrdinal(preferred) || used.has(preferred)) continue;
      groupNumbers.set(key, preferred);
      used.add(preferred);
    }
    for (const [key, group] of liveGroups) {
      let ordinal = groupNumbers.get(key);
      if (ordinal === undefined) {
        const preferred = group.find(
          (session) => validOrdinal(session.peerOrdinal) && !used.has(session.peerOrdinal),
        )?.peerOrdinal;
        ordinal = validOrdinal(preferred) ? preferred : (nextFree() ?? undefined);
        if (ordinal === undefined) continue;
        groupNumbers.set(key, ordinal);
        used.add(ordinal);
      }
      const representative = group.find((session) => session.peerOrdinal === ordinal) || group[0]!;
      assigned.set(representative, ordinal);
    }
    for (const group of liveGroups.values()) {
      for (const session of group) {
        if (assigned.has(session)) continue;
        const preferred = session.peerOrdinal;
        if (!validOrdinal(preferred) || used.has(preferred)) continue;
        assigned.set(session, preferred);
        used.add(preferred);
      }
    }
    for (const group of liveGroups.values()) {
      for (const session of group) {
        if (assigned.has(session)) continue;
        const ordinal = nextFree();
        if (ordinal === null) continue;
        assigned.set(session, ordinal);
        used.add(ordinal);
      }
    }
    // Offline authorities can share historical labels with live members. The
    // memberId, never this display label, is the grant/account identity. Repair
    // old 101..128 labels without deleting permissions or retained identities.
    for (const [accountId, member] of Object.entries(this.activeRoom.accountMembers || {})) {
      const number =
        member.role === 'owner'
          ? 0
          : (groupNumbers.get(`account:${accountId}`) ??
            (validOrdinal(member.displayNumber) ? member.displayNumber : 1));
      if (member.displayNumber !== number) changed = true;
      member.displayNumber = number;
    }
    for (const [memberId, administrator] of Object.entries(
      this.activeRoom.anonymousAdministrators || {},
    )) {
      const number =
        groupNumbers.get(`member:${memberId}`) ??
        (validOrdinal(administrator.displayNumber) ? administrator.displayNumber : 1);
      const name = `${DEFAULT_PEER_DISPLAY_NAME} ${number}`;
      if (administrator.displayNumber !== number || administrator.displayName !== name)
        changed = true;
      administrator.displayNumber = number;
      administrator.displayName = name;
    }
    for (const [, session] of sessions) {
      const ordinal =
        assigned.get(session) ??
        (validOrdinal(session.peerOrdinal)
          ? session.peerOrdinal
          : validOrdinal(session.memberDisplayNumber)
            ? session.memberDisplayNumber
            : 1);
      const member = session.accountId ? this.activeRoom.accountMembers?.[session.accountId] : null;
      const number = member?.displayNumber ?? ordinal;
      const name = member?.displayName ?? `${DEFAULT_PEER_DISPLAY_NAME} ${ordinal}`;
      if (
        session.peerOrdinal !== ordinal ||
        session.memberDisplayNumber !== number ||
        session.displayName !== name
      )
        changed = true;
      session.peerOrdinal = ordinal;
      session.memberDisplayNumber = number;
      session.displayName = name;
    }
    for (const session of Object.values(this.activeRoom.sessions || {})) {
      if (session.role !== 'owner') continue;
      if (session.memberDisplayNumber !== 0 || session.peerOrdinal !== undefined) changed = true;
      session.memberDisplayNumber = 0;
      delete session.peerOrdinal;
    }
    this.activeRoom.nextMemberDisplayNumber = Math.min(
      PRESENCE_MAX_ITEMS + 1,
      Math.max(
        this.activeRoom.nextMemberDisplayNumber || 1,
        ...Array.from(used, (value) => value + 1),
      ),
    );
    return changed;
  }

  nextAccountMemberDisplayNumber() {
    // Display numbers describe the current presence epoch, not the lifetime
    // of a resumable room cookie. A sleeping room can retain old sessions and
    // persistent account authority for hours; those dormant records must not
    // make the first returning listener appear as #12.
    return this.nextLivePhysicalDeviceOrdinal();
  }

  livePhysicalDeviceOrdinals(excludedSession: RoomSession | null = null, nowMs?: number) {
    const used = new Set<number>();
    for (const participant of Object.values(this.activeRoom.presence.participants || {})) {
      if (nowMs !== undefined && !this.isPresenceCurrent(participant, nowMs)) continue;
      const session = this.activeRoom.sessions?.[participant.sessionHash];
      if (!session || session === excludedSession || session.role === 'owner') continue;
      if (
        isSafeInteger(session.peerOrdinal) &&
        session.peerOrdinal >= 1 &&
        session.peerOrdinal <= PRESENCE_MAX_ITEMS
      ) {
        used.add(session.peerOrdinal);
      }
    }
    return used;
  }

  nextLivePhysicalDeviceOrdinal(excludedSession: RoomSession | null = null, nowMs?: number) {
    const used = this.livePhysicalDeviceOrdinals(excludedSession, nowMs);
    const now = nowMs ?? Date.now();
    let longestHeld: number | null = null;
    for (const [ordinal, held] of this.departedMemberNumbers) {
      if (held.untilMs <= now) this.departedMemberNumbers.delete(ordinal);
      else if (used.has(ordinal)) continue;
      else if (held.memberId === excludedSession?.memberId) return ordinal;
      else longestHeld ??= ordinal;
    }
    for (let ordinal = 1; ordinal <= PRESENCE_MAX_ITEMS; ordinal += 1) {
      if (!used.has(ordinal) && !this.departedMemberNumbers.has(ordinal)) return ordinal;
    }
    // Holding a number never keeps anybody out of the room.
    return longestHeld;
  }

  /** Keep the number of a member whose last device left from the next person. */
  holdDepartedMemberNumber(departed: PresenceParticipant, nowMs: number) {
    const participants = Object.values(this.activeRoom.presence.participants);
    if (participants.length === 0) {
      // The next presence epoch starts at #1 again.
      this.departedMemberNumbers.clear();
      return;
    }
    const number = departed.memberDisplayNumber;
    if (!isSafeInteger(number) || number < 1 || number > PRESENCE_MAX_ITEMS) return;
    if (participants.some((participant) => participant.memberId === departed.memberId)) return;
    this.departedMemberNumbers.delete(number);
    this.departedMemberNumbers.set(number, {
      memberId: departed.memberId,
      untilMs: nowMs + MEMBER_NUMBER_HOLD_MS,
    });
  }

  reclaimLiveAccountRepresentativeOrdinal(departed: PresenceParticipant) {
    const representativeOrdinal = departed.memberDisplayNumber;
    if (
      !departed.accountId ||
      !isSafeInteger(representativeOrdinal) ||
      representativeOrdinal < 1 ||
      representativeOrdinal > PRESENCE_MAX_ITEMS
    ) {
      return false;
    }

    const remaining: Array<{ participant: PresenceParticipant; session: RoomSession }> = [];
    for (const participant of Object.values(this.activeRoom.presence.participants || {})) {
      if (participant.memberId !== departed.memberId) continue;
      const session = this.activeRoom.sessions?.[participant.sessionHash];
      if (session && session.role !== 'owner') remaining.push({ participant, session });
    }
    remaining.sort(
      (left, right) =>
        (left.session.peerOrdinal || PRESENCE_MAX_ITEMS + 1) -
          (right.session.peerOrdinal || PRESENCE_MAX_ITEMS + 1) ||
        left.participant.joinedAtMs - right.participant.joinedAtMs ||
        left.participant.participantId.localeCompare(right.participant.participantId),
    );
    if (remaining.length === 0) return false;
    if (remaining.some(({ session }) => session.peerOrdinal === representativeOrdinal)) {
      return false;
    }

    // Keep the account row's visible number stable without reserving an extra
    // physical slot. When its representative device leaves, one remaining
    // device atomically inherits that ordinal before another member can join.
    // This avoids duplicate visible rows and still preserves the full 100
    // physical-device capacity.
    if (this.livePhysicalDeviceOrdinals().has(representativeOrdinal)) return false;
    const representative = remaining[0];
    if (!representative) return false;
    representative.session.peerOrdinal = representativeOrdinal;
    return true;
  }

  assignSessionPresenceIdentity(session: RoomSession) {
    if (session.role === 'owner') {
      session.memberDisplayNumber = 0;
      delete session.peerOrdinal;
      return true;
    }

    // A physical slot is scoped to live presence. Re-entering after a room
    // sleeps is a new ordering event even if the long-lived session cookie is
    // reused. In a room that stays awake, a member who comes back soon finds
    // the number still held.
    const peerOrdinal = this.nextLivePhysicalDeviceOrdinal(session);
    if (peerOrdinal === null) return false;
    session.peerOrdinal = peerOrdinal;

    const sameMember = Object.values(this.activeRoom.presence.participants || {}).find(
      (participant) => participant.memberId === session.memberId,
    );
    const groupDisplayNumber =
      sameMember &&
      isSafeInteger(sameMember.memberDisplayNumber) &&
      sameMember.memberDisplayNumber > 0
        ? sameMember.memberDisplayNumber
        : peerOrdinal;
    session.memberDisplayNumber = groupDisplayNumber;

    if (session.accountId) {
      const member = this.activeRoom.accountMembers?.[session.accountId];
      if (member && member.memberId === session.memberId) {
        member.displayNumber = groupDisplayNumber;
        this.syncAccountMemberSessions(session.accountId, member);
      }
    } else {
      const administrator = this.activeRoom.anonymousAdministrators?.[session.memberId];
      if (administrator) {
        administrator.displayNumber = groupDisplayNumber;
        administrator.displayName = `${DEFAULT_PEER_DISPLAY_NAME} ${peerOrdinal}`;
      }
    }

    if (!session.accountId) {
      session.displayName = `${DEFAULT_PEER_DISPLAY_NAME} ${peerOrdinal}`;
    }
    this.activeRoom.nextMemberDisplayNumber = Math.min(
      PRESENCE_MAX_ITEMS + 1,
      Math.max(this.activeRoom.nextMemberDisplayNumber || 1, peerOrdinal + 1),
    );
    return true;
  }

  syncAccountMemberSessions(accountId: string, member: AccountMember) {
    for (const session of Object.values(this.activeRoom.sessions)) {
      if (session.accountId !== accountId) continue;
      session.memberId = member.memberId;
      session.memberDisplayNumber = member.displayNumber;
      session.displayName = member.displayName;
      session.role = member.role;
      const participant = this.activeRoom.presence.participants[session.participantId];
      if (!participant) continue;
      participant.accountId = accountId;
      participant.memberId = member.memberId;
      participant.memberDisplayNumber = member.displayNumber;
      participant.displayName = member.displayName;
      participant.role = member.role;
    }
  }

  detachAccountSession(
    session: RoomSession,
    nowMs: number,
    options: DetachAccountSessionOptions = {},
  ) {
    if (!session?.accountId) return null;
    const participant = this.activeRoom.presence.participants[session.participantId] || null;
    const departed = participant ? { ...participant } : null;
    let memberDisplayNumber =
      this.nextAccountMemberDisplayNumber() ?? this.nextLivePhysicalDeviceOrdinal(session);
    if (memberDisplayNumber === null) {
      if (options.requireUniqueDisplayNumber === true) return null;
      // Revocation must never fail open merely because every display slot is
      // reserved. `peerOrdinal` is a physical-device label rather than an
      // authority key, so a temporary duplicate visual number is safer than
      // retaining owner/controller capabilities. The next normal slot repair
      // can choose a unique number after another session departs.
      memberDisplayNumber =
        isSafeInteger(session.peerOrdinal) && session.peerOrdinal > 0
          ? session.peerOrdinal
          : isSafeInteger(session.memberDisplayNumber) && session.memberDisplayNumber > 0
            ? session.memberDisplayNumber
            : 1;
    }

    session.detachedAccountMemberId = session.memberId;
    delete session.accountId;
    delete session.accountLeaseExpiresAtMs;
    session.memberId = `member_${randomToken(18)}`;
    session.memberDisplayNumber = memberDisplayNumber;
    session.peerOrdinal = memberDisplayNumber;
    session.displayName = `${DEFAULT_PEER_DISPLAY_NAME} ${memberDisplayNumber}`;
    session.role = 'member';
    this.activeRoom.nextMemberDisplayNumber = Math.min(
      SESSION_MAX_ITEMS + 1,
      Math.max(this.activeRoom.nextMemberDisplayNumber || 1, memberDisplayNumber + 1),
    );

    if (participant) {
      delete participant.accountId;
      participant.memberId = session.memberId;
      participant.memberDisplayNumber = memberDisplayNumber;
      participant.displayName = session.displayName;
      participant.role = 'member';
      if (options.touchPresence === true) participant.lastSeenAtMs = nowMs;
      if (this.activeRoom.presence.revision < Number.MAX_SAFE_INTEGER) {
        this.activeRoom.presence.revision += 1;
      }
    }
    if (this.activeRoom.revision < Number.MAX_SAFE_INTEGER) this.activeRoom.revision += 1;
    if (departed) this.reclaimLiveAccountRepresentativeOrdinal(departed);
    this.normalizeLoadedAccountIdentity();
    return { participant, memberDisplayNumber };
  }

  resolveAccountMember(
    account: { accountId: string; nickname: string },
    role: ProRoomRole,
    nowMs: number,
    attachingSession: RoomSession | null = null,
  ): AccountMemberWithId | null {
    if (!account) return null;
    let member = this.activeRoom.accountMembers[account.accountId] || null;
    const linkingOwner = role === 'owner' && this.activeRoom.ownerAccountId === null;
    const linkedOwner = this.activeRoom.ownerAccountId === account.accountId;
    const ownerMemberId = this.activeRoom.ownerMemberId;

    // A browser owner credential proves the existing owner, but must not
    // silently transfer a previously linked room to whichever Google account
    // happens to be signed in on that browser today.
    if (role === 'owner' && this.activeRoom.ownerAccountId && !linkedOwner) return null;
    if ((linkingOwner || linkedOwner) && ownerMemberId === null) return null;

    if (!member) {
      if (
        Object.keys(this.activeRoom.accountMembers).length >= ACCOUNT_MEMBER_MAX_ITEMS &&
        !this.reclaimOfflineAccountMember()
      )
        return null;
      const displayNumber =
        linkingOwner || linkedOwner
          ? 0
          : this.nextLivePhysicalDeviceOrdinal(
              attachingSession,
              attachingSession ? undefined : Date.now(),
            );
      if (displayNumber === null) return null;
      const memberId = linkingOwner || linkedOwner ? ownerMemberId : `member_${randomToken(18)}`;
      if (memberId === null) return null;
      const newMember: AccountMember = {
        memberId,
        displayName: account.nickname,
        displayNumber,
        role: linkingOwner || linkedOwner ? 'owner' : 'member',
        permissions:
          linkingOwner || linkedOwner
            ? clonePermissionSet(OWNER_PERMISSIONS)
            : clonePermissionSet(MEMBER_PERMISSIONS),
        createdAtMs: nowMs,
        updatedAtMs: nowMs,
      };
      member = newMember;
      this.activeRoom.accountMembers[account.accountId] = newMember;
      if (displayNumber > 0) {
        this.activeRoom.nextMemberDisplayNumber = Math.min(
          SESSION_MAX_ITEMS + 1,
          displayNumber + 1,
        );
      }
    } else {
      member.displayName = account.nickname;
      member.updatedAtMs = nowMs;
    }
    if (!member) return null;

    if (linkingOwner || linkedOwner) {
      this.activeRoom.ownerAccountId = account.accountId;
      member.memberId = ownerMemberId ?? member.memberId;
      member.displayNumber = 0;
      member.role = 'owner';
      member.permissions = clonePermissionSet(OWNER_PERMISSIONS);
      this.activeRoom.ownerDisplayName = member.displayName;
    }
    this.syncAccountMemberSessions(account.accountId, member);
    return { accountId: account.accountId, ...member };
  }

  prepareOwnerAccountMember(
    account: { accountId: string; nickname: string },
    nowMs: number,
  ): AccountMemberWithId | null {
    if (!account) return null;
    const linkedOwner = this.activeRoom.ownerAccountId === account.accountId;
    if (this.activeRoom.ownerAccountId && !linkedOwner) return null;
    const ownerMemberId = this.activeRoom.ownerMemberId;
    if (ownerMemberId === null) return null;
    const existing = this.activeRoom.accountMembers[account.accountId] || null;
    if (
      !existing &&
      Object.keys(this.activeRoom.accountMembers).length >= ACCOUNT_MEMBER_MAX_ITEMS
    ) {
      return null;
    }
    return {
      accountId: account.accountId,
      memberId: ownerMemberId,
      displayName: account.nickname,
      displayNumber: 0,
      role: 'owner',
      permissions: clonePermissionSet(OWNER_PERMISSIONS),
      createdAtMs: existing?.createdAtMs ?? nowMs,
      updatedAtMs: nowMs,
    };
  }

  commitOwnerAccountMember(accountMember: AccountMemberWithId) {
    const { accountId, ...member } = accountMember;
    this.activeRoom.accountMembers[accountId] = member;
    this.activeRoom.ownerAccountId = accountId;
    this.activeRoom.ownerDisplayName = member.displayName;
    this.syncAccountMemberSessions(accountId, member);
  }

  findAccountMemberByMemberId(memberId: string) {
    return (
      Object.entries(this.activeRoom.accountMembers || {}).find(
        ([, member]) => member.memberId === memberId,
      ) || null
    );
  }

  syncAnonymousMemberSessions(
    memberId: string,
    role: ProRoomRole,
    administrator: AnonymousAdministrator | null = null,
  ) {
    for (const session of Object.values(this.activeRoom.sessions || {})) {
      if (session.accountId || session.memberId !== memberId || session.role === 'owner') continue;
      session.role = role;
      if (administrator) {
        session.displayName = administrator.displayName;
        session.memberDisplayNumber = administrator.displayNumber;
      }
      const participant = this.activeRoom.presence.participants[session.participantId];
      if (!participant) continue;
      participant.role = role;
      participant.displayName = session.displayName;
      if (isSafeInteger(session.memberDisplayNumber)) {
        participant.memberDisplayNumber = session.memberDisplayNumber;
      } else {
        delete participant.memberDisplayNumber;
      }
    }
  }

  removeAnonymousAdministrator(memberId: string) {
    if (!this.activeRoom.anonymousAdministrators?.[memberId]) return false;
    delete this.activeRoom.anonymousAdministrators[memberId];
    this.syncAnonymousMemberSessions(memberId, 'member');
    return true;
  }

  cleanupMemberAfterSessionRemoval(session: RoomSession, preservedMemberId?: string) {
    if (!session) return false;
    const sessions = Object.values(this.activeRoom.sessions);
    let changed = false;
    if (
      !session.accountId &&
      !sessions.some((candidate) => candidate.memberId === session.memberId)
    ) {
      changed = this.removeAnonymousAdministrator(session.memberId);
    }
    for (const [accountId, member] of Object.entries(this.activeRoom.accountMembers)) {
      if (
        member.role !== 'member' ||
        member.memberId === preservedMemberId ||
        (member.memberId !== session.memberId &&
          member.memberId !== session.detachedAccountMemberId) ||
        sessions.some(
          (candidate) =>
            (candidate.accountId && candidate.memberId === member.memberId) ||
            candidate.detachedAccountMemberId === member.memberId,
        )
      )
        continue;
      delete this.activeRoom.accountMembers[accountId];
      changed = true;
    }
    return changed;
  }

  removeSessionRecord(tokenHash: string, preservedMemberId?: string) {
    const session = this.activeRoom.sessions[tokenHash];
    if (!session) return false;
    delete this.activeRoom.sessions[tokenHash];
    this.cleanupMemberAfterSessionRemoval(session, preservedMemberId);
    return true;
  }

  pruneOrphanedAccountMembers() {
    const retainedMemberIds = new Set<string>();
    for (const session of Object.values(this.activeRoom.sessions)) {
      if (session.accountId) retainedMemberIds.add(session.memberId);
      if (session.detachedAccountMemberId) retainedMemberIds.add(session.detachedAccountMemberId);
    }
    let changed = false;
    for (const [accountId, member] of Object.entries(this.activeRoom.accountMembers)) {
      if (member.role !== 'member' || retainedMemberIds.has(member.memberId)) continue;
      delete this.activeRoom.accountMembers[accountId];
      changed = true;
    }
    return changed;
  }

  reclaimOfflineAccountMember() {
    // Ordinary identities share the bounded resumable-cookie lifetime. Under
    // capacity pressure, reclaim the oldest wholly absent identity just as the
    // session cache reclaims absent cookies; a present detached device still
    // protects its retained identity. Persistent grants are never evictable.
    const sessions = Object.entries(this.activeRoom.sessions);
    const candidates = Object.entries(this.activeRoom.accountMembers)
      .filter(
        ([accountId, member]) =>
          member.role === 'member' && accountId !== this.activeRoom.ownerAccountId,
      )
      .sort(([, left], [, right]) => left.updatedAtMs - right.updatedAtMs);
    for (const [accountId, member] of candidates) {
      const associated = sessions.filter(
        ([, session]) =>
          session.accountId === accountId || session.detachedAccountMemberId === member.memberId,
      );
      if (
        associated.some(
          ([, session]) => this.activeRoom.presence.participants[session.participantId],
        )
      ) {
        continue;
      }
      for (const [tokenHash] of associated) this.removeSessionRecord(tokenHash);
      delete this.activeRoom.accountMembers[accountId];
      return true;
    }
    return false;
  }

  discardTransientMemberAuthority() {
    this.activeRoom.anonymousAdministrators = {};
    for (const [accountId, member] of Object.entries(this.activeRoom.accountMembers || {})) {
      if (member.role === 'member') delete this.activeRoom.accountMembers[accountId];
    }
  }

  memberSessionRecords(memberId: string) {
    return Object.entries(this.activeRoom.sessions || {}).filter(
      ([, session]) => session.memberId === memberId,
    );
  }

  administratorResponse() {
    return jsonResponse({ administrators: publicAdministrators(this.activeRoom) });
  }

  async handleGetAdministrators(request: Request) {
    const auth = await this.requireSession(request, { activePresence: true });
    if (auth.response) return auth.response;
    return this.administratorResponse();
  }

  async handlePutAdministrator(request: Request, memberId: string) {
    const auth = await this.requireSession(request, { owner: true, activePresence: true });
    if (auth.response) return auth.response;
    if (!OPAQUE_ID_RE.test(memberId || '') || memberId === this.activeRoom.ownerMemberId) {
      return errorResponse('ADMINISTRATOR_TARGET_INVALID', 409);
    }
    const parsed = await this.parseBody(request, 2 * 1024);
    if (parsed.response) return parsed.response;
    if (!hasExactKeys(parsed.value, ['permissions'])) {
      return errorResponse('INVALID_REQUEST', 400);
    }
    const permissions = normalizePermissionSet(parsed.value.permissions);
    if (!permissions) return errorResponse('INVALID_REQUEST', 400);
    const nowMs = Date.now();
    const accountEntry = this.findAccountMemberByMemberId(memberId);
    if (accountEntry) {
      const [accountId, member] = accountEntry;
      if (member.role === 'owner' || accountId === this.activeRoom.ownerAccountId) {
        return errorResponse('OWNER_AUTHORITY_IMMUTABLE', 409);
      }
      member.role = 'controller';
      member.permissions = permissions;
      member.updatedAtMs = nowMs;
      this.syncAccountMemberSessions(accountId, member);
    } else {
      const sessions = this.memberSessionRecords(memberId).filter(
        ([, session]) => !session.accountId,
      );
      const session = sessions[0]?.[1];
      if (!session) return errorResponse('MEMBER_NOT_FOUND', 404);
      if (!isSafeInteger(session.memberDisplayNumber)) {
        return errorResponse('ROOM_STATE_INVALID', 503);
      }
      const existing = this.activeRoom.anonymousAdministrators[memberId];
      if (
        !existing &&
        Object.keys(this.activeRoom.anonymousAdministrators).length >= ANONYMOUS_ADMIN_MAX_ITEMS
      ) {
        return errorResponse('ADMINISTRATOR_CAPACITY_EXCEEDED', 409);
      }
      const administrator: AnonymousAdministrator = {
        memberId,
        displayName: session.displayName,
        displayNumber: session.memberDisplayNumber,
        permissions,
        createdAtMs: existing?.createdAtMs || nowMs,
        updatedAtMs: nowMs,
      };
      this.activeRoom.anonymousAdministrators[memberId] = administrator;
      this.syncAnonymousMemberSessions(memberId, 'controller', administrator);
    }
    this.activeRoom.presence.revision += 1;
    this.activeRoom.revision += 1;
    await this.persist();
    this.scheduleServerEvent(this.presenceEvent());
    return this.administratorResponse();
  }

  async handleDeleteAdministrator(request: Request, memberId: string) {
    const auth = await this.requireSession(request, { owner: true, activePresence: true });
    if (auth.response) return auth.response;
    if (!OPAQUE_ID_RE.test(memberId || '') || memberId === this.activeRoom.ownerMemberId) {
      return errorResponse('OWNER_AUTHORITY_IMMUTABLE', 409);
    }
    if (request.body && (request.headers.get('content-length') || '') !== '0') {
      return errorResponse('INVALID_REQUEST', 400);
    }
    let changed = false;
    const accountEntry = this.findAccountMemberByMemberId(memberId);
    if (accountEntry) {
      const [accountId, member] = accountEntry;
      if (member.role !== 'controller') return errorResponse('ADMINISTRATOR_NOT_FOUND', 404);
      member.role = 'member';
      member.permissions = clonePermissionSet(MEMBER_PERMISSIONS);
      member.updatedAtMs = Date.now();
      this.syncAccountMemberSessions(accountId, member);
      if (this.memberSessionRecords(memberId).length === 0) {
        delete this.activeRoom.accountMembers[accountId];
      }
      changed = true;
    } else {
      changed = this.removeAnonymousAdministrator(memberId);
    }
    if (!changed) return errorResponse('ADMINISTRATOR_NOT_FOUND', 404);
    this.activeRoom.presence.revision += 1;
    this.activeRoom.revision += 1;
    await this.persist();
    this.scheduleServerEvent(this.presenceEvent());
    return this.administratorResponse();
  }

  /**
   * The step of a completed upload that only copies the file. It can take many
   * seconds while the room is as it was saved, so a permission check need not
   * wait for it: the signaling Worker gives up on one after a second.
   */
  private async duringMediaCopy<T>(copy: () => Promise<T>): Promise<T> {
    const phase = {};
    this.mediaCopy = phase;
    try {
      return await copy();
    } finally {
      if (this.mediaCopy === phase) this.mediaCopy = null;
    }
  }

  /**
   * Answers a permission check beside the running copy. Null sends it to the
   * queue, whose pruning and account fence settle whatever is not plain here.
   */
  private async authorityCheckDuringMediaCopy(request: Request): Promise<Response | null> {
    const phase = this.mediaCopy;
    if (
      this.activeRoom.status !== 'active' ||
      request.headers.get('x-mxqr-pro-room-code') !== this.activeRoom.roomCode
    ) {
      return null;
    }
    const accountState = await this.currentOwnerAccountDeletionState();
    if (accountState !== 'active' && accountState !== 'not-linked') return null;
    const parsed = await this.parseBody(request.clone(), 2 * 1024);
    if (parsed.response || !isRecord(parsed.value)) return null;
    const answer = await this.handleInternalAuthorityCheck(request.clone());
    // Every wait above may have let the copy end and the next change begin.
    if (this.mediaCopy !== phase) return null;
    const nowMs = Date.now();
    const participantIds = [parsed.value.participantId];
    if (parsed.value.permission === 'system-audio.signal') {
      participantIds.push(parsed.value.targetParticipantId);
    }
    for (const participantId of participantIds) {
      const participant =
        typeof participantId === 'string'
          ? this.activeRoom.presence.participants[participantId]
          : undefined;
      if (!participant || !this.isPresenceCurrent(participant, nowMs)) return null;
      const session = this.activeRoom.sessions[participant.sessionHash];
      if (session?.accountId && this.accountLeaseEndsAtMs(session) <= nowMs) return null;
    }
    return answer;
  }

  async handleInternalAuthorityCheck(request: Request) {
    const parsed = await this.parseBody(request, 2 * 1024);
    if (parsed.response) return parsed.response;
    if (!isRecord(parsed.value) || typeof parsed.value.permission !== 'string') {
      return errorResponse('INVALID_REQUEST', 400);
    }
    const permission = parsed.value.permission;
    const expectedKeys =
      permission === 'system-audio.signal'
        ? [
            'participantId',
            'presenceIncarnationId',
            'permission',
            'targetParticipantId',
            'targetPresenceIncarnationId',
            'direction',
            'generation',
            'publicationId',
            'negotiationId',
          ]
        : permission === 'bot.result'
          ? ['participantId', 'presenceIncarnationId', 'permission', 'requestId', 'result']
          : permission === 'system.broadcast'
            ? ['participantId', 'presenceIncarnationId', 'permission', 'i18nKey']
            : ['participantId', 'presenceIncarnationId', 'permission'];
    // The signaling Worker names a device whose connection it does not have.
    const optionalKeys = permission === 'room.configure' ? ['targetParticipantId'] : [];
    if (
      !hasExactKeys(parsed.value, [...expectedKeys, 'roomGeneration'], optionalKeys) ||
      exactInternalRoomGeneration(request, parsed.value) !== this.activeRoom.roomGeneration ||
      !matchesPattern(parsed.value.participantId, OPAQUE_ID_RE) ||
      !matchesPattern(parsed.value.presenceIncarnationId, OPAQUE_ID_RE) ||
      !isProInternalAuthorityPermission(permission)
    ) {
      return errorResponse('INVALID_REQUEST', 400);
    }
    const participantId = parsed.value.participantId;
    const presenceIncarnationId = parsed.value.presenceIncarnationId;
    const participant = this.activeRoom.presence.participants[participantId];
    const session = participant ? this.activeRoom.sessions[participant.sessionHash] : null;
    let allowed = false;
    if (participant && session && participant.presenceIncarnationId === presenceIncarnationId) {
      if (isProRoomPermission(permission)) {
        allowed = this.sessionHasPermission(session, permission);
      } else if (permission === 'room.configure') {
        allowed = session.role === 'owner';
      } else if (permission === 'chat.manage') {
        allowed = session.role === 'owner' || session.role === 'controller';
      } else if (
        permission === 'system-audio.signal' &&
        matchesPattern(parsed.value.targetParticipantId, OPAQUE_ID_RE) &&
        matchesPattern(parsed.value.targetPresenceIncarnationId, OPAQUE_ID_RE) &&
        (parsed.value.direction === 'publisher' || parsed.value.direction === 'subscriber') &&
        isSafeNonNegativeInteger(parsed.value.generation) &&
        parsed.value.generation > 0 &&
        matchesPattern(parsed.value.publicationId, OPAQUE_ID_RE) &&
        matchesPattern(parsed.value.negotiationId, OPAQUE_ID_RE)
      ) {
        const targetParticipantId = parsed.value.targetParticipantId;
        const targetPresenceIncarnationId = parsed.value.targetPresenceIncarnationId;
        const targetParticipant = this.activeRoom.presence.participants[targetParticipantId];
        const targetSession = targetParticipant
          ? this.activeRoom.sessions[targetParticipant.sessionHash]
          : null;
        const systemAudio = this.activeRoom.systemAudio;
        const currentPublicationMatches =
          systemAudio.status !== 'live' ||
          (systemAudio.publication?.publicationId === parsed.value.publicationId &&
            'transport' in systemAudio.publication &&
            systemAudio.publication.transport === 'lan-direct');
        const commonSignalFence =
          participantId !== targetParticipantId &&
          !!targetParticipant &&
          !!targetSession &&
          targetParticipant.presenceIncarnationId === targetPresenceIncarnationId &&
          systemAudio.status !== 'idle' &&
          systemAudio.generation === parsed.value.generation &&
          currentPublicationMatches;
        allowed =
          commonSignalFence &&
          (parsed.value.direction === 'publisher'
            ? systemAudio.ownerParticipantId === participantId &&
              systemAudio.ownerPresenceIncarnationId === presenceIncarnationId
            : systemAudio.ownerParticipantId === targetParticipantId &&
              systemAudio.ownerPresenceIncarnationId === targetPresenceIncarnationId);
      } else if (permission === 'system.broadcast') {
        const requiredPermission =
          typeof parsed.value.i18nKey === 'string'
            ? requiredProSystemMessagePermission(parsed.value.i18nKey)
            : null;
        allowed =
          requiredPermission === 'room.configure'
            ? session.role === 'owner'
            : requiredPermission === 'playback.control' &&
              this.sessionHasPermission(session, 'playback.control');
      } else if (
        permission === 'bot.result' &&
        matchesPattern(parsed.value.requestId, BOT_REQUEST_ID_RE)
      ) {
        const receipt =
          this.activeRoom.idempotency[
            `bot-execute:${participant.sessionHash}:${parsed.value.requestId}`
          ];
        const body = receipt?.body;
        let expectedResult = null;
        if (
          body?.ok === true &&
          isSafeInteger(body.addedCount) &&
          body.addedCount > 0 &&
          body.addedCount <= BOT_MAX_TRACK_ITEMS &&
          typeof body.playbackChanged === 'boolean'
        ) {
          expectedResult = {
            kind: 'added',
            count: body.addedCount,
            playbackChanged: body.playbackChanged,
          };
        } else if (
          body?.ok === true &&
          typeof body.summary === 'string' &&
          body.summary.trim().length > 0 &&
          body.summary.length <= 500
        ) {
          expectedResult = { kind: 'answer', text: body.summary };
        }
        allowed =
          expectedResult !== null &&
          JSON.stringify(parsed.value.result) === JSON.stringify(expectedResult);
      }
    }
    const targetMember =
      permission === 'room.configure' &&
      matchesPattern(parsed.value.targetParticipantId, OPAQUE_ID_RE)
        ? this.activeRoom.presence.participants[parsed.value.targetParticipantId]
        : undefined;
    return allowed && session
      ? jsonResponse({
          allowed: true,
          roomCode: this.activeRoom.roomCode,
          ...proRoomGenerationWireFields(this.activeRoom.roomGeneration),
          memberId: session.memberId,
          role: session.role,
          permission,
          ...(targetMember ? { targetMemberId: targetMember.memberId } : {}),
          ...(permission === 'system-audio.signal'
            ? {
                targetParticipantId: parsed.value.targetParticipantId,
                targetPresenceIncarnationId: parsed.value.targetPresenceIncarnationId,
                direction: parsed.value.direction,
                generation: parsed.value.generation,
                publicationId: parsed.value.publicationId,
                negotiationId: parsed.value.negotiationId,
              }
            : {}),
        })
      : errorResponse('PERMISSION_REQUIRED', 403);
  }

  async currentOwnerAccountDeletionState() {
    const accountId = this.activeRoom.ownerAccountId;
    if (!ACCOUNT_ID_RE.test(accountId || '')) return 'not-linked';
    const db = this.env.MUSIXQUARE_AUTH_DB;
    if (!db?.prepare) return 'unavailable';
    try {
      // This query always returns one row. The deletion fence is created before
      // the account/session revocation batch, but that early fence is still
      // reversible when deletion preflight fails. Therefore active+fenced may
      // block a request, but must never destructively purge room authority.
      // Only disabled/missing is terminal evidence for the self-purge below.
      const statement = db
        .prepare(
          `SELECT
             (SELECT status FROM ${ACCOUNT_TABLE}
               WHERE account_id = ?1 LIMIT 1) AS account_status,
             EXISTS(
               SELECT 1 FROM ${ACCOUNT_DELETION_TABLE}
                WHERE account_id = ?1
             ) AS deletion_pending`,
        )
        .bind(accountId);
      const row = await boundedRegistryRead(
        typeof statement.first === 'function'
          ? statement.first()
          : statement.all().then((result) => result?.results?.[0] || null),
      );
      if (
        !row ||
        !hasExactKeys(row, ['account_status', 'deletion_pending']) ||
        (row.deletion_pending !== 0 && row.deletion_pending !== 1)
      ) {
        return 'unavailable';
      }
      if (row.account_status === 'active') {
        return row.deletion_pending === 1 ? 'deleting' : 'active';
      }
      if (row.account_status === 'disabled' || row.account_status === null) return 'deleted';
      return 'unavailable';
    } catch (error) {
      if (error instanceof ProRoomRegistryReadTimeoutError) {
        this.ownerAccountReadHeldUntilMs = Date.now() + OWNER_ACCOUNT_READ_TIMEOUT_HOLD_MS;
      }
      return 'unavailable';
    }
  }

  async projectOwnerAccountDeletedSuspension(nowMs = Date.now(), recordAudit = false) {
    const db = this.env.MUSIXQUARE_ADMIN_DB || this.env.ADMIN_METRICS_DB || null;
    if (!db?.prepare) return false;
    try {
      const result = await db
        .prepare(
          `UPDATE mxqr_pro_room_registry
              SET status = 'suspended', suspension_reason = 'owner_account_deleted',
                  activation_state = 'active', updated_at = ?3
            WHERE room_code = ?1 AND room_generation = ?2
              AND status NOT IN ('decommissioning', 'decommissioned')`,
        )
        .bind(this.activeRoom.roomCode, this.activeRoom.roomGeneration, nowMs)
        .run();
      const changes =
        isRecord(result) && isRecord(result.meta) && isFiniteNumber(result.meta.changes)
          ? result.meta.changes
          : 0;
      if (changes < 1) return false;
      if (recordAudit) {
        await db
          .prepare(
            `INSERT INTO mxqr_pro_room_admin_audit
              (actor_id, action, result, room_code, room_generation, created_at)
             VALUES ('system:account-delete', 'room.suspend', 'owner_account_deleted', ?1, ?2, ?3)`,
          )
          .bind(this.activeRoom.roomCode, this.activeRoom.roomGeneration, nowMs)
          .run();
      }
      // Keep this isolate's public front-door cache consistent with the D1
      // projection immediately. Other isolates re-read the same row on their
      // bounded registry refresh, while this DO remains the final authority.
      const cache = registryCacheFor(db);
      cache.registered.delete(this.activeRoom.roomCode);
      cache.suspended.set(this.activeRoom.roomCode, this.activeRoom.roomGeneration);
      // This is only a one-room projection, not a complete registry refresh.
      // Preserve the cache timestamp so an empty or stale cache cannot make
      // unrelated rooms look absent (or extend stale entries) for another TTL.
      return true;
    } catch {
      return false;
    }
  }

  /** Whether a public room request acts as the owner or asks to become the owner. */
  async requestClaimsOwnerAuthority(request: Request) {
    const suffix = new URL(request.url).pathname.slice(
      proRoomPath(this.activeRoom.roomCode).length,
    );
    if (
      suffix === '/activation' ||
      suffix === '/owner-recovery' ||
      suffix === '/owner-transfer/prepare'
    ) {
      return true;
    }
    if ((await this.authenticate(request))?.session.role === 'owner') return true;
    const asserted = await this.accountAssertion(request);
    return !!asserted.account && asserted.account.accountId === this.activeRoom.ownerAccountId;
  }

  /**
   * `publicRequest` is the browser request behind this check. While the account
   * database cannot be read, a request without owner authority goes on, so a
   * valid PIN holder can still enter and stay. Every other caller stays closed.
   */
  async enforceOwnerAccountDeletionFence(publicRequest: Request | null = null, nowMs = Date.now()) {
    if (
      (this.activeRoom.status !== 'active' && this.activeRoom.status !== 'suspended') ||
      !this.activeRoom.ownerAccountId
    ) {
      return null;
    }
    if (
      publicRequest &&
      nowMs < this.ownerAccountReadHeldUntilMs &&
      !(await this.requestClaimsOwnerAuthority(publicRequest))
    ) {
      return null;
    }
    const deletionState = await this.currentOwnerAccountDeletionState();
    if (deletionState === 'active' || deletionState === 'not-linked') return null;
    if (
      deletionState === 'unavailable' &&
      publicRequest &&
      !(await this.requestClaimsOwnerAuthority(publicRequest))
    ) {
      return null;
    }
    if (deletionState === 'deleting' || deletionState === 'unavailable') {
      // Do not execute an owner, developer or BOT mutation while the only
      // service capable of proving that the linked account still exists is
      // unavailable. Anonymous legacy rooms have no ownerAccountId and do not
      // enter this branch. A reversible active+deletion-fence race also uses
      // this response without destroying room authority; after rollback, the
      // next request observes active+unfenced and proceeds normally.
      return errorResponse('ACCOUNT_AUTHORITY_UNAVAILABLE', 503);
    }

    const accountId = this.activeRoom.ownerAccountId;
    const purgeResponse = await this.withStateCapacityRollback(
      async () => {
        const result = this.purgeAccountAuthority(accountId, nowMs);
        if (!result?.ownerAuthorityRemoved) {
          return errorResponse('ACCOUNT_AUTHORITY_UNAVAILABLE', 503);
        }
        if (result.changed || this.accountIdentityMigrationPending) {
          if (result.authorityChanged) this.activeRoom.revision += 1;
          await this.persist();
          this.accountIdentityMigrationPending = false;
          if (result.authorityChanged) this.scheduleServerEvent(this.presenceEvent());
        }
        return null;
      },
      { rollbackStorageFailure: true },
    );
    if (purgeResponse) return purgeResponse;
    // Projection is best-effort here because the durable room has already
    // revoked every credential and is suspended. The account-deletion retry
    // job will finish Developer-key revocation, audit and the exact projection
    // ACK before an ownership transfer may reactivate the room.
    await this.projectOwnerAccountDeletedSuspension(nowMs);
    return errorResponse('ROOM_SUSPENDED', 423);
  }

  removeAccountAuthority(
    accountId: string,
    nowMs: number,
    {
      retainDeletionTombstone = true,
      suspensionReason = 'owner_account_deleted',
    }: RemoveAccountAuthorityOptions = {},
  ): AccountAuthorityRemovalResult | null {
    if (!ACCOUNT_ID_RE.test(accountId)) return null;
    const tombstoneChanged = retainDeletionTombstone
      ? this.retainAccountDeletionTombstone(accountId, nowMs)
      : false;
    const member = this.activeRoom.accountMembers?.[accountId] || null;
    const replayedOwnerRemoval =
      this.activeRoom.status === 'suspended' &&
      this.activeRoom.suspensionReason === suspensionReason &&
      this.activeRoom.ownerAuthorityRemoval?.accountId === accountId;
    const removingCurrentOwner =
      this.activeRoom.ownerAccountId === accountId || member?.role === 'owner';

    if (removingCurrentOwner) {
      const playbackRevisionSteps =
        this.activeRoom.playback.state === 'playing' && this.activeRoom.playback.updatedAtMs > 0
          ? 2
          : 1;
      if (
        this.activeRoom.authEpoch >= Number.MAX_SAFE_INTEGER ||
        this.activeRoom.ownerAuthorityEpoch >= Number.MAX_SAFE_INTEGER ||
        this.activeRoom.developerAuthorityEpoch >= Number.MAX_SAFE_INTEGER ||
        this.activeRoom.revision >= Number.MAX_SAFE_INTEGER ||
        this.activeRoom.presence.revision >= Number.MAX_SAFE_INTEGER ||
        this.activeRoom.presence.coordinatorEpoch >= Number.MAX_SAFE_INTEGER ||
        this.activeRoom.playback.revision > Number.MAX_SAFE_INTEGER - playbackRevisionSteps
      ) {
        throw new RoomStateCapacityError();
      }
      const removedSessions = Object.keys(this.activeRoom.sessions || {}).length;
      this.freezePlayback(nowMs);
      this.activeRoom.sessions = {};
      this.activeRoom.presence.participants = {};
      this.activeRoom.presence.revision += 1;
      this.activeRoom.accountMembers = {};
      this.activeRoom.anonymousAdministrators = {};
      this.activeRoom.pin = null;
      this.activeRoom.passwordRequired = true;
      this.activeRoom.ownerCredentialHash = null;
      this.activeRoom.ownerAccountId = null;
      this.activeRoom.ownerDisplayName = null;
      this.activeRoom.pendingOwnershipTransfer = null;
      this.activeRoom.completedOwnershipTransfer = null;
      this.activeRoom.developerCommands = {};
      this.activeRoom.developerCommandIdempotency = {};
      this.activeRoom.developerMutationIdempotency = {};
      this.activeRoom.authEpoch += 1;
      this.activeRoom.ownerAuthorityEpoch += 1;
      this.activeRoom.developerAuthorityEpoch += 1;
      this.activeRoom.runtime = 'sleeping';
      this.reconcileSystemAudio(nowMs);
      this.bumpRoomEpoch(nowMs);
      this.activeRoom.ownerAuthorityRemoval = {
        accountId,
        removalId: `removal_${randomToken(16)}`,
        removedAtMs: nowMs,
        ownerAuthorityEpoch: this.activeRoom.ownerAuthorityEpoch,
        fencedCoordinatorEpoch: this.activeRoom.presence.coordinatorEpoch,
        projectionAcked: false,
      };
      this.activeRoom.status = 'suspended';
      this.activeRoom.suspensionReason = suspensionReason;
      return {
        changed: true,
        authorityChanged: true,
        ownerAuthorityRemoved: true,
        removal: this.activeRoom.ownerAuthorityRemoval,
        removedSessions,
      };
    }

    let removedSessions = 0;
    for (const [tokenHash, session] of Object.entries(this.activeRoom.sessions || {})) {
      if (member && session.detachedAccountMemberId === member.memberId) {
        delete session.detachedAccountMemberId;
      }
      if (session.accountId !== accountId) continue;
      this.removePresence(session.participantId, nowMs);
      delete this.activeRoom.sessions[tokenHash];
      removedSessions += 1;
    }
    if (member) delete this.activeRoom.accountMembers[accountId];
    // An unfinished transfer keeps its record until the next one, which needs
    // the previous owner in it. The name of a deleted target has no use there:
    // the tombstone refuses the commit until the claim ends.
    const pendingTransfer = this.activeRoom.pendingOwnershipTransfer;
    const pendingNameCleared =
      pendingTransfer?.targetAccountId === accountId &&
      pendingTransfer.targetDisplayName !== 'Owner';
    if (pendingNameCleared) pendingTransfer.targetDisplayName = 'Owner';
    const authorityChanged = !!member || removedSessions > 0;
    return {
      changed: tombstoneChanged || authorityChanged || pendingNameCleared,
      authorityChanged,
      ownerAuthorityRemoved: replayedOwnerRemoval,
      removal: replayedOwnerRemoval ? this.activeRoom.ownerAuthorityRemoval : null,
      removedSessions,
    };
  }

  purgeAccountAuthority(accountId: string, nowMs: number) {
    return this.removeAccountAuthority(accountId, nowMs);
  }

  ownerAuthorityDetachResponse(
    removal: OwnerAuthorityRemoval,
    { changed, removedSessions = 0 }: OwnerAuthorityDetachResponseOptions = {},
  ) {
    return jsonResponse({
      ok: true,
      roomCode: this.activeRoom.roomCode,
      roomGeneration: this.activeRoom.roomGeneration,
      status: this.activeRoom.status,
      suspensionReason: this.activeRoom.suspensionReason,
      previousOwnerAccountId: removal.accountId,
      expectedOwnerAuthorityEpoch: removal.ownerAuthorityEpoch - 1,
      ownerAuthorityEpoch: this.activeRoom.ownerAuthorityEpoch,
      ownerAuthorityRemoved: true,
      removalId: removal.removalId,
      removedOwnerAuthorityEpoch: removal.ownerAuthorityEpoch,
      fencedCoordinatorEpoch: removal.fencedCoordinatorEpoch,
      projectionAcked: removal.projectionAcked,
      changed: changed === true,
      removedSessions,
    });
  }

  async handleInternalOwnerAuthorityDetach(request: Request) {
    const parsed = await this.parseBody(request, 1024);
    if (parsed.response) return parsed.response;
    if (
      !hasExactKeys(parsed.value, ['accountId', 'expectedOwnerAuthorityEpoch', 'roomGeneration']) ||
      exactInternalRoomGeneration(request, parsed.value) !== this.activeRoom.roomGeneration ||
      !matchesPattern(parsed.value.accountId, ACCOUNT_ID_RE) ||
      !isSafeNonNegativeInteger(parsed.value.expectedOwnerAuthorityEpoch) ||
      parsed.value.expectedOwnerAuthorityEpoch >= Number.MAX_SAFE_INTEGER
    ) {
      return errorResponse('INVALID_REQUEST', 400);
    }
    const accountId = parsed.value.accountId;
    if (!this.activeRoom.provisioned) return errorResponse('PRO_ROOM_NOT_FOUND', 404);

    const expectedOwnerAuthorityEpoch = parsed.value.expectedOwnerAuthorityEpoch;
    const existingRemoval = this.activeRoom.ownerAuthorityRemoval;
    const replayedRemoval =
      this.activeRoom.status === 'suspended' &&
      this.activeRoom.suspensionReason === 'ownership_transfer_pending' &&
      this.activeRoom.ownerAccountId === null &&
      existingRemoval?.accountId === accountId &&
      existingRemoval.ownerAuthorityEpoch === expectedOwnerAuthorityEpoch + 1 &&
      this.activeRoom.ownerAuthorityEpoch === existingRemoval.ownerAuthorityEpoch;
    if (replayedRemoval && existingRemoval) {
      return this.ownerAuthorityDetachResponse(existingRemoval, {
        changed: false,
        removedSessions: 0,
      });
    }

    const nowMs = Date.now();
    if (
      (this.activeRoom.pendingOwnershipTransfer?.expiresAtMs || 0) > nowMs ||
      (this.activeRoom.completedOwnershipTransfer?.replayUntilMs || 0) > nowMs
    ) {
      return errorResponse('OWNER_TRANSFER_RECONCILIATION_REQUIRED', 409);
    }
    if (
      !(
        this.activeRoom.status === 'active' ||
        (this.activeRoom.status === 'suspended' &&
          this.activeRoom.suspensionReason === 'operator_suspended')
      ) ||
      this.activeRoom.ownerAccountId !== accountId ||
      !OPAQUE_ID_RE.test(this.activeRoom.ownerMemberId || '') ||
      existingRemoval !== null
    ) {
      return errorResponse('PRO_ROOM_OWNER_DETACH_UNAVAILABLE', 409);
    }
    if (this.activeRoom.ownerAuthorityEpoch !== expectedOwnerAuthorityEpoch) {
      return errorResponse('OWNER_AUTHORITY_EPOCH_MISMATCH', 409);
    }

    const result = this.removeAccountAuthority(accountId, nowMs, {
      retainDeletionTombstone: false,
      suspensionReason: 'ownership_transfer_pending',
    });
    if (!result?.ownerAuthorityRemoved || !result.removal) {
      return errorResponse('PRO_ROOM_OWNER_DETACH_UNAVAILABLE', 409);
    }
    if (result.changed || this.accountIdentityMigrationPending) {
      if (result.authorityChanged) this.activeRoom.revision += 1;
      await this.persist();
      this.accountIdentityMigrationPending = false;
      if (result.authorityChanged) this.scheduleServerEvent(this.presenceEvent());
    }
    return this.ownerAuthorityDetachResponse(result.removal, {
      changed: true,
      removedSessions: result.removedSessions,
    });
  }

  async handleInternalOwnerAuthorityDetachAck(request: Request) {
    const parsed = await this.parseBody(request, 1024);
    if (parsed.response) return parsed.response;
    if (
      !hasExactKeys(parsed.value, [
        'accountId',
        'expectedOwnerAuthorityEpoch',
        'removalId',
        'removedOwnerAuthorityEpoch',
        'fencedCoordinatorEpoch',
        'roomGeneration',
      ]) ||
      exactInternalRoomGeneration(request, parsed.value) !== this.activeRoom.roomGeneration ||
      !matchesPattern(parsed.value.accountId, ACCOUNT_ID_RE) ||
      !isSafeNonNegativeInteger(parsed.value.expectedOwnerAuthorityEpoch) ||
      parsed.value.expectedOwnerAuthorityEpoch >= Number.MAX_SAFE_INTEGER ||
      !matchesPattern(parsed.value.removalId, OWNER_AUTHORITY_REMOVAL_ID_RE) ||
      !isSafeNonNegativeInteger(parsed.value.removedOwnerAuthorityEpoch) ||
      !isSafeNonNegativeInteger(parsed.value.fencedCoordinatorEpoch)
    ) {
      return errorResponse('INVALID_REQUEST', 400);
    }
    const removal = this.activeRoom.ownerAuthorityRemoval;
    if (
      this.activeRoom.status !== 'suspended' ||
      this.activeRoom.suspensionReason !== 'ownership_transfer_pending' ||
      this.activeRoom.ownerAccountId !== null ||
      !removal ||
      removal.accountId !== parsed.value.accountId ||
      removal.removalId !== parsed.value.removalId ||
      removal.ownerAuthorityEpoch !== parsed.value.removedOwnerAuthorityEpoch ||
      removal.ownerAuthorityEpoch !== parsed.value.expectedOwnerAuthorityEpoch + 1 ||
      removal.fencedCoordinatorEpoch !== parsed.value.fencedCoordinatorEpoch ||
      this.activeRoom.ownerAuthorityEpoch !== removal.ownerAuthorityEpoch
    ) {
      return errorResponse('OWNER_AUTHORITY_REMOVAL_MISMATCH', 409);
    }
    const changed = removal.projectionAcked !== true;
    if (changed) {
      removal.projectionAcked = true;
      await this.persist();
    }
    return jsonResponse({
      ok: true,
      roomCode: this.activeRoom.roomCode,
      roomGeneration: this.activeRoom.roomGeneration,
      status: this.activeRoom.status,
      suspensionReason: this.activeRoom.suspensionReason,
      previousOwnerAccountId: removal.accountId,
      expectedOwnerAuthorityEpoch: parsed.value.expectedOwnerAuthorityEpoch,
      ownerAuthorityEpoch: this.activeRoom.ownerAuthorityEpoch,
      ownerAuthorityRemoved: true,
      removalId: removal.removalId,
      removedOwnerAuthorityEpoch: removal.ownerAuthorityEpoch,
      fencedCoordinatorEpoch: removal.fencedCoordinatorEpoch,
      projectionAcked: true,
      changed,
    });
  }

  async handleInternalAccountAuthorityPurge(request: Request) {
    const parsed = await this.parseBody(request, 1024);
    if (parsed.response) return parsed.response;
    if (
      !hasExactKeys(parsed.value, ['accountId'], ['roomGeneration']) ||
      exactInternalRoomGeneration(request, parsed.value) !== this.activeRoom.roomGeneration ||
      !matchesPattern(parsed.value.accountId, ACCOUNT_ID_RE)
    ) {
      return errorResponse('INVALID_REQUEST', 400);
    }
    // A cleanup request may arrive after its App preflight and room deletion.
    // The permanent room fence already revokes every account; retaining a new
    // account tombstone here would recreate data that terminal GC never prunes.
    if (
      this.activeRoom.status === 'decommissioning' ||
      this.activeRoom.status === 'decommissioned'
    ) {
      return errorResponse('PRO_ROOM_PERMANENTLY_DECOMMISSIONED', 410);
    }
    const result = this.purgeAccountAuthority(parsed.value.accountId, Date.now());
    if ((result?.changed ?? false) || this.accountIdentityMigrationPending) {
      if (result?.authorityChanged) this.activeRoom.revision += 1;
      await this.persist();
      this.accountIdentityMigrationPending = false;
      if (result?.authorityChanged) this.scheduleServerEvent(this.presenceEvent());
    }
    const removal = result?.ownerAuthorityRemoved ? result.removal : null;
    return jsonResponse({
      ok: true,
      roomCode: this.activeRoom.roomCode,
      roomGeneration: this.activeRoom.roomGeneration,
      status: this.activeRoom.status,
      suspensionReason: this.activeRoom.suspensionReason,
      ownerAuthorityRemoved: result?.ownerAuthorityRemoved === true,
      removalId: removal?.removalId || null,
      removedOwnerAuthorityEpoch: removal?.ownerAuthorityEpoch ?? null,
      fencedCoordinatorEpoch: removal?.fencedCoordinatorEpoch ?? null,
      projectionAcked: removal?.projectionAcked ?? true,
      removedSessions: result?.removedSessions || 0,
    });
  }

  async handleInternalAccountAuthorityClassify(request: Request) {
    const parsed = await this.parseBody(request, 1024);
    if (parsed.response) return parsed.response;
    if (
      !hasExactKeys(parsed.value, ['accountId'], ['roomGeneration']) ||
      exactInternalRoomGeneration(request, parsed.value) !== this.activeRoom.roomGeneration ||
      !matchesPattern(parsed.value.accountId, ACCOUNT_ID_RE)
    ) {
      return errorResponse('INVALID_REQUEST', 400);
    }
    const ownerAuthority =
      this.activeRoom.ownerAccountId === parsed.value.accountId ||
      (this.activeRoom.status === 'suspended' &&
        this.activeRoom.suspensionReason === 'owner_account_deleted' &&
        this.activeRoom.ownerAuthorityRemoval?.accountId === parsed.value.accountId);
    return jsonResponse({
      ok: true,
      roomCode: this.activeRoom.roomCode,
      roomGeneration: this.activeRoom.roomGeneration,
      ownerAuthority,
    });
  }

  async handleInternalAccountAuthorityPurgeAck(request: Request) {
    const parsed = await this.parseBody(request, 1024);
    if (parsed.response) return parsed.response;
    if (
      !hasExactKeys(
        parsed.value,
        ['accountId', 'removalId', 'removedOwnerAuthorityEpoch', 'fencedCoordinatorEpoch'],
        ['roomGeneration'],
      ) ||
      exactInternalRoomGeneration(request, parsed.value) !== this.activeRoom.roomGeneration ||
      !matchesPattern(parsed.value.accountId, ACCOUNT_ID_RE) ||
      !matchesPattern(parsed.value.removalId, OWNER_AUTHORITY_REMOVAL_ID_RE) ||
      !isSafeNonNegativeInteger(parsed.value.removedOwnerAuthorityEpoch) ||
      !isSafeNonNegativeInteger(parsed.value.fencedCoordinatorEpoch)
    ) {
      return errorResponse('INVALID_REQUEST', 400);
    }
    const removal = this.activeRoom.ownerAuthorityRemoval;
    if (
      this.activeRoom.status !== 'suspended' ||
      this.activeRoom.suspensionReason !== 'owner_account_deleted' ||
      this.activeRoom.ownerAccountId !== null ||
      !removal ||
      removal.accountId !== parsed.value.accountId ||
      removal.removalId !== parsed.value.removalId ||
      removal.ownerAuthorityEpoch !== parsed.value.removedOwnerAuthorityEpoch ||
      this.activeRoom.ownerAuthorityEpoch !== removal.ownerAuthorityEpoch ||
      removal.fencedCoordinatorEpoch !== parsed.value.fencedCoordinatorEpoch
    ) {
      return errorResponse('OWNER_AUTHORITY_REMOVAL_MISMATCH', 409);
    }
    const changed = removal.projectionAcked !== true;
    if (changed) {
      // This handler owns withMutation through the D1 writes and durable ACK.
      // A successor transfer cannot interleave between the exact owner-removal
      // check and registry projection; a stale ACK returns before either write.
      if (!(await this.projectOwnerAccountDeletedSuspension(Date.now(), true))) {
        return errorResponse('OWNER_AUTHORITY_PROJECTION_UNAVAILABLE', 503);
      }
      removal.projectionAcked = true;
      await this.persist();
    }
    return jsonResponse({
      ok: true,
      roomCode: this.activeRoom.roomCode,
      roomGeneration: this.activeRoom.roomGeneration,
      status: this.activeRoom.status,
      suspensionReason: this.activeRoom.suspensionReason,
      ownerAuthorityRemoved: true,
      removalId: removal.removalId,
      removedOwnerAuthorityEpoch: removal.ownerAuthorityEpoch,
      fencedCoordinatorEpoch: removal.fencedCoordinatorEpoch,
      projectionAcked: true,
      changed,
    });
  }

  async createSessionRecord(
    role: ProRoomRole,
    displayName: string,
    nowMs: number,
    memberId: string | null = null,
    accountMember: (AccountMember & { accountId: string }) | null = null,
    credentialContext: string | null = null,
  ): Promise<{ token: string; tokenHash: string; session: RoomSession } | null> {
    const secret = String(this.env.PRO_ROOM_SESSION_SECRET || '');
    if (secret.length < 32) return null;
    const sessions = Object.entries(this.activeRoom.sessions);
    if (sessions.length >= SESSION_MAX_ITEMS) {
      const presentSessionHashes = new Set(
        Object.values(this.activeRoom.presence.participants).map(
          (participant) => participant.sessionHash,
        ),
      );
      const evictable = sessions
        .filter(([tokenHash]) => !presentSessionHashes.has(tokenHash))
        .sort(
          ([, left], [, right]) =>
            Number(left.role === 'owner') - Number(right.role === 'owner') ||
            // The end follows the last use, so the longest unused goes first.
            left.expiresAtMs - right.expiresAtMs,
        )[0];
      if (!evictable) return null;
      this.removeSessionRecord(evictable[0], accountMember?.memberId);
    }
    // Anonymous non-owner identities are always allocated by the server.
    // Account nicknames and the persisted owner identity remain authoritative
    // for their respective sessions.
    // This is provisional until joinPresence prunes at its fresh admission
    // instant and assigns the actual slot. Other identity mutations reserve
    // every resident slot until cleanup, even if the clock advances mid-call.
    const peerOrdinal =
      role === 'owner' ? null : this.nextLivePhysicalDeviceOrdinal(null, Date.now());
    if (role !== 'owner' && peerOrdinal === null) return null;
    const resolvedDisplayName =
      !accountMember && role !== 'owner' && peerOrdinal !== null
        ? `${DEFAULT_PEER_DISPLAY_NAME} ${peerOrdinal}`
        : displayName;
    const memberDisplayNumber =
      accountMember?.displayNumber ?? (role === 'owner' ? 0 : peerOrdinal);
    if (!isSafeInteger(memberDisplayNumber)) return null;
    const highestAssignedNumber = Math.max(memberDisplayNumber, peerOrdinal || 0);
    if (highestAssignedNumber > 0) {
      this.activeRoom.nextMemberDisplayNumber = Math.min(
        SESSION_MAX_ITEMS + 1,
        Math.max(this.activeRoom.nextMemberDisplayNumber || 1, highestAssignedNumber + 1),
      );
    }
    const token = credentialContext
      ? await createDeterministicOpaqueCredential(secret, credentialContext)
      : await createOpaqueCredential(secret);
    const tokenHash = await sha256Base64Url(token);
    const session: RoomSession = {
      roomGeneration: this.activeRoom.roomGeneration,
      memberId:
        memberId || (role === 'owner' ? `owner_${randomToken(18)}` : `member_${randomToken(18)}`),
      participantId: `participant_${randomToken(18)}`,
      presenceIncarnationId: null,
      signalingTicketSequence: 0,
      displayName: resolvedDisplayName,
      ...(peerOrdinal === null ? {} : { peerOrdinal }),
      memberDisplayNumber,
      ...(accountMember ? { accountId: accountMember.accountId } : {}),
      ...(accountMember
        ? { accountLeaseExpiresAtMs: this.accountIdentityLeaseExpiresAt(nowMs) }
        : {}),
      role,
      authEpoch: this.activeRoom.authEpoch,
      createdAtMs: nowMs,
      expiresAtMs: nowMs + this.sessionTtlSeconds() * 1000,
    };
    this.activeRoom.sessions[tokenHash] = session;
    return { token, tokenHash, session };
  }

  ensureSessionPeerIdentity(session: RoomSession) {
    const participant = this.activeRoom.presence.participants[session.participantId];
    if (!participant) {
      return { ordinal: null, stateChanged: false, publicChanged: false };
    }
    if (session.role === 'owner') {
      return { ordinal: null, stateChanged: false, publicChanged: false };
    }

    const liveUsed = this.livePhysicalDeviceOrdinals(session);
    const preferred = session.peerOrdinal;
    const ordinal =
      isSafeInteger(preferred) &&
      preferred >= 1 &&
      preferred <= PRESENCE_MAX_ITEMS &&
      !liveUsed.has(preferred)
        ? preferred
        : this.nextLivePhysicalDeviceOrdinal(session);
    if (ordinal === null) {
      return { ordinal: null, stateChanged: false, publicChanged: false };
    }

    let stateChanged = session.peerOrdinal !== ordinal;
    session.peerOrdinal = ordinal;
    const sameMember = Object.values(this.activeRoom.presence.participants || {}).find(
      (candidate) =>
        candidate.participantId !== session.participantId &&
        candidate.memberId === session.memberId,
    );
    const groupDisplayNumber =
      sameMember &&
      isSafeInteger(sameMember.memberDisplayNumber) &&
      sameMember.memberDisplayNumber > 0
        ? sameMember.memberDisplayNumber
        : ordinal;
    if (session.memberDisplayNumber !== groupDisplayNumber) stateChanged = true;
    session.memberDisplayNumber = groupDisplayNumber;
    if (session.accountId) {
      const member = this.activeRoom.accountMembers?.[session.accountId];
      if (member && member.memberId === session.memberId) {
        if (member.displayNumber !== groupDisplayNumber) stateChanged = true;
        member.displayNumber = groupDisplayNumber;
      }
    } else {
      const administrator = this.activeRoom.anonymousAdministrators?.[session.memberId];
      if (administrator) {
        if (administrator.displayNumber !== groupDisplayNumber) stateChanged = true;
        administrator.displayNumber = groupDisplayNumber;
      }
    }
    const canonicalDisplayName = `${DEFAULT_PEER_DISPLAY_NAME} ${ordinal}`;
    if (!session.accountId) {
      if (session.displayName !== canonicalDisplayName) stateChanged = true;
      session.displayName = canonicalDisplayName;
      const administrator = this.activeRoom.anonymousAdministrators?.[session.memberId];
      if (administrator && administrator.displayName !== canonicalDisplayName) {
        administrator.displayName = canonicalDisplayName;
        stateChanged = true;
      }
    }

    const publicChanged =
      !!participant &&
      (participant.displayName !== session.displayName ||
        participant.memberDisplayNumber !== groupDisplayNumber);
    if (publicChanged) {
      participant.displayName = session.displayName;
      participant.memberDisplayNumber = groupDisplayNumber;
    }
    return { ordinal, stateChanged, publicChanged };
  }

  async createOwnerCredential() {
    const secret = String(this.env.PRO_ROOM_SESSION_SECRET || '');
    if (secret.length < 32) return null;
    const token = await createOpaqueCredential(secret);
    return { token, hash: await sha256Base64Url(token) };
  }

  async hasOwnerCredential(request: Request) {
    const token = requestOwnerToken(request, this.activeRoom.roomCode);
    const secret = String(this.env.PRO_ROOM_SESSION_SECRET || '');
    if (!(await verifyOpaqueCredential(token, secret))) return false;
    const hash = await sha256Base64Url(token);
    return constantTimeEqual(hash, this.activeRoom.ownerCredentialHash || '');
  }

  /**
   * Verify the room cookie's HMAC before hashing it. A verified credential
   * whose session is gone still yields its hash (with `session: null`) so the
   * SESSION_REQUIRED response can carry that exact cookie's removal notice.
   */
  async authenticateCredential(
    request: Request,
  ): Promise<{ tokenHash: string; session: RoomSession | null } | null> {
    const token = requestSessionToken(request, this.activeRoom.roomCode);
    const secret = String(this.env.PRO_ROOM_SESSION_SECRET || '');
    if (!token || secret.length < 32) return null;
    if (!(await verifyOpaqueCredential(token, secret))) return null;
    const tokenHash = await sha256Base64Url(token);
    const session = this.activeRoom.sessions[tokenHash];
    if (
      !session ||
      session.expiresAtMs <= Date.now() ||
      session.authEpoch !== this.activeRoom.authEpoch ||
      session.roomGeneration !== this.activeRoom.roomGeneration
    ) {
      if (session) this.removeSessionRecord(tokenHash);
      return { tokenHash, session: null };
    }
    return { tokenHash, session };
  }

  async authenticate(request: Request): Promise<AuthenticatedSession | null> {
    const credential = await this.authenticateCredential(request);
    if (!credential?.session) return null;
    return { tokenHash: credential.tokenHash, session: credential.session };
  }

  sessionRevocationNoticeIsCurrent(tokenHash: string, notice: unknown, nowMs: number) {
    return (
      SHA256_RE.test(tokenHash) &&
      isRecord(notice) &&
      typeof notice.reason === 'string' &&
      SESSION_REVOCATION_REASONS.has(notice.reason) &&
      notice.authEpoch === this.activeRoom.authEpoch &&
      notice.roomGeneration === this.activeRoom.roomGeneration &&
      isSafeInteger(notice.expiresAtMs) &&
      notice.expiresAtMs > nowMs &&
      this.activeRoom.status === 'active' &&
      // A live session always wins over an older notice for the same hash.
      this.activeRoom.sessions[tokenHash] === undefined
    );
  }

  /**
   * Keep the exact code every App release treats as terminal and add the
   * removal reason only for a current notice of this verified cookie. A
   * suspended room says so, which every App release treats as terminal too.
   */
  sessionRequiredResponse(tokenHash: string | null) {
    // Suspension ended every session of the room. A transfer suspends it only
    // for the moment until the new owner has it, and gives no reason.
    if (
      tokenHash !== null &&
      this.activeRoom.status === 'suspended' &&
      this.activeRoom.suspensionReason !== 'ownership_transfer_pending'
    ) {
      return errorResponse('ROOM_SUSPENDED', 423);
    }
    const notice =
      tokenHash === null ? undefined : this.activeRoom.sessionRevocationNotices?.[tokenHash];
    if (
      tokenHash !== null &&
      notice &&
      this.sessionRevocationNoticeIsCurrent(tokenHash, notice, Date.now())
    ) {
      return jsonResponse({ error: 'SESSION_REQUIRED', reason: notice.reason }, 401);
    }
    return errorResponse('SESSION_REQUIRED', 401);
  }

  /**
   * Record why the owner or an administrator removed this session. Call it
   * before removing the session record, at the authentication epoch the
   * removal leaves in force. It never throws and never refuses the removal:
   * a full ledger evicts stale notices, then the one that expires first.
   */
  noteSessionRevocation(
    tokenHash: string,
    session: Pick<RoomSession, 'expiresAtMs'>,
    reason: SessionRevocationReason,
    nowMs: number,
  ) {
    try {
      const expiresAtMs = Math.min(session.expiresAtMs, nowMs + SESSION_REVOCATION_NOTICE_TTL_MS);
      if (!isSafeInteger(expiresAtMs) || expiresAtMs <= nowMs) return;
      const notices = this.activeRoom.sessionRevocationNotices;
      delete notices[tokenHash];
      if (Object.keys(notices).length >= SESSION_REVOCATION_NOTICE_MAX_ITEMS) {
        // Callers note and remove one session at a time, so no other notice
        // names a session that this same removal is about to delete.
        for (const [candidateHash, candidate] of Object.entries(notices)) {
          if (!this.sessionRevocationNoticeIsCurrent(candidateHash, candidate, nowMs)) {
            delete notices[candidateHash];
          }
        }
      }
      while (Object.keys(notices).length >= SESSION_REVOCATION_NOTICE_MAX_ITEMS) {
        let earliestHash: string | null = null;
        let earliestExpiresAtMs = Number.POSITIVE_INFINITY;
        for (const [candidateHash, candidate] of Object.entries(notices)) {
          if (candidate.expiresAtMs >= earliestExpiresAtMs) continue;
          earliestHash = candidateHash;
          earliestExpiresAtMs = candidate.expiresAtMs;
        }
        if (earliestHash === null) break;
        delete notices[earliestHash];
      }
      notices[tokenHash] = {
        reason,
        authEpoch: this.activeRoom.authEpoch,
        roomGeneration: this.activeRoom.roomGeneration,
        expiresAtMs,
      };
    } catch {
      // A missing explanation is acceptable; a failed removal is not.
    }
  }

  async requireSession(
    request: Request,
    options: RequireSessionOptions & { activePresence: true },
  ): Promise<ActivePresenceRequirementResult>;
  async requireSession(
    request: Request,
    options?: RequireSessionOptions,
  ): Promise<SessionRequirementResult>;
  async requireSession(
    request: Request,
    options: RequireSessionOptions = {},
  ): Promise<SessionRequirementResult> {
    const credential = await this.authenticateCredential(request);
    if (!credential?.session) {
      // The only SESSION_REQUIRED that may explain itself: this verified
      // cookie's session is gone. The alive-session/no-presence branch below
      // never carries a reason.
      return { response: this.sessionRequiredResponse(credential?.tokenHash ?? null) };
    }
    const auth: AuthenticatedSession = {
      tokenHash: credential.tokenHash,
      session: credential.session,
    };
    if (this.activeRoom.status === 'suspended')
      return { response: errorResponse('ROOM_SUSPENDED', 423) };
    if (options.owner && auth.session.role !== 'owner')
      return { response: errorResponse('OWNER_REQUIRED', 403) };
    const requiredCapabilities = Array.isArray(options.capabilities)
      ? options.capabilities
      : options.capability
        ? [options.capability]
        : [];
    if (
      requiredCapabilities.some(
        (capability) => !sessionCapabilities(this.activeRoom, auth.session).includes(capability),
      )
    ) {
      return { response: errorResponse('CAPABILITY_REQUIRED', 403) };
    }
    if (options.permission && !this.sessionHasPermission(auth.session, options.permission)) {
      return { response: errorResponse('PERMISSION_REQUIRED', 403) };
    }
    if (options.activePresence) {
      const expectedParticipantId = request.headers.get('x-mxqr-pro-participant-id') || '';
      const expectedPresenceIncarnationId =
        request.headers.get('x-mxqr-pro-presence-incarnation') || '';
      const participant = this.activeRoom.presence.participants[auth.session.participantId];
      if (
        !OPAQUE_ID_RE.test(expectedParticipantId) ||
        !OPAQUE_ID_RE.test(expectedPresenceIncarnationId) ||
        auth.session.participantId !== expectedParticipantId ||
        auth.session.presenceIncarnationId !== expectedPresenceIncarnationId ||
        (participant &&
          (participant.sessionHash !== auth.tokenHash ||
            participant.participantId !== expectedParticipantId ||
            participant.presenceIncarnationId !== expectedPresenceIncarnationId))
      ) {
        return { response: errorResponse('PRESENCE_SUPERSEDED', 409) };
      }
      if (!participant) {
        // The exact tab lease still matches: absence is not proof of takeover.
        // Older clients already recover SESSION_REQUIRED through a safe reload.
        return {
          response:
            request.headers.get('x-mxqr-pro-presence-recovery') === '1'
              ? errorResponse('PRESENCE_EXPIRED', 409)
              : errorResponse('SESSION_REQUIRED', 401),
        };
      }
      auth.participant = participant;
    }
    return auth;
  }

  sessionHasPermission(session: RoomSession, permission: ProRoomPermission) {
    if (session.role === 'owner') return true;
    return sessionPermissionSet(this.activeRoom, session)[permission] === true;
  }

  async handleGetSettingsSync(request: Request) {
    const auth = await this.requireSession(request, { activePresence: true });
    if (auth.response) return auth.response;
    if (request.body && (request.headers.get('content-length') || '') !== '0') {
      return errorResponse('INVALID_REQUEST', 400);
    }
    return jsonResponse(publicSettingsSync(this.activeRoom));
  }

  async handleUpdateSettingsSync(request: Request) {
    const auth = await this.requireSession(request, {
      activePresence: true,
      capability: 'effects.control',
    });
    if (auth.response) return auth.response;
    const parsed = await this.parseBody(request);
    if (
      parsed.response ||
      !hasExactKeys(parsed.value, ['coordinatorEpoch', 'baseRevision', 'masterVolume', 'effects'])
    ) {
      return parsed.response || errorResponse('INVALID_REQUEST', 400);
    }
    const effects = parseRoomEffects(parsed.value.effects);
    if (
      !isSafeNonNegativeInteger(parsed.value.coordinatorEpoch) ||
      !isSafeNonNegativeInteger(parsed.value.baseRevision) ||
      typeof parsed.value.masterVolume !== 'number' ||
      !Number.isFinite(parsed.value.masterVolume) ||
      parsed.value.masterVolume < 0 ||
      parsed.value.masterVolume > 1 ||
      !effects
    ) {
      return errorResponse('INVALID_REQUEST', 400);
    }
    if (this.activeRoom.presence.coordinatorEpoch !== parsed.value.coordinatorEpoch) {
      return errorResponse('ROOM_EPOCH_MISMATCH', 409);
    }
    if (parsed.value.baseRevision !== this.activeRoom.effects.revision) {
      return jsonResponse(
        {
          error: 'SETTINGS_SYNC_REVISION_CONFLICT',
          settings: publicSettingsSync(this.activeRoom),
        },
        409,
      );
    }
    if (
      parsed.value.masterVolume === (this.activeRoom.effects.masterVolume ?? 1) &&
      JSON.stringify(effects) === JSON.stringify(this.activeRoom.effects.effects)
    ) {
      return jsonResponse(publicSettingsSync(this.activeRoom));
    }
    if (
      this.activeRoom.effects.revision >= Number.MAX_SAFE_INTEGER ||
      this.activeRoom.revision >= Number.MAX_SAFE_INTEGER
    ) {
      return errorResponse('REVISION_EXHAUSTED', 409);
    }
    this.activeRoom.effects = {
      revision: this.activeRoom.effects.revision + 1,
      updatedAtMs: Date.now(),
      masterVolume: parsed.value.masterVolume,
      effects,
    };
    // room.revision is the heartbeat's aggregate change detector. Keep it in
    // the same persisted mutation as the dedicated effects revision so a peer
    // that misses the invalidation event cannot receive a false notModified.
    this.activeRoom.revision += 1;
    await this.persist();
    await this.broadcastServerEvent(
      this.invalidationEvent({ effectsRevision: this.activeRoom.effects.revision }),
    );
    return jsonResponse(publicSettingsSync(this.activeRoom));
  }

  async handleGetQueueMode(request: Request) {
    const auth = await this.requireSession(request, { activePresence: true });
    if (auth.response) return auth.response;
    if (request.body && (request.headers.get('content-length') || '') !== '0') {
      return errorResponse('INVALID_REQUEST', 400);
    }
    return jsonResponse(publicQueueMode(this.activeRoom));
  }

  async handleUpdateQueueMode(request: Request) {
    const auth = await this.requireSession(request, {
      activePresence: true,
      capability: 'queue.mutate',
    });
    if (auth.response) return auth.response;
    // Repeat and shuffle are queue policy, so they follow media management
    // rather than playback control. queue.mutate is server-projected only for
    // the owner or a controller with the stable `media.add` permission.
    const parsed = await this.parseBody(request, 128 * 1024);
    if (parsed.response) return parsed.response;
    if (
      !hasExactKeys(parsed.value, [
        'coordinatorEpoch',
        'baseRevision',
        'playlistRevision',
        'repeatMode',
        'shuffleEnabled',
        'shuffleOrder',
      ]) ||
      !isSafeNonNegativeInteger(parsed.value.coordinatorEpoch) ||
      !isSafeNonNegativeInteger(parsed.value.baseRevision) ||
      !isSafeNonNegativeInteger(parsed.value.playlistRevision)
    ) {
      return errorResponse('INVALID_REQUEST', 400);
    }
    if (this.activeRoom.presence.coordinatorEpoch !== parsed.value.coordinatorEpoch) {
      return errorResponse('ROOM_EPOCH_MISMATCH', 409);
    }
    if (parsed.value.playlistRevision !== this.activeRoom.playlistRevision) {
      return jsonResponse(
        { error: 'PLAYLIST_REVISION_CONFLICT', queueMode: publicQueueMode(this.activeRoom) },
        409,
      );
    }
    if (parsed.value.baseRevision !== this.activeRoom.queueMode.revision) {
      return jsonResponse(
        { error: 'QUEUE_MODE_REVISION_CONFLICT', queueMode: publicQueueMode(this.activeRoom) },
        409,
      );
    }
    const queueMode = parseQueueModeValues(
      {
        repeatMode: parsed.value.repeatMode,
        shuffleEnabled: parsed.value.shuffleEnabled,
        shuffleOrder: parsed.value.shuffleOrder,
      },
      this.activeRoom.playlist,
    );
    if (!queueMode) return errorResponse('INVALID_QUEUE_MODE', 400);
    if (!this.activeRoom.queueMode.shuffleEnabled) {
      // Playback can move on between the tap and this request.
      queueMode.shuffleOrder = shuffleOrderStartingAt(
        queueMode.shuffleOrder,
        selectedQueueItemIds(this.activeRoom),
      );
    }
    if (
      queueMode.repeatMode === this.activeRoom.queueMode.repeatMode &&
      queueMode.shuffleEnabled === this.activeRoom.queueMode.shuffleEnabled &&
      queueMode.shuffleOrder.length === this.activeRoom.queueMode.shuffleOrder.length &&
      queueMode.shuffleOrder.every(
        (queueItemId, index) => queueItemId === this.activeRoom.queueMode.shuffleOrder[index],
      )
    ) {
      return jsonResponse(publicQueueMode(this.activeRoom));
    }
    if (
      this.activeRoom.queueMode.revision >= Number.MAX_SAFE_INTEGER ||
      this.activeRoom.revision >= Number.MAX_SAFE_INTEGER
    ) {
      return errorResponse('REVISION_EXHAUSTED', 409);
    }
    const shuffleSwitched = queueMode.shuffleEnabled !== this.activeRoom.queueMode.shuffleEnabled;
    this.activeRoom.queueMode = {
      revision: this.activeRoom.queueMode.revision + 1,
      updatedAtMs: Date.now(),
      ...queueMode,
    };
    if (shuffleSwitched) restartPlaylistVideoShuffle(this.activeRoom);
    // See handleUpdateSettingsSync(): queue-mode invalidation is best-effort, while
    // the aggregate room revision is the durable heartbeat recovery fence.
    this.activeRoom.revision += 1;
    await this.persist();
    await this.broadcastServerEvent(
      this.invalidationEvent({ queueModeRevision: this.activeRoom.queueMode.revision }),
    );
    return jsonResponse(publicQueueMode(this.activeRoom));
  }

  systemAudioResponse(extra = {}) {
    const state = this.activeRoom.systemAudio;
    const end = this.systemAudioEnd;
    return jsonResponse(
      { systemAudio: publicSystemAudio(state), ...extra },
      200,
      state.status === 'idle' && end?.generation === state.generation
        ? { [SYSTEM_AUDIO_END_REASON_HEADER]: end.reason }
        : {},
    );
  }

  isSystemAudioOwner(auth: AuthenticatedSession) {
    const state = this.activeRoom.systemAudio;
    return (
      state.status !== 'idle' &&
      state.ownerParticipantId === auth.session.participantId &&
      state.ownerPresenceIncarnationId === auth.participant?.presenceIncarnationId
    );
  }

  /**
   * A share that goes live stops every device's media, and a file stays
   * stopped after it, so the room holds the file where the share replaced it:
   * the next Play prepares every device from there, and its natural end waits.
   * The playback revision stays, because no device has anything to apply and a
   * newer one would end the share on the publisher; the room revision carries
   * the change with the next heartbeat. A video keeps its running timeline,
   * which every device rejoins after the share, and a selection still
   * preparing replaces this checkpoint itself.
   */
  pauseFileReplacedBySystemAudio(nowMs: number) {
    const playback = this.activeRoom.playback;
    if (playback.state !== 'playing' || this.activeRoom.pendingPlaybackTransition) return;
    const item = this.activeRoom.playlist.find(
      (candidate) => candidate.queueItemId === playback.queueItemId,
    );
    if (item?.source.kind !== 'pro-r2') return;
    this.activeRoom.playback = {
      ...playback,
      state: 'paused',
      positionSeconds: playbackPositionAt(playback, nowMs),
      updatedAtMs: nowMs,
    };
    this.activeRoom.revision += 1;
  }

  clearSystemAudioLease() {
    const currentGeneration = isSafeNonNegativeInteger(this.activeRoom.systemAudio?.generation)
      ? this.activeRoom.systemAudio.generation
      : 0;
    const nextGeneration =
      currentGeneration < Number.MAX_SAFE_INTEGER ? currentGeneration + 1 : currentGeneration;
    this.activeRoom.systemAudio = initialSystemAudioState(nextGeneration);
    this.systemAudioEnd = null;
    return true;
  }

  reconcileSystemAudio(nowMs: number) {
    const state = this.activeRoom.systemAudio;
    if (!state || state.status === 'idle') return false;
    const owner = state.ownerParticipantId
      ? this.activeRoom.presence.participants[state.ownerParticipantId]
      : undefined;
    const ownerMissingOrSuperseded =
      !owner || owner.presenceIncarnationId !== state.ownerPresenceIncarnationId;
    const overDeviceLimit =
      Object.keys(this.activeRoom.presence.participants).length > SYSTEM_AUDIO_MAX_PRESENCE_ITEMS;
    const expired =
      (state.status === 'preparing' &&
        (!isSafeInteger(state.claimExpiresAt) || state.claimExpiresAt <= nowMs)) ||
      (state.status === 'live' &&
        // LAN-direct has no Cloudflare media allocation to meter and so no
        // deadline (liveExpiresAt null). Its authority is instead bounded by
        // the exact owner presence and the four-device fence above. The first
        // one-way SFU promotion installs a fresh, authoritative deadline.
        !(
          state.publication &&
          'transport' in state.publication &&
          state.publication.transport === 'lan-direct'
        ) &&
        (!isSafeInteger(state.liveExpiresAt) || state.liveExpiresAt <= nowMs));
    if (!ownerMissingOrSuperseded && !overDeviceLimit && !expired) return false;
    const reason: SystemAudioEndReason | null = ownerMissingOrSuperseded
      ? null
      : overDeviceLimit
        ? 'device-limit'
        : state.status === 'live'
          ? 'duration-limit'
          : null;
    this.clearSystemAudioLease();
    if (reason) {
      this.systemAudioEnd = { generation: this.activeRoom.systemAudio.generation, reason };
    }
    this.scheduleServerEvent(this.systemAudioInvalidationEvent());
    return true;
  }

  validateSystemAudioLease(auth: AuthenticatedSession, generation: number, leaseId: string) {
    if (!isSafeNonNegativeInteger(generation) || !SYSTEM_AUDIO_LEASE_ID_RE.test(leaseId || '')) {
      return errorResponse('INVALID_REQUEST', 400);
    }
    if (generation !== this.activeRoom.systemAudio.generation) {
      return errorResponse('SYSTEM_AUDIO_GENERATION_MISMATCH', 409);
    }
    if (!this.isSystemAudioOwner(auth)) {
      return errorResponse('SYSTEM_AUDIO_NOT_OWNER', 409);
    }
    if (!constantTimeEqual(leaseId, this.activeRoom.systemAudio.leaseId || '')) {
      return errorResponse('SYSTEM_AUDIO_LEASE_INVALID', 409);
    }
    return null;
  }

  async handleGetSystemAudio(request: Request) {
    const auth = await this.requireSession(request, { activePresence: true });
    if (auth.response) return auth.response;
    if (request.body && (request.headers.get('content-length') || '') !== '0') {
      return errorResponse('INVALID_REQUEST', 400);
    }
    return this.systemAudioResponse();
  }

  async handleAcquireSystemAudio(request: Request) {
    const auth = await this.requireSession(request, { activePresence: true });
    if (auth.response) return auth.response;
    // Live capture is deliberately outside the four delegated administrator
    // toggles, so the cost-bearing publisher lease stays with the room owner.
    if (auth.session.role !== 'owner') {
      return errorResponse('OWNER_REQUIRED', 403);
    }
    const parsed = await this.parseBody(request);
    if (parsed.response) return parsed.response;
    if (!hasExactKeys(parsed.value, [])) return errorResponse('INVALID_REQUEST', 400);
    if (
      Object.keys(this.activeRoom.presence.participants).length > SYSTEM_AUDIO_MAX_PRESENCE_ITEMS
    ) {
      return errorResponse('SYSTEM_AUDIO_DEVICE_LIMIT', 409);
    }

    if (this.activeRoom.systemAudio.status !== 'idle') {
      if (!this.isSystemAudioOwner(auth)) {
        return errorResponse('SYSTEM_AUDIO_OWNER_ACTIVE', 409);
      }
      auth.participant.lastSeenAtMs = Date.now();
      await this.persist();
      return this.systemAudioResponse({ leaseId: this.activeRoom.systemAudio.leaseId });
    }
    if (this.activeRoom.systemAudio.generation >= Number.MAX_SAFE_INTEGER) {
      return errorResponse('SYSTEM_AUDIO_GENERATION_EXHAUSTED', 409);
    }

    const nowMs = Date.now();
    this.activeRoom.systemAudio = {
      generation: this.activeRoom.systemAudio.generation + 1,
      status: 'preparing',
      ownerParticipantId: auth.session.participantId,
      ownerPresenceIncarnationId: auth.participant.presenceIncarnationId,
      leaseId: randomToken(32),
      claimExpiresAt: nowMs + SYSTEM_AUDIO_CLAIM_TTL_MS,
      liveExpiresAt: null,
      publication: null,
    };
    auth.participant.lastSeenAtMs = nowMs;
    await this.persist();
    await this.broadcastServerEvent(this.systemAudioInvalidationEvent());
    return this.systemAudioResponse({ leaseId: this.activeRoom.systemAudio.leaseId });
  }

  async handleCommitSystemAudio(request: Request) {
    const auth = await this.requireSession(request, {
      activePresence: true,
      capability: 'playback.control',
    });
    if (auth.response) return auth.response;
    const parsed = await this.parseBody(request);
    if (parsed.response) return parsed.response;
    if (
      !hasExactKeys(parsed.value, ['generation', 'leaseId', 'publication']) ||
      !isSafeNonNegativeInteger(parsed.value.generation) ||
      !matchesPattern(parsed.value.leaseId, SYSTEM_AUDIO_LEASE_ID_RE)
    ) {
      return errorResponse('INVALID_REQUEST', 400);
    }
    const publication = parseSystemAudioPublication(parsed.value.publication);
    if (!publication) return errorResponse('INVALID_REQUEST', 400);
    const leaseError = this.validateSystemAudioLease(
      auth,
      parsed.value.generation,
      parsed.value.leaseId,
    );
    if (leaseError) return leaseError;

    if (this.activeRoom.systemAudio.status === 'live') {
      const currentPublication = this.activeRoom.systemAudio.publication;
      const isDirectToSfuPromotion = Boolean(
        currentPublication &&
        'transport' in currentPublication &&
        !('transport' in publication) &&
        currentPublication.publicationId === publication.publicationId,
      );
      if (
        !isDirectToSfuPromotion &&
        JSON.stringify(currentPublication) !== JSON.stringify(publication)
      ) {
        return errorResponse('SYSTEM_AUDIO_ALREADY_COMMITTED', 409);
      }
      if (isDirectToSfuPromotion) {
        const nowMs = Date.now();
        this.activeRoom.systemAudio.publication = publication;
        // Promotion is the first point at which this publication allocates
        // Cloudflare media. Install its fixed server-owned budget atomically
        // with the canonical route change. Idempotent commit retries take the
        // already-SFU branch above and heartbeat never slides this deadline.
        this.activeRoom.systemAudio.liveExpiresAt = nowMs + SYSTEM_AUDIO_LIVE_TTL_MS;
        auth.participant.lastSeenAtMs = nowMs;
        await this.persist();
        await this.broadcastServerEvent(this.systemAudioInvalidationEvent());
      }
      return this.systemAudioResponse();
    }
    if (this.activeRoom.systemAudio.status !== 'preparing') {
      return errorResponse('SYSTEM_AUDIO_INVALID_TRANSITION', 409);
    }

    const nowMs = Date.now();
    this.activeRoom.systemAudio.status = 'live';
    this.activeRoom.systemAudio.claimExpiresAt = null;
    // An SFU publication gets its fixed media budget. A LAN-direct one meters
    // no Cloudflare media and has no deadline until an SFU promotion.
    this.activeRoom.systemAudio.liveExpiresAt =
      'transport' in publication ? null : nowMs + SYSTEM_AUDIO_LIVE_TTL_MS;
    this.activeRoom.systemAudio.publication = publication;
    this.pauseFileReplacedBySystemAudio(nowMs);
    auth.participant.lastSeenAtMs = nowMs;
    await this.persist();
    await this.broadcastServerEvent(this.systemAudioInvalidationEvent());
    return this.systemAudioResponse();
  }

  async handleHeartbeatSystemAudio(request: Request) {
    const auth = await this.requireSession(request, {
      activePresence: true,
      capability: 'playback.control',
    });
    if (auth.response) return auth.response;
    const parsed = await this.parseBody(request);
    if (parsed.response) return parsed.response;
    if (
      !hasExactKeys(parsed.value, ['generation', 'leaseId']) ||
      !isSafeNonNegativeInteger(parsed.value.generation) ||
      !matchesPattern(parsed.value.leaseId, SYSTEM_AUDIO_LEASE_ID_RE)
    ) {
      return errorResponse('INVALID_REQUEST', 400);
    }
    const leaseError = this.validateSystemAudioLease(
      auth,
      parsed.value.generation,
      parsed.value.leaseId,
    );
    if (leaseError) return leaseError;
    auth.participant.lastSeenAtMs = Date.now();
    await this.persist();
    return this.systemAudioResponse();
  }

  async handleReleaseSystemAudio(request: Request) {
    const auth = await this.requireSession(request, { activePresence: true });
    if (auth.response) return auth.response;
    const parsed = await this.parseBody(request);
    if (parsed.response) return parsed.response;
    if (
      !hasExactKeys(parsed.value, ['generation', 'leaseId']) ||
      !isSafeNonNegativeInteger(parsed.value.generation) ||
      !matchesPattern(parsed.value.leaseId, SYSTEM_AUDIO_LEASE_ID_RE)
    ) {
      return errorResponse('INVALID_REQUEST', 400);
    }
    const leaseError = this.validateSystemAudioLease(
      auth,
      parsed.value.generation,
      parsed.value.leaseId,
    );
    if (leaseError) return leaseError;
    this.clearSystemAudioLease();
    await this.persist();
    await this.broadcastServerEvent(this.systemAudioInvalidationEvent());
    return this.systemAudioResponse();
  }

  /**
   * Whether one more participant with this session role may enter presence.
   * The room keeps its host-inclusive 100-device ceiling, but at most 99 of
   * those places can hold non-owner sessions. Every route into presence
   * (create, resume, replay, recovery, transfer) passes through joinPresence,
   * so the owner can re-enter a room that strangers have filled. The check
   * runs only on entry: an owner session demoted in place while present (for
   * example by an account detach) leaves up to 100 non-owner presences, and
   * the owner can then meet ROOM_FULL until somebody leaves.
   */
  isPresenceCurrent(participant: PresenceParticipant, nowMs: number) {
    const session = this.activeRoom.sessions[participant.sessionHash];
    return Boolean(
      session &&
      session.expiresAtMs > nowMs &&
      session.authEpoch === this.activeRoom.authEpoch &&
      session.roomGeneration === this.activeRoom.roomGeneration &&
      this.presenceLapsesAtMs(participant) > nowMs,
    );
  }

  pruneExpiredPresence(nowMs: number) {
    let changed = false;
    for (const participant of Object.values(this.activeRoom.presence.participants)) {
      if (!this.isPresenceCurrent(participant, nowMs)) {
        changed = this.removePresence(participant.participantId, nowMs) || changed;
      }
    }
    return changed;
  }

  presenceAdmissionAvailable(role: ProRoomRole, nowMs = Date.now()) {
    // Body parsing, account verification and PIN hashing can cross a lease
    // boundary after fetch's initial prune. Refusal must remain mutation-free.
    const participants = Object.values(this.activeRoom.presence.participants).filter(
      (participant) => this.isPresenceCurrent(participant, nowMs),
    );
    if (participants.length >= PRESENCE_MAX_ITEMS) return false;
    if (role === 'owner') return true;
    const nonOwnerPresences = participants.filter(
      (participant) => this.activeRoom.sessions[participant.sessionHash]?.role !== 'owner',
    ).length;
    return nonOwnerPresences < PRESENCE_MAX_ITEMS - OWNER_RESERVED_PRESENCE_SLOTS;
  }

  joinPresence(
    session: RoomSession,
    tokenHash: string,
    nowMs: number,
    devicePlatform = 'other',
    presenceIncarnationId = `presence_${randomToken(18)}`,
    playing: ProRoomPlayingCheckpoint | null = null,
  ) {
    nowMs = Math.max(nowMs, Date.now());
    const existing = this.activeRoom.presence.participants[session.participantId];
    if (existing && this.isPresenceCurrent(existing, nowMs)) {
      existing.lastSeenAtMs = nowMs;
      existing.devicePlatform = devicePlatform;
      session.presenceIncarnationId = existing.presenceIncarnationId;
      return false;
    }
    if (!this.presenceAdmissionAvailable(session.role, nowMs)) return null;
    // All successful callers commit this cleanup with the new presence under
    // their existing mutation/storage rollback boundary.
    this.pruneExpiredPresence(nowMs);
    if (!this.assignSessionPresenceIdentity(session)) return null;
    const wasSleeping = this.activeRoom.runtime === 'sleeping';
    session.presenceIncarnationId = presenceIncarnationId;
    this.activeRoom.presence.participants[session.participantId] = {
      participantId: session.participantId,
      presenceIncarnationId,
      memberId: session.memberId,
      ...(session.accountId ? { accountId: session.accountId } : {}),
      ...(Number.isSafeInteger(session.memberDisplayNumber)
        ? { memberDisplayNumber: session.memberDisplayNumber }
        : {}),
      sessionHash: tokenHash,
      displayName: session.displayName,
      devicePlatform,
      role: session.role,
      joinedAtMs: nowMs,
      lastSeenAtMs: nowMs,
    };
    this.activeRoom.runtime = 'awake';
    this.activeRoom.presence.revision += 1;
    if (wasSleeping) {
      const continuedAt = this.continuedPositionSeconds(session, playing, nowMs);
      this.bumpRoomEpoch(nowMs);
      if (continuedAt !== null) {
        // Nobody has to get ready: the only device here already plays.
        this.activeRoom.playback.positionSeconds = continuedAt;
        this.activeRoom.playback.updatedAtMs = nowMs;
      } else if (
        this.activeRoom.playback.state === 'playing' &&
        this.activeRoom.playback.queueItemId
      ) {
        // Sleeping rooms retain the intent to resume but their timeline is
        // frozen. Anchor the old checkpoint at wake and rendezvous the first
        // participant from that exact position; never charge the time spent
        // asleep (or preparing) as audible playback.
        this.activeRoom.playback.updatedAtMs = nowMs;
        const mediaIdentity: PlaybackMediaIdentity | null =
          this.activeRoom.playback.youtubeVideoId === null ||
          this.activeRoom.playback.youtubeSubIndex === null
            ? null
            : {
                youtubeVideoId: this.activeRoom.playback.youtubeVideoId,
                youtubeSubIndex: this.activeRoom.playback.youtubeSubIndex,
              };
        const target = this.targetPlayback(
          this.activeRoom.playback.queueItemId,
          'playing',
          this.activeRoom.playback.positionSeconds,
          nowMs,
          mediaIdentity,
        );
        if (target) {
          const wakeTransition = this.preparePlaybackTransition(target, nowMs, null, {
            resumeFromSleep: true,
            timingMode: 'scheduled-control',
          });
          if (wakeTransition.cancelEvent) this.scheduleServerEvent(wakeTransition.cancelEvent);
          if (wakeTransition.event) {
            this.scheduleServerEvent(wakeTransition.event, wakeTransition.targets);
          }
        }
      }
    }
    // A member arriving during an existing PREPARE receives it in the
    // signaling ticket and can arm locally, but the gate's cohort is immutable.
    // Only takeover rotates an existing cohort identity; leave can shrink it.
    this.reconcileSystemAudio(nowMs);
    this.activeRoom.revision += 1;
    this.scheduleServerEvent(this.presenceEvent());
    return true;
  }

  /**
   * Where a sleeping room goes on for a device that never stopped playing it:
   * its presence lapsed with the network, so the room fell asleep under a
   * listener. Null leaves the room at its frozen position, as for any device
   * that comes to an empty room. The room must be exactly as that sleep left
   * it, and the position lies between the frozen one and that of a room that
   * had stayed awake.
   */
  continuedPositionSeconds(
    session: RoomSession,
    playing: ProRoomPlayingCheckpoint | null,
    nowMs: number,
  ): number | null {
    const playback = this.activeRoom.playback;
    if (
      !playing ||
      playback.state !== 'playing' ||
      playback.queueItemId !== playing.queueItemId ||
      // The last device's departure is the freeze and one epoch.
      playback.revision !== playing.playbackRevision + 2 ||
      this.activeRoom.presence.coordinatorEpoch !== playing.roomEpoch + 1 ||
      !this.sessionHasPermission(session, 'playback.control')
    )
      return null;
    const awakePosition = Math.min(
      PLAYBACK_MAX_POSITION_SECONDS,
      playback.positionSeconds + Math.max(0, nowMs - playback.updatedAtMs) / 1_000,
    );
    // The position is as old as the request took to arrive.
    if (playing.positionSeconds >= awakePosition - PLAYING_CHECKPOINT_TRAVEL_SECONDS)
      return awakePosition;
    return playing.positionSeconds > playback.positionSeconds ? playing.positionSeconds : null;
  }

  enterPresence(
    session: RoomSession,
    tokenHash: string,
    nowMs: number,
    takeover = false,
    devicePlatform = 'other',
    entryIncarnationId?: string,
    playing: ProRoomPlayingCheckpoint | null = null,
  ) {
    nowMs = Math.max(nowMs, Date.now());
    const existing = this.activeRoom.presence.participants[session.participantId];
    if (!existing || !this.isPresenceCurrent(existing, nowMs)) {
      return this.joinPresence(
        session,
        tokenHash,
        nowMs,
        devicePlatform,
        entryIncarnationId,
        playing,
      ) === null
        ? 'room-full'
        : 'entered';
    }
    if (existing.sessionHash !== tokenHash) return 'identity-mismatch';
    if (
      !takeover &&
      entryIncarnationId !== undefined &&
      existing.presenceIncarnationId === entryIncarnationId
    ) {
      // The same entry again: its first answer was lost on the way back.
      existing.lastSeenAtMs = nowMs;
      existing.devicePlatform = devicePlatform;
      session.presenceIncarnationId = entryIncarnationId;
      return 'entered';
    }

    // A room cookie is shared by every tab in the same browser profile. Do
    // not let an ordinary resume silently rotate the live tab's incarnation:
    // doing so repeatedly replaces the authenticated signaling socket and can
    // make control-channel recovery unstable. A takeover is therefore an
    // explicit, user-confirmed operation.
    if (!takeover) return 'active-elsewhere';

    // A resumed tab is a new presence incarnation even though its long-lived
    // HttpOnly session and participant identity are intentionally reused.
    // Rotating this nonce fences every request and WebSocket captured by the
    // prior tab without changing room-wide authority for every other peer.
    const previousPresenceIncarnationId = existing.presenceIncarnationId;
    const presenceIncarnationId = `presence_${randomToken(18)}`;
    session.presenceIncarnationId = presenceIncarnationId;
    existing.presenceIncarnationId = presenceIncarnationId;
    // joinedAtMs is also the public incarnation surrogate used by direct
    // system-audio routes. A takeover inside the same clock millisecond must
    // still advance it so the publisher cannot retain the superseded tab's PC.
    existing.joinedAtMs = Math.max(nowMs, existing.joinedAtMs + 1);
    existing.lastSeenAtMs = existing.joinedAtMs;
    existing.devicePlatform = devicePlatform;
    const pending = this.activeRoom.pendingPlaybackTransition;
    if (pending?.cohort.includes(previousPresenceIncarnationId)) {
      pending.cohort = pending.cohort.map((candidate) =>
        candidate === previousPresenceIncarnationId ? presenceIncarnationId : candidate,
      );
      pending.cohort.sort();
      delete pending.ready[previousPresenceIncarnationId];
    }
    this.reconcileSystemAudio(nowMs);
    this.activeRoom.presence.revision += 1;
    this.activeRoom.revision += 1;
    this.scheduleServerEvent(this.presenceEvent());
    return 'entered';
  }

  bumpRoomEpoch(nowMs: number) {
    this.cancelPendingPlayback('room-epoch-changed', nowMs);
    this.onCoordinatorEpochAdvanced();
    this.activeRoom.presence.coordinatorEpoch += 1;
    this.activeRoom.playback.coordinatorEpoch = this.activeRoom.presence.coordinatorEpoch;
    this.activeRoom.playback.revision += 1;
  }

  freezePlayback(nowMs: number) {
    // The last departure froze a sleeping room: nothing has played since then.
    if (this.activeRoom.runtime === 'sleeping') return;
    if (this.activeRoom.playback.state === 'playing' && this.activeRoom.playback.updatedAtMs > 0) {
      this.activeRoom.playback.positionSeconds = Math.min(
        PLAYBACK_MAX_POSITION_SECONDS,
        this.activeRoom.playback.positionSeconds +
          Math.max(0, (nowMs - this.activeRoom.playback.updatedAtMs) / 1000),
      );
      this.activeRoom.playback.updatedAtMs = nowMs;
      this.activeRoom.playback.revision += 1;
    }
  }

  realtimePresenceTargets() {
    return Object.values(this.activeRoom.presence.participants)
      .map((participant) => participant.presenceIncarnationId)
      .filter((incarnationId) => OPAQUE_ID_RE.test(incarnationId || ''))
      .sort();
  }

  // Signaling outbox (registry RO-07): one request builder, due time, alarm
  // drain, epoch hook and load normalizer. Every persist not passing
  // `flushPlaybackOutbox: false` also flushes the playback head, and its
  // request waits for it; presence and scheduled transient sends use waitUntil.

  /** The outbox's alarm candidate: the presence marker or the playback head. */
  signalingOutboxDueAtMs(nowMs: number) {
    return earliestAlarmAtMs(
      [
        this.activeRoom.pendingPresenceBroadcast?.retryAtMs,
        this.activeRoom.pendingPlaybackBroadcasts?.[0]?.retryAtMs,
      ],
      nowMs,
    );
  }

  /** The alarm's drain: a due presence marker first, then the playback head. */
  async drainSignalingOutbox(nowMs: number) {
    await this.retryPendingPresenceBroadcast(nowMs);
    await this.flushPendingPlaybackBroadcasts(nowMs);
  }

  /**
   * bumpRoomEpoch's hook, after cancelPendingPlayback. Signaling closes old-epoch
   * sockets, so no queued playback record may cross the new epoch; the presence
   * marker stays (its retry sends the current snapshot).
   */
  onCoordinatorEpochAdvanced() {
    this.activeRoom.pendingPlaybackBroadcasts = [];
  }

  /**
   * The one request to the room's signaling object (RO-07): one endpoint,
   * header set, body and SIGNALING_BROADCAST_TIMEOUT_MS deadline for every
   * lane. Signaling answers 400 to any extra or missing body key. Only an HTTP
   * 200 can count as delivered: `http-ok-json` (presence and the no-retry
   * lane) takes any non-null JSON body, `full-fanout` (the playback outbox)
   * only `{broadcast: true, eligible, sent}` with sent === eligible. A thrown
   * call, a timeout or a missing binding is undelivered. Lanes own retries.
   */
  async postSignalingBroadcast(
    { coordinatorEpoch, targets, event }: SignalingBroadcast,
    acceptance: 'http-ok-json' | 'full-fanout',
  ) {
    const namespace = this.env.PRO_SIGNALING_ROOMS;
    if (!namespace || typeof namespace.idFromName !== 'function') return false;
    try {
      const stub = namespace.get(
        namespace.idFromName(
          proRoomObjectName(this.activeRoom.roomCode, this.activeRoom.roomGeneration),
        ),
      );
      const { response, bytes } = await fetchWithDeadline(
        (boundedRequest) => stub.fetch(boundedRequest),
        new Request('https://signaling.internal' + SIGNALING_BROADCAST_PATH, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'x-mxqr-pro-room-code': this.activeRoom.roomCode,
            ...proRoomGenerationWireHeaders(this.activeRoom.roomGeneration),
          },
          body: JSON.stringify({
            roomCode: this.activeRoom.roomCode,
            ...proRoomGenerationWireFields(this.activeRoom.roomGeneration),
            coordinatorEpoch,
            targets,
            event,
          }),
        }),
        SIGNALING_BROADCAST_TIMEOUT_MS,
      );
      if (response.status !== 200) return false;
      const body = parseInternalJsonResponse(bytes);
      if (acceptance === 'http-ok-json') return body !== null;
      return !!(
        hasExactKeys(body, ['broadcast', 'eligible', 'sent']) &&
        body.broadcast === true &&
        isSafeNonNegativeInteger(body.eligible) &&
        isSafeNonNegativeInteger(body.sent) &&
        body.sent === body.eligible
      );
    } catch {
      return false;
    }
  }

  /**
   * Presence snapshots and the no-retry invalidation lane. Not async, so the
   * caller awaits the transport's own promise; each call site picks awaited
   * or `waitUntil` delivery.
   */
  broadcastServerEvent(
    event: JsonRecord,
    targets: string[] = this.realtimePresenceTargets(),
    coordinatorEpoch = this.activeRoom.presence.coordinatorEpoch,
  ) {
    return this.postSignalingBroadcast({ coordinatorEpoch, targets, event }, 'http-ok-json');
  }

  playbackBroadcastRecord(
    event: JsonRecord,
    targets: string[],
    nowMs = Date.now(),
    options: PlaybackBroadcastOptions = {},
  ) {
    const normalizedTargets = [...new Set(targets || [])]
      .filter((target) => OPAQUE_ID_RE.test(target || ''))
      .sort();
    if (normalizedTargets.length === 0 || normalizedTargets.length > PRESENCE_MAX_ITEMS)
      return null;

    let kind: PlaybackBroadcastRecord['kind'];
    let coordinatorEpoch: unknown;
    let transitionId: unknown;
    let basePlaybackRevision: unknown;
    let playbackRevision: unknown;
    if (event?.type === 'pro-playback-prepare') {
      const target = isRecord(event.target) ? event.target : null;
      kind = 'prepare';
      coordinatorEpoch = target?.coordinatorEpoch;
      transitionId = event.transitionId;
      basePlaybackRevision = event.basePlaybackRevision;
      playbackRevision = target?.revision;
    } else if (event?.type === 'pro-playback-cancel') {
      kind = 'cancel';
      coordinatorEpoch = this.activeRoom.presence.coordinatorEpoch;
      transitionId = event.transitionId;
      const cancelBasePlaybackRevision =
        options.basePlaybackRevision === undefined
          ? this.activeRoom.playback.revision
          : options.basePlaybackRevision;
      basePlaybackRevision = cancelBasePlaybackRevision;
      playbackRevision = cancelBasePlaybackRevision + 1;
    } else if (event?.type === 'pro-playback-commit') {
      const playback = isRecord(event.playback) ? event.playback : null;
      kind = 'commit';
      coordinatorEpoch = playback?.coordinatorEpoch;
      transitionId = event.transitionId;
      playbackRevision = playback?.revision;
      basePlaybackRevision = isSafeNonNegativeInteger(playbackRevision)
        ? playbackRevision - 1
        : undefined;
    } else {
      return null;
    }
    const candidate = {
      kind,
      coordinatorEpoch,
      transitionId,
      basePlaybackRevision,
      playbackRevision,
      targets: normalizedTargets,
      event: structuredClone(event),
      createdAtMs: nowMs,
      attempts: 0,
      retryAtMs: nowMs,
    };
    return normalizeStoredPlaybackBroadcastRecord(candidate, this.activeRoom);
  }

  enqueuePlaybackBroadcast(
    event: JsonRecord,
    targets: string[] = this.realtimePresenceTargets(),
    nowMs = Date.now(),
    options: PlaybackBroadcastOptions = {},
  ) {
    const record = this.playbackBroadcastRecord(event, targets, nowMs, options);
    if (!record) return false;
    const current = (this.activeRoom.pendingPlaybackBroadcasts || []).filter(
      (candidate) => candidate.coordinatorEpoch === record.coordinatorEpoch,
    );
    const latest = (match: (candidate: PlaybackBroadcastRecord) => boolean) =>
      [...current].reverse().find(match);
    const matchingCancel = latest(
      (candidate) =>
        candidate.kind === 'cancel' &&
        candidate.basePlaybackRevision === record.basePlaybackRevision &&
        candidate.playbackRevision === record.playbackRevision,
    );
    const baseCommit =
      record.kind !== 'commit' &&
      latest(
        (candidate) =>
          candidate.kind === 'commit' && candidate.playbackRevision === record.basePlaybackRevision,
      );
    // A PREPARE or CANCEL keeps the undelivered COMMIT it is based on. Else a
    // COMMIT or PREPARE keeps only its matching CANCEL ahead of it, the
    // product's immediate cancellation feedback before a superseding direct
    // COMMIT. The pair remains bounded and idempotent.
    this.activeRoom.pendingPlaybackBroadcasts = baseCommit
      ? [baseCommit, record]
      : record.kind !== 'cancel' && matchingCancel
        ? [matchingCancel, record]
        : [record];
    return true;
  }

  enqueuePlaybackOutcome(outcome: PlaybackOutcome | null, nowMs = Date.now()) {
    if (!outcome) return false;
    let changed = false;
    if (outcome.cancelEvent) {
      const outcomePlayback = isRecord(outcome.event?.playback) ? outcome.event.playback : null;
      const successorBasePlaybackRevision =
        outcome.event?.type === 'pro-playback-prepare'
          ? outcome.event.basePlaybackRevision
          : outcome.event?.type === 'pro-playback-commit'
            ? isSafeNonNegativeInteger(outcomePlayback?.revision)
              ? outcomePlayback.revision - 1
              : undefined
            : undefined;
      const options = isSafeNonNegativeInteger(successorBasePlaybackRevision)
        ? { basePlaybackRevision: successorBasePlaybackRevision }
        : {};
      changed = this.enqueuePlaybackBroadcast(
        outcome.cancelEvent,
        this.realtimePresenceTargets(),
        nowMs,
        options,
      );
    }
    if (outcome.event) {
      changed =
        this.enqueuePlaybackBroadcast(
          outcome.event,
          outcome.targets || this.realtimePresenceTargets(),
          nowMs,
        ) || changed;
    }
    return changed;
  }

  /** The playback outbox head, awaited by flushPendingPlaybackBroadcasts. */
  dispatchPlaybackBroadcast(record: PlaybackBroadcastRecord) {
    return this.postSignalingBroadcast(record, 'full-fanout');
  }

  async flushPendingPlaybackBroadcasts(nowMs = Date.now()) {
    while ((this.room?.pendingPlaybackBroadcasts?.length ?? 0) > 0) {
      const record = this.activeRoom.pendingPlaybackBroadcasts[0];
      if (!record) break;
      // A head of an older epoch is dropped unsent, whenever it is due.
      const current = record.coordinatorEpoch === this.activeRoom.presence.coordinatorEpoch;
      if (current && record.retryAtMs > nowMs) return false;
      const previous = structuredClone(this.activeRoom.pendingPlaybackBroadcasts);
      const delivered = !current || (await this.dispatchPlaybackBroadcast(record));
      if (delivered) {
        this.activeRoom.pendingPlaybackBroadcasts.shift();
      } else {
        record.attempts = Math.min(SIGNALING_BROADCAST_RETRY_MAX_ATTEMPTS, record.attempts + 1);
        record.retryAtMs = nowMs + signalingBroadcastRetryDelayMs(record.attempts - 1);
      }
      try {
        await this.persist({ flushPlaybackOutbox: false });
      } catch {
        // The previous durable record is still authoritative. Restore the same
        // in-memory queue and let its already-maintained alarm redeliver it.
        this.activeRoom.pendingPlaybackBroadcasts = previous;
        await this.maintainAlarm();
        return false;
      }
      if (!delivered) return false;
      if (current) nowMs = Date.now();
    }
    return true;
  }

  comparePresenceBroadcastRevision(left: PresenceRevision, right: PresenceRevision) {
    if (left.coordinatorEpoch !== right.coordinatorEpoch) {
      return left.coordinatorEpoch - right.coordinatorEpoch;
    }
    return left.presenceRevision - right.presenceRevision;
  }

  currentPresenceBroadcastRecord(nowMs: number, attempts = 0): PresenceBroadcastRecord {
    return {
      coordinatorEpoch: this.activeRoom.presence.coordinatorEpoch,
      presenceRevision: this.activeRoom.presence.revision,
      roomRevision: this.activeRoom.revision,
      retryAtMs: nowMs + signalingBroadcastRetryDelayMs(attempts),
      attempts,
    };
  }

  /**
   * The presence marker after a background delivery: a delivered snapshot
   * clears a marker it covers, a failed one installs (or keeps) the marker of
   * the current presence revision.
   */
  async settlePresenceBroadcast(event: JsonRecord, coordinatorEpoch: number, delivered: boolean) {
    if ((await readServiceMaintenance(this.env)).enabled) return;
    await this.withMutation(async () => {
      // Never wait for a read inside the queue: heartbeats queue here.
      if (readSettledServiceMaintenance(this.env).enabled) return;
      if (
        !this.room ||
        event.type !== 'pro-presence-snapshot' ||
        !isSafeNonNegativeInteger(event.presenceRevision)
      ) {
        return;
      }
      const sentRevision = { coordinatorEpoch, presenceRevision: event.presenceRevision };
      const existing = this.activeRoom.pendingPresenceBroadcast;
      if (delivered) {
        if (!existing || this.comparePresenceBroadcastRevision(sentRevision, existing) < 0) return;
        this.activeRoom.pendingPresenceBroadcast = null;
      } else {
        const currentRevision = {
          coordinatorEpoch: this.activeRoom.presence.coordinatorEpoch,
          presenceRevision: this.activeRoom.presence.revision,
        };
        // A later full snapshot supersedes this failed attempt. Its own delivery
        // path is responsible for installing a retry marker if it also fails.
        if (this.comparePresenceBroadcastRevision(sentRevision, currentRevision) !== 0) return;
        const attempts =
          existing && this.comparePresenceBroadcastRevision(existing, currentRevision) === 0
            ? existing.attempts
            : 0;
        const next = this.currentPresenceBroadcastRecord(Date.now(), attempts);
        if (existing && this.comparePresenceBroadcastRevision(existing, next) > 0) return;
        if (existing && this.comparePresenceBroadcastRevision(existing, next) === 0) {
          next.retryAtMs = Math.min(existing.retryAtMs, next.retryAtMs);
        }
        this.activeRoom.pendingPresenceBroadcast = next;
      }
      // The retry marker and its alarm must survive isolate eviction. It is an
      // internal delivery concern, so keep an already-earlier alarm.
      await this.persist({ retainEarlierAlarm: true });
    });
  }

  async deliverPresenceBroadcast(event: JsonRecord, targets: string[], coordinatorEpoch: number) {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      if (await this.broadcastServerEvent(event, targets, coordinatorEpoch)) {
        await this.settlePresenceBroadcast(event, coordinatorEpoch, true);
        return true;
      }
    }
    await this.settlePresenceBroadcast(event, coordinatorEpoch, false);
    return false;
  }

  async retryPendingPresenceBroadcast(nowMs: number) {
    const pending = this.activeRoom.pendingPresenceBroadcast;
    if (!pending || pending.retryAtMs > nowMs) return false;

    const currentRevision = {
      coordinatorEpoch: this.activeRoom.presence.coordinatorEpoch,
      presenceRevision: this.activeRoom.presence.revision,
    };
    const attempts =
      this.comparePresenceBroadcastRevision(pending, currentRevision) === 0 ? pending.attempts : 0;
    // The current snapshot to the current targets at the current epoch.
    const delivered = await this.broadcastServerEvent(this.presenceEvent());
    this.activeRoom.pendingPresenceBroadcast = delivered
      ? null
      : this.currentPresenceBroadcastRecord(
          nowMs,
          Math.min(SIGNALING_BROADCAST_RETRY_MAX_ATTEMPTS, attempts + 1),
        );
    await this.persist();
    return delivered;
  }

  /** The router: every server event leaves through its delivery class. */
  scheduleServerEvent(event: JsonRecord, targets: string[] = this.realtimePresenceTargets()): void {
    const deliveryClass = signalingDeliveryClass(event);
    if (deliveryClass === 'playback') {
      // Playback events must be included in the caller's next canonical room
      // persist. Never start cross-Worker delivery from this pre-persist seam.
      this.enqueuePlaybackBroadcast(event, targets);
      return;
    }
    const coordinatorEpoch = this.activeRoom.presence.coordinatorEpoch;
    const hasSignalingNamespace =
      this.env.PRO_SIGNALING_ROOMS && typeof this.env.PRO_SIGNALING_ROOMS.idFromName === 'function';
    // Presence and transient events go out in the background (waitUntil).
    const delivery =
      deliveryClass === 'presence' && hasSignalingNamespace
        ? this.deliverPresenceBroadcast(event, targets, coordinatorEpoch)
        : this.broadcastServerEvent(event, targets, coordinatorEpoch);
    if (typeof this.state.waitUntil === 'function') {
      this.state.waitUntil(delivery);
    } else {
      delivery.catch((error: unknown) => {
        console.warn('[PRO realtime] background event delivery failed', logErrorClass(error));
      });
    }
  }

  presenceEvent() {
    // Signaling keeps the chat rules for the owner who set them. It hears here
    // that the room waits for another owner; nobody is present at that time.
    const ownerless =
      this.activeRoom.suspensionReason === 'owner_account_deleted' ||
      this.activeRoom.suspensionReason === 'ownership_transfer_pending';
    return {
      type: 'pro-presence-snapshot',
      presenceRevision: this.activeRoom.presence.revision,
      roomRevision: this.activeRoom.revision,
      ...(ownerless ? { ownerless } : {}),
    };
  }

  invalidationEvent(extra = {}) {
    return {
      type: 'pro-room-invalidated',
      roomRevision: this.activeRoom.revision,
      ...extra,
    };
  }

  systemAudioInvalidationEvent() {
    return {
      type: 'system-audio-invalidated',
      generation: this.activeRoom.systemAudio.generation,
    };
  }

  /** A transition COMMIT names its start kind; a direct COMMIT (no transition) has none. */
  playbackCommitEvent(
    transitionId: string | null,
    executeAtMs: number,
    nowMs: number,
    timingMode?: ProRoomPlaybackTimingMode,
  ) {
    return {
      type: 'pro-playback-commit',
      transitionId,
      serverTimeMs: nowMs,
      executeAtMs,
      playback: structuredClone(this.activeRoom.playback),
      ...(timingMode === undefined ? {} : { timingMode }),
    };
  }

  playbackPrepareEvent(pending: PlaybackTransition, nowMs = Date.now()) {
    return {
      type: 'pro-playback-prepare',
      transitionId: pending.transitionId,
      serverTimeMs: nowMs,
      deadlineAtMs: pending.deadlineAtMs,
      basePlaybackRevision: pending.basePlaybackRevision,
      target: structuredClone(pending.target),
      timingMode: playbackTransitionTimingMode(pending),
    };
  }

  cancelPendingPlayback(reason: string, nowMs = Date.now()) {
    const pending = this.activeRoom.pendingPlaybackTransition;
    if (!pending) return null;
    this.activeRoom.pendingPlaybackTransition = null;
    if (pending.developerCommandId) {
      const record = this.activeRoom.developerCommands[pending.developerCommandId];
      if (record && (record.status === 'pending' || record.status === 'dispatched')) {
        this.completeDeveloperCommand(record, 'rejected', 'busy', nowMs);
      }
    }
    return {
      type: 'pro-playback-cancel',
      transitionId: pending.transitionId,
      serverTimeMs: nowMs,
      reason,
    };
  }

  targetPlayback(
    queueItemId: string | null,
    state: PlaybackState['state'],
    positionSeconds: number,
    nowMs: number,
    mediaIdentity: PlaybackMediaIdentity | null = null,
  ): PlaybackState | null {
    if (this.activeRoom.playback.revision >= Number.MAX_SAFE_INTEGER) return null;
    if (queueItemId === null) {
      return {
        coordinatorEpoch: this.activeRoom.presence.coordinatorEpoch,
        revision: this.activeRoom.playback.revision + 1,
        state: 'idle',
        queueItemId: null,
        positionSeconds: 0,
        updatedAtMs: nowMs,
        youtubeVideoId: null,
        youtubeSubIndex: null,
      };
    }
    const item = this.activeRoom.playlist.find(
      (candidate) => candidate.queueItemId === queueItemId,
    );
    if (!item || (state !== 'playing' && state !== 'paused')) return null;
    const boundedPosition = Math.min(PLAYBACK_MAX_POSITION_SECONDS, Math.max(0, positionSeconds));
    if (item.source.kind === 'youtube') {
      let youtubeVideoId;
      let youtubeSubIndex;
      if (item.source.videoIds !== undefined) {
        youtubeSubIndex =
          mediaIdentity?.youtubeSubIndex ?? item.source.videoIds.indexOf(item.source.videoId);
        if (
          !isSafeNonNegativeInteger(youtubeSubIndex) ||
          youtubeSubIndex >= item.source.videoIds.length
        ) {
          return null;
        }
        youtubeVideoId = item.source.videoIds[youtubeSubIndex];
        if (youtubeVideoId === undefined) return null;
        // Once a manifest exists, the client-reported video ID is an assertion,
        // never authority. The immutable server list derives the actual target.
        if (
          mediaIdentity?.youtubeVideoId !== undefined &&
          mediaIdentity.youtubeVideoId !== youtubeVideoId
        ) {
          return null;
        }
      } else if (item.source.playlistId === undefined) {
        youtubeVideoId = item.source.videoId;
        youtubeSubIndex = 0;
        if (
          mediaIdentity !== null &&
          (mediaIdentity.youtubeVideoId !== youtubeVideoId ||
            mediaIdentity.youtubeSubIndex !== youtubeSubIndex)
        ) {
          return null;
        }
      } else {
        // Legacy playlist rows have no canonical ordered manifest. Preserve
        // explicit select/resume compatibility, but never invent traversal.
        youtubeVideoId = mediaIdentity?.youtubeVideoId || item.source.videoId;
        youtubeSubIndex = mediaIdentity?.youtubeSubIndex ?? 0;
      }
      if (
        !YOUTUBE_VIDEO_ID_RE.test(youtubeVideoId || '') ||
        !isSafeNonNegativeInteger(youtubeSubIndex) ||
        youtubeSubIndex > 100_000
      ) {
        return null;
      }
      return {
        coordinatorEpoch: this.activeRoom.presence.coordinatorEpoch,
        revision: this.activeRoom.playback.revision + 1,
        state,
        queueItemId,
        positionSeconds: boundedPosition,
        updatedAtMs: nowMs,
        youtubeVideoId,
        youtubeSubIndex,
      };
    }
    if (
      mediaIdentity?.youtubeVideoId !== undefined ||
      mediaIdentity?.youtubeSubIndex !== undefined
    ) {
      return null;
    }
    return {
      coordinatorEpoch: this.activeRoom.presence.coordinatorEpoch,
      revision: this.activeRoom.playback.revision + 1,
      state,
      queueItemId,
      positionSeconds: boundedPosition,
      updatedAtMs: nowMs,
      youtubeVideoId: null,
      youtubeSubIndex: null,
    };
  }

  directPlaybackCommit(
    target: PlaybackState,
    nowMs: number,
    developerCommandId: string | null = null,
    videoStartIndex: number | null = null,
  ): PlaybackAuthorityResult {
    const cancelEvent = this.cancelPendingPlayback('superseded', nowMs);
    const executeAtMs = nowMs + PRO_ROOM_PLAYBACK_COMMIT_LEAD_MS;
    target.updatedAtMs = executeAtMs;
    commitPlaylistVideoStart(this.activeRoom, target, videoStartIndex);
    this.activeRoom.currentQueueItemId = target.queueItemId;
    this.activeRoom.playback = target;
    this.activeRoom.pendingPlaybackTransition = null;
    this.activeRoom.revision += 1;
    if (developerCommandId) {
      const record = this.activeRoom.developerCommands[developerCommandId];
      if (record) this.completeDeveloperCommand(record, 'applied', 'applied', nowMs);
    }
    return {
      status: 'committed',
      cancelEvent,
      event: this.playbackCommitEvent(null, executeAtMs, nowMs),
    };
  }

  preparePlaybackTransition(
    target: PlaybackState,
    nowMs: number,
    developerCommandId: string | null = null,
    options: {
      timingMode?: ProRoomPlaybackTimingMode;
      resumeFromSleep?: boolean;
      /** The video that the target's pass began with; none keeps the committed pass. */
      videoStartIndex?: number | null;
    } = {},
  ): PlaybackAuthorityResult {
    const timingMode = options.timingMode === 'zero-start' ? 'zero-start' : 'scheduled-control';
    const videoStartIndex = options.videoStartIndex ?? null;
    const existing = this.activeRoom.pendingPlaybackTransition;
    if (
      existing &&
      existing.coordinatorEpoch === this.activeRoom.presence.coordinatorEpoch &&
      existing.basePlaybackRevision === this.activeRoom.playback.revision &&
      playbackTransitionTimingMode(existing) === timingMode &&
      playbackSemanticallyEqual(existing.target, target) &&
      // One video can end a pass through its row and begin the next one. An API
      // command then needs a start of its own; a press goes on with this one.
      (developerCommandId === null ||
        videoStartIndex === null ||
        playlistVideoPassStart(this.activeRoom, existing.target) === videoStartIndex)
    ) {
      // Several devices commonly report the same YouTube ENDED observation.
      // Coalesce those observations instead of repeatedly cancelling the same
      // three-second rendezvous and postponing the canonical transition.
      // An API command has nothing left to do then, like a play during a start.
      if (developerCommandId) return { status: 'unchanged', event: null };
      if (videoStartIndex !== null) {
        playlistVideoShuffle(this.activeRoom).prepared = {
          transitionId: existing.transitionId,
          startIndex: videoStartIndex,
        };
      }
      return {
        status: 'preparing',
        transitionId: existing.transitionId,
        targets: [],
        event: null,
      };
    }
    const cancelEvent = this.cancelPendingPlayback('superseded', nowMs);
    const cohort = this.realtimePresenceTargets();
    if (cohort.length === 0) {
      const committed = this.directPlaybackCommit(
        target,
        nowMs,
        developerCommandId,
        videoStartIndex,
      );
      return cancelEvent ? { ...committed, cancelEvent } : committed;
    }
    const transitionId = `transition_${randomToken(16)}`;
    const pending: PlaybackTransition = {
      transitionId,
      coordinatorEpoch: this.activeRoom.presence.coordinatorEpoch,
      basePlaybackRevision: this.activeRoom.playback.revision,
      createdAtMs: nowMs,
      deadlineAtMs: nowMs + PRO_ROOM_PLAYBACK_TRANSITION_DEADLINE_MS,
      target,
      cohort,
      ready: {},
      developerCommandId,
      ...(options.resumeFromSleep === true ? { resumeFromSleep: true } : {}),
      timingMode,
    };
    if (this.activeRoom.queueMode.shuffleEnabled) {
      playlistVideoShuffle(this.activeRoom).prepared =
        videoStartIndex === null ? null : { transitionId, startIndex: videoStartIndex };
    }
    this.activeRoom.pendingPlaybackTransition = pending;
    return {
      status: 'preparing',
      transitionId,
      cancelEvent,
      targets: cohort,
      event: this.playbackPrepareEvent(pending, nowMs),
    };
  }

  /**
   * Whether playback loses its row with `removed`. An idle room that only
   * prepares one of these rows loses its playback too.
   */
  removalEndsPlayback(removed: ReadonlySet<string>): boolean {
    const { currentQueueItemId, playback, pendingPlaybackTransition } = this.activeRoom;
    const owners =
      playback.queueItemId === null
        ? [currentQueueItemId, pendingPlaybackTransition?.target.queueItemId]
        : [currentQueueItemId, playback.queueItemId];
    return owners.some((queueItemId) => queueItemId != null && removed.has(queueItemId));
  }

  /**
   * What playback goes on with after `removed` has ended it, or null to stop.
   * Read it while the rows are still in the playlist and its shuffled order.
   */
  playbackAfterRemoval(removed: ReadonlySet<string>): PlaybackAfterRemoval | null {
    const room = this.activeRoom;
    const pending = room.pendingPlaybackTransition;
    const target = pending?.target;
    if (pending && target && target.queueItemId !== null && !removed.has(target.queueItemId)) {
      // Someone already chose the next track; losing the old one keeps that.
      const prepared = room.playlistVideoShuffle?.prepared;
      return {
        queueItemId: target.queueItemId,
        state: target.state,
        positionSeconds: target.positionSeconds,
        mediaIdentity: playbackMediaIdentity(target),
        timingMode: playbackTransitionTimingMode(pending),
        videoStartIndex:
          prepared?.transitionId === pending.transitionId ? prepared.startIndex : null,
        developerCommandId: pending.developerCommandId,
      };
    }
    const { queueItemId, state } = target ?? room.playback;
    if (queueItemId === null || state === 'idle' || room.systemAudio.status !== 'idle') return null;
    const successor = successorAfterRemoval(room.playlist, room.queueMode, queueItemId, removed);
    return successor === null
      ? null
      : {
          queueItemId: successor,
          state,
          positionSeconds: 0,
          mediaIdentity: laterRoundStart(room, successor),
          timingMode: state === 'paused' ? null : 'zero-start',
          videoStartIndex: null,
          developerCommandId: null,
        };
  }

  /**
   * End playback of the removed row on a revision of its own and go on with
   * `next`. A paused room only selects it. The caller has already replaced the
   * playlist, and still has to enqueue the result.
   */
  applyPlaybackAfterRemoval(
    next: PlaybackAfterRemoval | null,
    nowMs: number,
  ): AppliedPlaybackRemoval {
    const room = this.activeRoom;
    const commandId = next?.developerCommandId ?? null;
    if (!next) delete room.laterRoundRows;
    if (commandId && room.pendingPlaybackTransition) {
      // The command goes on with the transition below.
      room.pendingPlaybackTransition.developerCommandId = null;
    }
    const cancelEvent = this.cancelPendingPlayback('queue-item-removed', nowMs);
    const nextTarget = () =>
      next &&
      this.targetPlayback(
        next.queueItemId,
        next.state,
        next.positionSeconds,
        nowMs,
        next.mediaIdentity,
      );
    const selected = next?.timingMode === null ? nextTarget() : null;
    const committed = selected ?? this.targetPlayback(null, 'idle', 0, nowMs);
    if (!committed) throw new RoomStateCapacityError();
    if (selected) commitPlaylistVideoStart(room, selected, selected.youtubeSubIndex ?? 0);
    room.currentQueueItemId = committed.queueItemId;
    room.playback = committed;
    const commitEvent = this.playbackCommitEvent(null, committed.updatedAtMs, nowMs);
    const target = next?.timingMode ? nextTarget() : null;
    const outcome =
      next?.timingMode && target
        ? this.preparePlaybackTransition(target, nowMs, commandId, {
            timingMode: next.timingMode,
            videoStartIndex: next.videoStartIndex ?? target.youtubeSubIndex ?? 0,
          })
        : null;
    const command = commandId && !outcome ? room.developerCommands[commandId] : undefined;
    if (command) this.completeDeveloperCommand(command, 'rejected', 'busy', nowMs);
    return { cancelEvent, commitEvent, outcome };
  }

  enqueuePlaybackRemoval(removal: AppliedPlaybackRemoval, nowMs: number) {
    if (removal.cancelEvent) this.enqueuePlaybackBroadcast(removal.cancelEvent);
    this.enqueuePlaybackBroadcast(removal.commitEvent);
    this.enqueuePlaybackOutcome(removal.outcome, nowMs);
  }

  commitPendingPlaybackTransition(nowMs = Date.now()) {
    const pending = this.activeRoom.pendingPlaybackTransition;
    if (!pending) return null;
    if (
      pending.coordinatorEpoch !== this.activeRoom.presence.coordinatorEpoch ||
      pending.basePlaybackRevision !== this.activeRoom.playback.revision
    ) {
      return { cancelEvent: this.cancelPendingPlayback('stale', nowMs), event: null };
    }
    const executeAtMs = nowMs + PRO_ROOM_PLAYBACK_COMMIT_LEAD_MS;
    pending.target.updatedAtMs = executeAtMs;
    commitPlaylistVideoStart(this.activeRoom, pending.target, null);
    this.activeRoom.currentQueueItemId = pending.target.queueItemId;
    this.activeRoom.playback = pending.target;
    this.activeRoom.pendingPlaybackTransition = null;
    this.activeRoom.revision += 1;
    if (pending.developerCommandId) {
      const record = this.activeRoom.developerCommands[pending.developerCommandId];
      if (record) this.completeDeveloperCommand(record, 'applied', 'applied', nowMs);
    }
    return {
      cancelEvent: null,
      event: this.playbackCommitEvent(
        pending.transitionId,
        executeAtMs,
        nowMs,
        playbackTransitionTimingMode(pending),
      ),
    };
  }

  applyPlaybackAuthorityCommand(
    command: PlaybackAuthorityCommand,
    nowMs = Date.now(),
    developerCommandId: string | null = null,
    automatic = false,
  ): PlaybackAuthorityResult {
    if (command.baseRevision !== this.activeRoom.playback.revision) {
      return { error: 'PLAYBACK_REVISION_CONFLICT', status: 409 };
    }
    const playback = this.activeRoom.playback;
    const currentIdentity = playbackMediaIdentity(playback);
    const pendingPlaybackTransition = this.activeRoom.pendingPlaybackTransition;
    // The start being prepared is what people already see. A command that names
    // it belongs to it, and so does every API command, which runs in the order
    // the room received it.
    const prepared =
      pendingPlaybackTransition?.coordinatorEpoch === this.activeRoom.presence.coordinatorEpoch &&
      pendingPlaybackTransition.basePlaybackRevision === playback.revision
        ? pendingPlaybackTransition.target
        : null;
    const pendingTransitionId =
      command.type === 'seek' || command.type === 'next' || command.type === 'previous'
        ? command.pendingTransitionId
        : undefined;
    if (
      pendingTransitionId !== undefined &&
      (!prepared || pendingPlaybackTransition?.transitionId !== pendingTransitionId)
    ) {
      return { error: 'PLAYBACK_REVISION_CONFLICT', status: 409 };
    }
    const followsPrepared = pendingTransitionId !== undefined || developerCommandId !== null;
    const preparedMedia = prepared && samePlaybackMedia(prepared, playback) ? prepared : null;
    // A removal prepares the row it goes on with at the moment it makes the
    // room idle. That room had already started, so a Pause keeps the row.
    const keptMedia =
      preparedMedia ??
      (playback.state === 'idle' && pendingPlaybackTransition?.createdAtMs === playback.updatedAtMs
        ? prepared
        : null);
    const preparingCommand = pendingPlaybackTransition?.developerCommandId
      ? this.activeRoom.developerCommands[pendingPlaybackTransition.developerCommandId]
      : undefined;
    // An API command whose start this command builds on has done its part.
    let keepsPreparingCommand = false;
    const wakeTransition = pendingPlaybackTransition?.resumeFromSleep === true;
    const playbackClockRunning = this.activeRoom.runtime === 'awake' && !wakeTransition;
    const currentPosition = playbackClockRunning
      ? playbackPositionAt(playback, nowMs)
      : wakeTransition
        ? pendingPlaybackTransition.target.positionSeconds
        : playback.positionSeconds;
    // Moving a start that is still being prepared starts it at the new
    // position. A seek that names no transition moves the committed media.
    const seekSource =
      prepared && (followsPrepared || preparedMedia || playback.state === 'idle')
        ? prepared
        : playback;
    const seekEndsVideo =
      command.type === 'seek' &&
      this.seekPassesYouTubeEnd(seekSource, command.positionSeconds, nowMs);
    let target: PlaybackState | null;
    let requiresPrepare = false;
    // False while playback stays on a video or steps through its row's videos.
    // Such a command goes on with the pass of the playback that it acts on; the
    // committed video can be in a new pass because it is being started again.
    let startsRow = false;
    let rowVideoStartIndex: number | null = null;
    let laterRoundRows = this.activeRoom.laterRoundRows;
    const walk = this.activeRoom.previousWalk;
    /** Where the walk of this command began; undefined when it does not go backwards. */
    let previousFrom: PlaybackOrigin | null | undefined;
    let passSource = keptMedia ?? playback;
    let timingMode: ProRoomPlaybackTimingMode = 'scheduled-control';

    if (command.type === 'play') {
      if (pendingPlaybackTransition && prepared?.state === 'playing') {
        // The room is already starting: keep that start instead of replacing it
        // with the committed track.
        return playback.state === 'playing' || developerCommandId !== null
          ? { status: 'unchanged', event: null }
          : {
              status: 'preparing',
              transitionId: pendingPlaybackTransition.transitionId,
              targets: [],
              event: null,
            };
      }
      const source = prepared ?? playback;
      if (source.state === 'playing') return { status: 'unchanged', event: null };
      const queueItemId =
        source.queueItemId ||
        this.activeRoom.currentQueueItemId ||
        playbackTraversalOrder(this.activeRoom)[0] ||
        null;
      if (!queueItemId) return { error: 'NO_MEDIA', status: 409 };
      target = this.targetPlayback(
        queueItemId,
        'playing',
        source.queueItemId === queueItemId ? source.positionSeconds : 0,
        nowMs,
        source.queueItemId === queueItemId ? playbackMediaIdentity(source) : null,
      );
      keepsPreparingCommand = source === prepared;
      // Resuming is a synchronized start, even when every participant already
      // has the same item resident. A direct COMMIT lets a cold/late endpoint
      // start behind the rest of the room.
      requiresPrepare = true;
      startsRow = source.queueItemId !== queueItemId;
      passSource = source;
      timingMode = source.state === 'idle' ? 'zero-start' : 'scheduled-control';
    } else if (command.type === 'pause') {
      // A live share plays instead of the queue, so an API pause would answer
      // for sound that goes on. Play, select and next still end the share, and
      // the start that ends it can be paused.
      if (
        developerCommandId !== null &&
        !pendingPlaybackTransition &&
        this.activeRoom.systemAudio.status === 'live'
      ) {
        return { error: 'SYSTEM_AUDIO_ACTIVE', status: 409 };
      }
      if (playback.state === 'idle' && !prepared) return { error: 'NO_MEDIA', status: 409 };
      if (playback.state === 'paused' && !pendingPlaybackTransition) {
        return { status: 'unchanged', event: null };
      }
      // Like stop, a pause cancels a first start and leaves the room silent. A
      // move within the committed media that is still being prepared pauses at
      // the position it was moved to.
      const kept = keptMedia ?? playback;
      target = this.targetPlayback(
        kept.queueItemId,
        kept.state === 'idle' ? 'idle' : 'paused',
        keptMedia
          ? keptMedia.positionSeconds
          : currentPosition +
              (playback.state === 'playing' && playbackClockRunning
                ? PRO_ROOM_PLAYBACK_COMMIT_LEAD_MS / 1_000
                : 0),
        nowMs,
        playbackMediaIdentity(kept),
      );
      keepsPreparingCommand = preparedMedia !== null && preparingCommand?.command.type === 'seek';
    } else if (command.type === 'stop') {
      if (
        !pendingPlaybackTransition &&
        (playback.state === 'idle' ||
          (playback.state === 'paused' && playback.positionSeconds === 0))
      ) {
        return { status: 'unchanged', event: null };
      }
      // Even a canonically silent room can have a prepared sound-on intent.
      // Commit sound-off through the normal cancellation/revision boundary.
      const kept = keptMedia ?? playback;
      target = this.targetPlayback(
        kept.queueItemId,
        kept.state === 'idle' ? 'idle' : 'paused',
        0,
        nowMs,
        playbackMediaIdentity(kept),
      );
    } else if (command.type === 'seek' && !seekEndsVideo) {
      const source = seekSource;
      if (source.state === 'idle') return { error: 'NO_MEDIA', status: 409 };
      target = this.targetPlayback(
        source.queueItemId,
        source.state,
        command.positionSeconds,
        nowMs,
        playbackMediaIdentity(source),
      );
      passSource = source;
      keepsPreparingCommand = source === prepared && preparingCommand?.command.type !== 'seek';
      requiresPrepare = source.state === 'playing';
      timingMode = 'scheduled-control';
    } else {
      let queueItemId: string | null = null;
      let state: 'playing' | 'paused' = 'playing';
      let positionSeconds = 0;
      let mediaIdentity: PlaybackMediaIdentity | null = null;
      // A press steps on from the start it follows. One that names no
      // transition was made without seeing it: two people pressing Next at the
      // same moment move the room by one track.
      const source =
        command.type === 'seek'
          ? seekSource
          : prepared && followsPrepared && (command.type === 'next' || command.type === 'previous')
            ? prepared
            : playback;
      keepsPreparingCommand = source === prepared;
      // A failure leads on from the start that it replaces, so in its pass.
      if (command.type !== 'unavailable') passSource = source;
      const adjacentItemId = (direction: 'next' | 'previous') =>
        adjacentQueueItemId(
          this.activeRoom,
          direction,
          source === prepared ? source.queueItemId : undefined,
        );
      const currentItem = source.queueItemId
        ? this.activeRoom.playlist.find((candidate) => candidate.queueItemId === source.queueItemId)
        : null;
      // A playlist row without its video list has one known video, so playback
      // goes on to the next row.
      const currentVideoIds =
        currentItem?.source.kind === 'youtube' ? currentItem.source.videoIds : undefined;
      const currentManifestIdentity = (): PlaybackManifestResult | null => {
        if (!currentVideoIds) return null;
        const index = source.youtubeSubIndex;
        if (
          !isSafeNonNegativeInteger(index) ||
          index >= currentVideoIds.length ||
          currentVideoIds[index] !== source.youtubeVideoId
        ) {
          return { error: 'INVALID_PLAYBACK_TARGET', status: 400 };
        }
        const youtubeVideoId = currentVideoIds[index];
        if (youtubeVideoId === undefined) {
          return { error: 'INVALID_PLAYBACK_TARGET', status: 400 };
        }
        return {
          index,
          videoIds: currentVideoIds,
          mediaIdentity: {
            youtubeVideoId,
            youtubeSubIndex: index,
          },
        };
      };
      const stepWithinCurrentPlaylist = (
        step: 1 | -1,
      ):
        | Extract<PlaybackManifestResult, { error: string }>
        | { queueItemId: string; mediaIdentity: PlaybackMediaIdentity }
        | null => {
        const manifest = currentManifestIdentity();
        if (!manifest || 'error' in manifest) return manifest;
        const youtubeSubIndex = adjacentPlaylistVideoIndex(
          this.activeRoom,
          passSource,
          manifest.videoIds.length,
          step,
        );
        if (youtubeSubIndex === null || source.queueItemId === null) return null;
        const youtubeVideoId = manifest.videoIds[youtubeSubIndex];
        if (youtubeVideoId === undefined) return { error: 'INVALID_PLAYBACK_TARGET', status: 400 };
        return {
          queueItemId: source.queueItemId,
          mediaIdentity: { youtubeVideoId, youtubeSubIndex },
        };
      };
      startsRow = true;
      const stepForward = (): Extract<PlaybackManifestResult, { error: string }> | null => {
        const internal = stepWithinCurrentPlaylist(1);
        if (internal && 'error' in internal) return internal;
        if (internal) {
          queueItemId = internal.queueItemId;
          mediaIdentity = internal.mediaIdentity;
          startsRow = false;
          return null;
        }
        queueItemId = adjacentItemId('next');
        const order = playbackTraversalOrder(this.activeRoom);
        const from = source === prepared ? source.queueItemId : this.activeRoom.currentQueueItemId;
        if (queueItemId && from && order.indexOf(queueItemId) <= order.indexOf(from)) {
          laterRoundRows = rowsLinkedPastFirstVideo(this.activeRoom);
        }
        mediaIdentity = laterRoundStart(this.activeRoom, queueItemId, laterRoundRows);
        return null;
      };
      const enterRowAtItsEnd = (rowId: string) => {
        const end = playlistRowEnd(this.activeRoom, rowId);
        queueItemId = rowId;
        mediaIdentity = end?.mediaIdentity ?? null;
        rowVideoStartIndex = end?.videoStartIndex ?? null;
      };
      /** False when neither a track before the failed one nor the start of the walk is left. */
      const stepBackPastFailure = (origin: PlaybackOrigin | null): boolean => {
        const internal = stepWithinCurrentPlaylist(-1);
        if (internal && !('error' in internal)) {
          queueItemId = internal.queueItemId;
          mediaIdentity = internal.mediaIdentity;
          startsRow = false;
          previousFrom = origin;
          return true;
        }
        const order = playbackTraversalOrder(this.activeRoom);
        const position = source.queueItemId === null ? -1 : order.indexOf(source.queueItemId);
        const wraps =
          this.activeRoom.queueMode.repeatMode === 1 &&
          origin !== null &&
          order.includes(origin.queueItemId);
        const before = position > 0 ? order[position - 1] : wraps ? order.at(-1) : undefined;
        if (before !== undefined && before !== origin?.queueItemId) {
          enterRowAtItsEnd(before);
          previousFrom = origin;
          return true;
        }
        const identity =
          origin === null || origin.youtubeVideoId === null || origin.youtubeSubIndex === null
            ? null
            : { youtubeVideoId: origin.youtubeVideoId, youtubeSubIndex: origin.youtubeSubIndex };
        if (!origin || !this.targetPlayback(origin.queueItemId, 'playing', 0, nowMs, identity)) {
          return false;
        }
        queueItemId = origin.queueItemId;
        mediaIdentity = identity;
        if (origin.queueItemId === source.queueItemId) startsRow = false;
        else {
          rowVideoStartIndex =
            playlistRowEnd(this.activeRoom, origin.queueItemId)?.videoStartIndex ?? null;
        }
        return true;
      };
      if (command.type === 'select') {
        queueItemId = command.queueItemId;
        state = command.state;
        positionSeconds = command.positionSeconds;
        if (command.youtubeVideoId === undefined || command.youtubeSubIndex === undefined) {
          mediaIdentity = null;
        } else {
          mediaIdentity = {
            youtubeVideoId: command.youtubeVideoId,
            youtubeSubIndex: command.youtubeSubIndex,
          };
        }
      } else if (command.type === 'previous') {
        const sourcePosition = source === prepared ? prepared.positionSeconds : currentPosition;
        const startsAgain =
          sourcePosition > PREVIOUS_RESTART_THRESHOLD_SECONDS && this.canStartAgain(source);
        const internal = startsAgain ? null : stepWithinCurrentPlaylist(-1);
        if (internal && 'error' in internal) return internal;
        if (!startsAgain) {
          // A second press soon after the first goes on from the same start.
          previousFrom =
            walk?.revision === source.revision &&
            sourcePosition <= PREVIOUS_RESTART_THRESHOLD_SECONDS
              ? walk.origin
              : playbackOrigin(source);
        }
        if (startsAgain) {
          queueItemId = source.queueItemId;
          mediaIdentity = playbackMediaIdentity(source);
          startsRow = false;
        } else if (internal) {
          queueItemId = internal.queueItemId;
          mediaIdentity = internal.mediaIdentity;
          startsRow = false;
        } else {
          queueItemId = adjacentItemId('previous');
          if (queueItemId !== null && queueItemId === source.queueItemId) {
            // With no row to go back to, the current video starts again and not
            // the one that the link of its playlist names.
            mediaIdentity = playbackMediaIdentity(source);
            startsRow = false;
          } else if (
            queueItemId !== null &&
            (source.queueItemId !== null ||
              queueItemId !== playbackTraversalOrder(this.activeRoom)[0])
          ) {
            enterRowAtItsEnd(queueItemId);
          }
        }
      } else if (command.type === 'ended' || command.type === 'unavailable') {
        if (command.queueItemId !== playback.queueItemId) {
          return { error: 'PLAYBACK_OBSERVATION_STALE', status: 409 };
        }
        const observedMediaKind = currentItem?.source.kind === 'youtube' ? 'youtube' : 'file';
        if (!currentItem || command.mediaKind !== observedMediaKind) {
          return { error: 'PLAYBACK_OBSERVATION_STALE', status: 409 };
        }
        if (
          command.youtubeVideoId !== undefined &&
          (command.youtubeVideoId !== playback.youtubeVideoId ||
            command.youtubeSubIndex !== playback.youtubeSubIndex)
        ) {
          return { error: 'PLAYBACK_OBSERVATION_STALE', status: 409 };
        }
        if (
          command.mediaKind === 'youtube' &&
          (command.youtubeVideoId === undefined || command.youtubeSubIndex === undefined)
        ) {
          return { error: 'PLAYBACK_OBSERVATION_STALE', status: 409 };
        }
        if (
          command.mediaKind === 'file' &&
          (command.youtubeVideoId !== undefined || command.youtubeSubIndex !== undefined)
        ) {
          return { error: 'PLAYBACK_OBSERVATION_STALE', status: 409 };
        }
        if (command.type === 'ended') {
          if (playback.state !== 'playing' || !playbackClockRunning) {
            return { error: 'PLAYBACK_OBSERVATION_STALE', status: 409 };
          }
          if (command.durationSeconds !== null) {
            const nearEndTolerance = Math.min(
              PLAYBACK_ENDED_NEAR_END_TOLERANCE_SECONDS,
              Math.max(0.25, command.durationSeconds * 0.01),
            );
            const nearEndThreshold = Math.max(0, command.durationSeconds - nearEndTolerance);
            if (
              command.observedPositionSeconds < nearEndThreshold ||
              currentPosition < nearEndThreshold
            ) {
              return { error: 'PLAYBACK_OBSERVATION_NOT_AT_END', status: 409 };
            }
          } else {
            // Live/unknown-duration YouTube media can still emit a legitimate
            // ENDED event. Accept it only after the canonical revision has
            // actually been playing and while the observer remains close to
            // the server clock; this avoids both a blanket rejection and an
            // immediate/spurious auto-advance.
            const playingForMs = nowMs - playback.updatedAtMs;
            if (
              playingForMs < PLAYBACK_UNKNOWN_DURATION_MIN_PLAYING_MS ||
              Math.abs(command.observedPositionSeconds - currentPosition) >
                PLAYBACK_UNKNOWN_DURATION_POSITION_TOLERANCE_SECONDS
            ) {
              return { error: 'PLAYBACK_OBSERVATION_NOT_AT_END', status: 409 };
            }
          }
        }
        // A failure is no Play command: a paused room waits at the next item too.
        if (command.type === 'unavailable' && (prepared ?? playback).state === 'paused') {
          state = 'paused';
        }
        const walkOrigin =
          command.type === 'unavailable' && walk?.revision === playback.revision
            ? walk.origin
            : undefined;
        if (walkOrigin !== undefined && stepBackPastFailure(walkOrigin)) {
          // The media before the failed one, or the start of the walk.
        } else if (command.type === 'ended' && this.activeRoom.queueMode.repeatMode === 2) {
          queueItemId = playback.queueItemId;
          mediaIdentity = currentIdentity;
          startsRow = false;
        } else {
          const error = stepForward();
          if (error) return error;
        }
      } else if (command.type === 'seek' && this.activeRoom.queueMode.repeatMode === 2) {
        queueItemId = source.queueItemId;
        mediaIdentity = playbackMediaIdentity(source);
        startsRow = false;
      } else {
        const error = stepForward();
        if (error) return error;
        // Someone who repeats one track and presses Next at the end of the list
        // hears it again. A step that nobody pressed for ends there.
        if (
          queueItemId === null &&
          command.type === 'next' &&
          !command.automatic &&
          this.activeRoom.queueMode.repeatMode === 2
        ) {
          queueItemId = source.queueItemId;
          mediaIdentity = playbackMediaIdentity(source);
          startsRow = false;
        }
      }
      // An idle room whose list is empty has nothing to move to. A playing room
      // still goes idle here when its last track ends.
      if (!queueItemId && playback.state === 'idle' && !pendingPlaybackTransition) {
        return { error: 'NO_MEDIA', status: 409 };
      }
      target = this.targetPlayback(
        queueItemId,
        queueItemId ? state : 'idle',
        positionSeconds,
        nowMs,
        mediaIdentity,
      );
      requiresPrepare = queueItemId !== null;
      timingMode = 'zero-start';
    }

    if (!target) return { error: 'INVALID_PLAYBACK_TARGET', status: 400 };
    // The end of the outgoing track must not replace what is being prepared,
    // and neither must its failure unless that same media is being prepared.
    // Several devices reporting one end still join its transition.
    if (
      pendingPlaybackTransition &&
      (command.type === 'ended' ||
        (command.type === 'next' && command.automatic) ||
        (command.type === 'unavailable' &&
          !samePlaybackMedia(pendingPlaybackTransition.target, playback))) &&
      !playbackSemanticallyEqual(pendingPlaybackTransition.target, target)
    ) {
      return { error: 'PLAYBACK_OBSERVATION_STALE', status: 409 };
    }
    // A report, or a press that was made without seeing the prepared start, can
    // arrive at that same start. It joins it and leaves its pass alone. Only a
    // video chosen by hand starts a new pass there.
    if (
      command.type !== 'select' &&
      prepared &&
      passSource !== prepared &&
      playbackSemanticallyEqual(prepared, target)
    ) {
      startsRow = false;
      passSource = prepared;
    }
    // A person's choice starts at the beginning. A selection at a later position
    // is the App's answer to the start of a live, which it moves to the point on
    // air. What somebody chose while the answer was on its way is newer.
    if (command.type === 'select' && command.positionSeconds > 0) {
      if (prepared && !samePlaybackMedia(prepared, target)) {
        return { error: 'PLAYBACK_OBSERVATION_STALE', status: 409 };
      }
      const moved = prepared ?? playback;
      if (samePlaybackMedia(moved, target)) {
        startsRow = false;
        passSource = moved;
        keepsPreparingCommand = moved === prepared;
      }
    }
    const videoStartIndex = !this.activeRoom.queueMode.shuffleEnabled
      ? null
      : startsRow
        ? (rowVideoStartIndex ?? target.youtubeSubIndex ?? 0)
        : playlistVideoPassStart(this.activeRoom, passSource);
    if (!automatic) {
      if (command.type !== 'unavailable') {
        this.activeRoom.automaticUnavailableSkips = 0;
      } else if (
        !(prepared && playbackSemanticallyEqual(prepared, target)) &&
        this.countUnavailableSkip()
      ) {
        const stopped = this.stopAfterFullPass(nowMs);
        if (stopped) return stopped;
      }
    }
    // Someone chose a track, or the playlist ended: the next round is a first one.
    if (target.state === 'idle' || (command.type === 'select' && startsRow)) {
      laterRoundRows = undefined;
    }
    if (
      previousFrom === undefined ||
      (previousFrom?.queueItemId === target.queueItemId &&
        previousFrom?.youtubeSubIndex === target.youtubeSubIndex)
    ) {
      delete this.activeRoom.previousWalk;
    } else {
      this.activeRoom.previousWalk = { revision: target.revision, origin: previousFrom };
    }
    if (laterRoundRows?.length) this.activeRoom.laterRoundRows = laterRoundRows;
    else delete this.activeRoom.laterRoundRows;
    if (keepsPreparingCommand && preparingCommand?.status === 'pending') {
      this.completeDeveloperCommand(preparingCommand, 'applied', 'applied', nowMs);
    }
    return requiresPrepare
      ? this.preparePlaybackTransition(target, nowMs, developerCommandId, {
          timingMode,
          videoStartIndex,
        })
      : this.directPlaybackCommit(target, nowMs, developerCommandId, videoStartIndex);
  }

  decommissionPurgeAfterMs(nowMs: number) {
    const presignTtlMs =
      configuredNumber(this.env.PRESIGN_TTL_SECONDS, PRESIGN_TTL_SECONDS, 60, 3600) * 1000;
    let purgeAfterMs = nowMs + presignTtlMs + 5_000;
    for (const asset of Object.values(this.activeRoom.assets || {})) {
      if (isSafeInteger(asset.expiresAtMs)) {
        purgeAfterMs = Math.max(purgeAfterMs, asset.expiresAtMs + 5_000);
      }
      if (isSafeInteger(asset.uploadExpiresAtMs)) {
        purgeAfterMs = Math.max(purgeAfterMs, asset.uploadExpiresAtMs + 5_000);
      }
      if (isSafeInteger(asset.stagingCleanupAfterMs)) {
        purgeAfterMs = Math.max(purgeAfterMs, asset.stagingCleanupAfterMs);
      }
    }
    for (const tombstone of Object.values(this.activeRoom.stagingTombstones || {})) {
      if (isSafeInteger(tombstone.cleanupAfterMs)) {
        purgeAfterMs = Math.max(purgeAfterMs, tombstone.cleanupAfterMs);
      }
    }
    return purgeAfterMs;
  }

  decommissionFinalEmptyWindowMs() {
    return (
      configuredNumber(
        this.env.DECOMMISSION_FINAL_EMPTY_WINDOW_SECONDS,
        DECOMMISSION_FINAL_EMPTY_WINDOW_SECONDS,
        60,
        24 * 60 * 60,
      ) * 1000
    );
  }

  /** Every failed cleanup below is only retried; the log says which one. */
  private decommissionStepFailed(
    step: ProRoomDiagnosticEventReason<'decommission_failure'>,
  ): false {
    this.recordDiagnostic('decommission_failure', { reason: step });
    return false;
  }

  async purgeDecommissionedMediaPrefix() {
    if ((await readServiceMaintenance(this.env)).enabled) return { ok: false, deletedAny: false };
    const bucket = this.env.PRO_MEDIA_BUCKET;
    if (!bucket || typeof bucket.list !== 'function' || typeof bucket.delete !== 'function') {
      this.decommissionStepFailed('media');
      return { ok: false, deletedAny: false };
    }
    const prefix = `${proRoomMediaPrefix(this.activeRoom.roomCode, this.activeRoom.roomGeneration)}/`;
    let deletedAny = false;
    try {
      // Re-read the first page after every batch. Deleting while following an
      // old cursor can skip keys when the listing contracts underneath it.
      for (let round = 0; round < 32; round += 1) {
        if ((await readServiceMaintenance(this.env)).enabled) {
          return { ok: false, deletedAny };
        }
        const page = await bucket.list({ prefix, limit: 1000 });
        const keys = r2ListObjectKeys(page);
        if (keys.length === 0) return { ok: true, deletedAny };
        deletedAny = true;
        await bucket.delete(keys);
      }
      // Every round deleted a batch, so this is progress: the retry continues.
      return { ok: false, deletedAny };
    } catch {
      this.decommissionStepFailed('media');
      return { ok: false, deletedAny };
    }
  }

  async decommissionSignaling(requestId: string) {
    if ((await readServiceMaintenance(this.env)).enabled) return false;
    const namespace = this.env.PRO_SIGNALING_ROOMS;
    if (!namespace || typeof namespace.idFromName !== 'function')
      return this.decommissionStepFailed('signaling');
    try {
      const stub = namespace.get(
        namespace.idFromName(
          proRoomObjectName(this.activeRoom.roomCode, this.activeRoom.roomGeneration),
        ),
      );
      const { response, bytes } = await fetchWithDeadline(
        (boundedRequest) => stub.fetch(boundedRequest),
        new Request('https://signaling.internal' + roomServiceRoutes.decommission, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'x-mxqr-pro-room-code': this.activeRoom.roomCode,
            ...proRoomGenerationWireHeaders(this.activeRoom.roomGeneration),
          },
          body: JSON.stringify({
            roomCode: this.activeRoom.roomCode,
            ...proRoomGenerationWireFields(this.activeRoom.roomGeneration),
            requestId,
          }),
        }),
        INTERNAL_SERVICE_RESPONSE_TIMEOUT_MS,
      );
      const payload = parseInternalJsonResponse(bytes);
      if (response.status === 503 && payload?.error === 'SERVICE_MAINTENANCE') return false;
      return (
        (response.ok &&
          payload?.ok === true &&
          payload.roomCode === this.activeRoom.roomCode &&
          responseRoomGenerationMatches(payload, this.activeRoom.roomGeneration) &&
          payload.status === 'decommissioned') ||
        this.decommissionStepFailed('signaling')
      );
    } catch {
      return this.decommissionStepFailed('signaling');
    }
  }

  async deleteDeveloperRoomData(requestId: string, nowMs = Date.now()) {
    if ((await readServiceMaintenance(this.env)).enabled) return false;
    const db = this.env.DEVELOPER_API_DB;
    if (!db?.prepare) return this.decommissionStepFailed('developer_data');
    try {
      // Generation-scoped authorization fences allow a public room number to
      // be reused without ever reviving credentials from this incarnation.
      await db
        .prepare(
          `INSERT INTO mxqr_developer_api_room_generation_tombstones
            (room_code, room_generation, request_id, decommissioned_at)
           VALUES (?1, ?2, ?3, ?4)
           ON CONFLICT(room_code, room_generation) DO UPDATE SET
             request_id = excluded.request_id,
             decommissioned_at = MIN(
               mxqr_developer_api_room_generation_tombstones.decommissioned_at,
               excluded.decommissioned_at
             )`,
        )
        .bind(this.activeRoom.roomCode, this.activeRoom.roomGeneration, requestId, nowMs)
        .run();
      for (const table of [
        'mxqr_developer_api_keys',
        'mxqr_developer_api_audit',
        'mxqr_developer_api_admin_audit',
        'mxqr_developer_api_room_authority_fences',
      ]) {
        await db
          .prepare(
            `DELETE FROM ${table}
             WHERE room_code = ?1 AND room_generation = ?2`,
          )
          .bind(this.activeRoom.roomCode, this.activeRoom.roomGeneration)
          .run();
      }
      const remainingFence = await db
        .prepare(
          `SELECT 1 AS present
             FROM mxqr_developer_api_room_authority_fences
            WHERE room_code = ?1 AND room_generation = ?2
            LIMIT 1`,
        )
        .bind(this.activeRoom.roomCode, this.activeRoom.roomGeneration)
        .all();
      if ((remainingFence?.results || []).length > 0)
        return this.decommissionStepFailed('developer_data');
      return true;
    } catch {
      return this.decommissionStepFailed('developer_data');
    }
  }

  async clearDeveloperRoomLimiter(requestId: string) {
    if ((await readServiceMaintenance(this.env)).enabled) return false;
    const namespace = this.env.DEVELOPER_API_LIMITERS;
    if (!namespace || typeof namespace.idFromName !== 'function')
      return this.decommissionStepFailed('developer_limiter');
    try {
      const limiterName = `room:${proRoomObjectName(this.activeRoom.roomCode, this.activeRoom.roomGeneration)}`;
      const stub = namespace.get(namespace.idFromName(limiterName));
      const { response, bytes } = await fetchWithDeadline(
        (boundedRequest) => stub.fetch(boundedRequest),
        new Request('https://developer-api.internal' + roomServiceRoutes.decommission, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'x-mxqr-pro-room-code': this.activeRoom.roomCode,
            ...proRoomGenerationWireHeaders(this.activeRoom.roomGeneration),
          },
          body: JSON.stringify({
            roomCode: this.activeRoom.roomCode,
            ...proRoomGenerationWireFields(this.activeRoom.roomGeneration),
            requestId,
          }),
        }),
        INTERNAL_SERVICE_RESPONSE_TIMEOUT_MS,
      );
      const payload = parseInternalJsonResponse(bytes);
      if (response.status === 503 && payload?.error === 'SERVICE_MAINTENANCE') return false;
      return (
        (response.ok &&
          payload?.ok === true &&
          payload.roomCode === this.activeRoom.roomCode &&
          responseRoomGenerationMatches(payload, this.activeRoom.roomGeneration)) ||
        this.decommissionStepFailed('developer_limiter')
      );
    } catch {
      return this.decommissionStepFailed('developer_limiter');
    }
  }

  async markRegistryDecommissioned(nowMs: number) {
    if ((await readServiceMaintenance(this.env)).enabled) return false;
    const db = this.env.MUSIXQUARE_ADMIN_DB || this.env.ADMIN_METRICS_DB || null;
    if (!db?.prepare) return this.decommissionStepFailed('registry');
    try {
      await db
        .prepare(
          `INSERT OR IGNORE INTO mxqr_pro_room_generation_history
            (room_code, room_generation, status, decommissioned_at, request_id)
           VALUES (?1, ?2, 'decommissioned', ?3, ?4)`,
        )
        .bind(
          this.activeRoom.roomCode,
          this.activeRoom.roomGeneration,
          nowMs,
          this.activeRoom.decommission?.requestId || null,
        )
        .run();
      await db
        .prepare(
          `UPDATE mxqr_pro_room_registry
           SET label = 'Decommissioned PRO room',
               status = 'decommissioned',
               suspension_reason = NULL,
               activation_state = 'unactivated',
               updated_at = ?3
           WHERE room_code = ?1 AND room_generation = ?2`,
        )
        .bind(this.activeRoom.roomCode, this.activeRoom.roomGeneration, nowMs)
        .run();
      const statement = db
        .prepare(
          `SELECT status, room_generation FROM mxqr_pro_room_registry
           WHERE room_code = ?1 LIMIT 1`,
        )
        .bind(this.activeRoom.roomCode);
      const row =
        typeof statement.first === 'function'
          ? await statement.first()
          : (await statement.all())?.results?.[0] || null;
      const currentGeneration = Number(row?.room_generation);
      return (
        (currentGeneration === this.activeRoom.roomGeneration &&
          row?.status === 'decommissioned') ||
        (isProRoomGeneration(currentGeneration) &&
          currentGeneration > this.activeRoom.roomGeneration) ||
        this.decommissionStepFailed('registry')
      );
    } catch {
      return this.decommissionStepFailed('registry');
    }
  }

  async retireAccountReverseEdge() {
    if ((await readServiceMaintenance(this.env)).enabled) return false;
    const db = this.env.MUSIXQUARE_AUTH_DB;
    // Decommission admission requires this production binding. Keep the guard
    // here as a fail-closed defense for rolling or malformed deployments.
    if (!db?.prepare) return this.decommissionStepFailed('account_link');
    const roomCode = this.activeRoom.roomCode;
    const roomGeneration = this.activeRoom.roomGeneration;
    try {
      await db
        .prepare(
          `DELETE FROM mxqr_account_pro_room_generations
            WHERE room_code = ?1 AND room_generation = ?2`,
        )
        .bind(roomCode, roomGeneration)
        .run();
      return true;
    } catch {
      return this.decommissionStepFailed('account_link');
    }
  }

  async maintainDecommissionedTombstone(nowMs = Date.now()) {
    if (this.activeRoom.status !== 'decommissioned' || !this.activeRoom.decommission) return false;
    const requestId = this.activeRoom.decommission.requestId;
    const media = await this.purgeDecommissionedMediaPrefix();
    const signaling = await this.decommissionSignaling(requestId);
    const developerData = await this.deleteDeveloperRoomData(requestId, nowMs);
    const developerLimiter = await this.clearDeveloperRoomLimiter(requestId);
    const registry = await this.markRegistryDecommissioned(nowMs);
    // Marking the registry first closes new account-link preflights. The
    // idempotent exact-edge deletion then drains every request that passed its
    // preflight just before the status transition.
    const accountReverseEdge = await this.retireAccountReverseEdge();
    const repaired =
      media.ok && signaling && developerData && developerLimiter && accountReverseEdge && registry;
    this.activeRoom.decommission.maintenanceAtMs =
      nowMs + (repaired ? DECOMMISSION_TOMBSTONE_MAINTENANCE_MS : DECOMMISSION_RETRY_MS);
    await this.persist();
    return repaired;
  }

  async continueDecommission(nowMs = Date.now()) {
    if (this.activeRoom.status !== 'decommissioning' || !this.activeRoom.decommission) {
      return this.activeRoom.status === 'decommissioned';
    }
    const job = this.activeRoom.decommission;
    if (!isSafeInteger(job.purgeAfterMs)) return false;
    const purgeAfterMs = job.purgeAfterMs;

    if (!job.signalingCleared) {
      job.signalingCleared = await this.decommissionSignaling(job.requestId);
    }
    if (!job.initialSweepCompleted) {
      job.initialSweepCompleted = (await this.purgeDecommissionedMediaPrefix()).ok;
    }
    if (!job.developerDataCleared) {
      job.developerDataCleared = await this.deleteDeveloperRoomData(job.requestId, nowMs);
    }
    if (!job.developerLimiterCleared) {
      job.developerLimiterCleared = await this.clearDeveloperRoomLimiter(job.requestId);
    }

    if (nowMs < purgeAfterMs) {
      job.retryAtMs =
        job.signalingCleared &&
        job.initialSweepCompleted &&
        job.developerDataCleared &&
        job.developerLimiterCleared
          ? purgeAfterMs
          : Math.min(purgeAfterMs, nowMs + DECOMMISSION_RETRY_MS);
      await this.persist();
      return false;
    }

    // Repeat every externally writable cleanup after the URL-expiry fence.
    // Requests that authenticated just before decommission may otherwise
    // finish after the initial pass and recreate audit/limiter state.
    const finalSweep = await this.purgeDecommissionedMediaPrefix();
    job.developerDataCleared = await this.deleteDeveloperRoomData(job.requestId, nowMs);
    job.developerLimiterCleared = await this.clearDeveloperRoomLimiter(job.requestId);
    job.signalingCleared = await this.decommissionSignaling(job.requestId);
    if (
      !job.signalingCleared ||
      !job.developerDataCleared ||
      !job.developerLimiterCleared ||
      !finalSweep.ok
    ) {
      job.finalEmptySinceMs = null;
      job.retryAtMs = nowMs + DECOMMISSION_RETRY_MS;
      await this.persist();
      return false;
    }
    if (finalSweep.deletedAny || !isSafeInteger(job.finalEmptySinceMs)) {
      job.finalEmptySinceMs = nowMs;
    }
    const finalEmptySinceMs = isSafeInteger(job.finalEmptySinceMs) ? job.finalEmptySinceMs : nowMs;
    const finalEmptyAtMs = finalEmptySinceMs + this.decommissionFinalEmptyWindowMs();
    if (nowMs < finalEmptyAtMs) {
      job.retryAtMs = Math.min(finalEmptyAtMs, nowMs + DECOMMISSION_RETRY_MS);
      await this.persist();
      return false;
    }
    if (!(await this.markRegistryDecommissioned(nowMs))) {
      job.retryAtMs = nowMs + DECOMMISSION_RETRY_MS;
      await this.persist();
      return false;
    }
    if (!(await this.retireAccountReverseEdge())) {
      job.retryAtMs = nowMs + DECOMMISSION_RETRY_MS;
      await this.persist();
      return false;
    }

    this.activeRoom.status = 'decommissioned';
    this.activeRoom.decommission = {
      requestId: job.requestId,
      startedAtMs: job.startedAtMs,
      completedAtMs: nowMs,
      maintenanceAtMs: nowMs + DECOMMISSION_TOMBSTONE_MAINTENANCE_MS,
    };
    await this.persist();
    return true;
  }

  async handleInternalDecommission(request: Request) {
    const parsed = await readJsonBody(request, SMALL_REQUEST_MAX_BYTES);
    if ('error' in parsed) {
      return errorResponse(parsed.error, parsed.status || 400);
    }
    const value = 'value' in parsed ? parsed.value : undefined;
    if (
      !hasExactKeys(value, ['roomCode', 'roomGeneration', 'requestId']) ||
      value.roomCode !== this.activeRoom.roomCode ||
      exactInternalRoomGeneration(request, value) !== this.activeRoom.roomGeneration ||
      !matchesPattern(value.requestId, ADMIN_REQUEST_ID_RE)
    ) {
      return errorResponse('INVALID_REQUEST', 400);
    }
    if (this.activeRoom.status === 'decommissioned') {
      return jsonResponse({
        ok: true,
        roomCode: this.activeRoom.roomCode,
        roomGeneration: this.activeRoom.roomGeneration,
        status: 'decommissioned',
        changed: false,
        completedAtMs: this.activeRoom.decommission?.completedAtMs || null,
      });
    }
    if (this.activeRoom.status === 'decommissioning') {
      const completed = await this.continueDecommission(Date.now());
      return jsonResponse(
        {
          ok: true,
          roomCode: this.activeRoom.roomCode,
          roomGeneration: this.activeRoom.roomGeneration,
          status: completed ? 'decommissioned' : 'decommissioning',
          changed: false,
          purgeAfterMs: this.activeRoom.decommission?.purgeAfterMs || null,
          completedAtMs: this.activeRoom.decommission?.completedAtMs || null,
        },
        completed ? 200 : 202,
      );
    }
    if (
      !this.env.PRO_MEDIA_BUCKET?.list ||
      !this.env.PRO_MEDIA_BUCKET?.delete ||
      !this.env.PRO_SIGNALING_ROOMS?.idFromName ||
      !this.env.DEVELOPER_API_DB?.prepare ||
      !this.env.DEVELOPER_API_LIMITERS?.idFromName ||
      !(this.env.MUSIXQUARE_ADMIN_DB || this.env.ADMIN_METRICS_DB)?.prepare ||
      !this.env.MUSIXQUARE_AUTH_DB?.prepare
    ) {
      return errorResponse('PRO_ROOM_DECOMMISSION_NOT_CONFIGURED', 503);
    }

    const nowMs = Date.now();
    const purgeAfterMs = this.decommissionPurgeAfterMs(nowMs);
    const previousActivationGeneration = Number.isSafeInteger(
      this.activeRoom.activationClaimGeneration,
    )
      ? this.activeRoom.activationClaimGeneration
      : 0;
    const previousAuthEpoch = Number.isSafeInteger(this.activeRoom.authEpoch)
      ? this.activeRoom.authEpoch
      : 0;
    const tombstone = initialRoomState(
      this.activeRoom.roomCode,
      false,
      this.activeRoom.roomGeneration,
    );
    tombstone.status = 'decommissioning';
    tombstone.activationClaimGeneration = Math.min(
      Number.MAX_SAFE_INTEGER,
      previousActivationGeneration + 1,
    );
    tombstone.authEpoch = Math.min(Number.MAX_SAFE_INTEGER, previousAuthEpoch + 1);
    tombstone.decommission = {
      requestId: value.requestId,
      startedAtMs: nowMs,
      purgeAfterMs,
      retryAtMs: nowMs,
      signalingCleared: false,
      initialSweepCompleted: false,
      developerDataCleared: false,
      developerLimiterCleared: false,
      finalEmptySinceMs: null,
    };
    // The first tombstone commit is the irreversible admission fence. If that
    // atomic storage transaction fails, no external cleanup has started yet;
    // restore the exact active in-memory state so a following request cannot
    // continue a decommission job that durable storage never recorded.
    const checkpoint = this.captureInMemoryState();
    this.room = tombstone;
    try {
      await this.persist();
    } catch (error) {
      if (error instanceof RoomStateStorageCommitError) {
        this.restoreInMemoryState(checkpoint);
      }
      throw error;
    }
    const completed = await this.continueDecommission(nowMs);
    return jsonResponse(
      {
        ok: true,
        roomCode: this.activeRoom.roomCode,
        roomGeneration: this.activeRoom.roomGeneration,
        status: completed ? 'decommissioned' : 'decommissioning',
        changed: true,
        purgeAfterMs: this.activeRoom.decommission?.purgeAfterMs || null,
        completedAtMs: this.activeRoom.decommission?.completedAtMs || null,
      },
      completed ? 200 : 202,
    );
  }

  internalAdminStateResponse(changed: boolean) {
    return jsonResponse({
      ok: true,
      roomCode: this.activeRoom.roomCode,
      roomGeneration: this.activeRoom.roomGeneration,
      status: this.activeRoom.status,
      suspensionReason: this.activeRoom.suspensionReason,
      changed,
    });
  }

  async handleInternalStatusProjection(request: Request) {
    const parsed = await readJsonBody(request, SMALL_REQUEST_MAX_BYTES);
    if ('error' in parsed) return errorResponse(parsed.error, parsed.status || 400);
    const body = 'value' in parsed ? parsed.value : undefined;
    if (
      !hasExactKeys(body, ['status', 'suspensionReason', 'roomGeneration']) ||
      exactInternalRoomGeneration(request, body) !== this.activeRoom.roomGeneration
    ) {
      return errorResponse('INVALID_REQUEST', 400);
    }
    const room = this.activeRoom;
    if (
      !room.provisioned ||
      !['unactivated', 'active', 'suspended'].includes(room.status) ||
      body.status !== room.status ||
      body.suspensionReason !== room.suspensionReason
    )
      return errorResponse('PRO_ROOM_STATE_CONFLICT', 409);
    const db = this.env.MUSIXQUARE_ADMIN_DB || this.env.ADMIN_METRICS_DB;
    if (!db?.prepare) return errorResponse('PRO_ROOM_REGISTRY_UNAVAILABLE', 503);
    try {
      // The state comparison and D1 write share the canonical mutation lane.
      // App response delivery order cannot reapply an earlier operational state.
      const result = await db
        .prepare(
          `UPDATE mxqr_pro_room_registry
            SET status = ?3, suspension_reason = ?4,
                activation_state = ?5, updated_at = ?6
          WHERE room_code = ?1 AND room_generation = ?2
            AND status NOT IN ('decommissioning', 'decommissioned')`,
        )
        .bind(
          room.roomCode,
          room.roomGeneration,
          room.status === 'suspended' ? 'suspended' : 'registered',
          room.suspensionReason,
          room.status === 'unactivated' ? 'unactivated' : 'active',
          Date.now(),
        )
        .run();
      if (!isRecord(result) || !isRecord(result.meta) || result.meta.changes !== 1) {
        return errorResponse('PRO_ROOM_STATE_CONFLICT', 409);
      }
      return jsonResponse({
        ok: true,
        projected: true,
        roomCode: room.roomCode,
        roomGeneration: room.roomGeneration,
        status: room.status,
        suspensionReason: room.suspensionReason,
      });
    } catch {
      return errorResponse('PRO_ROOM_REGISTRY_UNAVAILABLE', 503);
    }
  }

  async handleInternalSuspend() {
    if (!this.activeRoom.provisioned) return errorResponse('ROOM_NOT_FOUND', 404);
    if (this.activeRoom.status === 'suspended') return this.internalAdminStateResponse(false);
    if (this.activeRoom.status !== 'active') return errorResponse('ROOM_NOT_ACTIVE', 409);
    const playbackRevisionSteps =
      this.activeRoom.playback.state === 'playing' && this.activeRoom.playback.updatedAtMs > 0
        ? 2
        : 1;
    if (
      this.activeRoom.authEpoch >= Number.MAX_SAFE_INTEGER ||
      this.activeRoom.ownerAuthorityEpoch >= Number.MAX_SAFE_INTEGER ||
      this.activeRoom.revision >= Number.MAX_SAFE_INTEGER ||
      this.activeRoom.presence.revision >= Number.MAX_SAFE_INTEGER ||
      this.activeRoom.presence.coordinatorEpoch >= Number.MAX_SAFE_INTEGER ||
      this.activeRoom.playback.revision > Number.MAX_SAFE_INTEGER - playbackRevisionSteps
    ) {
      return errorResponse('REVISION_EXHAUSTED', 409);
    }

    const nowMs = Date.now();
    this.freezePlayback(nowMs);

    // Suspension is an authorization and control-incarnation fence, not data deletion.
    // Playlist, media assets, PIN, and the owner recovery credential remain in
    // the room while every transient browser/session identity is discarded.
    this.discardTransientMemberAuthority();
    this.activeRoom.sessions = {};
    this.activeRoom.presence.participants = {};
    this.activeRoom.presence.revision += 1;
    this.activeRoom.authEpoch += 1;
    this.activeRoom.ownerAuthorityEpoch += 1;
    this.activeRoom.runtime = 'sleeping';
    this.reconcileSystemAudio(nowMs);
    this.bumpRoomEpoch(nowMs);
    this.activeRoom.status = 'suspended';
    this.activeRoom.suspensionReason = 'operator_suspended';
    this.activeRoom.revision += 1;
    await this.persist();
    this.scheduleServerEvent(this.presenceEvent(), []);
    return this.internalAdminStateResponse(true);
  }

  async handleInternalResume() {
    if (!this.activeRoom.provisioned) return errorResponse('ROOM_NOT_FOUND', 404);
    if (this.activeRoom.status === 'active') return this.internalAdminStateResponse(false);
    if (this.activeRoom.status !== 'suspended') return errorResponse('ROOM_NOT_SUSPENDED', 409);
    if (this.activeRoom.suspensionReason !== 'operator_suspended') {
      return errorResponse('ROOM_OWNER_TRANSFER_REQUIRED', 409);
    }
    if (this.activeRoom.passwordRequired && !this.activeRoom.pin) {
      return errorResponse('ROOM_OWNER_TRANSFER_REQUIRED', 409);
    }
    if (this.activeRoom.revision >= Number.MAX_SAFE_INTEGER) {
      return errorResponse('REVISION_EXHAUSTED', 409);
    }

    // A resumed room is available for fresh PIN authentication only. No old
    // presence, cookie session, control channel, or system-audio lease is revived.
    this.discardTransientMemberAuthority();
    this.activeRoom.sessions = {};
    this.activeRoom.presence.participants = {};
    this.activeRoom.runtime = 'sleeping';
    this.reconcileSystemAudio(Date.now());
    this.activeRoom.status = 'active';
    this.activeRoom.suspensionReason = null;
    this.activeRoom.revision += 1;
    await this.persist();
    return this.internalAdminStateResponse(true);
  }

  removePresence(participantId: string, nowMs: number) {
    const departed = this.activeRoom.presence.participants[participantId];
    if (!departed) return false;
    const departedIncarnationId = departed.presenceIncarnationId;
    delete this.activeRoom.presence.participants[participantId];
    const departedSession = this.activeRoom.sessions[departed.sessionHash];
    if (departedSession?.participantId === participantId) {
      this.renewSession(departedSession, departed.lastSeenAtMs);
    }
    this.reclaimLiveAccountRepresentativeOrdinal(departed);
    this.holdDepartedMemberNumber(departed, nowMs);
    if (
      !departed.accountId &&
      this.activeRoom.anonymousAdministrators?.[departed.memberId] &&
      !Object.values(this.activeRoom.presence.participants).some(
        (participant) => participant.memberId === departed.memberId,
      )
    ) {
      // Anonymous delegation is presence-scoped. Session cookies deliberately
      // outlive a backgrounded tab for resume, but they must not keep an
      // offline administrator visible (or privileged) after the member's last
      // authoritative presence expires/leaves. Authenticated grants remain in
      // accountMembers and are intentionally unaffected.
      this.removeAnonymousAdministrator(departed.memberId);
    }
    this.reconcileSystemAudio(nowMs);
    const remaining = Object.values(this.activeRoom.presence.participants).sort(
      (left, right) =>
        left.joinedAtMs - right.joinedAtMs || left.participantId.localeCompare(right.participantId),
    );
    this.activeRoom.presence.revision += 1;
    if (remaining.length === 0) {
      if (this.activeRoom.pendingPlaybackTransition?.resumeFromSleep === true) {
        this.activeRoom.playback.positionSeconds =
          this.activeRoom.pendingPlaybackTransition.target.positionSeconds;
        this.activeRoom.playback.updatedAtMs = nowMs;
      } else {
        // Nobody is left to prepare a start that was already asked for, so the
        // room sleeps on its target. It would go there too if somebody stayed.
        this.commitPendingPlaybackTransition(nowMs);
        this.freezePlayback(nowMs);
      }
      this.activeRoom.runtime = 'sleeping';
      this.bumpRoomEpoch(nowMs);
    } else {
      const pending = this.activeRoom.pendingPlaybackTransition;
      if (pending?.cohort.includes(departedIncarnationId)) {
        pending.cohort = pending.cohort.filter((value) => value !== departedIncarnationId);
        delete pending.ready[departedIncarnationId];
        if (playbackTransitionCohortIsTerminal(pending)) {
          const committed = this.commitPendingPlaybackTransition(nowMs);
          if (committed?.event) this.scheduleServerEvent(committed.event);
          if (committed?.cancelEvent) this.scheduleServerEvent(committed.cancelEvent);
        }
      }
    }
    this.activeRoom.revision += 1;
    this.scheduleServerEvent(this.presenceEvent());
    return true;
  }

  async ownerTransferPrepareResponse(
    record: OwnershipTransferPending | OwnershipTransferCompleted,
    replayed: boolean,
  ) {
    const secret = String(this.env.PRO_ROOM_ACTIVATION_SECRET || '');
    const commitProof = await ownerTransferCommitProof(this.activeRoom, record, secret);
    if (!constantTimeEqual(await sha256Base64Url(commitProof), record.commitProofHash)) {
      return errorResponse('OWNER_TRANSFER_STATE_INVALID', 409);
    }
    return jsonResponse(
      {
        ok: true,
        roomCode: this.activeRoom.roomCode,
        roomGeneration: this.activeRoom.roomGeneration,
        status: this.activeRoom.status,
        suspensionReason: this.activeRoom.suspensionReason,
        transferId: record.transferId,
        claimGeneration: 'claimGeneration' in record ? record.claimGeneration : null,
        commitProof,
        requestId: record.requestId,
        targetAccountId: record.targetAccountId,
        // The App Worker consumes this field for exact reverse-edge cleanup
        // and must remove it before returning the public facade response.
        previousOwnerAccountId: record.previousOwnerAccountId,
        preparedAtMs: record.preparedAtMs,
        expiresAtMs: record.expiresAtMs,
        committedAtMs: 'committedAtMs' in record ? record.committedAtMs : null,
        replayUntilMs: 'replayUntilMs' in record ? record.replayUntilMs : record.expiresAtMs,
        replayed,
      },
      200,
      { 'cache-control': 'no-store, max-age=0' },
    );
  }

  async restoreCompletedOwnerTransferReplayAuthority(
    record: OwnershipTransferCompleted,
    account: { accountId: string; nickname: string },
    request: Request,
    nowMs: number,
  ) {
    const session = this.activeRoom.sessions[record.sessionTokenHash] || null;
    if (
      this.activeRoom.status !== 'active' ||
      this.activeRoom.suspensionReason !== null ||
      this.activeRoom.ownerAccountId !== record.targetAccountId ||
      this.activeRoom.ownerMemberId !== record.preservedOwnerMemberId ||
      this.activeRoom.authEpoch !== record.authEpoch ||
      this.activeRoom.ownerAuthorityEpoch !== record.ownerAuthorityEpoch ||
      !constantTimeEqual(this.activeRoom.ownerCredentialHash || '', record.ownerCredentialHash) ||
      !session ||
      session.roomGeneration !== this.activeRoom.roomGeneration ||
      session.authEpoch !== this.activeRoom.authEpoch
    ) {
      return errorResponse('OWNER_TRANSFER_COMMIT_SUPERSEDED', 409);
    }
    const participant = this.activeRoom.presence.participants[session.participantId] || null;
    const authorityCurrent =
      session.role === 'owner' &&
      session.accountId === record.targetAccountId &&
      this.accountLeaseEndsAtMs(session) > nowMs;
    const presenceCurrent =
      participant &&
      this.isPresenceCurrent(participant, Date.now()) &&
      participant.sessionHash === record.sessionTokenHash &&
      participant.presenceIncarnationId === session.presenceIncarnationId &&
      participant.memberId === record.preservedOwnerMemberId &&
      participant.accountId === record.targetAccountId &&
      participant.role === 'owner';
    if (authorityCurrent && presenceCurrent) return null;
    if (
      this.activeRoom.revision >= Number.MAX_SAFE_INTEGER ||
      this.activeRoom.presence.revision >= Number.MAX_SAFE_INTEGER ||
      this.activeRoom.presence.coordinatorEpoch >= Number.MAX_SAFE_INTEGER ||
      this.activeRoom.playback.revision >= Number.MAX_SAFE_INTEGER
    ) {
      return errorResponse('REVISION_EXHAUSTED', 409);
    }
    if (participant && participant.sessionHash !== record.sessionTokenHash) {
      return errorResponse('OWNER_TRANSFER_COMMIT_SUPERSEDED', 409);
    }
    if (
      (!participant || !this.isPresenceCurrent(participant, Date.now())) &&
      !this.presenceAdmissionAvailable('owner')
    ) {
      return errorResponse('ROOM_FULL', 409);
    }
    const accountMember = this.prepareOwnerAccountMember(account, nowMs);
    if (!accountMember) return errorResponse('ACCOUNT_MEMBER_CAPACITY_EXCEEDED', 409);
    session.accountId = record.targetAccountId;
    session.accountLeaseExpiresAtMs = this.accountIdentityLeaseExpiresAt(nowMs);
    session.memberId = record.preservedOwnerMemberId;
    session.memberDisplayNumber = 0;
    session.displayName = account.nickname;
    session.role = 'owner';
    this.commitOwnerAccountMember(accountMember);
    if (participant && this.isPresenceCurrent(participant, Date.now())) {
      participant.lastSeenAtMs = nowMs;
      participant.devicePlatform = devicePlatformFromRequest(request);
      this.activeRoom.presence.revision += 1;
      this.activeRoom.revision += 1;
      this.reconcileSystemAudio(nowMs);
      this.scheduleServerEvent(this.presenceEvent());
    } else {
      session.presenceIncarnationId = null;
      if (
        this.joinPresence(
          session,
          record.sessionTokenHash,
          nowMs,
          devicePlatformFromRequest(request),
        ) === null
      ) {
        throw new RoomStateCapacityError();
      }
    }
    await this.persist();
    return null;
  }

  async handleOwnerTransferPrepare(request: Request) {
    const parsed = await this.parseBody(request);
    if (parsed.response) return parsed.response;
    // Owner decision 2026-10-23: a transfer ends with the entry password off,
    // so the link asks for no PIN. The `newPin` that Apps before 9.0.4 sent is
    // refused.
    if (
      !hasExactKeys(parsed.value, ['claimToken', 'requestId']) ||
      typeof parsed.value.claimToken !== 'string' ||
      !matchesPattern(parsed.value.requestId, OWNER_TRANSFER_REQUEST_ID_RE)
    ) {
      return errorResponse('INVALID_REQUEST', 400);
    }
    const claimToken = parsed.value.claimToken;
    const requestId = parsed.value.requestId;
    const activationSecret = String(this.env.PRO_ROOM_ACTIVATION_SECRET || '');
    // The transfer no longer hashes a PIN, but session creation needs the PIN
    // pepper even in an open room. Refuse before PREPARE revokes anything.
    if (
      activationSecret.length < 32 ||
      String(this.env.PRO_ROOM_PIN_PEPPER || '').length < 32 ||
      String(this.env.PRO_ROOM_SESSION_SECRET || '').length < 32
    ) {
      return errorResponse('SERVICE_NOT_CONFIGURED', 503);
    }
    const rateError = await this.applyRateLimit(request, 'owner-transfer', 10, 60 * 60 * 1000);
    if (rateError) return rateError;
    const nowMs = Date.now();
    const inspected = await inspectOwnerTransferClaim(
      claimToken,
      this.activeRoom.roomCode,
      activationSecret,
      nowMs,
    );
    if (!inspected.claim) {
      return errorResponse(inspected.error || 'OWNER_TRANSFER_CLAIM_INVALID', 401);
    }
    const claim = inspected.claim;
    if (claim.roomGeneration !== this.activeRoom.roomGeneration) {
      return errorResponse('OWNER_TRANSFER_CLAIM_INVALID', 401);
    }
    if (this.activeRoom.ownerAuthorityRemoval?.projectionAcked === false) {
      return errorResponse('OWNER_AUTHORITY_PROJECTION_PENDING', 409);
    }
    const nonceHash = await sha256Base64Url(`owner-transfer:${claim.nonce}`);
    const pending = this.activeRoom.pendingOwnershipTransfer;
    const completed = this.activeRoom.completedOwnershipTransfer;
    const matchingRecord =
      pending?.claimNonceHash === nonceHash
        ? pending
        : completed?.claimNonceHash === nonceHash
          ? completed
          : null;
    const consumedClaim = this.activeRoom.consumedOwnershipTransferClaims[nonceHash] || null;
    if (consumedClaim && consumedClaim.requestId !== requestId) {
      return errorResponse('OWNER_TRANSFER_CLAIM_USED', 409);
    }
    if (matchingRecord && matchingRecord.requestId !== requestId) {
      return errorResponse('OWNER_TRANSFER_CLAIM_USED', 409);
    }

    // A completed exact transaction owns a separate short replay receipt.
    // This is the sole exception to claim expiry: it lets the App finish D1
    // reconciliation and return the already-committed deterministic cookies
    // after response loss near the claim deadline. No different request,
    // account, epoch, session, or nonce can enter this branch. A replay is
    // the same request id from the same claim and account.
    if (completed && matchingRecord === completed) {
      if (completed.replayUntilMs <= nowMs) {
        return errorResponse('OWNER_TRANSFER_CLAIM_EXPIRED', 410);
      }
      const asserted = await this.accountAssertion(request);
      if (asserted.response) return asserted.response;
      if (!asserted.account) return errorResponse('ACCOUNT_SESSION_REQUIRED', 401);
      if (claim.targetAccountId !== asserted.account.accountId) {
        return errorResponse('OWNER_TRANSFER_TARGET_ACCOUNT_MISMATCH', 409);
      }
      if (
        matchingRecord.targetAccountId !== asserted.account.accountId ||
        matchingRecord.claimNonceHash !== nonceHash
      ) {
        return errorResponse('OWNER_TRANSFER_CLAIM_USED', 409);
      }
      const restoreError = await this.restoreCompletedOwnerTransferReplayAuthority(
        completed,
        asserted.account,
        request,
        nowMs,
      );
      if (restoreError) return restoreError;
      return this.ownerTransferPrepareResponse(matchingRecord, true);
    }

    // Every non-completed claim keeps one canonical terminal expiry result,
    // before target-account or stale-generation classification.
    if (inspected.expired) return errorResponse('OWNER_TRANSFER_CLAIM_EXPIRED', 410);
    const asserted = await this.accountAssertion(request);
    if (asserted.response) return asserted.response;
    if (!asserted.account) return errorResponse('ACCOUNT_SESSION_REQUIRED', 401);
    if (claim.targetAccountId !== asserted.account.accountId) {
      return errorResponse('OWNER_TRANSFER_TARGET_ACCOUNT_MISMATCH', 409);
    }
    if (matchingRecord) {
      if (
        matchingRecord.targetAccountId !== asserted.account.accountId ||
        matchingRecord.claimNonceHash !== nonceHash
      ) {
        return errorResponse('OWNER_TRANSFER_CLAIM_USED', 409);
      }
      return this.ownerTransferPrepareResponse(matchingRecord, true);
    }
    if (
      this.activeRoom.status === 'active' &&
      this.activeRoom.ownerAccountId === asserted.account.accountId
    ) {
      return errorResponse('OWNER_TRANSFER_TARGET_UNCHANGED', 409);
    }
    if (consumedClaim) return errorResponse('OWNER_TRANSFER_CLAIM_USED', 409);

    if (
      claim.claimGeneration !== this.activeRoom.ownershipTransferClaimGeneration ||
      claim.ownerAuthorityEpoch !== this.activeRoom.ownerAuthorityEpoch
    ) {
      return errorResponse('OWNER_TRANSFER_CLAIM_STALE', 409);
    }
    if (
      this.activeRoom.status !== 'active' &&
      !(
        this.activeRoom.status === 'suspended' &&
        (this.activeRoom.suspensionReason === 'operator_suspended' ||
          this.activeRoom.suspensionReason === 'owner_account_deleted' ||
          this.activeRoom.suspensionReason === 'ownership_transfer_pending')
      )
    ) {
      return errorResponse('OWNER_TRANSFER_UNAVAILABLE', 409);
    }
    if (
      Object.keys(this.activeRoom.consumedOwnershipTransferClaims).length >=
      OWNER_TRANSFER_NONCE_MAX_ITEMS
    ) {
      return errorResponse('OWNER_TRANSFER_CLAIM_CAPACITY_EXCEEDED', 409);
    }
    const playbackRevisionSteps =
      this.activeRoom.playback.state === 'playing' && this.activeRoom.playback.updatedAtMs > 0
        ? 2
        : 1;
    if (
      this.activeRoom.authEpoch >= Number.MAX_SAFE_INTEGER ||
      this.activeRoom.ownerAuthorityEpoch >= Number.MAX_SAFE_INTEGER ||
      this.activeRoom.developerAuthorityEpoch >= Number.MAX_SAFE_INTEGER ||
      this.activeRoom.revision >= Number.MAX_SAFE_INTEGER ||
      this.activeRoom.presence.revision >= Number.MAX_SAFE_INTEGER ||
      this.activeRoom.presence.coordinatorEpoch >= Number.MAX_SAFE_INTEGER ||
      this.activeRoom.playback.revision > Number.MAX_SAFE_INTEGER - playbackRevisionSteps
    ) {
      return errorResponse('REVISION_EXHAUSTED', 409);
    }

    if (!OPAQUE_ID_RE.test(this.activeRoom.ownerMemberId || '')) {
      return errorResponse('OWNER_TRANSFER_OWNER_IDENTITY_INVALID', 409);
    }
    const preservedOwnerMemberId = this.activeRoom.ownerMemberId;
    if (preservedOwnerMemberId === null) {
      return errorResponse('OWNER_TRANSFER_OWNER_IDENTITY_INVALID', 409);
    }
    let reserved: boolean;
    try {
      reserved = await reserveProRoomOwnershipTransferEntitlement(this.env, {
        targetAccountId: asserted.account.accountId,
        roomCode: this.activeRoom.roomCode,
        roomGeneration: this.activeRoom.roomGeneration,
        requestId,
        nowMs,
      });
    } catch {
      return errorResponse('PRO_ROOM_REGISTRY_UNAVAILABLE', 503);
    }
    if (!reserved) return errorResponse('ACCOUNT_PRO_ROOM_LIMIT_REACHED', 409);
    // An unfinished transfer without a previous owner was a return to that
    // owner, or it began in a room without one. Its target then holds the room
    // link that this transfer has to retire.
    const unfinishedTransfer = this.activeRoom.pendingOwnershipTransfer;
    const formerOwnerAccountId =
      unfinishedTransfer?.previousOwnerAccountId ||
      unfinishedTransfer?.targetAccountId ||
      this.activeRoom.ownerAccountId ||
      null;
    // After a transfer that ended unfinished, the room can go back to the
    // account it was taken from. That account keeps its room link then.
    const previousOwnerAccountId =
      formerOwnerAccountId === asserted.account.accountId ? null : formerOwnerAccountId;
    this.freezePlayback(nowMs);
    this.activeRoom.sessions = {};
    this.activeRoom.presence.participants = {};
    this.activeRoom.presence.revision += 1;
    this.activeRoom.accountMembers = {};
    this.activeRoom.anonymousAdministrators = {};
    this.activeRoom.pin = null;
    this.activeRoom.passwordRequired = true;
    this.activeRoom.ownerCredentialHash = null;
    this.activeRoom.ownerAccountId = null;
    this.activeRoom.ownerDisplayName = null;
    this.activeRoom.developerCommands = {};
    this.activeRoom.developerCommandIdempotency = {};
    this.activeRoom.developerMutationIdempotency = {};
    this.activeRoom.authEpoch += 1;
    this.activeRoom.ownerAuthorityEpoch += 1;
    this.activeRoom.developerAuthorityEpoch += 1;
    this.activeRoom.runtime = 'sleeping';
    this.reconcileSystemAudio(nowMs);
    this.bumpRoomEpoch(nowMs);
    this.activeRoom.status = 'suspended';
    this.activeRoom.suspensionReason = 'ownership_transfer_pending';
    this.activeRoom.completedOwnershipTransfer = null;
    const prepared: OwnershipTransferPending = {
      transferId: `transfer_${randomToken(16)}`,
      requestId,
      targetAccountId: asserted.account.accountId,
      targetDisplayName: asserted.account.nickname,
      previousOwnerAccountId,
      preservedOwnerMemberId,
      claimNonceHash: nonceHash,
      claimGeneration: claim.claimGeneration,
      ownerAuthorityEpoch: this.activeRoom.ownerAuthorityEpoch,
      preparedAtMs: nowMs,
      expiresAtMs: claim.exp,
      devicePlatform: devicePlatformFromRequest(request),
      commitProofHash: '',
    };
    const commitProof = await ownerTransferCommitProof(this.activeRoom, prepared, activationSecret);
    prepared.commitProofHash = await sha256Base64Url(commitProof);
    this.activeRoom.pendingOwnershipTransfer = prepared;
    this.activeRoom.consumedOwnershipTransferClaims[nonceHash] = {
      requestId,
      expiresAtMs: claim.exp,
    };
    this.activeRoom.revision += 1;
    await this.persist();
    this.scheduleServerEvent(this.presenceEvent(), []);
    return this.ownerTransferPrepareResponse(prepared, false);
  }

  async ownerTransferCommitResponse(
    receipt: OwnershipTransferCompleted,
    session: RoomSession,
    sessionToken: string,
    ownerToken: string,
    replayed: boolean,
  ) {
    const response = jsonResponse(
      {
        ok: true,
        roomCode: this.activeRoom.roomCode,
        roomGeneration: this.activeRoom.roomGeneration,
        status: this.activeRoom.status,
        suspensionReason: this.activeRoom.suspensionReason,
        transferId: receipt.transferId,
        requestId: receipt.requestId,
        targetAccountId: receipt.targetAccountId,
        previousOwnerAccountId: receipt.previousOwnerAccountId,
        replayed,
        snapshot: publicSnapshot(this.activeRoom, session),
        session: { expiresAtMs: session.expiresAtMs },
      },
      200,
      {
        'cache-control': 'no-store, max-age=0',
        'set-cookie': sessionCookie(
          this.activeRoom.roomCode,
          sessionToken,
          this.sessionTtlSeconds(),
        ),
      },
    );
    response.headers.append('set-cookie', ownerCookie(this.activeRoom.roomCode, ownerToken));
    return response;
  }

  ownerTransferReconcileResponse(receipt: OwnershipTransferCompleted, replayed: boolean) {
    return jsonResponse(
      {
        ok: true,
        roomCode: this.activeRoom.roomCode,
        roomGeneration: this.activeRoom.roomGeneration,
        status: this.activeRoom.status,
        suspensionReason: this.activeRoom.suspensionReason,
        transferId: receipt.transferId,
        requestId: receipt.requestId,
        targetAccountId: receipt.targetAccountId,
        previousOwnerAccountId: receipt.previousOwnerAccountId,
        replayed,
      },
      200,
      { 'cache-control': 'no-store, max-age=0' },
    );
  }

  async handleInternalOwnerTransferCommit(
    request: Request,
    options: OwnerTransferCommitOptions = {},
  ) {
    const reconcile = options.reconcile === true;
    const parsed = await this.parseBody(request, 16 * 1024);
    if (parsed.response) return parsed.response;
    const requiredKeys = reconcile
      ? ['transferId', 'targetAccountId', 'requestId', 'revocationReceipt']
      : ['transferId', 'commitProof', 'targetAccountId', 'requestId', 'revocationReceipt'];
    if (
      !hasExactKeys(parsed.value, requiredKeys, ['roomGeneration']) ||
      exactInternalRoomGeneration(request, parsed.value) !== this.activeRoom.roomGeneration ||
      !matchesPattern(parsed.value.transferId, OWNER_TRANSFER_ID_RE) ||
      (!reconcile && typeof parsed.value.commitProof !== 'string') ||
      !matchesPattern(parsed.value.targetAccountId, ACCOUNT_ID_RE) ||
      !matchesPattern(parsed.value.requestId, OWNER_TRANSFER_REQUEST_ID_RE) ||
      typeof parsed.value.revocationReceipt !== 'string'
    ) {
      return errorResponse('INVALID_REQUEST', 400);
    }
    const transferId = parsed.value.transferId;
    const targetAccountId = parsed.value.targetAccountId;
    const requestId = parsed.value.requestId;
    const revocationReceipt = parsed.value.revocationReceipt;
    const commitProof =
      typeof parsed.value.commitProof === 'string' ? parsed.value.commitProof : null;
    const nowMs = Date.now();
    const activationSecret = String(this.env.PRO_ROOM_ACTIVATION_SECRET || '');
    const sessionSecret = String(this.env.PRO_ROOM_SESSION_SECRET || '');
    const assertionSecret = String(this.env.MXQR_PRO_ROOM_ACCOUNT_ASSERTION_SECRET || '');
    if (activationSecret.length < 32 || sessionSecret.length < 32 || assertionSecret.length < 32) {
      return errorResponse('SERVICE_NOT_CONFIGURED', 503);
    }
    const expected = {
      roomCode: this.activeRoom.roomCode,
      roomGeneration: this.activeRoom.roomGeneration,
      transferId,
      targetAccountId,
      requestId,
    };
    const revocation = await verifyOwnerTransferRevocationReceipt(
      revocationReceipt,
      expected,
      assertionSecret,
      nowMs,
    );
    if (!revocation) return errorResponse('OWNER_TRANSFER_REVOCATION_PROOF_INVALID', 401);
    const matchingRevocationBoundary =
      this.activeRoom.pendingOwnershipTransfer?.transferId === transferId
        ? this.activeRoom.pendingOwnershipTransfer.preparedAtMs
        : this.activeRoom.completedOwnershipTransfer?.transferId === transferId
          ? this.activeRoom.completedOwnershipTransfer.preparedAtMs
          : null;
    if (
      isSafeInteger(matchingRevocationBoundary) &&
      revocation.revokedAtMs < matchingRevocationBoundary
    ) {
      return errorResponse('OWNER_TRANSFER_REVOCATION_PROOF_INVALID', 401);
    }
    const proofHash = reconcile || commitProof === null ? null : await sha256Base64Url(commitProof);
    const completed = this.activeRoom.completedOwnershipTransfer;
    if (completed && completed.transferId === transferId) {
      if (
        completed.requestId !== requestId ||
        completed.targetAccountId !== targetAccountId ||
        (!reconcile &&
          (proofHash === null || !constantTimeEqual(completed.commitProofHash, proofHash)))
      ) {
        return errorResponse('OWNER_TRANSFER_COMMIT_MISMATCH', 409);
      }
      if (reconcile) {
        const expectedProof = await ownerTransferCommitProof(
          this.activeRoom,
          completed,
          activationSecret,
        );
        if (!constantTimeEqual(completed.commitProofHash, await sha256Base64Url(expectedProof))) {
          return errorResponse('OWNER_TRANSFER_COMMIT_MISMATCH', 409);
        }
      }
      if (completed.replayUntilMs <= nowMs) {
        return errorResponse('OWNER_TRANSFER_CLAIM_EXPIRED', 410);
      }
      const sessionToken = await createDeterministicOpaqueCredential(
        sessionSecret,
        `owner-transfer-session:${this.activeRoom.roomCode}:${this.activeRoom.roomGeneration}:${completed.transferId}:${completed.requestId}`,
      );
      const ownerToken = await createDeterministicOpaqueCredential(
        sessionSecret,
        `owner-transfer-owner:${this.activeRoom.roomCode}:${this.activeRoom.roomGeneration}:${completed.transferId}:${completed.requestId}`,
      );
      const [sessionTokenHash, ownerCredentialHash] = await Promise.all([
        sha256Base64Url(sessionToken),
        sha256Base64Url(ownerToken),
      ]);
      const session = this.activeRoom.sessions[sessionTokenHash];
      const participant = session
        ? this.activeRoom.presence.participants[session.participantId] || null
        : null;
      if (
        this.activeRoom.status !== 'active' ||
        this.activeRoom.suspensionReason !== null ||
        this.activeRoom.ownerAccountId !== completed.targetAccountId ||
        this.activeRoom.ownerMemberId !== completed.preservedOwnerMemberId ||
        this.activeRoom.authEpoch !== completed.authEpoch ||
        this.activeRoom.ownerAuthorityEpoch !== completed.ownerAuthorityEpoch ||
        !constantTimeEqual(sessionTokenHash, completed.sessionTokenHash) ||
        !constantTimeEqual(ownerCredentialHash, completed.ownerCredentialHash) ||
        !constantTimeEqual(ownerCredentialHash, this.activeRoom.ownerCredentialHash || '') ||
        !session ||
        session.roomGeneration !== this.activeRoom.roomGeneration ||
        session.authEpoch !== this.activeRoom.authEpoch ||
        session.memberId !== completed.preservedOwnerMemberId ||
        session.accountId !== completed.targetAccountId ||
        session.role !== 'owner' ||
        this.accountLeaseEndsAtMs(session) <= nowMs ||
        !participant ||
        participant.sessionHash !== sessionTokenHash ||
        participant.presenceIncarnationId !== session.presenceIncarnationId ||
        participant.memberId !== completed.preservedOwnerMemberId ||
        participant.accountId !== completed.targetAccountId ||
        participant.role !== 'owner'
      ) {
        return errorResponse('OWNER_TRANSFER_COMMIT_SUPERSEDED', 409);
      }
      return reconcile
        ? this.ownerTransferReconcileResponse(completed, true)
        : this.ownerTransferCommitResponse(completed, session, sessionToken, ownerToken, true);
    }

    const pending = this.activeRoom.pendingOwnershipTransfer;
    if (
      !pending ||
      this.activeRoom.status !== 'suspended' ||
      this.activeRoom.suspensionReason !== 'ownership_transfer_pending'
    ) {
      return errorResponse('OWNER_TRANSFER_NOT_PENDING', 409);
    }
    if (
      pending.transferId !== transferId ||
      pending.requestId !== requestId ||
      pending.targetAccountId !== targetAccountId ||
      (!reconcile && (proofHash === null || !constantTimeEqual(pending.commitProofHash, proofHash)))
    ) {
      return errorResponse('OWNER_TRANSFER_COMMIT_MISMATCH', 409);
    }
    if (pending.expiresAtMs <= nowMs) return errorResponse('OWNER_TRANSFER_CLAIM_EXPIRED', 410);
    if (this.isAccountDeletionTombstoned(pending.targetAccountId, nowMs)) {
      return errorResponse('OWNER_TRANSFER_TARGET_ACCOUNT_DELETED', 409);
    }
    const expectedProof = await ownerTransferCommitProof(
      this.activeRoom,
      pending,
      activationSecret,
    );
    const proofMatches = reconcile
      ? constantTimeEqual(pending.commitProofHash, await sha256Base64Url(expectedProof))
      : commitProof !== null && constantTimeEqual(expectedProof, commitProof);
    if (!proofMatches) {
      return errorResponse('OWNER_TRANSFER_COMMIT_MISMATCH', 409);
    }
    if (
      this.activeRoom.revision >= Number.MAX_SAFE_INTEGER ||
      this.activeRoom.presence.revision >= Number.MAX_SAFE_INTEGER ||
      this.activeRoom.presence.coordinatorEpoch >= Number.MAX_SAFE_INTEGER ||
      this.activeRoom.playback.revision >= Number.MAX_SAFE_INTEGER
    ) {
      return errorResponse('REVISION_EXHAUSTED', 409);
    }

    const sessionToken = await createDeterministicOpaqueCredential(
      sessionSecret,
      `owner-transfer-session:${this.activeRoom.roomCode}:${this.activeRoom.roomGeneration}:${pending.transferId}:${pending.requestId}`,
    );
    const ownerToken = await createDeterministicOpaqueCredential(
      sessionSecret,
      `owner-transfer-owner:${this.activeRoom.roomCode}:${this.activeRoom.roomGeneration}:${pending.transferId}:${pending.requestId}`,
    );
    const [sessionTokenHash, ownerCredentialHash, revocationReceiptHash] = await Promise.all([
      sha256Base64Url(sessionToken),
      sha256Base64Url(ownerToken),
      sha256Base64Url(revocationReceipt),
    ]);
    const session: RoomSession = {
      roomGeneration: this.activeRoom.roomGeneration,
      memberId: pending.preservedOwnerMemberId,
      participantId: `participant_${randomToken(18)}`,
      presenceIncarnationId: null,
      signalingTicketSequence: 0,
      displayName: pending.targetDisplayName,
      memberDisplayNumber: 0,
      accountId: pending.targetAccountId,
      accountLeaseExpiresAtMs: this.accountIdentityLeaseExpiresAt(nowMs),
      role: 'owner',
      authEpoch: this.activeRoom.authEpoch,
      createdAtMs: nowMs,
      expiresAtMs: nowMs + this.sessionTtlSeconds() * 1000,
    };
    // Owner decision 2026-10-23: the new owner starts without an entry
    // password, exactly as if the owner had turned it off, and can turn one
    // on in room settings. A PIN in a record from an earlier PRO Worker is
    // ignored. Nobody is connected here: PREPARE revoked every session.
    this.turnEntryPasswordOff();
    this.activeRoom.ownerMemberId = pending.preservedOwnerMemberId;
    this.activeRoom.ownerAccountId = pending.targetAccountId;
    this.activeRoom.ownerDisplayName = pending.targetDisplayName;
    this.activeRoom.accountMembers = {
      [pending.targetAccountId]: {
        memberId: pending.preservedOwnerMemberId,
        displayName: pending.targetDisplayName,
        displayNumber: 0,
        role: 'owner',
        permissions: clonePermissionSet(OWNER_PERMISSIONS),
        createdAtMs: nowMs,
        updatedAtMs: nowMs,
      },
    };
    this.activeRoom.anonymousAdministrators = {};
    this.activeRoom.sessions = { [sessionTokenHash]: session };
    this.activeRoom.presence.participants = {};
    this.activeRoom.ownerCredentialHash = ownerCredentialHash;
    this.activeRoom.status = 'active';
    this.activeRoom.suspensionReason = null;
    this.activeRoom.runtime = 'sleeping';
    if (this.joinPresence(session, sessionTokenHash, nowMs, pending.devicePlatform) === null) {
      return errorResponse('ROOM_FULL', 409);
    }
    const receipt: OwnershipTransferCompleted = {
      transferId: pending.transferId,
      requestId: pending.requestId,
      targetAccountId: pending.targetAccountId,
      previousOwnerAccountId: pending.previousOwnerAccountId,
      preservedOwnerMemberId: pending.preservedOwnerMemberId,
      claimNonceHash: pending.claimNonceHash,
      commitProofHash: pending.commitProofHash,
      revocationReceiptHash,
      ownerAuthorityEpoch: this.activeRoom.ownerAuthorityEpoch,
      authEpoch: this.activeRoom.authEpoch,
      preparedAtMs: pending.preparedAtMs,
      expiresAtMs: pending.expiresAtMs,
      committedAtMs: nowMs,
      replayUntilMs: nowMs + OWNER_TRANSFER_COMPLETED_REPLAY_TTL_MS,
      sessionTokenHash,
      ownerCredentialHash,
    };
    this.activeRoom.completedOwnershipTransfer = receipt;
    this.activeRoom.pendingOwnershipTransfer = null;
    this.activeRoom.ownerAuthorityRemoval = null;
    await this.persist();
    // A non-empty authoritative snapshot at the transfer's newer compatibility
    // epoch releases the signaling-side owner-deletion admission fence. The
    // existing durable retry path keeps signaling closed if delivery fails.
    this.scheduleServerEvent(this.presenceEvent());
    return reconcile
      ? this.ownerTransferReconcileResponse(receipt, false)
      : this.ownerTransferCommitResponse(receipt, session, sessionToken, ownerToken, false);
  }

  async handleActivation(request: Request) {
    if (this.activeRoom.status !== 'unactivated')
      return errorResponse('ACTIVATION_UNAVAILABLE', 409);
    const rateError = await this.applyRateLimit(request, 'activation', 10, 60 * 60 * 1000);
    if (rateError) return rateError;
    const parsed = await this.parseBody(request);
    if (parsed.response) return parsed.response;
    const body = parsed.value;
    // A room starts without an entry password; the owner can require one later
    // with `POST /pin`. The temporary-PIN body of Apps before 8.8.0 is refused.
    if (!hasExactKeys(body, ['claimToken'], ['ownerName'])) {
      return errorResponse('INVALID_REQUEST', 400);
    }
    const claimToken = body.claimToken;
    const ownerName =
      body.ownerName === undefined
        ? 'Owner'
        : boundedString(body.ownerName, MAX_DISPLAY_NAME_LENGTH);
    if (typeof claimToken !== 'string' || !ownerName || !isSafeVisibleDisplayName(ownerName)) {
      return errorResponse('INVALID_REQUEST', 400);
    }
    const activationSecret = String(this.env.PRO_ROOM_ACTIVATION_SECRET || '');
    const pepper = String(this.env.PRO_ROOM_PIN_PEPPER || '');
    if (
      activationSecret.length < 32 ||
      pepper.length < 32 ||
      String(this.env.PRO_ROOM_SESSION_SECRET || '').length < 32
    ) {
      return errorResponse('SERVICE_NOT_CONFIGURED', 503);
    }
    const nowMs = Date.now();
    const claimValid = await verifyActivationClaim(
      claimToken,
      this.activeRoom.roomCode,
      activationSecret,
      nowMs,
    );
    if (
      !claimValid ||
      claimValid.generation !== this.activeRoom.activationClaimGeneration ||
      claimValid.roomGeneration !== this.activeRoom.roomGeneration
    ) {
      return errorResponse('ACTIVATION_INVALID', 401);
    }

    const asserted = await this.accountAssertion(request);
    if (asserted.response) return asserted.response;
    if (!asserted.account) return errorResponse('ACCOUNT_SESSION_REQUIRED', 401);
    if (
      claimValid.targetAccountId !== undefined &&
      claimValid.targetAccountId !== asserted.account.accountId
    ) {
      return errorResponse('OWNER_ACCOUNT_LINK_CONFLICT', 409);
    }
    let reserved: boolean;
    try {
      reserved = await reserveProRoomActivationEntitlement(this.env, {
        accountId: asserted.account.accountId,
        roomCode: this.activeRoom.roomCode,
        roomGeneration: this.activeRoom.roomGeneration,
        nowMs,
      });
    } catch {
      return errorResponse('PRO_ROOM_REGISTRY_UNAVAILABLE', 503);
    }
    if (!reserved) return errorResponse('ACCOUNT_PRO_ROOM_LIMIT_REACHED', 409);
    this.activeRoom.status = 'active';
    this.activeRoom.suspensionReason = null;
    this.activeRoom.authEpoch = 1;
    // Activation restarts the authentication epoch, so a notice an earlier
    // incarnation stamped with epoch 1 must never describe this room's cookies.
    this.activeRoom.sessionRevocationNotices = {};
    this.activeRoom.ownerAuthorityEpoch = 1;
    this.turnEntryPasswordOff();
    const ownerCredential = await this.createOwnerCredential();
    this.activeRoom.ownerMemberId = this.activeRoom.ownerMemberId || `owner_${randomToken(18)}`;
    const accountMember = this.resolveAccountMember(asserted.account, 'owner', nowMs);
    const created = await this.createSessionRecord(
      'owner',
      accountMember?.displayName || ownerName,
      nowMs,
      this.activeRoom.ownerMemberId,
      accountMember,
    );
    if (!created || !ownerCredential) return errorResponse('SERVICE_NOT_CONFIGURED', 503);
    this.activeRoom.ownerCredentialHash = ownerCredential.hash;
    this.activeRoom.ownerDisplayName = created.session.displayName;
    this.joinPresence(
      created.session,
      created.tokenHash,
      nowMs,
      devicePlatformFromRequest(request),
    );
    await this.persist();
    this.markRegistryActivationActive();
    await finalizeProRoomActivationEntitlement(this.env, {
      accountId: asserted.account.accountId,
      roomCode: this.activeRoom.roomCode,
      roomGeneration: this.activeRoom.roomGeneration,
      nowMs,
    }).catch(() => false);
    const response = jsonResponse(
      {
        snapshot: publicSnapshot(this.activeRoom, created.session),
      },
      200,
      {
        'set-cookie': sessionCookie(
          this.activeRoom.roomCode,
          created.token,
          this.sessionTtlSeconds(),
        ),
      },
    );
    response.headers.append(
      'set-cookie',
      ownerCookie(this.activeRoom.roomCode, ownerCredential.token),
    );
    return response;
  }

  async handleOwnerRecovery(request: Request) {
    if (this.activeRoom.status !== 'active') return errorResponse('RECOVERY_UNAVAILABLE', 409);
    const rateError = await this.applyRateLimit(request, 'owner-recovery', 10, 60 * 60 * 1000);
    if (rateError) return rateError;
    const parsed = await this.parseBody(request);
    if (parsed.response) return parsed.response;
    if (
      !hasExactKeys(parsed.value, ['claimToken']) ||
      typeof parsed.value.claimToken !== 'string'
    ) {
      return errorResponse('INVALID_REQUEST', 400);
    }
    const activationSecret = String(this.env.PRO_ROOM_ACTIVATION_SECRET || '');
    if (
      activationSecret.length < 32 ||
      String(this.env.PRO_ROOM_SESSION_SECRET || '').length < 32
    ) {
      return errorResponse('SERVICE_NOT_CONFIGURED', 503);
    }
    const nowMs = Date.now();
    const asserted = await this.accountAssertion(request);
    if (asserted.response) return asserted.response;
    // Ownership recovery is an account-binding operation, not an anonymous
    // bearer-login escape hatch. A missing assertion must fail before the
    // claim or any existing owner state can be consumed.
    if (!asserted.account) return errorResponse('ACCOUNT_SESSION_REQUIRED', 401);
    const claim = await verifyOwnerRecoveryClaim(
      parsed.value.claimToken,
      this.activeRoom.roomCode,
      activationSecret,
      nowMs,
    );
    if (
      !claim ||
      claim.roomGeneration !== this.activeRoom.roomGeneration ||
      claim.ownerAuthorityEpoch !== this.activeRoom.ownerAuthorityEpoch
    ) {
      return errorResponse('RECOVERY_INVALID', 401);
    }
    const nonceHash = await sha256Base64Url(`owner-recovery:${claim.nonce}`);
    if (this.activeRoom.consumedRecoveryNonces[nonceHash]) {
      return errorResponse('RECOVERY_CLAIM_USED', 409);
    }
    if (Object.keys(this.activeRoom.consumedRecoveryNonces).length >= RECOVERY_NONCE_MAX_ITEMS) {
      return errorResponse('RECOVERY_CAPACITY_EXCEEDED', 409);
    }

    // Validate the recovery claim before exposing whether this room is linked
    // to another account. A valid claim still cannot transfer a linked room,
    // and every account-capacity check remains non-mutating so the same claim
    // can be retried after the operator resolves the account condition.
    if (
      !ACCOUNT_ID_RE.test(this.activeRoom.ownerAccountId || '') ||
      this.activeRoom.ownerAccountId !== asserted.account.accountId
    ) {
      return errorResponse('OWNER_ACCOUNT_LINK_CONFLICT', 409);
    }
    const accountMember = this.prepareOwnerAccountMember(asserted.account, nowMs);
    if (!accountMember) return errorResponse('ACCOUNT_MEMBER_CAPACITY_EXCEEDED', 409);
    const ownerCredential = await this.createOwnerCredential();
    if (!ownerCredential) return errorResponse('SERVICE_NOT_CONFIGURED', 503);
    if (this.activeRoom.ownerAuthorityEpoch >= Number.MAX_SAFE_INTEGER) {
      return errorResponse('REVISION_EXHAUSTED', 409);
    }

    // The recovery page can be opened from a browser that is already present
    // as an ordinary room member. Its response replaces that browser's
    // session cookie, so retire the superseded physical session now instead
    // of leaving an unreachable owner presence behind until TTL expiry. Other
    // devices of the same proven account remain live and are upgraded below.
    const recoveringSession = await this.authenticate(request);
    const remainingPresence = Object.values(this.activeRoom.presence.participants).filter(
      (participant) =>
        this.isPresenceCurrent(participant, Date.now()) &&
        participant.sessionHash !== recoveringSession?.tokenHash &&
        this.activeRoom.sessions[participant.sessionHash]?.role !== 'owner',
    ).length;
    // Recovery replaces the caller and prior owner sessions. Reserve that
    // resulting live slot before consuming the claim or revoking credentials.
    if (remainingPresence >= PRESENCE_MAX_ITEMS) return errorResponse('ROOM_FULL', 409);
    if (recoveringSession) {
      this.removePresence(recoveringSession.session.participantId, nowMs);
      this.removeSessionRecord(recoveringSession.tokenHash);
    }
    for (const [tokenHash, session] of Object.entries(this.activeRoom.sessions)) {
      if (session.role !== 'owner') continue;
      this.removePresence(session.participantId, nowMs);
      this.removeSessionRecord(tokenHash);
    }
    const created = await this.createSessionRecord(
      'owner',
      accountMember.displayName,
      nowMs,
      this.activeRoom.ownerMemberId,
      accountMember,
    );
    if (!created) return errorResponse('SERVICE_NOT_CONFIGURED', 503);
    this.commitOwnerAccountMember(accountMember);
    this.activeRoom.ownerAuthorityEpoch += 1;
    this.activeRoom.ownerCredentialHash = ownerCredential.hash;
    this.activeRoom.ownerDisplayName = created.session.displayName;
    this.activeRoom.consumedRecoveryNonces[nonceHash] = claim.exp;
    this.joinPresence(
      created.session,
      created.tokenHash,
      nowMs,
      devicePlatformFromRequest(request),
    );
    await this.persist();
    const response = jsonResponse(
      {
        snapshot: publicSnapshot(this.activeRoom, created.session),
      },
      200,
      {
        'set-cookie': sessionCookie(
          this.activeRoom.roomCode,
          created.token,
          this.sessionTtlSeconds(),
        ),
      },
    );
    response.headers.append(
      'set-cookie',
      ownerCookie(this.activeRoom.roomCode, ownerCredential.token),
    );
    return response;
  }

  async handleCreateSession(request: Request) {
    if (this.activeRoom.status === 'unactivated') return errorResponse('ACTIVATION_REQUIRED', 409);
    if (this.activeRoom.status === 'suspended') return errorResponse('ROOM_SUSPENDED', 423);
    if (this.activeRoom.status !== 'active') return errorResponse('ROOM_NOT_FOUND', 404);
    const parsed = await this.parseBody(request);
    if (parsed.response) return parsed.response;
    const body = parsed.value;
    if (!isRecord(body)) return errorResponse('INVALID_REQUEST', 400);
    // Every App since 2026-08 sends an opaque `requestId`, and a PIN only when
    // one was entered. The one-field `{pin}` body of earlier Apps, which had
    // no exactly-once replay, is refused.
    if (!hasExactKeys(body, ['requestId'], ['pin'])) return errorResponse('INVALID_REQUEST', 400);
    const pin = typeof body.pin === 'string' ? body.pin : null;
    const requestId = body.requestId;
    if (
      (body.pin !== undefined && (pin === null || !PIN_RE.test(pin))) ||
      typeof requestId !== 'string' ||
      !IDEMPOTENCY_KEY_RE.test(requestId)
    ) {
      return errorResponse('INVALID_REQUEST', 400);
    }
    const pepper = String(this.env.PRO_ROOM_PIN_PEPPER || '');
    const sessionSecret = String(this.env.PRO_ROOM_SESSION_SECRET || '');
    if (pepper.length < 32 || sessionSecret.length < 32) {
      return errorResponse('SERVICE_NOT_CONFIGURED', 503);
    }
    const nowMs = Date.now();
    const asserted = await this.accountAssertion(request);
    if (asserted.response) return asserted.response;
    const ownerCredential = await this.hasOwnerCredential(request);
    const verifiedOwnerAccount = Boolean(
      asserted.account && this.activeRoom.ownerAccountId === asserted.account.accountId,
    );
    const actorHint = request.headers.get(PRO_ROOM_SESSION_ACTOR_HEADER) || '';
    // The App facade derives this stable, authority-free actor from the
    // room-scoped 192-bit client requestId before optional account lookup.
    // A newly issued session cookie or recovered account assertion must
    // never change idempotency scope after an outcome-unknown response.
    const actorIdentity = PRO_ROOM_SESSION_ACTOR_RE.test(actorHint)
      ? `facade:${actorHint}`
      : `network:${request.headers.get('x-mxqr-pro-ip-hash') || 'internal-test'}`;
    const actorHash = await sha256Base64Url(actorIdentity);
    const scope = `session-create:${actorHash}`;
    const fingerprint = await hmacBase64Url(
      sessionSecret,
      `${SESSION_FINGERPRINT_PURPOSE}\u0000${scope}\u0000${JSON.stringify({
        pin,
        requestId,
      })}`,
    );
    const credentialContext = [
      SESSION_CREATION_PURPOSE,
      this.activeRoom.roomCode,
      String(this.activeRoom.roomGeneration),
      scope,
      requestId,
      fingerprint,
    ].join('\u0000');
    const deterministicToken = await createDeterministicOpaqueCredential(
      sessionSecret,
      credentialContext,
    );
    const deterministicTokenHash = await sha256Base64Url(deterministicToken);
    const existingReceipt = this.idempotencyRecord(scope, requestId);
    if (existingReceipt) {
      if (!constantTimeEqual(existingReceipt.fingerprint || '', fingerprint)) {
        return errorResponse('IDEMPOTENCY_CONFLICT', 409);
      }
      const receiptTokenHash = existingReceipt.tokenHash;
      const receiptParticipantId = existingReceipt.participantId;
      if (
        existingReceipt.kind !== 'session-create' ||
        existingReceipt.status !== 200 ||
        typeof receiptTokenHash !== 'string' ||
        !SHA256_RE.test(receiptTokenHash) ||
        typeof receiptParticipantId !== 'string' ||
        !OPAQUE_ID_RE.test(receiptParticipantId)
      ) {
        return errorResponse('ROOM_STATE_INVALID', 503);
      }
      const replaySession = this.activeRoom.sessions[receiptTokenHash];
      if (
        (replaySession?.accountId && replaySession.accountId !== asserted.account?.accountId) ||
        (replaySession?.role === 'owner' && !replaySession.accountId && !ownerCredential)
      ) {
        // A pending request ID survives response loss, logout and account
        // switches. It is not a replacement for the account proof that
        // admitted an owner or linked member. A syntactic PIN may have been
        // ignored by public admission or the verified-owner bypass too.
        // Legacy unlinked owners also retain their credential requirement;
        // an outcome-unknown request ID must never replace ownership proof.
        return errorResponse('SESSION_REPLAY_UNAVAILABLE', 409);
      }
      if (
        !constantTimeEqual(deterministicTokenHash, receiptTokenHash) ||
        !replaySession ||
        replaySession.participantId !== receiptParticipantId ||
        replaySession.expiresAtMs <= nowMs ||
        replaySession.authEpoch !== this.activeRoom.authEpoch ||
        replaySession.roomGeneration !== this.activeRoom.roomGeneration
      ) {
        // The receipt remains an exactly-once fence until its short TTL ends.
        // Never turn an explicitly closed or capacity-evicted session into a
        // second admission under the same logical request.
        return errorResponse('SESSION_REPLAY_UNAVAILABLE', 409);
      }
      const replayPresence = this.activeRoom.presence.participants[replaySession.participantId];
      if (!replayPresence || !this.isPresenceCurrent(replayPresence, Date.now())) {
        if (
          this.joinPresence(
            replaySession,
            deterministicTokenHash,
            nowMs,
            devicePlatformFromRequest(request),
          ) === null
        ) {
          return errorResponse('ROOM_FULL', 409);
        }
      }
      const signaling = await this.entrySignalingAccess(request, replaySession);
      // A prior storage failure can leave a receipt/session visible in this
      // isolate even though the durable transaction did not commit (for
      // example, a compatibility storage implementation without the outer
      // rollback seam). Converge durability before returning any replayed
      // credential, even when its presence was already resident in memory.
      await this.persist();
      const remainingTtlSeconds = Math.max(
        1,
        Math.ceil((replaySession.expiresAtMs - nowMs) / 1000),
      );
      return jsonResponse(
        {
          snapshot: publicSnapshot(this.activeRoom, replaySession),
          session: { expiresAtMs: replaySession.expiresAtMs },
          ...signaling,
        },
        200,
        {
          'set-cookie': sessionCookie(
            this.activeRoom.roomCode,
            deterministicToken,
            remainingTtlSeconds,
          ),
          ...(replaySession.accountId ? { 'x-mxqr-account-linked': '1' } : {}),
        },
      );
    }

    // The compact receipt intentionally expires before the session. An
    // outcome-unknown retry can therefore arrive after its receipt was
    // pruned while the deterministic credential is still authoritative.
    // Reuse that exact live session and recreate the receipt; overwriting
    // the same tokenHash with a new participant would orphan the prior
    // presence and turn one logical admission into two identities.
    const recoveredSession = this.activeRoom.sessions[deterministicTokenHash];
    if (recoveredSession) {
      if (
        (recoveredSession.accountId &&
          recoveredSession.accountId !== asserted.account?.accountId) ||
        (recoveredSession.role === 'owner' && !recoveredSession.accountId && !ownerCredential)
      ) {
        return errorResponse('SESSION_REPLAY_UNAVAILABLE', 409);
      }
      if (
        !OPAQUE_ID_RE.test(recoveredSession.participantId || '') ||
        recoveredSession.expiresAtMs <= nowMs ||
        recoveredSession.authEpoch !== this.activeRoom.authEpoch ||
        recoveredSession.roomGeneration !== this.activeRoom.roomGeneration
      ) {
        return errorResponse('ROOM_STATE_INVALID', 503);
      }
      const recoveredPresence =
        this.activeRoom.presence.participants[recoveredSession.participantId];
      if (!recoveredPresence || !this.isPresenceCurrent(recoveredPresence, Date.now())) {
        if (
          this.joinPresence(
            recoveredSession,
            deterministicTokenHash,
            nowMs,
            devicePlatformFromRequest(request),
          ) === null
        ) {
          return errorResponse('ROOM_FULL', 409);
        }
      }
      const recoveredRecords = this.reserveIdempotencySlot(
        scope,
        requestId,
        nowMs,
        this.sessionCreateReceiptCapacity(recoveredSession.role),
      );
      recoveredRecords[`${scope}:${requestId}`] = {
        kind: 'session-create',
        fingerprint,
        status: 200,
        tokenHash: deterministicTokenHash,
        participantId: recoveredSession.participantId,
        expiresAtMs: Math.min(
          recoveredSession.expiresAtMs,
          nowMs + SESSION_CREATE_IDEMPOTENCY_TTL_MS,
        ),
      };
      const signaling = await this.entrySignalingAccess(request, recoveredSession);
      await this.persist();
      const remainingTtlSeconds = Math.max(
        1,
        Math.ceil((recoveredSession.expiresAtMs - nowMs) / 1000),
      );
      return jsonResponse(
        {
          snapshot: publicSnapshot(this.activeRoom, recoveredSession),
          session: { expiresAtMs: recoveredSession.expiresAtMs },
          ...signaling,
        },
        200,
        {
          'set-cookie': sessionCookie(
            this.activeRoom.roomCode,
            deterministicToken,
            remainingTtlSeconds,
          ),
          ...(recoveredSession.accountId ? { 'x-mxqr-account-linked': '1' } : {}),
        },
      );
    }
    const role: ProRoomRole =
      (ownerCredential && this.activeRoom.ownerAccountId === null) || verifiedOwnerAccount
        ? 'owner'
        : 'member';
    // Throttle only fresh non-owner admissions. Replays and deterministic
    // recovery returned above, so an outcome-unknown retry never sees a 429
    // (which the browser treats as definitive). Checking before the PIN also
    // keeps a throttled client from spending its PIN-failure budget.
    if (role !== 'owner') {
      const admissionLimited = this.readSessionAdmissionLimit(request, nowMs);
      if (admissionLimited) return admissionLimited;
    }
    if (this.activeRoom.passwordRequired && !verifiedOwnerAccount) {
      if (pin === null) return errorResponse('PIN_REQUIRED', 401);
      const rateError = this.readRateLimit(request, 'pin-failure', PRO_ROOM_PIN_FAILURE_LIMIT);
      if (rateError) return rateError;
      if (!(await verifyPin(pin, this.activeRoom.pin, pepper))) {
        this.recordRateLimitHit(request, 'pin-failure', PRO_ROOM_PIN_FAILURE_WINDOW_MS);
        await this.persist();
        return errorResponse('PIN_INVALID', 401);
      }
    }
    // Decide capacity before any receipt, account member, owner link, display
    // number, or session record is touched, so a full room refuses without
    // side effects (including session-capacity eviction).
    if (!this.presenceAdmissionAvailable(role)) return errorResponse('ROOM_FULL', 409);
    // Capacity is reserved before account/session state is touched, so a full
    // receipt ledger fails closed without a partially admitted identity.
    // Proven owners may use the reserved tail of the session-create ledger.
    const idempotencyRecords = this.reserveIdempotencySlot(
      scope,
      requestId,
      nowMs,
      this.sessionCreateReceiptCapacity(role),
    );
    const accountMember = asserted.account
      ? this.resolveAccountMember(asserted.account, role, nowMs)
      : null;
    if (
      asserted.account &&
      !accountMember &&
      !(role === 'owner' && this.activeRoom.ownerAccountId !== null)
    ) {
      return errorResponse('ACCOUNT_MEMBER_CAPACITY_EXCEEDED', 409);
    }
    const created = await this.createSessionRecord(
      accountMember?.role || role,
      accountMember?.displayName ||
        (role === 'owner'
          ? this.activeRoom.ownerDisplayName || 'Owner'
          : DEFAULT_PEER_DISPLAY_NAME),
      nowMs,
      accountMember?.memberId || (role === 'owner' ? this.activeRoom.ownerMemberId : null),
      accountMember,
      credentialContext,
    );
    if (!created) return errorResponse('SERVICE_NOT_CONFIGURED', 503);
    if (
      this.joinPresence(
        created.session,
        created.tokenHash,
        nowMs,
        devicePlatformFromRequest(request),
      ) === null
    ) {
      this.removeSessionRecord(created.tokenHash);
      return errorResponse('ROOM_FULL', 409);
    }
    idempotencyRecords[`${scope}:${requestId}`] = {
      kind: 'session-create',
      fingerprint,
      status: 200,
      tokenHash: created.tokenHash,
      participantId: created.session.participantId,
      expiresAtMs: Math.min(created.session.expiresAtMs, nowMs + SESSION_CREATE_IDEMPOTENCY_TTL_MS),
    };
    const signaling = await this.entrySignalingAccess(request, created.session);
    await this.persist();
    // Count only a committed admission; a capacity or storage rollback above
    // must not consume the client's budget.
    if (role !== 'owner') this.recordSessionAdmission(request, nowMs);
    return jsonResponse(
      {
        snapshot: publicSnapshot(this.activeRoom, created.session),
        session: { expiresAtMs: created.session.expiresAtMs },
        ...signaling,
      },
      200,
      {
        'set-cookie': sessionCookie(
          this.activeRoom.roomCode,
          created.token,
          this.sessionTtlSeconds(),
        ),
        ...(accountMember ? { 'x-mxqr-account-linked': '1' } : {}),
      },
    );
  }

  async handleGetSnapshot(request: Request) {
    const auth = await this.requireSession(request, { activePresence: true });
    if (auth.response) return auth.response;
    return jsonResponse({
      snapshot: publicSnapshot(this.activeRoom, auth.session),
    });
  }

  async handleAttachCurrentAccount(request: Request) {
    const auth = await this.requireSession(request, { activePresence: true });
    if (auth.response) return auth.response;
    const parsed = await this.parseBody(request, SMALL_REQUEST_MAX_BYTES, false, true);
    if (parsed.response) return parsed.response;
    if (!parsed.empty) return errorResponse('INVALID_REQUEST', 400);
    const asserted = await this.accountAssertion(request);
    if (asserted.response) return asserted.response;
    if (!asserted.account) return errorResponse('ACCOUNT_SESSION_REQUIRED', 401);
    if (auth.session.accountId && auth.session.accountId !== asserted.account.accountId) {
      return errorResponse('SESSION_ACCOUNT_CONFLICT', 409);
    }
    if (
      auth.session.role === 'owner' &&
      this.activeRoom.ownerAccountId &&
      this.activeRoom.ownerAccountId !== asserted.account.accountId
    ) {
      return errorResponse('OWNER_ACCOUNT_LINK_CONFLICT', 409);
    }
    const nowMs = Date.now();
    const existingMember = this.activeRoom.accountMembers?.[asserted.account.accountId] || null;
    const existingParticipant =
      this.activeRoom.presence.participants[auth.session.participantId] || null;
    if (
      auth.session.accountId === asserted.account.accountId &&
      existingMember &&
      existingMember.displayName === asserted.account.nickname &&
      auth.session.memberId === existingMember.memberId &&
      auth.session.memberDisplayNumber === existingMember.displayNumber &&
      auth.session.displayName === existingMember.displayName &&
      auth.session.role === existingMember.role &&
      (!existingParticipant ||
        (existingParticipant.accountId === asserted.account.accountId &&
          existingParticipant.memberId === existingMember.memberId &&
          existingParticipant.memberDisplayNumber === existingMember.displayNumber &&
          existingParticipant.displayName === existingMember.displayName &&
          existingParticipant.role === existingMember.role))
    ) {
      // Account refresh/focus reconciliation may prove the same HttpOnly
      // identity repeatedly. Keep that path revision-idempotent so safety does
      // not turn into a periodic presence broadcast.
      if (
        !isSafeInteger(auth.session.accountLeaseExpiresAtMs) ||
        auth.session.accountLeaseExpiresAtMs <= nowMs + ACCOUNT_IDENTITY_LEASE_RENEW_THRESHOLD_MS
      ) {
        auth.session.accountLeaseExpiresAtMs = this.accountIdentityLeaseExpiresAt(nowMs);
        await this.persist({ retainEarlierAlarm: true });
      }
      return jsonResponse(
        {
          snapshot: publicSnapshot(this.activeRoom, auth.session),
        },
        200,
        {
          'x-mxqr-account-linked': '1',
        },
      );
    }
    const role =
      auth.session.role === 'owner' || this.activeRoom.ownerAccountId === asserted.account.accountId
        ? 'owner'
        : 'member';
    const accountMember = this.resolveAccountMember(asserted.account, role, nowMs, auth.session);
    if (!accountMember) return errorResponse('ACCOUNT_MEMBER_CAPACITY_EXCEEDED', 409);
    const previousAnonymousMemberId = auth.session.accountId ? null : auth.session.memberId;
    if (previousAnonymousMemberId) {
      // An ephemeral anonymous grant must never become a persistent account
      // grant merely because the same tab signs in. The owner can delegate to
      // the newly proven account explicitly after attachment.
      this.removeAnonymousAdministrator(previousAnonymousMemberId);
    }
    auth.session.accountId = accountMember.accountId;
    delete auth.session.detachedAccountMemberId;
    auth.session.memberId = accountMember.memberId;
    auth.session.memberDisplayNumber = accountMember.displayNumber;
    auth.session.displayName = accountMember.displayName;
    auth.session.role = accountMember.role;
    auth.session.accountLeaseExpiresAtMs = this.accountIdentityLeaseExpiresAt(nowMs);
    // An offline grant's historical number may now belong to another member.
    // Keep this admitted device's physical slot (or the account's existing live
    // representative) before projecting the renewed identity into the response.
    if (auth.session.role === 'owner') delete auth.session.peerOrdinal;
    else this.ensureSessionPeerIdentity(auth.session);
    this.syncAccountMemberSessions(
      accountMember.accountId,
      this.activeRoom.accountMembers[accountMember.accountId]!,
    );
    this.activeRoom.presence.revision += 1;
    this.activeRoom.revision += 1;
    await this.persist();
    this.scheduleServerEvent(this.presenceEvent());
    return jsonResponse(
      {
        snapshot: publicSnapshot(this.activeRoom, auth.session),
      },
      200,
      {
        'x-mxqr-account-linked': '1',
      },
    );
  }

  async handleRenewCurrentAccountLease(request: Request) {
    const auth = await this.requireSession(request);
    if (auth.response) return auth.response;
    const parsed = await this.parseBody(request, SMALL_REQUEST_MAX_BYTES, false, true);
    if (parsed.response) return parsed.response;
    if (!parsed.empty) return errorResponse('INVALID_REQUEST', 400);
    const asserted = await this.accountAssertion(request);
    if (asserted.response) return asserted.response;
    if (!asserted.account) return errorResponse('ACCOUNT_SESSION_REQUIRED', 401);
    if (!auth.session.accountId) return errorResponse('ACCOUNT_REATTACH_REQUIRED', 409);
    if (auth.session.accountId !== asserted.account.accountId) {
      return errorResponse('SESSION_ACCOUNT_CONFLICT', 409);
    }
    const member = this.activeRoom.accountMembers?.[auth.session.accountId] || null;
    if (!member || member.memberId !== auth.session.memberId) {
      return errorResponse('ACCOUNT_REATTACH_REQUIRED', 409);
    }

    const nowMs = Date.now();
    if (
      !isSafeInteger(auth.session.accountLeaseExpiresAtMs) ||
      auth.session.accountLeaseExpiresAtMs <= nowMs + ACCOUNT_IDENTITY_LEASE_RENEW_THRESHOLD_MS
    ) {
      auth.session.accountLeaseExpiresAtMs = this.accountIdentityLeaseExpiresAt(nowMs);
      // This endpoint cannot create an account-room relationship and changes no
      // public revision. Keep the durable proof, but avoid moving an
      // already-earlier alarm on every renewal.
      await this.persist({ retainEarlierAlarm: true });
    }
    return jsonResponse({
      ok: true,
      leaseExpiresAtMs: auth.session.accountLeaseExpiresAtMs,
    });
  }

  async handleDetachCurrentAccount(request: Request) {
    // Account logout is independent from transport presence. In particular,
    // a backgrounded tab may have lost its live presence while its resumable
    // room session cookie is still valid. Authenticate that exact cookie, but
    // do not require or revive presence merely to drop account authority.
    const auth = await this.requireSession(request);
    if (auth.response) return auth.response;
    const parsed = await this.parseBody(request, SMALL_REQUEST_MAX_BYTES, false, true);
    if (parsed.response) return parsed.response;
    if (!parsed.empty) return errorResponse('INVALID_REQUEST', 400);
    const detachResponse = (session: RoomSession, participant: PresenceParticipant | null) => {
      const snapshot = participant ? publicSnapshot(this.activeRoom, session) : null;
      return jsonResponse({ ok: true, detached: true, snapshot });
    };

    // Repeated logout/cross-tab reconciliation is deliberately idempotent.
    if (!auth.session.accountId) {
      const participant = this.activeRoom.presence.participants[auth.session.participantId] || null;
      return detachResponse(auth.session, participant);
    }

    const participant = this.activeRoom.presence.participants[auth.session.participantId] || null;
    if (
      this.activeRoom.revision >= Number.MAX_SAFE_INTEGER ||
      (participant && this.activeRoom.presence.revision >= Number.MAX_SAFE_INTEGER)
    ) {
      return errorResponse('REVISION_EXHAUSTED', 409);
    }
    const nowMs = Date.now();
    const detached = this.detachAccountSession(auth.session, nowMs, {
      requireUniqueDisplayNumber: true,
      touchPresence: true,
    });
    if (!detached) return errorResponse('ACCOUNT_DETACH_CAPACITY_EXCEEDED', 409);
    // The account member record (including any persistent delegation) and
    // ownerAccountId intentionally remain untouched. Other devices linked to
    // the same account therefore keep their identity and authority.
    await this.persist();
    if (participant) this.scheduleServerEvent(this.presenceEvent());
    return detachResponse(auth.session, participant);
  }

  async handleEnterPresence(request: Request) {
    const auth = await this.requireSession(request);
    if (auth.response) return auth.response;
    // An entry that names itself gets the same presence on every try. The
    // digest also covers the session, so no other session can ask for it.
    const entryKey = this.readIdempotencyKey(request);
    const entryIncarnationId =
      entryKey === null
        ? undefined
        : `presence_${(await sha256Base64Url(`presence-enter\n${auth.tokenHash}\n${entryKey}`)).slice(0, 24)}`;
    let takeover = false;
    const parsed = await this.parseBody(request, SMALL_REQUEST_MAX_BYTES, false, true);
    if (parsed.response) return parsed.response;
    if (!parsed.empty) {
      if (!hasExactKeys(parsed.value, ['takeover']) || parsed.value.takeover !== true) {
        return errorResponse('INVALID_REQUEST', 400);
      }
      takeover = true;
    }
    const nowMs = Date.now();
    const entered = this.enterPresence(
      auth.session,
      auth.tokenHash,
      nowMs,
      takeover,
      devicePlatformFromRequest(request),
      entryIncarnationId,
      parseProRoomPlayingCheckpoint(request.headers.get(PRO_ROOM_PLAYING_CHECKPOINT_HEADER)),
    );
    if (entered === 'room-full') return errorResponse('ROOM_FULL', 409);
    if (entered === 'active-elsewhere') {
      return errorResponse('PRESENCE_ACTIVE_ELSEWHERE', 409);
    }
    if (entered === 'identity-mismatch') {
      return errorResponse('PRESENCE_IDENTITY_MISMATCH', 409);
    }
    this.renewSession(auth.session, nowMs);
    const signaling = await this.entrySignalingAccess(request, auth.session);
    await this.persist();
    return this.withRenewedSessionCookie(
      jsonResponse({
        snapshot: publicSnapshot(this.activeRoom, auth.session),
        ...signaling,
      }),
      request,
      auth.session,
      nowMs,
    );
  }

  async handleCloseSessionFenced(request: Request) {
    const auth = await this.requireSession(request);
    if (auth.response) return auth.response;
    const parsed = await this.parseBody(request, UNLOAD_CLOSE_REQUEST_MAX_BYTES, true);
    if (parsed.response) return parsed.response;
    const body = parsed.value;
    if (
      !hasExactKeys(body, ['expectedParticipantId', 'expectedPresenceIncarnationId']) ||
      typeof body.expectedParticipantId !== 'string' ||
      !OPAQUE_ID_RE.test(body.expectedParticipantId) ||
      typeof body.expectedPresenceIncarnationId !== 'string' ||
      !OPAQUE_ID_RE.test(body.expectedPresenceIncarnationId)
    ) {
      return errorResponse('INVALID_REQUEST', 400);
    }
    if (
      auth.session.participantId !== body.expectedParticipantId ||
      auth.session.presenceIncarnationId !== body.expectedPresenceIncarnationId
    ) {
      return errorResponse('PRESENCE_IDENTITY_MISMATCH', 409);
    }
    const participant = this.activeRoom.presence.participants[body.expectedParticipantId];
    if (
      participant &&
      (participant.sessionHash !== auth.tokenHash ||
        participant.presenceIncarnationId !== body.expectedPresenceIncarnationId)
    ) {
      return errorResponse('PRESENCE_IDENTITY_MISMATCH', 409);
    }

    // The atomic presence close may already have removed the participant. The
    // session deliberately retains its last incarnation so this second phase
    // can still revoke exactly the server record represented by that cookie,
    // while a newer explicit enter rotates the value and fences this request
    // with a harmless 409.
    this.removePresence(body.expectedParticipantId, Date.now());
    this.removeSessionRecord(auth.tokenHash);
    await this.persist();
    // Do not emit a cookie tombstone here. This response may arrive after a
    // different tab has authenticated again and installed a newer cookie with
    // the same room-scoped name; a delayed Max-Age=0 header would erase that
    // replacement even though the server mutation was correctly fenced to the
    // captured session/incarnation. The exact server-side session is already
    // revoked above, so leaving its now-inert browser token is the safe choice.
    return jsonResponse({ ok: true });
  }

  /**
   * Turn a room's entry password off: the explicit public policy flag, and no
   * PIN record (the state an activation without a PIN also starts in). The
   * owner's room setting and a committed ownership transfer share it; the
   * caller bumps the revision and persists with its own change.
   */
  turnEntryPasswordOff() {
    this.activeRoom.passwordRequired = false;
    this.activeRoom.pin = null;
  }

  async handleChangePin(request: Request) {
    const auth = await this.requireSession(request, { owner: true, activePresence: true });
    if (auth.response) return auth.response;
    const parsed = await this.parseBody(request);
    if (parsed.response) return parsed.response;
    const body = parsed.value;
    if (!hasExactKeys(body, ['pin'], ['existingParticipants'])) {
      return errorResponse('INVALID_REQUEST', 400);
    }
    const requestedPin = body.pin;
    // `existingParticipants` is a choice for setting a PIN only. Without it,
    // enabling or rotating revokes every other session.
    const membershipChoice = Object.prototype.hasOwnProperty.call(body, 'existingParticipants')
      ? body.existingParticipants
      : undefined;
    if (
      membershipChoice !== undefined &&
      (requestedPin === null ||
        (membershipChoice !== 'keep_present' && membershipChoice !== 'revoke_all'))
    ) {
      return errorResponse('INVALID_REQUEST', 400);
    }
    const disabling = requestedPin === null;
    if (!disabling && !matchesPattern(requestedPin, PIN_RE)) {
      return errorResponse('INVALID_REQUEST', 400);
    }
    const result = () =>
      jsonResponse({
        ok: true,
        passwordRequired: this.activeRoom.passwordRequired,
        ...(membershipChoice === undefined ? {} : { existingParticipants: membershipChoice }),
      });
    if (disabling) {
      if (!this.activeRoom.passwordRequired) return result();
      if (this.activeRoom.revision >= Number.MAX_SAFE_INTEGER) {
        return errorResponse('REVISION_EXHAUSTED', 409);
      }
      // Opening admission grants no new authority to existing participants.
      // Preserve their playback/presence; subsequent enabling or rotation
      // revokes dormant sessions, or every other session, below.
      this.turnEntryPasswordOff();
      this.activeRoom.revision += 1;
      await this.persist();
      this.scheduleServerEvent(this.presenceEvent());
      return result();
    }
    const keepPresent = membershipChoice === 'keep_present';
    if (
      this.activeRoom.revision >= Number.MAX_SAFE_INTEGER ||
      (!keepPresent &&
        (this.activeRoom.authEpoch >= Number.MAX_SAFE_INTEGER ||
          this.activeRoom.presence.revision >= Number.MAX_SAFE_INTEGER ||
          this.activeRoom.presence.coordinatorEpoch >= Number.MAX_SAFE_INTEGER ||
          this.activeRoom.playback.revision >= Number.MAX_SAFE_INTEGER))
    ) {
      return errorResponse('REVISION_EXHAUSTED', 409);
    }
    const pepper = String(this.env.PRO_ROOM_PIN_PEPPER || '');
    if (pepper.length < 32) return errorResponse('SERVICE_NOT_CONFIGURED', 503);
    if (typeof requestedPin !== 'string') return errorResponse('INVALID_REQUEST', 400);
    const nextPin = await createPinRecord(requestedPin, pepper);
    // No await may separate this point from the commit below: the kept set
    // and every revocation must describe the same room state. withMutation
    // already serializes room requests across the PBKDF2 await above.
    const nowMs = Date.now();
    const revocationReason: SessionRevocationReason = this.activeRoom.passwordRequired
      ? 'PIN_CHANGED'
      : 'PIN_ENABLED';
    if (keepPresent) {
      return this.commitPinKeepingPresentSessions(auth, nextPin, revocationReason, nowMs, result);
    }
    this.activeRoom.authEpoch += 1;
    this.activeRoom.pin = nextPin;
    this.activeRoom.passwordRequired = true;
    const ownerSession = auth.session;
    ownerSession.authEpoch = this.activeRoom.authEpoch;
    for (const [tokenHash, session] of Object.entries(this.activeRoom.sessions)) {
      if (tokenHash === auth.tokenHash) continue;
      // Stamped with the new epoch, so the notice stays current for exactly
      // the cookies this rotation revoked, the owner's other devices included.
      this.noteSessionRevocation(tokenHash, session, revocationReason, nowMs);
      this.removeSessionRecord(tokenHash);
    }
    // Every session-create receipt now names a revoked session, except the
    // owner's own, whose retry still converges through deterministic recovery
    // at the new epoch. Releasing them lets a venue rejoin with the new PIN
    // immediately instead of waiting out a join flood's receipt TTL; a revoked
    // client's retry falls through to the PIN check. The admission throttle is
    // keyed by authEpoch and resets with this epoch advance; the keep-present
    // choice, which leaves the epoch alone, clears it after its commit.
    this.purgeSessionCreateReceipts();
    // Revoke every other participant atomically. A PIN rotation advances the
    // room-incarnation fence exactly once; no browser gains server authority.
    const ownerParticipant = auth.participant;
    ownerParticipant.lastSeenAtMs = nowMs;
    this.activeRoom.presence.participants = {
      [ownerSession.participantId]: ownerParticipant,
    };
    this.reconcileSystemAudio(nowMs);
    this.activeRoom.presence.revision += 1;
    this.activeRoom.runtime = 'awake';
    this.bumpRoomEpoch(nowMs);
    this.activeRoom.revision += 1;
    await this.persist();
    this.scheduleServerEvent(this.presenceEvent());
    return result();
  }

  /**
   * Enable or rotate the PIN while the people connected now stay. Only a
   * session bound to a presence entry that is live after this request's prune
   * survives; every other cookie (dormant devices of a kept account, dormant
   * controllers and anonymous administrators, the owner's dormant devices,
   * people who left) is revoked and needs the new PIN or verified owner
   * account to come back. The authentication epoch, presence, coordinator,
   * playback, and pending transition are unchanged, so no socket is closed.
   * Revoked member records are cleaned exactly as on any session removal:
   * delegated grants and the identities of kept devices remain.
   */
  async commitPinKeepingPresentSessions(
    auth: ActivePresenceSession,
    nextPin: PinRecord,
    revocationReason: SessionRevocationReason,
    nowMs: number,
    result: () => Response,
  ) {
    const keptSessions = new Set<string>([auth.tokenHash]);
    const keptParticipants = new Set<string>([auth.participant.participantId]);
    for (const participant of Object.values(this.activeRoom.presence.participants)) {
      const session = this.activeRoom.sessions[participant.sessionHash];
      if (
        session &&
        session.participantId === participant.participantId &&
        session.presenceIncarnationId === participant.presenceIncarnationId
      ) {
        keptSessions.add(participant.sessionHash);
        keptParticipants.add(participant.participantId);
      }
    }
    for (const [tokenHash, session] of Object.entries(this.activeRoom.sessions)) {
      if (keptSessions.has(tokenHash)) continue;
      this.noteSessionRevocation(tokenHash, session, revocationReason, nowMs);
      this.removeSessionRecord(tokenHash);
    }
    // A presence entry whose session no longer matches it cannot heartbeat or
    // obtain a ticket. Do not leave it naming a revoked session.
    for (const participant of Object.values(this.activeRoom.presence.participants)) {
      if (!keptParticipants.has(participant.participantId)) {
        this.removePresence(participant.participantId, nowMs);
      }
    }
    this.activeRoom.pin = nextPin;
    this.activeRoom.passwordRequired = true;
    this.activeRoom.revision += 1;
    // Receipts of revoked sessions must fall through to the PIN check. A kept
    // device's retry converges through deterministic recovery, because its
    // session still exists at the unchanged authentication epoch.
    this.purgeSessionCreateReceipts();
    await this.persist();
    // The throttle is keyed by authEpoch, which this choice leaves unchanged.
    // Reset it only after the commit: a rolled-back change must not have
    // cleared the venue's counters.
    this.sessionAdmissionThrottle = null;
    this.scheduleServerEvent(this.presenceEvent());
    return result();
  }

  async handleHeartbeat(request: Request) {
    const auth = await this.requireSession(request, { activePresence: true });
    if (auth.response) return auth.response;
    const parsed = await this.parseBody(request, SMALL_REQUEST_MAX_BYTES, false, true);
    if (parsed.response) return parsed.response;
    const known = parsed.empty ? null : parsed.value;
    if (
      known !== null &&
      (!hasExactKeys(known, [
        'revision',
        'playlistRevision',
        'presenceRevision',
        'playbackRevision',
        'coordinatorEpoch',
      ]) ||
        !isSafeNonNegativeInteger(known.revision) ||
        !isSafeNonNegativeInteger(known.playlistRevision) ||
        !isSafeNonNegativeInteger(known.presenceRevision) ||
        !isSafeNonNegativeInteger(known.playbackRevision) ||
        !isSafeNonNegativeInteger(known.coordinatorEpoch))
    ) {
      return errorResponse('INVALID_REQUEST', 400);
    }
    const nowMs = Date.now();
    const hadPeerOrdinal = Object.prototype.hasOwnProperty.call(auth.session, 'peerOrdinal');
    const previousPeerOrdinal = auth.session.peerOrdinal;
    const previousSessionDisplayName = auth.session.displayName;
    const previousSessionMemberDisplayNumber = auth.session.memberDisplayNumber;
    const previousParticipantDisplayName = auth.participant.displayName;
    const previousParticipantMemberDisplayNumber = auth.participant.memberDisplayNumber;
    const accountMember = auth.session.accountId
      ? this.activeRoom.accountMembers?.[auth.session.accountId]
      : null;
    const previousAccountIdentity = accountMember
      ? { displayNumber: accountMember.displayNumber }
      : null;
    const anonymousAdministrator = !auth.session.accountId
      ? this.activeRoom.anonymousAdministrators?.[auth.session.memberId]
      : null;
    const previousAdministratorIdentity = anonymousAdministrator
      ? {
          displayName: anonymousAdministrator.displayName,
          displayNumber: anonymousAdministrator.displayNumber,
        }
      : null;
    const canonicalPeerIdentity = this.ensureSessionPeerIdentity(auth.session);
    const displayIdentityChanged =
      canonicalPeerIdentity.stateChanged || canonicalPeerIdentity.publicChanged;
    if (
      displayIdentityChanged &&
      (this.activeRoom.revision >= Number.MAX_SAFE_INTEGER ||
        this.activeRoom.presence.revision >= Number.MAX_SAFE_INTEGER)
    ) {
      if (hadPeerOrdinal && previousPeerOrdinal !== undefined) {
        auth.session.peerOrdinal = previousPeerOrdinal;
      } else delete auth.session.peerOrdinal;
      auth.session.displayName = previousSessionDisplayName;
      if (previousSessionMemberDisplayNumber !== undefined) {
        auth.session.memberDisplayNumber = previousSessionMemberDisplayNumber;
      } else {
        delete auth.session.memberDisplayNumber;
      }
      auth.participant.displayName = previousParticipantDisplayName;
      if (previousParticipantMemberDisplayNumber !== undefined) {
        auth.participant.memberDisplayNumber = previousParticipantMemberDisplayNumber;
      } else {
        delete auth.participant.memberDisplayNumber;
      }
      if (accountMember && previousAccountIdentity) {
        accountMember.displayNumber = previousAccountIdentity.displayNumber;
      }
      if (anonymousAdministrator && previousAdministratorIdentity) {
        anonymousAdministrator.displayName = previousAdministratorIdentity.displayName;
        anonymousAdministrator.displayNumber = previousAdministratorIdentity.displayNumber;
      }
      return errorResponse('REVISION_EXHAUSTED', 409);
    }
    if (displayIdentityChanged) {
      this.activeRoom.presence.revision += 1;
      this.activeRoom.revision += 1;
    }
    const previousLastSeenAtMs = this.persistedPresenceLastSeenAtMs.get(
      auth.participant.participantId,
    );
    const nearPersistedExpiry =
      !isSafeInteger(previousLastSeenAtMs) ||
      previousLastSeenAtMs + this.presenceTtlMs() <=
        nowMs + PRESENCE_HEARTBEAT_PERSIST_EXPIRY_GUARD_MS;
    const recoveringUnscheduledHeartbeat =
      this.heartbeatDurabilityDirty && this.pendingHeartbeatFlushGeneration === null;
    auth.participant.lastSeenAtMs = nowMs;
    const sessionRenewed = this.sessionRenewalDue(auth.session, nowMs);
    if (sessionRenewed) this.renewSession(auth.session, nowMs);
    this.heartbeatDurabilityDirty = true;
    const developerCommandsChanged = await this.processDeveloperCommands(nowMs);
    if (
      displayIdentityChanged ||
      canonicalPeerIdentity.stateChanged ||
      developerCommandsChanged ||
      sessionRenewed ||
      nearPersistedExpiry ||
      recoveringUnscheduledHeartbeat ||
      !this.scheduleHeartbeatDurability(nowMs)
    ) {
      await this.persist({ retainEarlierAlarm: true });
    }
    if (displayIdentityChanged) this.scheduleServerEvent(this.presenceEvent());
    const reply = (extra: Record<string, unknown>) => {
      const response = this.systemAudioResponse(extra);
      return sessionRenewed || this.renewedSessionCookieMissing(request, auth.session)
        ? this.withRenewedSessionCookie(response, request, auth.session, nowMs)
        : response;
    };
    // Both replies carry the exact GET /system-audio payload. The 9.0.0 client
    // reads it from every heartbeat instead of polling that resource, which
    // makes this reply the backstop for a lost system-audio invalidation.
    if (
      known !== null &&
      known.revision === this.activeRoom.revision &&
      known.playlistRevision === this.activeRoom.playlistRevision &&
      known.presenceRevision === this.activeRoom.presence.revision &&
      known.playbackRevision === this.activeRoom.playback.revision &&
      known.coordinatorEpoch === this.activeRoom.presence.coordinatorEpoch
    ) {
      return reply({
        notModified: true,
        revision: this.activeRoom.revision,
        playlistRevision: this.activeRoom.playlistRevision,
        presenceRevision: this.activeRoom.presence.revision,
        playbackRevision: this.activeRoom.playback.revision,
        coordinatorEpoch: this.activeRoom.presence.coordinatorEpoch,
      });
    }
    const snapshot = publicSnapshot(this.activeRoom, auth.session);
    if (
      known !== null &&
      known.playlistRevision === this.activeRoom.playlistRevision &&
      request.headers.get(PRO_ROOM_KNOWN_PLAYLIST_HEADER) === '1'
    ) {
      // Playback, volume and people change far more often than the playlist,
      // which is most of a long room's snapshot.
      const { playlist: _playlist, ...snapshotWithoutPlaylist } = snapshot;
      return reply({ snapshotWithoutPlaylist });
    }
    return reply({ snapshot });
  }

  async handleLeavePresence(request: Request) {
    const auth = await this.requireSession(request, { activePresence: true });
    if (auth.response) return auth.response;
    // The App's snapshot parser (schemaVersion 1 and 2 alike) requires an
    // awake snapshot's viewer to remain in its presence list. When other peers
    // remain, return the last internally consistent departing snapshot while
    // persisting the newer server state; the caller is leaving and must not
    // apply a phantom post-leave viewer.
    const departingSnapshot = publicSnapshot(this.activeRoom, auth.session);
    const hadOtherParticipants = Object.keys(this.activeRoom.presence.participants).length > 1;
    this.removePresence(auth.session.participantId, Date.now());
    await this.persist();
    return jsonResponse({
      snapshot: hadOtherParticipants
        ? departingSnapshot
        : publicSnapshot(this.activeRoom, auth.session),
    });
  }

  async handleClosePresence(request: Request) {
    // Keep the cookie session alive so a later tab can resume without asking
    // for the PIN. Only UI-driven explicit leave closes that session.
    const auth = await this.requireSession(request);
    if (auth.response) return auth.response;
    const parsed = await this.parseBody(request, UNLOAD_CLOSE_REQUEST_MAX_BYTES, true);
    if (parsed.response) return parsed.response;
    const body = parsed.value;
    // `baseRevision`, `currentQueueItemId`, and `playback` are optional: the
    // close never reads the browser's playback. The App stops sending them
    // with old-version removal train 3 (9.0.22), but a tab of an earlier App
    // sends them until it reloads, so they stay accepted. When present they
    // are still checked below, and the replay fingerprint covers exactly the
    // fields sent.
    if (
      !hasExactKeys(
        body,
        ['idempotencyKey', 'expectedParticipantId', 'expectedPresenceIncarnationId'],
        ['baseRevision', 'currentQueueItemId', 'playback'],
      ) ||
      typeof body.idempotencyKey !== 'string' ||
      !IDEMPOTENCY_KEY_RE.test(body.idempotencyKey) ||
      typeof body.expectedParticipantId !== 'string' ||
      !OPAQUE_ID_RE.test(body.expectedParticipantId) ||
      typeof body.expectedPresenceIncarnationId !== 'string' ||
      !OPAQUE_ID_RE.test(body.expectedPresenceIncarnationId)
    ) {
      return errorResponse('INVALID_REQUEST', 400);
    }
    if (auth.session.participantId !== body.expectedParticipantId) {
      return errorResponse('PRESENCE_IDENTITY_MISMATCH', 409);
    }

    const key = body.idempotencyKey;
    const mutation = {
      expectedParticipantId: body.expectedParticipantId,
      expectedPresenceIncarnationId: body.expectedPresenceIncarnationId,
      baseRevision: body.baseRevision,
      currentQueueItemId: body.currentQueueItemId,
      playback: body.playback,
    };
    // Scope replay to the captured presence incarnation and exact cookie
    // session. Only the session's latest processed close keeps a receipt and
    // replays; an earlier processed close, like a never-processed old request,
    // names an ended incarnation and is refused below without a state change.
    const scope = `participant:${body.expectedParticipantId}:incarnation:${body.expectedPresenceIncarnationId}:session:${auth.tokenHash}${PRESENCE_CLOSE_IDEMPOTENCY_SCOPE_SUFFIX}`;
    const fingerprint = await this.idempotencyFingerprint(scope, mutation);
    const replay = this.replayIdempotency(scope, key, fingerprint, auth.session, null);
    if (replay) return replay;
    const participant = this.activeRoom.presence.participants[body.expectedParticipantId];
    if (
      !participant ||
      participant.sessionHash !== auth.tokenHash ||
      participant.presenceIncarnationId !== body.expectedPresenceIncarnationId
    ) {
      return errorResponse('PRESENCE_IDENTITY_MISMATCH', 409);
    }
    if (
      body.baseRevision !== undefined &&
      (!isSafeNonNegativeInteger(body.baseRevision) || body.baseRevision > this.activeRoom.revision)
    ) {
      return errorResponse('INVALID_REVISION', 400);
    }

    // Playback is server-authoritative. Pagehide may carry the last locally
    // observed checkpoint, but it is never allowed to overwrite the canonical
    // server clock.
    if (
      body.currentQueueItemId !== undefined &&
      body.currentQueueItemId !== null &&
      !matchesPattern(body.currentQueueItemId, QUEUE_ITEM_ID_RE)
    ) {
      return errorResponse('INVALID_PLAYBACK', 400);
    }
    if (
      body.playback !== undefined &&
      body.playback !== null &&
      typeof body.playback !== 'object'
    ) {
      return errorResponse('INVALID_PLAYBACK', 400);
    }
    const nowMs = Date.now();
    this.removePresence(body.expectedParticipantId, nowMs);
    const responseBody = { ok: true };
    this.storePresenceCloseReceipt(
      auth.tokenHash,
      `${scope}:${key}`,
      fingerprint,
      responseBody,
      nowMs,
    );
    await this.persist();
    return jsonResponse(responseBody);
  }

  async handleKickPresence(request: Request) {
    const auth = await this.requireSession(request, {
      activePresence: true,
      capability: 'members.manage',
    });
    if (auth.response) return auth.response;
    const parsed = await this.parseBody(request, 1024);
    if (parsed.response) return parsed.response;
    // The App names the member. The participant ID that Apps before
    // 2026-07-20 sent is refused.
    if (
      !hasExactKeys(parsed.value, ['targetMemberId']) ||
      !matchesPattern(parsed.value.targetMemberId, OPAQUE_ID_RE)
    ) {
      return errorResponse('INVALID_REQUEST', 400);
    }
    const targetMemberId = parsed.value.targetMemberId;
    const target = Object.values(this.activeRoom.presence.participants).find(
      (participant) => participant.memberId === targetMemberId,
    );
    if (!target) return errorResponse('PARTICIPANT_NOT_FOUND', 404);
    const targetParticipantId = target.participantId;
    const targetSession = this.activeRoom.sessions[target.sessionHash];
    if (!targetSession) return errorResponse('PARTICIPANT_NOT_FOUND', 404);
    if (
      targetParticipantId === auth.session.participantId ||
      targetSession.memberId === auth.session.memberId
    ) {
      return errorResponse('CANNOT_KICK_SELF', 409);
    }
    if (targetSession.role === 'owner') return errorResponse('OWNER_AUTHORITY_IMMUTABLE', 409);
    if (auth.session.role !== 'owner' && targetSession.role === 'controller') {
      return errorResponse('ADMINISTRATOR_TARGET_FORBIDDEN', 403);
    }
    // Member kick revokes delegated authority and removes every live session
    // for that room member. Exact transport removal is `/presence/kick-device`.
    if (targetSession.accountId) {
      const member = this.activeRoom.accountMembers?.[targetSession.accountId];
      if (member?.role === 'controller') {
        member.role = 'member';
        member.permissions = clonePermissionSet(MEMBER_PERMISSIONS);
        member.updatedAtMs = Date.now();
        this.syncAccountMemberSessions(targetSession.accountId, member);
      }
    } else {
      this.removeAnonymousAdministrator(targetSession.memberId);
    }
    // A device whose account check lapsed goes on as an anonymous member, but
    // it entered as this person. Another administrator stays out of reach of
    // an administrator in that form too.
    const lapsedSessions = Object.entries(this.activeRoom.sessions).filter(
      ([tokenHash, session]) =>
        session.detachedAccountMemberId === targetSession.memberId &&
        tokenHash !== auth.tokenHash &&
        session.role !== 'owner' &&
        (session.role !== 'controller' || auth.session.role === 'owner'),
    );
    const memberSessions = [
      ...this.memberSessionRecords(targetSession.memberId),
      ...lapsedSessions,
    ];
    const nowMs = Date.now();
    for (const [tokenHash, session] of memberSessions) {
      // Every device of the member, dormant and lapsed ones included, learns why
      // on its next request or entry instead of silently rejoining a public room.
      this.noteSessionRevocation(tokenHash, session, 'REMOVED', nowMs);
      this.removePresence(session.participantId, nowMs);
      this.removeSessionRecord(tokenHash);
    }
    await this.persist();
    return jsonResponse({
      snapshot: publicSnapshot(this.activeRoom, auth.session),
    });
  }

  async handleKickPhysicalPresence(request: Request) {
    const auth = await this.requireSession(request, {
      activePresence: true,
      capability: 'members.manage',
    });
    if (auth.response) return auth.response;
    const parsed = await this.parseBody(request, 1024);
    if (parsed.response) return parsed.response;
    if (
      !hasExactKeys(parsed.value, ['targetParticipantId']) ||
      !matchesPattern(parsed.value.targetParticipantId, OPAQUE_ID_RE)
    ) {
      return errorResponse('INVALID_REQUEST', 400);
    }
    const target = this.activeRoom.presence.participants[parsed.value.targetParticipantId];
    if (!target) return errorResponse('PARTICIPANT_NOT_FOUND', 404);
    const targetSession = this.activeRoom.sessions[target.sessionHash];
    if (!targetSession) return errorResponse('PARTICIPANT_NOT_FOUND', 404);
    if (
      target.participantId === auth.session.participantId ||
      target.sessionHash === auth.tokenHash
    ) {
      return errorResponse('CANNOT_KICK_SELF', 409);
    }
    const isVerifiedAccountSibling =
      typeof auth.session.accountId === 'string' &&
      auth.session.accountId.length > 0 &&
      targetSession.accountId === auth.session.accountId &&
      auth.participant.accountId === auth.session.accountId &&
      target.accountId === targetSession.accountId &&
      auth.participant.memberId === auth.session.memberId &&
      target.memberId === targetSession.memberId &&
      targetSession.memberId === auth.session.memberId &&
      target.sessionHash !== auth.tokenHash;
    if (!isVerifiedAccountSibling && targetSession.role === 'owner') {
      return errorResponse('OWNER_AUTHORITY_IMMUTABLE', 409);
    }
    if (
      !isVerifiedAccountSibling &&
      auth.session.role !== 'owner' &&
      targetSession.role === 'controller'
    ) {
      return errorResponse('ADMINISTRATOR_TARGET_FORBIDDEN', 403);
    }

    // This endpoint is intentionally exact and transport-scoped. Sibling
    // sessions, the member directory, and delegated authority stay intact.
    // A device the same account disconnected is told so, not that the room
    // owner or an administrator removed it.
    const nowMs = Date.now();
    this.noteSessionRevocation(
      target.sessionHash,
      targetSession,
      isVerifiedAccountSibling ? 'DEVICE_REMOVED' : 'REMOVED',
      nowMs,
    );
    this.removeSessionRecord(target.sessionHash);
    this.removePresence(target.participantId, nowMs);
    await this.persist();
    return jsonResponse({
      snapshot: publicSnapshot(this.activeRoom, auth.session),
    });
  }

  async handleSignalingTicket(request: Request) {
    const auth = await this.requireSession(request, { activePresence: true });
    if (auth.response) return auth.response;
    const participant = auth.participant;
    if (!participant) return errorResponse('PRESENCE_SUPERSEDED', 409);
    // The App asks with an empty body. The browser control version that Apps
    // before 2026-07-20 sent here (the room now applies developer commands
    // itself) is refused like any other body.
    const parsed = await this.parseBody(request, 1024, false, true);
    if (parsed.response) return parsed.response;
    if (!parsed.empty) return errorResponse('INVALID_REQUEST', 400);
    const issued = await this.issueSignalingAccess(auth.session, participant);
    if (issued.response) return issued.response;
    await this.persist();
    return jsonResponse(issued.access);
  }

  /**
   * The ticket an entry asked for with its own request. An entry that cannot
   * get one still stands: the App then asks for the ticket by itself.
   */
  async entrySignalingAccess(request: Request, session: RoomSession) {
    if (request.headers.get(PRO_ROOM_ENTRY_TICKET_HEADER) !== '1') return {};
    const participant = this.activeRoom.presence.participants[session.participantId];
    if (!participant) return {};
    const issued = await this.issueSignalingAccess(session, participant);
    return issued.response ? {} : { signaling: issued.access };
  }

  /** Sign the next one-use ticket of this session. The caller persists its sequence. */
  async issueSignalingAccess(session: RoomSession, participant: PresenceParticipant) {
    const secret = String(this.env.PRO_SIGNALING_SECRET || '');
    if (secret.length < 32) return { response: errorResponse('SERVICE_NOT_CONFIGURED', 503) };
    const nowMs = Date.now();
    const role = 'member';
    const issuedAtSeconds = Math.floor(nowMs / 1000);
    const expiresAtSeconds = issuedAtSeconds + SIGNALING_TICKET_TTL_SECONDS;
    const expiresAtMs = expiresAtSeconds * 1000;
    if (
      !Number.isSafeInteger(session.signalingTicketSequence) ||
      session.signalingTicketSequence >= Number.MAX_SAFE_INTEGER
    ) {
      return { response: errorResponse('SIGNALING_TICKET_SEQUENCE_EXHAUSTED', 409) };
    }
    const ticketSequence = session.signalingTicketSequence + 1;
    session.signalingTicketSequence = ticketSequence;
    const presenceIncarnationId = participant.presenceIncarnationId;
    const ticket = await createProSignalingTicket(
      {
        v: PRO_SIGNALING_TICKET_VERSION,
        kind: PRO_SIGNALING_TICKET_KIND,
        roomCode: this.activeRoom.roomCode,
        ...proRoomGenerationWireFields(this.activeRoom.roomGeneration),
        participantId: session.participantId,
        memberId: session.memberId,
        displayName: signalingDisplayName(session.displayName),
        role,
        coordinatorEpoch: this.activeRoom.presence.coordinatorEpoch,
        presenceIncarnationId,
        // The signaling Durable Object uses this signed revision together
        // with its latest authoritative presence snapshot to reject a ticket
        // issued before this participant was kicked, left, or superseded.
        presenceRevision: this.activeRoom.presence.revision,
        ticketSequence,
        jti: randomToken(18),
        iat: issuedAtSeconds,
        exp: expiresAtSeconds,
      },
      secret,
    );
    const pendingPlaybackTransition = this.activeRoom.pendingPlaybackTransition
      ? this.playbackPrepareEvent(this.activeRoom.pendingPlaybackTransition, nowMs)
      : null;
    return {
      access: {
        ticket,
        expiresAtMs,
        role,
        coordinatorEpoch: this.activeRoom.presence.coordinatorEpoch,
        presenceIncarnationId,
        ticketSequence,
        pendingPlaybackTransition,
      },
    };
  }

  async handlePlaybackCommand(request: Request) {
    const auth = await this.requireSession(request, { activePresence: true });
    if (auth.response) return auth.response;
    const key = this.readIdempotencyKey(request);
    if (!key) return errorResponse('IDEMPOTENCY_KEY_REQUIRED', 400);
    const parsed = await this.parseBody(request, 4 * 1024);
    if (parsed.response) return parsed.response;
    const command = parsePlaybackAuthorityCommand(parsed.value);
    if (!command) return errorResponse('INVALID_REQUEST', 400);
    // Every room-wide playback mutation, including media observations that
    // can advance or skip the queue, requires explicit playback authority.
    // Revision/media/clock fences make an authorized observation idempotent;
    // they are not proof that an ordinary member is entitled to mutate the
    // canonical timeline. A file that no device can open is the exception:
    // each device says so for itself, and noteUnavailableReport() waits for all.
    const participant = auth.participant;
    if (
      !this.sessionHasPermission(auth.session, 'playback.control') &&
      !(command.type === 'unavailable' && command.mediaKind === 'file')
    ) {
      return errorResponse('PERMISSION_REQUIRED', 403);
    }
    const scope = `participant:${auth.session.participantId}:playback-authority`;
    const fingerprint = await this.idempotencyFingerprint(scope, command);
    const replay = this.replayIdempotency(scope, key, fingerprint, auth.session, null);
    if (replay) return replay;

    const nowMs = Date.now();
    const current = this.activeRoom.playback;
    if (
      command.type === 'unavailable' &&
      command.baseRevision === current.revision &&
      command.queueItemId === current.queueItemId &&
      (command.mediaKind === 'youtube') === (current.youtubeVideoId !== null) &&
      !(
        participant &&
        this.noteUnavailableReport(command.mediaKind, participant.presenceIncarnationId)
      )
    ) {
      return jsonResponse({
        schemaVersion: proSessionSchema.playbackResult,
        roomCode: this.activeRoom.roomCode,
        status: 'unchanged',
        playback: structuredClone(current),
        serverTimeMs: nowMs,
      });
    }
    const result = this.applyPlaybackAuthorityCommand(command, nowMs);
    if (result.error) {
      const errorStatus = typeof result.status === 'number' ? result.status : 500;
      return errorResponse(result.error, errorStatus, {
        'x-mxqr-playback-revision': String(this.activeRoom.playback.revision),
      });
    }
    const pendingTransition = this.activeRoom.pendingPlaybackTransition;
    if (result.status === 'preparing' && !pendingTransition) {
      return errorResponse('ROOM_STATE_INVALID', 503);
    }
    const transitionEvent =
      result.status === 'preparing' && pendingTransition
        ? this.playbackPrepareEvent(pendingTransition, nowMs)
        : null;
    const responseBody = {
      schemaVersion: proSessionSchema.playbackResult,
      roomCode: this.activeRoom.roomCode,
      status: result.status,
      ...(result.status === 'preparing'
        ? {
            transition: transitionEvent,
          }
        : {}),
      playback: structuredClone(this.activeRoom.playback),
      serverTimeMs: nowMs,
    };
    this.storeIdempotency(
      scope,
      key,
      fingerprint,
      responseBody,
      result.status === 'preparing' ? 202 : 200,
    );
    this.enqueuePlaybackOutcome(result, nowMs);
    await this.persist();
    return jsonResponse(responseBody, result.status === 'preparing' ? 202 : 200);
  }

  async handlePlaybackTransitionReady(request: Request, transitionId: string) {
    const auth = await this.requireSession(request, { activePresence: true });
    if (auth.response) return auth.response;
    const participant = auth.participant;
    if (!participant) return errorResponse('PRESENCE_SUPERSEDED', 409);
    const parsed = await this.parseBody(request, 1024);
    if (parsed.response) return parsed.response;
    if (
      !PLAYBACK_TRANSITION_ID_RE.test(transitionId || '') ||
      !hasExactKeys(parsed.value, ['basePlaybackRevision', 'status'], ['durationSeconds']) ||
      !isSafeNonNegativeInteger(parsed.value.basePlaybackRevision) ||
      (parsed.value.durationSeconds !== undefined &&
        parsed.value.durationSeconds !== null &&
        (!isFiniteNumber(parsed.value.durationSeconds) ||
          parsed.value.durationSeconds <= 0 ||
          parsed.value.durationSeconds > MEDIA_MAX_DURATION_SECONDS)) ||
      (parsed.value.status !== 'ready' && parsed.value.status !== 'failed')
    ) {
      return errorResponse('INVALID_REQUEST', 400);
    }
    const pending = this.activeRoom.pendingPlaybackTransition;
    if (!pending || pending.transitionId !== transitionId) {
      return errorResponse('PLAYBACK_TRANSITION_NOT_FOUND', 404);
    }
    if (
      pending.coordinatorEpoch !== this.activeRoom.presence.coordinatorEpoch ||
      pending.basePlaybackRevision !== parsed.value.basePlaybackRevision ||
      pending.basePlaybackRevision !== this.activeRoom.playback.revision
    ) {
      return errorResponse('PLAYBACK_TRANSITION_STALE', 409);
    }
    const incarnationId = participant.presenceIncarnationId;
    if (!pending.cohort.includes(incarnationId)) {
      return errorResponse('PLAYBACK_TRANSITION_NOT_IN_COHORT', 409);
    }
    const previous = pending.ready[incarnationId];
    if (previous && previous !== parsed.value.status) {
      return errorResponse('PLAYBACK_READY_CONFLICT', 409);
    }
    pending.ready[incarnationId] = parsed.value.status;
    participant.lastSeenAtMs = Date.now();
    if (
      parsed.value.status === 'ready' &&
      isFiniteNumber(parsed.value.durationSeconds) &&
      this.sessionHasPermission(auth.session, 'playback.control')
    ) {
      const identity = this.playbackDurationIdentity(pending.target);
      if (identity?.mediaKind === 'file' && this.playbackDurationIdentityExists(identity)) {
        // Only an authorized controller may attest the decoded file duration.
        // YouTube iframe durations (live elapsed time) are never timer evidence.
        this.storePlaybackDurationEvidence(identity, parsed.value.durationSeconds, 'controller');
        const asset = this.durationAsset(identity);
        if (asset) this.enqueueAssetDurationProbe(asset);
      }
    }
    // A readiness report is final for this immutable cohort: conflicting
    // replacements are rejected above. Once every participant has answered,
    // waiting out the remainder of the fixed deadline cannot make a failed
    // endpoint ready; it only stalls the endpoints that did prepare. Commit
    // immediately and let failed endpoints catch up from the canonical
    // checkpoint. A participant that has not reported still keeps the bounded
    // deadline behavior unchanged.
    const allReported = playbackTransitionCohortIsTerminal(pending);
    let committed = null;
    if (allReported) committed = this.commitPendingPlaybackTransition(Date.now());
    this.enqueuePlaybackOutcome(committed);
    await this.persist();
    return jsonResponse({
      ok: true,
      transitionId,
      status: committed?.event ? 'committed' : 'waiting',
      playbackRevision: this.activeRoom.playback.revision,
    });
  }

  readIdempotencyKey(request: Request) {
    const key = request.headers.get('idempotency-key') || '';
    return IDEMPOTENCY_KEY_RE.test(key) ? key : null;
  }

  async idempotencyFingerprint(scope: string, body: unknown) {
    return sha256Base64Url(`${scope}\n${JSON.stringify(body)}`);
  }

  idempotencyLedger(scope: string) {
    if (scope.startsWith(SESSION_CREATE_IDEMPOTENCY_SCOPE_PREFIX)) {
      return {
        records: this.activeRoom.sessionCreateIdempotency,
        maxItems: SESSION_CREATE_IDEMPOTENCY_MAX_ITEMS,
      };
    }
    if (scope.endsWith(PRESENCE_CLOSE_IDEMPOTENCY_SCOPE_SUFFIX)) {
      return {
        records: this.activeRoom.presenceCloseIdempotency,
        maxItems: PRESENCE_CLOSE_IDEMPOTENCY_MAX_ITEMS,
      };
    }
    return scope.startsWith('developer:')
      ? {
          records: this.activeRoom.developerMutationIdempotency,
          maxItems: DEVELOPER_MUTATION_IDEMPOTENCY_MAX_ITEMS,
        }
      : { records: this.activeRoom.idempotency, maxItems: IDEMPOTENCY_MAX_ITEMS };
  }

  sessionCreateReceiptCapacity(role: ProRoomRole) {
    return role === 'owner'
      ? SESSION_CREATE_IDEMPOTENCY_MAX_ITEMS
      : SESSION_CREATE_IDEMPOTENCY_MAX_ITEMS - SESSION_CREATE_OWNER_IDEMPOTENCY_HEADROOM;
  }

  purgeSessionCreateReceipts() {
    this.activeRoom.sessionCreateIdempotency = {};
  }

  /**
   * Keep only this session's latest close. Each earlier one named an
   * incarnation that has already ended, so its late retry is refused by the
   * incarnation check without changing any state.
   *
   * prune() ran at the start of this request and released expired receipts
   * and those of removed sessions, so the others belong to at most 127 other
   * stored sessions and the ledger has room. The receipt only lets a retry of
   * a committed close replay its 200; the incarnation check is what keeps a
   * close from applying twice. So if the ledger is somehow full anyway, skip
   * the receipt rather than fail the close: the retry then gets a state-free
   * 409, which the App ignores, and no close can refuse an owner mutation.
   */
  storePresenceCloseReceipt(
    tokenHash: string,
    storageKey: string,
    fingerprint: string,
    body: JsonRecord,
    nowMs: number,
  ) {
    const records = this.activeRoom.presenceCloseIdempotency;
    for (const recordKey of Object.keys(records)) {
      if (PRESENCE_CLOSE_RECEIPT_SESSION_RE.exec(recordKey)?.[1] === tokenHash) {
        delete records[recordKey];
      }
    }
    if (Object.keys(records).length >= PRESENCE_CLOSE_IDEMPOTENCY_MAX_ITEMS) return;
    records[storageKey] = {
      fingerprint,
      body: structuredClone(body),
      status: 200,
      expiresAtMs: nowMs + IDEMPOTENCY_TTL_MS,
    };
  }

  idempotencyExpiresAt(record: IdempotencyRecord) {
    return record.kind === 'asset-delete-pending'
      ? ASSET_DELETE_PENDING_EXPIRES_AT_MS
      : record.expiresAtMs;
  }

  idempotencyRecordIsExpired(record: IdempotencyRecord, nowMs = Date.now()) {
    return this.idempotencyExpiresAt(record) <= nowMs;
  }

  /**
   * RO-53: the longest a browser-ledger receipt of `scope` may live, from
   * now. A receipt only makes a request sent again with the same key replay
   * its first answer, so it lives as long as the App can still send it:
   * - every single-request scope: the request window.
   *   releaseSettledReserveReceipts frees a reservation's sooner, once its
   *   asset leaves `reserved`;
   * - playback: twice one presence window plus one attempt, because a frozen
   *   page's timer can send the second attempt until its presence lapses;
   * - upload completion: the GC grace, because the batch failure dialog's
   *   Retry reuses the key while the unnamed asset can still be appended.
   *   releaseSettledCompletionReceipts frees it sooner.
   * Past these windows the fences (revisions, asset state, presence) keep a
   * late resend from applying twice; the receipt is not what does that.
   */
  browserReceiptLifetimeMs(scope: string) {
    if (scope.endsWith(':playback-authority')) {
      return proRoomPlaybackReceiptTtlMs(this.presenceTtlMs());
    }
    if (scope.endsWith(':complete')) return proRoomCompletionReceiptTtlMs(this.assetGcGraceMs());
    return PRO_ROOM_REQUEST_RECEIPT_TTL_MS;
  }

  /**
   * The absolute expiry for a new receipt. A browser receipt never outlives
   * its scope's lifetime, even when the caller asks for longer (a
   * reservation's own expiry). Other ledgers keep the caller's expiry or 24
   * hours. Every value is finite, so a rolled-back Worker without this
   * method's rules still expires each receipt.
   */
  receiptExpiresAtMs(scope: string, requestedExpiresAtMs?: number, nowMs = Date.now()) {
    if (this.idempotencyLedger(scope).records !== this.activeRoom.idempotency) {
      return requestedExpiresAtMs ?? nowMs + IDEMPOTENCY_TTL_MS;
    }
    const latestMs = nowMs + this.browserReceiptLifetimeMs(scope);
    return requestedExpiresAtMs === undefined ? latestMs : Math.min(requestedExpiresAtMs, latestMs);
  }

  /**
   * Cut a browser receipt that an earlier Worker wrote (24 hours for most
   * scopes, again after a rollback to one) to its scope's lifetime from now,
   * so a ledger filled under the old windows frees within one window. The
   * deletion marker owns pending delete receipts, which are left alone.
   */
  capBrowserReceiptLifetime(storageKey: string, record: IdempotencyRecord, nowMs: number) {
    if (record.kind === 'asset-delete-pending') return false;
    // Idempotency keys never contain ':', so the scope ends at the last one.
    const scope = storageKey.slice(0, storageKey.lastIndexOf(':'));
    const latestMs = nowMs + this.browserReceiptLifetimeMs(scope);
    if (record.expiresAtMs <= latestMs) return false;
    record.expiresAtMs = latestMs;
    return true;
  }

  /**
   * Release the browser completion receipts no retry can need any more. The
   * App keeps a completion key until it has the answer and then appends the
   * asset, so once a playlist names the asset, or the asset is no longer a
   * ready one, that completion is never sent again. The match reads the
   * stored answer, so the receipt keeps the shape a 9.0.17 Worker knows, and
   * a receipt without one simply waits for its expiry.
   */
  releaseSettledCompletionReceipts(referenced: ReadonlySet<string>) {
    let changed = false;
    for (const [storageKey, record] of Object.entries(this.activeRoom.idempotency)) {
      if (record.kind !== undefined || !BROWSER_COMPLETION_RECEIPT_KEY_RE.test(storageKey)) {
        continue;
      }
      const receiptAsset = record.body?.asset;
      const assetId = isRecord(receiptAsset) ? receiptAsset.assetId : undefined;
      if (typeof assetId !== 'string') continue;
      const asset = this.activeRoom.assets[assetId];
      if (
        asset?.status === 'ready' &&
        asset.deletionPending === undefined &&
        !referenced.has(assetId)
      ) {
        continue;
      }
      delete this.activeRoom.idempotency[storageKey];
      changed = true;
    }
    return changed;
  }

  /**
   * Release the browser reserve receipts no retry can need any more. The App
   * makes a fresh reserve key for every upload attempt and moves on to the
   * upload only with the answer, so once the asset is gone, no longer
   * `reserved` or being deleted, that reservation is never sent again. Like
   * the completion release, the match reads the stored answer, and a receipt
   * without one waits for its expiry. A completion releases its own
   * reservation's receipt inside its commit, which frees the slot its
   * completion receipt then takes.
   */
  releaseSettledReserveReceipts() {
    let changed = false;
    for (const [storageKey, record] of Object.entries(this.activeRoom.idempotency)) {
      if (record.kind !== undefined || !BROWSER_RESERVE_RECEIPT_KEY_RE.test(storageKey)) {
        continue;
      }
      const reservation = record.body?.reservation;
      const assetId = isRecord(reservation) ? reservation.assetId : undefined;
      if (typeof assetId !== 'string') continue;
      const asset = this.activeRoom.assets[assetId];
      if (asset?.status === 'reserved' && asset.deletionPending === undefined) continue;
      delete this.activeRoom.idempotency[storageKey];
      changed = true;
    }
    return changed;
  }

  /**
   * Release the reserve receipt of a Developer upload that is removed before
   * its completion, so the same key reserves again instead of replaying a
   * reservation that is gone. A completed upload no longer names its key and
   * keeps the receipt: a late retry must not reserve a second copy.
   */
  releaseDeveloperReserveReceipt(asset: RoomAsset) {
    if (asset.reservedByDeveloperKeyId === undefined) return;
    const scope = `developer:${asset.reservedByDeveloperKeyId}:media:reserve:`;
    const records = this.activeRoom.developerMutationIdempotency;
    for (const [storageKey, record] of Object.entries(records)) {
      if (storageKey.startsWith(scope) && record.body?.assetId === asset.assetId) {
        delete records[storageKey];
      }
    }
  }

  idempotencyRecord(scope: string, key: string) {
    const storageKey = `${scope}:${key}`;
    const { records } = this.idempotencyLedger(scope);
    const record = records[storageKey];
    if (!record) return undefined;
    if (!this.idempotencyRecordIsExpired(record)) return record;
    delete records[storageKey];
    return undefined;
  }

  /**
   * Release the receipt of a request that can never need it again: the
   * pending receipt of a delete whose commit finishes it (RO-53). Returns
   * whether the ledger held one.
   */
  releaseIdempotencyRecord(scope: string, key: string) {
    const storageKey = `${scope}:${key}`;
    const { records } = this.idempotencyLedger(scope);
    if (!records[storageKey]) return false;
    delete records[storageKey];
    return true;
  }

  reserveIdempotencySlot(
    scope: string,
    key: string,
    nowMs = Date.now(),
    capacity: number | null = null,
  ) {
    const storageKey = `${scope}:${key}`;
    const { records, maxItems } = this.idempotencyLedger(scope);
    for (const [recordKey, record] of Object.entries(records)) {
      if (this.idempotencyRecordIsExpired(record, nowMs)) delete records[recordKey];
    }
    if (records[storageKey] !== undefined) return records;
    if (Object.keys(records).length >= Math.min(maxItems, capacity ?? maxItems)) {
      // An unexpired receipt is a durable exactly-once fence. Never trade it
      // for availability: the outer mutation checkpoint rolls back the new
      // action and returns a bounded capacity response.
      throw new RoomStateCapacityError(
        scope.startsWith(SESSION_CREATE_IDEMPOTENCY_SCOPE_PREFIX)
          ? 'session_receipt'
          : scope.endsWith(PRESENCE_CLOSE_IDEMPOTENCY_SCOPE_SUFFIX)
            ? 'presence_close_receipt'
            : scope.startsWith('developer:')
              ? 'developer_receipt'
              : 'browser_receipt',
      );
    }
    return records;
  }

  replayIdempotency(
    scope: string,
    key: string,
    fingerprint: string,
    session: RoomSession | null = null,
    developerRequesterKeyId: string | null = null,
  ) {
    const record = this.idempotencyRecord(scope, key);
    if (!record) return null;
    if (!constantTimeEqual(record.fingerprint, fingerprint)) {
      return errorResponse('IDEMPOTENCY_CONFLICT', 409);
    }
    if (record.kind === 'snapshot') {
      return jsonResponse({ snapshot: publicSnapshot(this.activeRoom, session) }, record.status);
    }
    if (record.kind === 'developer-queue') {
      // The action is replayed from a compact receipt, while the response is
      // regenerated from authoritative state. Storing a full queue snapshot
      // per API mutation would duplicate up to 3 MiB in the room's 24-hour
      // idempotency ledger and make an otherwise healthy room unwritable.
      // It shows the playlist the request changed, also after a switch.
      if (!DEVELOPER_API_KEY_ID_RE.test(developerRequesterKeyId || '')) {
        return errorResponse('ROOM_STATE_INVALID', 503);
      }
      return jsonResponse(
        developerQueue(
          this.activeRoom,
          isPlaylistSlot(record.playlistSlot) ? record.playlistSlot : this.activePlaylistSlot(),
          developerRequesterKeyId ?? undefined,
        ),
        record.status,
      );
    }
    if (record.kind === 'developer-playlist-queue') {
      if (
        !DEVELOPER_API_KEY_ID_RE.test(developerRequesterKeyId || '') ||
        !isPlaylistSlot(record.playlistSlot)
      ) {
        return errorResponse('ROOM_STATE_INVALID', 503);
      }
      return jsonResponse(
        developerPlaylistQueue(
          this.activeRoom,
          record.playlistSlot,
          developerRequesterKeyId ?? undefined,
        ),
        record.status,
      );
    }
    return jsonResponse(record.body, record.status);
  }

  storeIdempotency(
    scope: string,
    key: string,
    fingerprint: string,
    body: JsonRecord,
    status = 200,
    expiresAtMs?: number,
  ) {
    const records = this.reserveIdempotencySlot(scope, key);
    records[`${scope}:${key}`] = {
      fingerprint,
      body: structuredClone(body),
      status,
      // No reader here since 2026-10-26. Kept so that a PRO Worker from before
      // then, after a rollback, does not take these short receipts for
      // unmarked 24-hour ones and expire them at once.
      ...(scope.endsWith(':playback-authority') ? { kind: 'playback-authority' } : {}),
      expiresAtMs: this.receiptExpiresAtMs(scope, expiresAtMs),
    };
  }

  storeSnapshotIdempotency(
    scope: string,
    key: string,
    fingerprint: string,
    committedRevision: number,
  ) {
    const records = this.reserveIdempotencySlot(scope, key);
    records[`${scope}:${key}`] = {
      fingerprint,
      kind: 'snapshot',
      committedRevision,
      status: 200,
      expiresAtMs: this.receiptExpiresAtMs(scope),
    };
  }

  storeDeveloperQueueIdempotency(
    scope: string,
    key: string,
    fingerprint: string,
    status: number,
    playlistSlot: number | null = null,
  ) {
    const records = this.reserveIdempotencySlot(scope, key);
    records[`${scope}:${key}`] = {
      fingerprint,
      ...(playlistSlot === null
        ? { kind: 'developer-queue', playlistSlot: this.activePlaylistSlot() }
        : { kind: 'developer-playlist-queue', playlistSlot }),
      status,
      expiresAtMs: Date.now() + IDEMPOTENCY_TTL_MS,
    };
  }

  validatePlaylistAssets(playlist: PlaylistItem[]) {
    for (const item of playlist) {
      if (item.source.kind !== 'pro-r2') continue;
      const asset = this.activeRoom.assets[item.source.assetId];
      if (
        !asset ||
        asset.status !== 'ready' ||
        asset.deletionPending !== undefined ||
        asset.version !== item.source.version ||
        asset.byteLength !== item.source.byteLength ||
        asset.mime !== item.source.mime ||
        (asset.sha256 || undefined) !== (item.source.sha256 || undefined)
      ) {
        return false;
      }
    }
    return true;
  }

  async handleCompactSnapshotMutation(request: Request) {
    const auth = await this.requireSession(request, {
      activePresence: true,
      capability: 'queue.mutate',
    });
    if (auth.response) return auth.response;
    const key = this.readIdempotencyKey(request);
    if (!key) return errorResponse('IDEMPOTENCY_KEY_REQUIRED', 400);
    const parsed = await this.parseBody(request, REQUEST_MAX_BYTES);
    if (parsed.response) return parsed.response;
    const body = parsed.value;
    if (
      !hasExactKeys(body, [
        'baseRevision',
        'playlistOrder',
        'upserts',
        'currentQueueItemId',
        'playback',
      ])
    ) {
      return errorResponse('INVALID_REQUEST', 400);
    }
    const scope = `participant:${auth.session.participantId}:snapshot`;
    const fingerprint = await this.idempotencyFingerprint(scope, body);
    const replay = this.replayIdempotency(scope, key, fingerprint, auth.session, null);
    if (replay) return replay;
    if (!isSafeNonNegativeInteger(body.baseRevision)) return errorResponse('INVALID_REVISION', 400);
    if (body.baseRevision !== this.activeRoom.revision) {
      // Keep the CAS error envelope bounded. The following explicit GET is
      // authoritative and can carry a multi-megabyte playlist safely.
      return errorResponse('REVISION_CONFLICT', 409);
    }
    if (
      body.playlistOrder !== null &&
      (!isStringArray(body.playlistOrder) || body.playlistOrder.length > PLAYLIST_MAX_ITEMS)
    ) {
      return errorResponse('INVALID_PLAYLIST', 400);
    }
    const playlistOrder: string[] = [];
    const requestedIds = new Set<string>();
    const requestedOrder =
      body.playlistOrder === null
        ? this.activeRoom.playlist.map((item) => item.queueItemId)
        : body.playlistOrder;
    for (const queueItemId of requestedOrder) {
      if (!QUEUE_ITEM_ID_RE.test(queueItemId || '') || requestedIds.has(queueItemId)) {
        return errorResponse('INVALID_PLAYLIST', 400);
      }
      requestedIds.add(queueItemId);
      playlistOrder.push(queueItemId);
    }
    const upserts = parsePlaylist(body.upserts);
    if (!upserts) return errorResponse('INVALID_PLAYLIST', 400);
    const upsertsById = new Map<string, PlaylistItem>();
    for (const item of upserts) {
      if (!requestedIds.has(item.queueItemId)) return errorResponse('INVALID_PLAYLIST', 400);
      upsertsById.set(item.queueItemId, item);
    }
    const existingById = new Map<string, PlaylistItem>(
      this.activeRoom.playlist.map((item): [string, PlaylistItem] => [
        item.queueItemId,
        publicPlaylistItem(item),
      ]),
    );
    const playlist: PlaylistItem[] = [];
    for (const queueItemId of playlistOrder) {
      const item = upsertsById.get(queueItemId) || existingById.get(queueItemId);
      if (!item) return errorResponse('INVALID_PLAYLIST', 400);
      playlist.push(item);
    }
    return this.commitParticipantSnapshot({
      auth,
      key,
      scope,
      fingerprint,
      playlist,
      currentQueueItemId: body.currentQueueItemId,
      playbackInput: body.playback,
    });
  }

  async commitParticipantSnapshot({
    auth,
    key,
    scope,
    fingerprint,
    playlist: parsedPlaylist,
    currentQueueItemId,
    playbackInput,
  }: {
    auth: AuthenticatedSession;
    key: string;
    scope: string;
    fingerprint: string;
    playlist: PlaylistItem[];
    currentQueueItemId: unknown;
    playbackInput: unknown;
  }) {
    const previousPlaylistById = new Map(
      this.activeRoom.playlist.map((item) => [item.queueItemId, item]),
    );
    for (const item of parsedPlaylist) {
      const previous = previousPlaylistById.get(item.queueItemId);
      if (previous && !preservesImmutableYouTubeManifest(previous, item)) {
        return errorResponse('PLAYLIST_MANIFEST_IMMUTABLE', 409);
      }
    }
    const playlist: PlaylistItem[] = parsedPlaylist.map((item: PlaylistItem) => {
      const existingOwnerKeyId = previousPlaylistById.get(item.queueItemId)?.developerOwnerKeyId;
      return typeof existingOwnerKeyId === 'string' &&
        DEVELOPER_API_KEY_ID_RE.test(existingOwnerKeyId)
        ? { ...item, developerOwnerKeyId: existingOwnerKeyId }
        : item;
    });
    const addedItems = playlist.filter(
      (item: PlaylistItem) => !previousPlaylistById.has(item.queueItemId),
    );
    const addedCount = addedItems.length;
    if (addedCount > 0 && !this.sessionHasPermission(auth.session, 'media.add')) {
      return errorResponse('PERMISSION_REQUIRED', 403);
    }
    // Client-chosen IDs must not reuse one held by another playlist (they were
    // visible while that playlist was active).
    if (this.reusesInactiveQueueItemId(addedItems)) {
      return errorResponse('QUEUE_ITEM_ID_CONFLICT', 409);
    }
    if (auth.session.role !== 'owner') {
      const changesExistingItem = playlist.some((item: PlaylistItem) => {
        const previous = previousPlaylistById.get(item.queueItemId);
        return (
          previous !== undefined &&
          JSON.stringify(publicPlaylistItem(previous)) !== JSON.stringify(publicPlaylistItem(item))
        );
      });
      // Media managers may add, remove, and reorder queue entries. Mutating an
      // existing item's canonical metadata/source remains owner-only because
      // it is outside the four-permission UI contract.
      if (changesExistingItem) {
        return errorResponse('OWNER_REQUIRED', 403);
      }
    }
    const playlistById = new Map(playlist.map((item: PlaylistItem) => [item.queueItemId, item]));
    const playbackItem =
      this.activeRoom.playback.queueItemId === null
        ? null
        : playlistById.get(this.activeRoom.playback.queueItemId) || null;
    if (playbackItem && !playbackMatchesYouTubeManifest(this.activeRoom.playback, playbackItem)) {
      return errorResponse('PLAYLIST_MANIFEST_PLAYBACK_CONFLICT', 409);
    }
    const pendingTarget = this.activeRoom.pendingPlaybackTransition?.target;
    const pendingItem =
      pendingTarget?.queueItemId == null
        ? null
        : playlistById.get(pendingTarget.queueItemId) || null;
    if (
      pendingTarget &&
      pendingItem &&
      !playbackMatchesYouTubeManifest(pendingTarget, pendingItem)
    ) {
      return errorResponse('PLAYLIST_MANIFEST_PLAYBACK_CONFLICT', 409);
    }
    if (
      currentQueueItemId !== null &&
      (typeof currentQueueItemId !== 'string' ||
        !QUEUE_ITEM_ID_RE.test(currentQueueItemId) ||
        !playlistById.has(currentQueueItemId))
    ) {
      return errorResponse('INVALID_QUEUE_ITEM_ID', 400);
    }
    const nowMs = Date.now();
    const canonicalQueueItemId = this.activeRoom.currentQueueItemId;
    const canonicalSurvives =
      canonicalQueueItemId !== null && playlistById.has(canonicalQueueItemId);
    if (
      (canonicalSurvives && currentQueueItemId !== canonicalQueueItemId) ||
      (!canonicalSurvives && currentQueueItemId !== null)
    ) {
      return errorResponse('PLAYBACK_COMMAND_REQUIRED', 409);
    }
    // The field stays in the queue-mutation request during the cutover, but
    // it is observation-only. Only /playback/commands may change playback.
    if (playbackInput !== null && typeof playbackInput !== 'object') {
      return errorResponse('INVALID_PLAYBACK', 400);
    }
    if (!this.validatePlaylistAssets(playlist)) return errorResponse('ASSET_NOT_READY', 409);
    const removed = new Set(
      [...previousPlaylistById.keys()].filter((queueItemId) => !playlistById.has(queueItemId)),
    );
    const removesPlayback = this.removalEndsPlayback(removed);
    if (removesPlayback && this.activeRoom.playback.revision >= Number.MAX_SAFE_INTEGER) {
      return errorResponse('PLAYBACK_REVISION_EXHAUSTED', 409);
    }
    const next = removesPlayback ? this.playbackAfterRemoval(removed) : null;
    let pendingCancelEvent = null;

    const playlistChanged = JSON.stringify(playlist) !== JSON.stringify(this.activeRoom.playlist);
    this.activeRoom.playlist = playlist;
    const playbackRemoval = removesPlayback ? this.applyPlaybackAfterRemoval(next, nowMs) : null;
    if (
      this.activeRoom.pendingPlaybackTransition?.target.queueItemId != null &&
      !playlistById.has(this.activeRoom.pendingPlaybackTransition.target.queueItemId)
    ) {
      pendingCancelEvent = this.cancelPendingPlayback('queue-item-removed', nowMs);
    }
    this.reconcileAssetGarbageCollection(nowMs);
    if (playlistChanged) {
      reconcileQueueModePlaylist(this.activeRoom, nowMs);
      this.activeRoom.playlistRevision += 1;
    }
    this.activeRoom.revision += 1;
    const responseBody = {
      snapshot: publicSnapshot(this.activeRoom, auth.session),
    };
    this.storeSnapshotIdempotency(scope, key, fingerprint, this.activeRoom.revision);
    if (pendingCancelEvent) this.enqueuePlaybackBroadcast(pendingCancelEvent);
    if (playbackRemoval) this.enqueuePlaybackRemoval(playbackRemoval, nowMs);
    await this.persist();
    await this.broadcastServerEvent(
      this.invalidationEvent({
        playlistRevision: this.activeRoom.playlistRevision,
        ...(playbackRemoval ? { playbackRevision: this.activeRoom.playback.revision } : {}),
      }),
    );
    if (addedCount > 0) {
      const firstTitle = addedItems[0]?.title || addedItems[0]?.name;
      this.scheduleDeveloperInvalidationHint({
        actorName: auth.session.displayName,
        fallback: 'Peer',
        count: addedCount,
        ...(firstTitle === undefined ? {} : { firstTitle }),
      });
    }
    return jsonResponse(responseBody);
  }

  activePlaylistSlot() {
    return this.activeRoom.playlistSlots?.activeSlot ?? 0;
  }

  /** True when an item to add would take a queue item ID an inactive playlist holds. */
  reusesInactiveQueueItemId(items: readonly { queueItemId: string }[]) {
    const inactive = inactivePlaylistItems(this.activeRoom.playlistSlots);
    if (inactive.length === 0 || items.length === 0) return false;
    const ids = new Set(inactive.map((item) => item.queueItemId));
    return items.some((item) => ids.has(item.queueItemId));
  }

  /**
   * Make `slot` the active playlist. Playback stops and no track stays
   * selected. The caller stores its receipt, enqueues the returned events,
   * persists and invalidates clients.
   */
  applyPlaylistSwitch(
    slot: number,
    nowMs: number,
  ):
    | { error: string; status: number }
    | { error?: never; playbackCleared: boolean; cancelEvent: JsonRecord | null } {
    const room = this.activeRoom;
    if (
      room.playlistRevision >= Number.MAX_SAFE_INTEGER ||
      room.revision >= Number.MAX_SAFE_INTEGER
    ) {
      return { error: 'ROOM_STATE_CAPACITY_EXCEEDED', status: 409 };
    }
    const stopsPlayback =
      room.currentQueueItemId !== null ||
      room.playback.queueItemId !== null ||
      room.playback.state !== 'idle';
    const target = stopsPlayback ? this.targetPlayback(null, 'idle', 0, nowMs) : null;
    if (stopsPlayback && !target) return { error: 'PLAYBACK_REVISION_EXHAUSTED', status: 409 };
    const cancelEvent = this.cancelPendingPlayback('playlist-switched', nowMs);
    const swapped = swapActivePlaylist(room.playlist, room.playlistSlots, slot);
    // An inactive file whose asset became unavailable since load would make
    // every edit of the newly active playlist fail asset validation.
    room.playlist = swapped.active.filter((item) => !this.isUnavailableFileItem(item));
    room.playlistSlots = swapped.slots;
    delete room.laterRoundRows;
    room.currentQueueItemId = null;
    if (target) room.playback = target;
    reconcileQueueModePlaylist(room, nowMs);
    this.reconcileAssetGarbageCollection(nowMs);
    room.playlistRevision += 1;
    room.revision += 1;
    return { playbackCleared: target !== null, cancelEvent };
  }

  enqueuePlaylistPlaybackEvents(
    cancelEvent: JsonRecord | null,
    playbackCleared: boolean,
    nowMs: number,
  ) {
    if (cancelEvent) this.enqueuePlaybackBroadcast(cancelEvent);
    if (playbackCleared) {
      this.enqueuePlaybackBroadcast(
        this.playbackCommitEvent(null, this.activeRoom.playback.updatedAtMs, nowMs),
      );
    }
  }

  async handlePlaylistSwitch(request: Request) {
    const auth = await this.requireSession(request, {
      activePresence: true,
      capability: 'queue.mutate',
    });
    if (auth.response) return auth.response;
    const key = this.readIdempotencyKey(request);
    if (!key) return errorResponse('IDEMPOTENCY_KEY_REQUIRED', 400);
    const parsed = await this.parseBody(request);
    if (parsed.response) return parsed.response;
    const body = parsed.value;
    if (!hasExactKeys(body, ['baseRevision', 'slot'])) return errorResponse('INVALID_REQUEST', 400);
    const scope = `participant:${auth.session.participantId}:playlist-switch`;
    const fingerprint = await this.idempotencyFingerprint(scope, body);
    const replay = this.replayIdempotency(scope, key, fingerprint, auth.session, null);
    if (replay) return replay;
    if (!isSafeNonNegativeInteger(body.baseRevision)) return errorResponse('INVALID_REVISION', 400);
    if (!isPlaylistSlot(body.slot)) return errorResponse('INVALID_PLAYLIST_SLOT', 400);
    if (body.baseRevision !== this.activeRoom.revision) {
      return errorResponse('REVISION_CONFLICT', 409);
    }
    if (body.slot === this.activePlaylistSlot()) {
      return jsonResponse({ snapshot: publicSnapshot(this.activeRoom, auth.session) });
    }
    const nowMs = Date.now();
    const switched = this.applyPlaylistSwitch(body.slot, nowMs);
    if (switched.error !== undefined) return errorResponse(switched.error, switched.status);
    const responseBody = { snapshot: publicSnapshot(this.activeRoom, auth.session) };
    this.storeSnapshotIdempotency(scope, key, fingerprint, this.activeRoom.revision);
    this.enqueuePlaylistPlaybackEvents(switched.cancelEvent, switched.playbackCleared, nowMs);
    await this.persist();
    await this.broadcastServerEvent(
      this.invalidationEvent({
        playlistRevision: this.activeRoom.playlistRevision,
        ...(switched.playbackCleared
          ? { playbackRevision: this.activeRoom.playback.revision }
          : {}),
      }),
    );
    return jsonResponse(responseBody);
  }

  /**
   * Append copies of active-playlist tracks to other playlists, in active
   * order and with fresh queue item IDs per target. Copies reuse their asset,
   * so room storage use does not change. A move then removes the tracks from
   * the active playlist the way a removal does.
   */
  async handlePlaylistTransfer(request: Request) {
    const auth = await this.requireSession(request, {
      activePresence: true,
      capability: 'queue.mutate',
    });
    if (auth.response) return auth.response;
    const key = this.readIdempotencyKey(request);
    if (!key) return errorResponse('IDEMPOTENCY_KEY_REQUIRED', 400);
    const parsed = await this.parseBody(request, 64 * 1024);
    if (parsed.response) return parsed.response;
    const body = parsed.value;
    if (!hasExactKeys(body, ['baseRevision', 'queueItemIds', 'targetSlots', 'mode'])) {
      return errorResponse('INVALID_REQUEST', 400);
    }
    const scope = `participant:${auth.session.participantId}:playlist-transfer`;
    const fingerprint = await this.idempotencyFingerprint(scope, body);
    const replay = this.replayIdempotency(scope, key, fingerprint, auth.session, null);
    if (replay) return replay;
    if (!isSafeNonNegativeInteger(body.baseRevision)) return errorResponse('INVALID_REVISION', 400);
    if (body.mode !== 'copy' && body.mode !== 'move') return errorResponse('INVALID_REQUEST', 400);
    const queueItemIds = body.queueItemIds;
    if (
      !isStringArray(queueItemIds) ||
      queueItemIds.length < 1 ||
      queueItemIds.length > PLAYLIST_MAX_ITEMS ||
      queueItemIds.some((queueItemId) => !QUEUE_ITEM_ID_RE.test(queueItemId)) ||
      new Set(queueItemIds).size !== queueItemIds.length
    ) {
      return errorResponse('INVALID_PLAYLIST', 400);
    }
    const activeSlot = this.activePlaylistSlot();
    const targetSlots = body.targetSlots;
    if (
      !Array.isArray(targetSlots) ||
      targetSlots.length < 1 ||
      targetSlots.length >= PRO_ROOM_PLAYLIST_SLOT_COUNT ||
      !targetSlots.every(isPlaylistSlot) ||
      new Set(targetSlots).size !== targetSlots.length
    ) {
      return errorResponse('INVALID_PLAYLIST_SLOT', 400);
    }
    if (body.baseRevision !== this.activeRoom.revision) {
      return errorResponse('REVISION_CONFLICT', 409);
    }
    // The active playlist is room state: a request made before another
    // administrator switched to a target gets the conflict above, so the
    // client refreshes instead of failing on this check.
    if (targetSlots.includes(activeSlot)) return errorResponse('INVALID_PLAYLIST_SLOT', 400);
    // A copy adds tracks, so it needs the same permission as adding them.
    if (!this.sessionHasPermission(auth.session, 'media.add')) {
      return errorResponse('PERMISSION_REQUIRED', 403);
    }
    const room = this.activeRoom;
    const selected = new Set(queueItemIds);
    const transferred = room.playlist.filter((item) => selected.has(item.queueItemId));
    if (transferred.length !== selected.size) return errorResponse('QUEUE_ITEM_NOT_FOUND', 404);
    const slots = room.playlistSlots ?? emptyPlaylistSlots<PlaylistItem>();
    if (
      targetSlots.some(
        (slot) => (slots.inactive[slot]?.length ?? 0) + transferred.length > PLAYLIST_MAX_ITEMS,
      )
    ) {
      return errorResponse('PLAYLIST_CAPACITY_EXCEEDED', 409);
    }
    if (
      room.playlistRevision >= Number.MAX_SAFE_INTEGER ||
      room.revision >= Number.MAX_SAFE_INTEGER
    ) {
      return errorResponse('ROOM_STATE_CAPACITY_EXCEEDED', 409);
    }
    const nowMs = Date.now();
    let playbackRemoval: AppliedPlaybackRemoval | null = null;
    let cancelEvent: JsonRecord | null = null;
    if (body.mode === 'move') {
      const removesPlayback = this.removalEndsPlayback(selected);
      if (removesPlayback && room.playback.revision >= Number.MAX_SAFE_INTEGER) {
        return errorResponse('PLAYBACK_REVISION_EXHAUSTED', 409);
      }
      const next = removesPlayback ? this.playbackAfterRemoval(selected) : null;
      room.playlist = room.playlist.filter((item) => !selected.has(item.queueItemId));
      if (removesPlayback) playbackRemoval = this.applyPlaybackAfterRemoval(next, nowMs);
      const pendingQueueItemId = room.pendingPlaybackTransition?.target.queueItemId;
      if (pendingQueueItemId != null && selected.has(pendingQueueItemId)) {
        cancelEvent = this.cancelPendingPlayback('queue-item-removed', nowMs);
      }
      reconcileQueueModePlaylist(room, nowMs);
    }
    const inactive = slots.inactive.map((items) => [...items]);
    for (const slot of targetSlots) {
      inactive[slot] = [
        ...(inactive[slot] ?? []),
        ...transferred.map((item) => ({
          ...structuredClone(item),
          queueItemId: randomQueueItemId(),
        })),
      ];
    }
    room.playlistSlots = { activeSlot: slots.activeSlot, inactive };
    this.reconcileAssetGarbageCollection(nowMs);
    room.playlistRevision += 1;
    room.revision += 1;
    const responseBody = { snapshot: publicSnapshot(room, auth.session) };
    this.storeSnapshotIdempotency(scope, key, fingerprint, room.revision);
    if (cancelEvent) this.enqueuePlaybackBroadcast(cancelEvent);
    if (playbackRemoval) this.enqueuePlaybackRemoval(playbackRemoval, nowMs);
    await this.persist();
    await this.broadcastServerEvent(
      this.invalidationEvent({
        playlistRevision: room.playlistRevision,
        ...(playbackRemoval ? { playbackRevision: room.playback.revision } : {}),
      }),
    );
    return jsonResponse(responseBody);
  }

  async handleCreateReservation(request: Request) {
    const auth = await this.requireSession(request, {
      activePresence: true,
      capability: 'asset.upload',
    });
    if (auth.response) return auth.response;
    const key = this.readIdempotencyKey(request);
    if (!key) return errorResponse('IDEMPOTENCY_KEY_REQUIRED', 400);
    const parsed = await this.parseBody(request);
    if (parsed.response) return parsed.response;
    const body = parsed.value;
    if (!hasExactKeys(body, ['byteLength', 'name', 'mime'], ['sha256'])) {
      return errorResponse('INVALID_REQUEST', 400);
    }
    const name = boundedString(body.name, MAX_MEDIA_NAME_LENGTH);
    if (
      !name ||
      !isSafeInteger(body.byteLength) ||
      body.byteLength <= 0 ||
      body.byteLength > ASSET_MAX_BYTES ||
      typeof body.mime !== 'string' ||
      !MIME_RE.test(body.mime) ||
      (body.sha256 !== undefined &&
        (typeof body.sha256 !== 'string' || !SHA256_RE.test(body.sha256)))
    ) {
      return errorResponse('INVALID_MEDIA', 400);
    }
    const normalizedBody = {
      byteLength: body.byteLength,
      name,
      mime: body.mime,
      ...(body.sha256 === undefined ? {} : { sha256: body.sha256 }),
    };
    const scope = `participant:${auth.session.participantId}:reserve`;
    const fingerprint = await this.idempotencyFingerprint(scope, normalizedBody);
    const replay = this.replayIdempotency(scope, key, fingerprint);
    if (replay) return replay;
    if (!this.env.PRO_MEDIA_BUCKET || !r2S3Config(this.env)) {
      return errorResponse('MEDIA_NOT_CONFIGURED', 503);
    }
    const assets = Object.values(this.activeRoom.assets);
    const reservations = assets.filter((asset) => asset.status === 'reserved');
    if (assets.length + Object.keys(this.activeRoom.stagingTombstones).length >= ASSET_MAX_ITEMS) {
      return errorResponse('ASSET_CAPACITY_EXCEEDED', 409);
    }
    if (reservations.length >= RESERVED_ASSET_MAX_ITEMS) {
      return errorResponse('RESERVATION_CAPACITY_EXCEEDED', 409);
    }
    if (
      reservations.filter((asset) => asset.reservedByParticipantId === auth.session.participantId)
        .length >= RESERVED_ASSET_MAX_ITEMS_PER_PARTICIPANT
    ) {
      return errorResponse('RESERVATION_CAPACITY_EXCEEDED', 409);
    }
    if (
      this.activeRoom.quota.usedBytes + this.activeRoom.quota.reservedBytes + body.byteLength >
      ROOM_QUOTA_BYTES
    ) {
      return errorResponse('ROOM_QUOTA_EXCEEDED', 409);
    }
    const nowMs = Date.now();
    const assetId = `asset_${randomToken(24)}`;
    const version = INITIAL_MEDIA_ASSET_VERSION;
    const objectPrefix = `${proRoomMediaPrefix(
      this.activeRoom.roomCode,
      this.activeRoom.roomGeneration,
    )}/assets/${assetId}/v${version}`;
    const stagingObjectKey = `${objectPrefix}/staging_${randomToken(18)}`;
    const objectKey = `${objectPrefix}/object_${randomToken(24)}`;
    const expiresAtMs = nowMs + this.uploadReservationTtlMs(body.byteLength);
    const uploadHeaders = {
      'content-type': body.mime,
      'x-amz-meta-mxqr-room': this.activeRoom.roomCode,
      ...proRoomGenerationUploadMetadataHeaders(this.activeRoom.roomGeneration),
      'x-amz-meta-mxqr-asset': assetId,
      'x-amz-meta-mxqr-version': String(version),
      'x-amz-meta-mxqr-bytes': String(body.byteLength),
      ...(body.sha256 === undefined ? {} : { 'x-amz-meta-mxqr-sha256': body.sha256 }),
    };
    // Content-Length is a forbidden browser request header: XHR supplies it
    // from the Blob body and application code cannot set it. Bind that
    // browser-generated value into SigV4 without returning it in the header
    // list that the client applies manually.
    const signedUploadHeaders = {
      'content-length': String(body.byteLength),
      ...uploadHeaders,
    };
    const presignTtl = Math.min(
      this.reservationTtlSeconds(),
      configuredNumber(this.env.PRESIGN_TTL_SECONDS, PRESIGN_TTL_SECONDS, 60, 3600),
    );
    const uploadUrl = await createR2PresignedUrl({
      env: this.env,
      method: 'PUT',
      objectKey: stagingObjectKey,
      headers: signedUploadHeaders,
      expiresInSeconds: presignTtl,
      now: new Date(nowMs),
    });
    if (!uploadUrl) return errorResponse('MEDIA_NOT_CONFIGURED', 503);

    this.activeRoom.assets[assetId] = {
      status: 'reserved',
      assetId,
      roomGeneration: this.activeRoom.roomGeneration,
      version,
      objectKey,
      stagingObjectKey,
      uploadExpiresAtMs: nowMs + presignTtl * 1000,
      reservedByParticipantId: auth.session.participantId,
      byteLength: body.byteLength,
      name,
      mime: body.mime,
      ...(body.sha256 === undefined ? {} : { sha256: body.sha256 }),
      createdAtMs: nowMs,
      expiresAtMs,
    };
    this.activeRoom.quota.reservedBytes += body.byteLength;
    this.activeRoom.revision += 1;
    const responseBody = {
      reservation: {
        assetId,
        version,
        byteLength: body.byteLength,
        expiresAtMs,
        upload: { method: 'PUT', url: uploadUrl, headers: uploadHeaders },
      },
      quota: { ...this.activeRoom.quota },
    };
    this.storeIdempotency(scope, key, fingerprint, responseBody, 200, expiresAtMs);
    await this.persist();
    return jsonResponse(responseBody);
  }

  async handleCompleteMedia(request: Request, assetId: string) {
    // Completion remains creator-only and requires an active heartbeat. A
    // client that leaves mid-upload can rejoin, but another participant cannot
    // adopt its still-valid presigned staging URL/reservation.
    const auth = await this.requireSession(request, {
      activePresence: true,
      capability: 'asset.upload',
    });
    if (auth.response) return auth.response;
    const key = this.readIdempotencyKey(request);
    if (!key) return errorResponse('IDEMPOTENCY_KEY_REQUIRED', 400);
    if (!OPAQUE_ID_RE.test(assetId)) return errorResponse('INVALID_ASSET_ID', 400);
    const parsed = await this.parseBody(request, 1024, false, true);
    if (parsed.response) return parsed.response;
    if (
      !parsed.empty &&
      (!hasExactKeys(parsed.value, [], ['durationSeconds']) ||
        (parsed.value.durationSeconds !== undefined &&
          (!isFiniteNumber(parsed.value.durationSeconds) ||
            parsed.value.durationSeconds <= 0 ||
            parsed.value.durationSeconds > MEDIA_MAX_DURATION_SECONDS)))
    )
      return errorResponse('INVALID_REQUEST', 400);
    const durationSeconds =
      !parsed.empty && isRecord(parsed.value) ? parsed.value.durationSeconds : undefined;
    const scope = `participant:${auth.session.participantId}:complete`;
    const fingerprint = await this.idempotencyFingerprint(scope, {
      assetId,
      ...(durationSeconds === undefined ? {} : { durationSeconds }),
    });
    const replay = this.replayIdempotency(scope, key, fingerprint);
    if (replay) return replay;
    const asset = this.activeRoom.assets[assetId];
    if (!asset || asset.status !== 'reserved' || asset.deletionPending) {
      return errorResponse('ASSET_NOT_FOUND', 404);
    }
    if (asset.reservedByParticipantId !== auth.session.participantId) {
      return errorResponse('RESERVATION_OWNER_REQUIRED', 403);
    }
    if (!this.env.PRO_MEDIA_BUCKET) return errorResponse('MEDIA_NOT_CONFIGURED', 503);
    if (serializedCoreStateByteLength(this.activeRoom) > STATE_MAX_BYTES - 8 * 1024) {
      this.recordDiagnostic('state_capacity', {
        reason: 'core',
        status: 409,
        operation: 'media_complete',
      });
      return errorResponse('ROOM_STATE_CAPACITY_EXCEEDED', 409);
    }
    const assetRoomGeneration = asset.roomGeneration;
    if (assetRoomGeneration !== this.activeRoom.roomGeneration) {
      return errorResponse('ROOM_STATE_INVALID', 503);
    }
    const stagingObjectKey = asset.stagingObjectKey;
    const uploadExpiresAtMs = asset.uploadExpiresAtMs;
    if (typeof stagingObjectKey !== 'string' || !isSafeInteger(uploadExpiresAtMs)) {
      return errorResponse('ROOM_STATE_INVALID', 503);
    }
    if (asset.completionSourceEtag !== undefined && !isCopySourceEtag(asset.completionSourceEtag)) {
      return errorResponse('ROOM_STATE_INVALID', 503);
    }
    const finalMetadata = {
      'mxqr-room': this.activeRoom.roomCode,
      'mxqr-generation': String(assetRoomGeneration),
      'mxqr-asset': asset.assetId,
      'mxqr-version': String(asset.version),
      'mxqr-bytes': String(asset.byteLength),
      ...(asset.sha256 === undefined ? {} : { 'mxqr-sha256': asset.sha256 }),
    };
    const objectMatchesReservation = (object: R2ObjectPort | null) => {
      const metadata = object?.customMetadata ?? {};
      return (
        object?.size === asset.byteLength &&
        object?.httpMetadata?.contentType === asset.mime &&
        Object.entries(finalMetadata).every(
          ([metadataKey, metadataValue]) => metadata[metadataKey] === metadataValue,
        ) &&
        (asset.sha256 !== undefined || metadata['mxqr-sha256'] === undefined)
      );
    };

    const finalObjectMatchesReservation = (object: R2ObjectPort | null) =>
      objectMatchesReservation(object) &&
      (asset.completionSourceEtag === undefined ||
        object?.customMetadata?.['mxqr-copy-source-etag'] === asset.completionSourceEtag);
    let stagingObject;
    let finalObject;
    try {
      [stagingObject, finalObject] = await Promise.all([
        this.env.PRO_MEDIA_BUCKET.head(stagingObjectKey),
        this.env.PRO_MEDIA_BUCKET.head(asset.objectKey),
      ]);
    } catch {
      this.recordDiagnostic('media_storage', { operation: 'media_complete', reason: 'check' });
      return errorResponse('MEDIA_STORAGE_UNAVAILABLE', 503);
    }

    // A prior completion may have created and verified the immutable final
    // object, then lost the Durable Object commit or response. Treat that exact
    // object as the recovery source instead of requiring staging to survive.
    if (!finalObjectMatchesReservation(finalObject) && !stagingObject) {
      return errorResponse('UPLOAD_INCOMPLETE', 409);
    }
    if (!finalObjectMatchesReservation(finalObject) && !objectMatchesReservation(stagingObject)) {
      try {
        await this.env.PRO_MEDIA_BUCKET.delete(stagingObjectKey);
      } catch {
        this.recordDiagnostic('media_storage', { operation: 'media_complete', reason: 'delete' });
        asset.expiresAtMs = Date.now() + 60_000;
        await this.persist();
        return errorResponse('MEDIA_STORAGE_UNAVAILABLE', 503);
      }
      this.activeRoom.quota.reservedBytes -= asset.byteLength;
      this.retainStagingTombstone(asset);
      delete this.activeRoom.assets[assetId];
      this.activeRoom.revision += 1;
      await this.persist();
      return errorResponse('UPLOAD_MISMATCH', 409);
    }

    if (!finalObjectMatchesReservation(finalObject)) {
      if (!isCopySourceEtag(stagingObject?.etag)) {
        this.recordDiagnostic('media_storage', { operation: 'media_complete', reason: 'check' });
        return errorResponse('MEDIA_STORAGE_UNAVAILABLE', 503);
      }
      if (
        asset.completionSourceEtag !== undefined &&
        asset.completionSourceEtag !== stagingObject.etag
      ) {
        return errorResponse('UPLOAD_MISMATCH', 409);
      }
      if (asset.completionSourceEtag === undefined) {
        // Persist before any external copy. A cancelled request may still
        // complete remotely; every retry must copy the same source identity.
        asset.completionSourceEtag = stagingObject.etag;
        await this.persist();
      }
      const bucket = this.env.PRO_MEDIA_BUCKET;
      const sourceEtag = asset.completionSourceEtag;
      const pinnedMetadata = { ...finalMetadata, 'mxqr-copy-source-etag': sourceEtag };
      const sizeBucketMiB = mediaSizeBucketMiB(asset.byteLength);
      const copyStartedAtMs = Date.now();
      const copied = await this.duringMediaCopy(() =>
        copyReservedMediaObject(this.env, asset, pinnedMetadata),
      );
      let copyReason: MediaCopyReason = copied.ok ? 'ok' : copied.reason;
      if (copied.ok) {
        try {
          finalObject = await bucket.head(asset.objectKey);
          if (finalObject?.etag !== copied.etag) copyReason = 'etag_mismatch';
          else if (!finalObjectMatchesReservation(finalObject)) copyReason = 'metadata_mismatch';
        } catch {
          copyReason = 'head';
        }
      }
      this.recordDiagnostic('media_copy', {
        operation: 'media_complete',
        reason: copyReason,
        status: copied.ok ? 200 : copied.status,
        elapsedMs: Date.now() - copyStartedAtMs,
        sizeBucketMiB,
      });
      if (copyReason !== 'ok') {
        // The presigned copy has no production history before 9.0.17, so any
        // outcome short of a verified final object falls back to the binding
        // promotion 9.0.16 used. After a timed-out copy this request has
        // already spent the 8 s copy deadline, so a fallback slower than the
        // remaining facade budget times out there; the same-key retry then
        // replays the stored answer. Only a read showing that the pinned
        // source changed refuses to write.
        const fallbackStartedAtMs = Date.now();
        const promoted = await this.duringMediaCopy(() =>
          promoteStagedMediaThroughBinding(
            bucket,
            { stagingObjectKey, sourceEtag },
            asset,
            pinnedMetadata,
            finalObjectMatchesReservation,
          ),
        );
        this.recordDiagnostic('media_copy_fallback', {
          operation: 'media_complete',
          reason: promoted.reason,
          elapsedMs: Date.now() - fallbackStartedAtMs,
          sizeBucketMiB,
        });
        // Otherwise keep both keys and the durable pin. A retry verifies and
        // reuses an exact final object, including one a late copy commits.
        if (promoted.reason !== 'ok') return errorResponse('MEDIA_STORAGE_UNAVAILABLE', 503);
        finalObject = promoted.finalObject;
      }
    }
    let committed;
    try {
      // This checkpoint includes the already-durable source pin. Do not let a
      // final commit failure rewind the outer route to its pre-copy checkpoint.
      committed = await this.withStateCapacityRollback(
        async () => {
          const completedAtMs = Date.now();
          asset.status = 'ready';
          delete asset.expiresAtMs;
          asset.completedAtMs = completedAtMs;
          // The optional client length (read by an App's bundled copy of the same,
          // possibly older reader) stays part of the idempotency fingerprint but is
          // never timing evidence: the server reads the stored object itself.
          this.enqueueAssetDurationProbe(asset);
          asset.stagingCleanupAfterMs = Math.max(uploadExpiresAtMs + 5_000, completedAtMs + 60_000);
          this.activeRoom.quota.reservedBytes -= asset.byteLength;
          this.activeRoom.quota.usedBytes += asset.byteLength;
          // Completion and playlist insertion are separate idempotent operations.
          // Start a conservative orphan deadline now; a later accepted snapshot that
          // references this asset clears the marker.
          this.reconcileAssetGarbageCollection(completedAtMs);
          this.activeRoom.revision += 1;
          const responseBody = { asset: publicAsset(asset), quota: { ...this.activeRoom.quota } };
          // The receipt outlives the orphan deadline above, so a same-key
          // Retry replays until the unnamed asset is collected (RO-53).
          this.storeIdempotency(
            scope,
            key,
            fingerprint,
            responseBody,
            200,
            completedAtMs + proRoomCompletionReceiptTtlMs(this.assetGcGraceMs()),
          );
          await this.persist();
          return jsonResponse(responseBody);
        },
        { rollbackStorageFailure: true, operation: 'media_complete' },
      );
    } catch (error) {
      if (!(error instanceof RoomStateStorageCommitError)) throw error;
      this.recordDiagnostic('media_storage', { operation: 'media_complete', reason: 'commit' });
      return errorResponse('MEDIA_STORAGE_UNAVAILABLE', 503);
    }
    if (!committed.ok) return committed;
    // Commit metadata and idempotency before deleting the only client-uploaded
    // copy. If cleanup is interrupted, alarm GC retries via
    // stagingCleanupAfterMs; if persistence failed, the next completion can
    // recover from the verified final object above.
    const cleanup = this.env.PRO_MEDIA_BUCKET.delete(stagingObjectKey).catch(() => {});
    if (typeof this.state.waitUntil === 'function') this.state.waitUntil(cleanup);
    return committed;
  }

  async handleMediaDuration(request: Request, assetId: string) {
    const auth = await this.requireSession(request, {
      activePresence: true,
      capability: 'playback.control',
    });
    if (auth.response) return auth.response;
    const parsed = await this.parseBody(request, 1024);
    if (parsed.response) return parsed.response;
    if (
      !hasExactKeys(parsed.value, ['assetVersion', 'byteLength', 'durationSeconds']) ||
      !isSafeInteger(parsed.value.assetVersion) ||
      parsed.value.assetVersion <= 0 ||
      !isSafeInteger(parsed.value.byteLength) ||
      parsed.value.byteLength <= 0 ||
      !isFiniteNumber(parsed.value.durationSeconds) ||
      parsed.value.durationSeconds <= 0 ||
      parsed.value.durationSeconds > MEDIA_MAX_DURATION_SECONDS
    )
      return errorResponse('INVALID_REQUEST', 400);
    const asset = this.activeRoom.assets[assetId];
    if (!asset || asset.status !== 'ready' || asset.deletionPending)
      return errorResponse('ASSET_NOT_FOUND', 404);
    if (
      asset.version !== parsed.value.assetVersion ||
      asset.byteLength !== parsed.value.byteLength ||
      asset.roomGeneration !== this.activeRoom.roomGeneration
    )
      return errorResponse('ASSET_VERSION_CONFLICT', 409);
    // Best-effort metadata: acknowledge a refused length as a no-op, exactly as
    // a duplicate, so current clients neither surface nor retry it.
    if (this.controllerDurationContradictsMeasurement(asset, parsed.value.durationSeconds))
      return jsonResponse({ ok: true });
    const stored = this.storeAssetDuration(asset, parsed.value.durationSeconds, 'controller');
    const evidence = this.assetDurationEvidence(asset);
    if (
      !stored &&
      (evidence?.source !== 'controller' ||
        evidence.durationSeconds !== parsed.value.durationSeconds)
    )
      return errorResponse('ROOM_STATE_CAPACITY_EXCEEDED', 409);
    // A decode reported before any current server read still gets one bounded
    // read, which may set its floor or retroactively replace it.
    const queued = this.enqueueAssetDurationProbe(asset);
    if (stored || queued) await this.persist();
    return jsonResponse({ ok: true });
  }

  async handleDownloadMedia(request: Request, assetId: string) {
    const auth = await this.requireSession(request, { activePresence: true });
    if (auth.response) return auth.response;
    if (!OPAQUE_ID_RE.test(assetId)) return errorResponse('INVALID_ASSET_ID', 400);
    const asset = this.activeRoom.assets[assetId];
    if (!asset || asset.status !== 'ready' || asset.deletionPending) {
      return errorResponse('ASSET_NOT_FOUND', 404);
    }
    const nowMs = Date.now();
    const ttl = configuredNumber(this.env.PRESIGN_TTL_SECONDS, PRESIGN_TTL_SECONDS, 60, 3600);
    const url = await createR2PresignedUrl({
      env: this.env,
      method: 'GET',
      objectKey: asset.objectKey,
      expiresInSeconds: ttl,
      now: new Date(nowMs),
    });
    if (!url) return errorResponse('MEDIA_NOT_CONFIGURED', 503);
    return jsonResponse({
      asset: publicAsset(asset),
      download: { url, expiresAtMs: nowMs + ttl * 1000 },
    });
  }

  async handleDeleteMedia(request: Request, assetId: string) {
    const auth = await this.requireSession(request, {
      activePresence: true,
      capability: 'asset.upload',
    });
    if (auth.response) return auth.response;
    const key = this.readIdempotencyKey(request);
    if (!key) return errorResponse('IDEMPOTENCY_KEY_REQUIRED', 400);
    if (!OPAQUE_ID_RE.test(assetId)) return errorResponse('INVALID_ASSET_ID', 400);
    if (request.body && (request.headers.get('content-length') || '') !== '0')
      return errorResponse('INVALID_REQUEST', 400);
    const scope = `participant:${auth.session.participantId}:delete`;
    const fingerprint = await this.idempotencyFingerprint(scope, { assetId });
    const markerFence = this.findAssetDeletionRequest(scope, key);
    if (
      markerFence &&
      (markerFence.assetId !== assetId ||
        !constantTimeEqual(markerFence.request.fingerprint, fingerprint))
    ) {
      return errorResponse('IDEMPOTENCY_CONFLICT', 409);
    }
    const existingRecord = this.idempotencyRecord(scope, key);
    if (existingRecord) {
      if (!constantTimeEqual(existingRecord.fingerprint, fingerprint)) {
        return errorResponse('IDEMPOTENCY_CONFLICT', 409);
      }
      if (existingRecord.kind !== 'asset-delete-pending') {
        const replay = this.replayIdempotency(scope, key, fingerprint);
        if (replay) return replay;
      }
    }
    const asset = this.activeRoom.assets[assetId];
    if (
      !asset ||
      (asset.status !== 'reserved' && asset.status !== 'ready' && asset.status !== 'deleting')
    ) {
      return existingRecord?.kind === 'asset-delete-pending'
        ? errorResponse('MEDIA_STORAGE_UNAVAILABLE', 503)
        : errorResponse('ASSET_NOT_FOUND', 404);
    }
    if (asset.deletionPending) {
      const pendingRequest = asset.deletionPending.request;
      if (
        !pendingRequest ||
        pendingRequest.scope !== scope ||
        pendingRequest.key !== key ||
        !constantTimeEqual(pendingRequest.fingerprint, fingerprint)
      ) {
        return errorResponse('ASSET_NOT_FOUND', 404);
      }
      if (
        asset.deletionPending.originalStatus === 'ready' &&
        this.referencedAssetIds().has(assetId)
      ) {
        return errorResponse('ASSET_IN_USE', 409);
      }
      const responseBody = await this.continueAssetDeletion(assetId, Date.now());
      return responseBody
        ? jsonResponse(responseBody)
        : errorResponse('MEDIA_STORAGE_UNAVAILABLE', 503);
    }
    if (this.referencedAssetIds().has(assetId)) return errorResponse('ASSET_IN_USE', 409);
    if (!this.env.PRO_MEDIA_BUCKET) return errorResponse('MEDIA_NOT_CONFIGURED', 503);
    const nowMs = Date.now();
    await this.beginAssetDeletion(asset, {
      reason: 'explicit',
      requestedAtMs: nowMs,
      retryAtMs: nowMs,
      request: { scope, key, fingerprint },
    });
    const responseBody = await this.continueAssetDeletion(assetId, nowMs);
    return responseBody
      ? jsonResponse(responseBody)
      : errorResponse('MEDIA_STORAGE_UNAVAILABLE', 503);
  }

  async prune(nowMs: number) {
    if (this.activeRoom.status === 'decommissioning') {
      await this.continueDecommission(nowMs);
      return true;
    }
    if (this.activeRoom.status === 'decommissioned') {
      if ((this.activeRoom.decommission?.maintenanceAtMs || 0) <= nowMs) {
        await this.maintainDecommissionedTombstone(nowMs);
        return true;
      }
      return false;
    }
    const expiredPresenceCount = Object.values(this.activeRoom.presence.participants).filter(
      (participant) => !this.isPresenceCurrent(participant, nowMs),
    ).length;
    // This also migrates ready assets written before gcAfterMs existed and
    // repairs stale markers on assets that are referenced by the playlist.
    let playbackTransitionOutcome = null;
    let changed =
      this.systemAudioMigrationPending ||
      this.effectsMigrationPending ||
      this.queueModeMigrationPending ||
      this.accountIdentityMigrationPending ||
      this.developerCommandMigrationPending ||
      this.playbackAuthorityMigrationPending ||
      this.assetDeletionMigrationPending ||
      this.playlistSlotsMigrationPending ||
      this.reconcileSystemAudio(nowMs);
    if (
      this.activeRoom.pendingPlaybackTransition &&
      this.activeRoom.pendingPlaybackTransition.deadlineAtMs <= nowMs
    ) {
      playbackTransitionOutcome = this.commitPendingPlaybackTransition(nowMs);
      changed = true;
    }
    // YouTube-only rooms have no ready R2 assets and therefore need no
    // playlist reference scan. Rooms with ready media compute the set once and
    // reuse it for both marker repair and the due-GC safety check below.
    const hasReadyAssets = Object.values(this.activeRoom.assets).some(
      (asset) => asset.status === 'ready' || asset.deletionPending?.originalStatus === 'ready',
    );
    const referencedAssets = hasReadyAssets ? this.referencedAssetIds() : new Set<string>();
    changed = this.reconcileAssetGarbageCollection(nowMs, referencedAssets) || changed;
    let accountLeasePresenceChanged = false;
    for (const [tokenHash, session] of Object.entries(this.activeRoom.sessions)) {
      if (
        session.expiresAtMs <= nowMs ||
        session.authEpoch !== this.activeRoom.authEpoch ||
        session.roomGeneration !== this.activeRoom.roomGeneration
      ) {
        changed = this.removePresence(session.participantId, nowMs) || changed;
        changed = this.removeSessionRecord(tokenHash) || changed;
        changed = true;
        continue;
      }
      if (session.accountId && this.accountLeaseEndsAtMs(session) <= nowMs) {
        const detached = this.detachAccountSession(session, nowMs);
        if (detached) {
          changed = true;
          accountLeasePresenceChanged =
            accountLeasePresenceChanged || detached.participant !== null;
        }
      }
    }
    changed = this.pruneExpiredPresence(nowMs) || changed;
    changed = this.reconcilePlaybackDurationProbe(nowMs) || changed;
    // Repair legacy detachments that lost their session reference, and reclaim
    // ordinary identities once their final live or retained session is gone.
    // Owner and delegated-admin records deliberately outlive all sessions.
    changed = this.pruneOrphanedAccountMembers() || changed;
    if (accountLeasePresenceChanged) this.scheduleServerEvent(this.presenceEvent());
    changed = (await this.processDeveloperCommands(nowMs)) || changed;
    for (const [commandId, command] of Object.entries(this.activeRoom.developerCommands)) {
      if (
        command.status !== 'pending' &&
        command.status !== 'dispatched' &&
        command.retainUntilMs <= nowMs
      ) {
        this.syncDeveloperCommandIdempotency(command);
        delete this.activeRoom.developerCommands[commandId];
        changed = true;
      }
    }
    for (const [key, record] of Object.entries(this.activeRoom.developerCommandIdempotency)) {
      if (record.expiresAtMs <= nowMs) {
        delete this.activeRoom.developerCommandIdempotency[key];
        changed = true;
      }
    }
    for (const [key, record] of Object.entries(this.activeRoom.idempotency)) {
      if (this.idempotencyRecordIsExpired(record, nowMs)) {
        delete this.activeRoom.idempotency[key];
        changed = true;
      } else {
        changed = this.capBrowserReceiptLifetime(key, record, nowMs) || changed;
      }
    }
    for (const [key, record] of Object.entries(this.activeRoom.presenceCloseIdempotency)) {
      // Sessions were pruned above; release the receipts they leave behind,
      // including after leave, kicks, PIN changes, suspension, and transfer.
      // A removed session never authenticates again, and a session recreated
      // under the same deterministic token gets a new participant, so such a
      // receipt can never replay. The close handler never writes a key that
      // names no session.
      const sessionHash = PRESENCE_CLOSE_RECEIPT_SESSION_RE.exec(key)?.[1];
      if (
        record.expiresAtMs <= nowMs ||
        sessionHash === undefined ||
        this.activeRoom.sessions[sessionHash] === undefined
      ) {
        delete this.activeRoom.presenceCloseIdempotency[key];
        changed = true;
      }
    }
    for (const [key, record] of Object.entries(this.activeRoom.developerMutationIdempotency)) {
      if (record.expiresAtMs <= nowMs) {
        delete this.activeRoom.developerMutationIdempotency[key];
        changed = true;
      }
    }
    for (const [key, record] of Object.entries(this.activeRoom.sessionCreateIdempotency)) {
      if (record.expiresAtMs <= nowMs) {
        delete this.activeRoom.sessionCreateIdempotency[key];
        changed = true;
      }
    }
    // Sessions were pruned above. A notice whose hash is live again (the same
    // deterministic credential admitted anew) is released with stale ones.
    for (const [tokenHash, notice] of Object.entries(this.activeRoom.sessionRevocationNotices)) {
      if (!this.sessionRevocationNoticeIsCurrent(tokenHash, notice, nowMs)) {
        delete this.activeRoom.sessionRevocationNotices[tokenHash];
        changed = true;
      }
    }
    for (const [assetId, tombstone] of Object.entries(this.activeRoom.stagingTombstones)) {
      if (tombstone.cleanupAfterMs > nowMs) continue;
      if (!this.env.PRO_MEDIA_BUCKET) {
        tombstone.cleanupAfterMs = nowMs + ASSET_GC_RETRY_SECONDS * 1000;
        changed = true;
        continue;
      }
      try {
        const quietWindowComplete = await this.advanceStagingObjectCleanup(
          tombstone,
          tombstone.finalObjectKey
            ? [tombstone.objectKey, tombstone.finalObjectKey]
            : tombstone.objectKey,
          nowMs,
        );
        if (quietWindowComplete) delete this.activeRoom.stagingTombstones[assetId];
        changed = true;
      } catch {
        delete tombstone.emptySinceMs;
        tombstone.cleanupAfterMs = nowMs + ASSET_GC_RETRY_SECONDS * 1000;
        changed = true;
      }
    }
    let deletionsLeft = ASSET_DELETIONS_PER_PASS;
    for (const [assetId, asset] of Object.entries(this.activeRoom.assets)) {
      if (asset.deletionPending) {
        if (asset.deletionPending.retryAtMs <= nowMs) {
          // A valid intent is created only after the reference check. Treat an
          // impossible stored conflict conservatively rather than deleting a
          // ready asset that a playlist still names.
          if (asset.deletionPending.originalStatus === 'ready' && referencedAssets.has(assetId)) {
            asset.deletionPending.retryAtMs = nowMs + ASSET_GC_RETRY_SECONDS * 1000;
            changed = true;
          } else if (deletionsLeft > 0) {
            deletionsLeft -= 1;
            await this.continueAssetDeletion(assetId, nowMs);
          }
        }
        continue;
      }
      const stagingObjectKey = asset.stagingObjectKey;
      const stagingCleanupAfterMs = asset.stagingCleanupAfterMs;
      if (
        stagingObjectKey &&
        isSafeInteger(stagingCleanupAfterMs) &&
        stagingCleanupAfterMs <= nowMs
      ) {
        if (!this.env.PRO_MEDIA_BUCKET) {
          asset.stagingCleanupAfterMs = nowMs + ASSET_GC_RETRY_SECONDS * 1000;
          changed = true;
        } else {
          try {
            const quietWindowComplete = await this.advanceStagingObjectCleanup(
              asset,
              stagingObjectKey,
              nowMs,
              'stagingCleanupAfterMs',
              'stagingEmptySinceMs',
            );
            if (quietWindowComplete) {
              delete asset.stagingObjectKey;
              delete asset.stagingCleanupAfterMs;
              delete asset.stagingEmptySinceMs;
              delete asset.uploadExpiresAtMs;
            }
            changed = true;
          } catch {
            delete asset.stagingEmptySinceMs;
            asset.stagingCleanupAfterMs = nowMs + ASSET_GC_RETRY_SECONDS * 1000;
            changed = true;
          }
        }
      }
      const expiresAtMs = asset.expiresAtMs;
      if (asset.status === 'reserved' && isSafeInteger(expiresAtMs) && expiresAtMs <= nowMs) {
        // A file left for the next pass is still due, so scheduleAlarm() wakes
        // the room for it at once.
        if (deletionsLeft === 0) continue;
        deletionsLeft -= 1;
        await this.beginAssetDeletion(asset, {
          reason: 'reservation-expired',
          requestedAtMs: nowMs,
          retryAtMs: nowMs,
        });
        await this.continueAssetDeletion(assetId, nowMs);
        continue;
      }
      const gcAfterMs = asset.gcAfterMs;
      if (asset.status === 'ready' && isSafeInteger(gcAfterMs) && gcAfterMs <= nowMs) {
        // Never trust the marker alone: a later snapshot may have restored one
        // or several references since it was created.
        if (referencedAssets.has(assetId)) {
          delete asset.gcAfterMs;
          changed = true;
          continue;
        }
        if (deletionsLeft === 0) continue;
        deletionsLeft -= 1;
        await this.beginAssetDeletion(asset, {
          reason: 'orphan-gc',
          requestedAtMs: nowMs,
          retryAtMs: nowMs,
        });
        await this.continueAssetDeletion(assetId, nowMs);
      }
    }
    for (const [key, value] of Object.entries(this.activeRoom.rateLimits)) {
      if (value.resetAtMs <= nowMs) {
        delete this.activeRoom.rateLimits[key];
        changed = true;
      }
    }
    for (const [key, value] of Object.entries(this.activeRoom.botRateLimits)) {
      if (value.resetAtMs <= nowMs) {
        delete this.activeRoom.botRateLimits[key];
        changed = true;
      }
    }
    for (const [nonceHash, expiresAtMs] of Object.entries(this.activeRoom.consumedRecoveryNonces)) {
      if (expiresAtMs <= nowMs) {
        delete this.activeRoom.consumedRecoveryNonces[nonceHash];
        changed = true;
      }
    }
    for (const [nonceHash, record] of Object.entries(
      this.activeRoom.consumedOwnershipTransferClaims || {},
    )) {
      if (record.expiresAtMs <= nowMs) {
        delete this.activeRoom.consumedOwnershipTransferClaims[nonceHash];
        changed = true;
      }
    }
    changed = this.pruneAccountDeletionTombstones(nowMs) || changed;
    this.enqueuePlaybackOutcome(playbackTransitionOutcome, nowMs);
    if (changed) {
      await this.persist();
      if (expiredPresenceCount > 0) {
        this.recordDiagnostic('presence_expire', { affectedCount: expiredPresenceCount });
      }
      this.systemAudioMigrationPending = false;
      this.effectsMigrationPending = false;
      this.queueModeMigrationPending = false;
      this.accountIdentityMigrationPending = false;
      this.developerCommandMigrationPending = false;
      this.playbackAuthorityMigrationPending = false;
      this.assetDeletionMigrationPending = false;
      this.playlistSlotsMigrationPending = false;
    }
    // Complete after liveness pruning and its independent maintenance writes.
    // Natural advance has its own atomic rollback boundary: an R2 cleanup above
    // must not be rewound, but a failed playback commit must not survive solely
    // in memory and later leak as an uncommitted queue transition.
    const naturalDeadline = this.naturalPlaybackEndAtMs(nowMs);
    if (naturalDeadline !== null && naturalDeadline <= nowMs) {
      const advanced = await this.withStateCapacityRollback(
        async () => {
          const outcome = this.advanceCompletedPlayback(nowMs);
          if (!outcome) return false;
          this.enqueuePlaybackOutcome(outcome, nowMs);
          await this.persist();
          return true;
        },
        { rollbackStorageFailure: true },
      );
      if (advanced === true) {
        this.naturalAdvanceRetry = null;
        changed = true;
      } else {
        // The past deadline is unchanged after a refused or empty advance.
        // Defer it so the alarm and every request's prune() do not spin.
        const playback = this.activeRoom.playback;
        this.naturalAdvanceRetry = {
          revision: playback.revision,
          updatedAtMs: playback.updatedAtMs,
          retryAtMs: Date.now() + PLAYBACK_NATURAL_ADVANCE_RETRY_MS,
        };
        await this.maintainAlarm();
      }
    }
    return changed;
  }

  async alarm() {
    if ((await readServiceMaintenance(this.env)).enabled) {
      if (typeof this.storage.setAlarm === 'function') {
        const retryAtMs = Date.now() + 60_000;
        try {
          await this.storage.setAlarm(retryAtMs);
          this.scheduledAlarmMs = retryAtMs;
        } catch {
          // A later request or control-plane recovery can install the next
          // ordinary alarm. Maintenance still fails closed for room mutation.
        }
      }
      return;
    }
    await this.withMutation(async () => {
      // Cloudflare removes the due alarm before invoking this callback. Clear
      // the in-memory hint so scheduleAlarm() can install the next deadline.
      this.scheduledAlarmMs = null;
      if (this.ready) await this.ready;
      if (!this.room) await this.loadRoomFromStorage();
      if (!this.room) return;
      this.normalizeLoadedSystemAudio();
      this.normalizeLoadedEffects();
      this.normalizeLoadedQueueMode();
      this.normalizeLoadedOwnershipTransfer();
      this.normalizeLoadedDeveloperCommands();
      this.normalizeLoadedSecurityLedgers();
      this.normalizeLoadedPlaybackAuthority();
      this.normalizeLoadedSignalingOutbox();
      this.normalizeLoadedAssetDeletions();
      this.normalizeLoadedPlaylistSlots();
      const nowMs = Date.now();
      await this.prune(nowMs);
      if (this.heartbeatDurabilityDirty) {
        try {
          await this.persist();
        } catch {
          await this.scheduleHeartbeatPersistRetryAlarm();
          return;
        }
      }
      await this.drainSignalingOutbox(nowMs);
      await this.maintainAlarm();
      this.startDurationWork();
    });
  }
}
