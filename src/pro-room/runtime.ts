import { APP_UPDATE_REQUIRED_CODE } from '../../cloudflare/app-build-floor-contract.ts';
import { requestForcedAppUpdate } from '../core/app-build.ts';
import { log } from '../core/log.ts';
import { bus } from '../core/events.ts';
import { batchSetState, getState, setState } from '../core/state.ts';
import { clearManagedTimer, getManagedTimer, setManagedTimer } from '../core/timers.ts';
import { PLAYLIST_SLOT_COUNT } from '../core/constants.ts';
import { scheduleDocumentReload, scheduleSessionReset } from '../core/session-reset.ts';
import { t, type I18nKey } from '../i18n/index.ts';
import { navigateToAppHome } from '../core/navigation.ts';
import { getAccountSnapshot, getAccountStatsScope, subscribeAccount } from '../account/state.ts';
import { noteAccountSessionRefused } from '../account/session.ts';
import { ProRoomAccountReconciler } from './account-reconciliation.ts';
import {
  isProRoomAccountDetachRecoveryTarget,
  proRoomAccountCommitIdentityMatchesSnapshot,
  proRoomAccountIdentityProjectionKey,
  projectProRoomAccountCommitIdentity,
  sameProRoomAccountCommitIdentity,
  type ProRoomAccountCommitIdentity,
} from './account-runtime-identity.ts';
import {
  classifyProAccountIdentityLeaseFailure,
  getProAccountIdentityLeaseRenewDelayMs,
  getProAccountIdentityLeaseRetryDelayMs,
  planProAccountIdentityLease,
  PRO_ACCOUNT_IDENTITY_LEASE_RENEW_INTERVAL_MS,
} from './account-lease-policy.ts';
import { announceTracksAddedLocally } from '../chat/queue-events.ts';
import { announceSystemMessageLocally, receiveProRoomRealtimeChat } from '../chat/protocol.ts';
import { showDialog } from '../ui/dialog.ts';
import { showLoader, showToast, updateLoader } from '../ui/toast.ts';
import {
  acceptCanonicalRoomSettings,
  cancelSettingsChangeNotification,
  canPublishSynchronizedSettings,
  captureRoomEffectsState,
  captureRoomSettingsSyncState,
  isSettingsSyncEnabled,
} from '../audio/effects.ts';
import {
  isSystemAudioCaptureActive,
  isSystemAudioCaptureStartPending,
  isSystemAudioHoldingPlayer,
} from '../audio/system-audio-policy.ts';
import {
  roomEffectsEqual,
  type ProRoomSettingsSyncSnapshot,
  type RoomEffectsState,
} from '../core/room-effects.ts';
import { applyPlaylistProjection, moveQueueItemBefore } from '../player/queue-model.ts';
import {
  getTrackKeyFromItem,
  isTrackFailed,
  liveAudioBufferPcmBytes,
  setCurrentAudioBuffer,
  setPendingRecoveryTarget,
} from '../player/_state.ts';
import {
  claimTrackLoadFailureNotice,
  forgetTrackLoadFailureNotice,
  isTrackLoadFailureNoticed,
} from '../player/track-load-notice.ts';
import {
  isAudioDecodeAdmissionError,
  reserveEncodedReceiveMemoryWithinBudget,
} from '../player/decode-admission.ts';
import {
  applyPlaylistQueueModeState,
  capturePlaylistQueueModeState,
  clearPreloadState,
  getQueueOrder,
  reconcileShuffleOrderForCurrentPlaylist,
} from '../player/playlist.ts';
import { schedulePreload } from '../storage/preload.ts';
import { setPlaybackTrackMeta } from '../player/ownership.ts';
import { resolveYouTubePlaylistManifest } from '../youtube/search.ts';
import {
  hasRoomCapability,
  resetRoomContext,
  roomCapabilityStatus,
  setRoomContext,
} from '../rooms/authority.ts';
import type {
  PlaylistItem,
  PlaylistStorageUsage,
  QueueItemId,
  RoomContext,
} from '../types/index.ts';
import {
  parseProQueueAdditionFrame,
  type ProQueueAdditionFrame,
} from '../network/transport/types.ts';
import {
  publishSignalingReconnectAttempt,
  SIGNALING_RECOVERY_MAX_ATTEMPTS,
} from '../network/signaling-health.ts';
import { prepareRoomSessionFeatures } from '../network/room-session-feature-loader.ts';
import {
  ProRoomApiClient,
  ProRoomApiError,
  parseProRoomPlaybackCancelEvent,
  parseProRoomPlaybackCommitEvent,
  parseProRoomPlaybackPrepareEvent,
  type ActivateProRoomInput,
  type CreateProRoomSessionInput,
  type EnterProRoomPresenceOptions,
  type ProRoomBotCommandResult,
  type ProRoomBootstrap,
  type ProRoomPinMembershipChoice,
  type RecoverProRoomOwnerInput,
  type TransferProRoomOwnerInput,
} from './api.ts';
import { isProRoomClosed, isServiceMaintenance } from './api-error.ts';
import {
  acknowledgeProRoomRemoval,
  isProRoomPinRemovalReason,
  isProRoomRemovalReason,
  showProRoomClosedNotice,
  showProRoomPinRemovalNotice,
  showProRoomRemovalNotice,
} from './session-end-notice.ts';
import type {
  ProRoomAdministrator,
  ProRoomPermissionSet,
  ProRoomPlaybackCheckpoint,
  ProRoomPresenceParticipant,
  ProRoomR2Source,
  ProRoomSnapshot,
} from './contracts.ts';
import { queueModeMatchesPlaylist, type ProRoomQueueModeSnapshot } from './queue-mode.ts';
import { applyProRoomSnapshotMonotonically } from './revision.ts';
import { RoomSettingsIntentTracker } from './effects-reconciliation.ts';
import { PersistedResourceLane } from './persisted-resource-lane.ts';
import {
  isTransientSettingsSyncFailure,
  SettingsSyncCheckpointState,
  settingsSyncRetryDelayMs,
  type SettingsSyncCheckpointToken,
} from './settings-sync-retry.ts';
import {
  diffProPresenceMembers,
  projectAuthoritativeProDevices,
  projectProPresenceMembers,
  type ProPresenceMemberProjection,
} from './presence-projection.ts';
import {
  claimLegacyYouTubeManifestCandidates,
  hydrateProRoomYouTubeManifests,
  sameStringArray,
} from './youtube-manifest-policy.ts';
import {
  invalidateProRoomMediaHookSession,
  registerProRoomMediaHooks,
  renewProRoomMediaHookSession,
  type ProRoomMediaHooks,
} from './media-hooks.ts';
import { waitForProRoomPresenceClose } from './hard-close.ts';
import { createProRoomIdempotencyKey } from './idempotency.ts';
import {
  ProRoomPlaybackController,
  type ProRoomPlaybackPlaylistLease,
  type ProRoomPlaybackReconciliationLiveness,
} from './playback-controller.ts';
import { cancelParticipantLocalProPlaybackPreparation } from './playback-authority-hooks.ts';
import {
  registerProRoomHardCloseHandler,
  registerProRoomLeaveHandler,
  registerProRoomSignalingEpochAdvanceHandler,
  registerProRoomSignalingReconnectHandler,
} from './lifecycle-hook.ts';
import { ProRoomHeartbeatSingleFlight } from './heartbeat-single-flight.ts';
import { ProRoomMediaTransfer } from './media-transfer.ts';
import {
  getProRoomServerNow,
  onProRoomRealtimeConnection,
  onProRoomRealtimeEvent,
  proRoomServerBridge,
  type ProRealtimeRelayEnvelope,
  type ProServerEventEnvelope,
} from './network-bridge.ts';
import {
  cloneProRoomAdministrators,
  administratorEndedByLogin,
  ownAdministratorChange,
  reconcileProRoomAdministratorDirectory,
} from './administrator-directory.ts';
import { completeProRoomPinRotation } from './pin-rotation.ts';
import { ProRoomPlaylistProjection } from './playlist-projection.ts';
import {
  ProRoomPlaylistStateManager,
  type ProRoomFirstAppendSelectionRequest,
} from './playlist-state-manager.ts';
import {
  ProRoomUploadQueue,
  splitProRoomUploadSizes,
  type ProRoomUploadBatchSettledResult,
} from './upload-queue.ts';
import { setActiveProRoomUploadQueue } from './active-upload-queue.ts';
import {
  describeProRoomUploadFailures,
  resolveProRoomUploadFailureDialog,
} from './upload-failure-dialog.ts';
import {
  findRemovedProRoomQueueItemIds,
  resolveProRoomRemovalTransition,
} from './playlist-transition.ts';
import {
  ProRoomSessionController,
  type ProRoomClaimAccepted,
  type ProRoomSessionObserver,
} from './session-controller.ts';
import {
  markProRoomTransportExhausted,
  markProRoomTransportRecovered,
  publishProRoomMaintenance,
  requestProRoomTransportRecovery,
  resetProRoomTransportRecovery,
} from './transport-recovery.ts';
import { onProRoomTabTakeover } from './tab-handoff.ts';
import {
  acceptProSystemAudioHeartbeatState,
  announceProSystemAudioShareEnd,
  bindProSystemAudioSession,
  configureProSystemAudioService,
  getProSystemAudioViewState,
  handOverProSystemAudioPlaybackRestore,
  isProSystemAudioPlaybackRestoreCurrent,
  refreshProSystemAudioState,
  releaseLocalProSystemAudioLease,
  resetProSystemAudioService,
  resetProSystemAudioRetries,
  resumeHiddenProSystemAudioPlaybackRestore,
} from './system-audio-service.ts';

// RO-29 timings (owner decision 2026-12-01). The room drops a presence 45 s
// after its last accepted heartbeat, so one failed heartbeat must not leave
// the next one 15 s away.
const HEARTBEAT_INTERVAL_MS = 15_000;
/**
 * The presence heartbeat request's own deadline: longer than the App's 5 s
 * wait for the PRO room Worker, so a slow answer still arrives, and shorter
 * than the generic 15 s request lifetime, so a hung request leaves time for a
 * retry before the presence lapses.
 */
const HEARTBEAT_REQUEST_TIMEOUT_MS = 8_000;
/**
 * The waits after one and after two failed heartbeats in a row, each drawn
 * at random inside its window so retries leave the failing second; after a
 * third failure the loop is back on HEARTBEAT_INTERVAL_MS. A success resets it.
 * A spent control-channel recovery whose last presence request failed also
 * waits the first window before the exhausted phase's first heartbeat.
 */
const HEARTBEAT_FAILURE_RETRY_WINDOWS_MS = [
  [2_000, 4_000],
  [5_000, 8_000],
] as const;
/**
 * Every phone answers the same invalidation broadcast with a heartbeat, so
 * each waits a random time up to this long first.
 */
const INVALIDATION_HEARTBEAT_MAX_DELAY_MS = 3_000;
const INVALIDATION_HEARTBEAT_TIMER = 'pro-room-invalidation-heartbeat';
const VISIBILITY_PLAYBACK_RECOVERY_RETRY_MS = [1_000, 3_000, 10_000, 15_000] as const;
const VISIBILITY_PLAYBACK_RECOVERY_TIMER = 'pro-room-visibility-playback-recovery';
const CONTROL_CHANNEL_RECOVERY_RETRY_MS = [1_000, 2_000, 4_000, 8_000, 15_000] as const;
/** Each control-channel recovery wait grows by a random 0 to 15 percent. */
const CONTROL_CHANNEL_RECOVERY_JITTER_RATIO = 0.15;
/**
 * Once the recovery budget is spent, one channel rebuild this often (with the
 * same jitter), and at once on 'online' or a visible return.
 */
const CONTROL_CHANNEL_REBUILD_INTERVAL_MS = 60_000;
const CONTROL_CHANNEL_REBUILD_TIMER = 'pro-room-control-channel-rebuild';
const HEARTBEAT_TIMER = 'pro-room-heartbeat';
const ACCOUNT_IDENTITY_LEASE_TIMER = 'pro-room-account-identity-lease';
const EFFECTS_CHECKPOINT_DEBOUNCE_MS = 350;
const EFFECTS_CHECKPOINT_DEBOUNCE_TIMER = 'pro-room-effects-checkpoint-debounce';
const QUEUE_MODE_CHECKPOINT_DEBOUNCE_MS = 350;
const QUEUE_MODE_CHECKPOINT_DEBOUNCE_TIMER = 'pro-room-queue-mode-checkpoint-debounce';
/** A refusal that no wait can change is sent again this often, then the room's mode returns. */
const QUEUE_MODE_CHECKPOINT_REFUSED_RETRIES = 3;
const QUEUE_ADDITION_FLUSH_TIMER = 'pro-room-queue-addition-flush';
const QUEUE_ADDITION_REORDER_WINDOW_MS = 100;
const EXPLICIT_LEAVE_CLOSE_TIMEOUT_MS = 1_200;
const api = new ProRoomApiClient();
configureProSystemAudioService(
  api,
  async (liveness) => {
    // The service decides when to restore; this runtime owns whether the
    // background return it ran in is repaired (RO-21).
    const returnGeneration = visibilityReturnGeneration;
    const restored = await playbackController.reconcile({
      showLoading: false,
      youtubeOnly: true,
      rendezvous: true,
      preparePaused: true,
      liveness: heldForLocalShare(liveness),
    });
    if (
      restored &&
      liveness.isCurrent() &&
      isPageVisible() &&
      returnGeneration === visibilityReturnGeneration
    ) {
      // Applied while this return is shown, with no hide since the pass began:
      // a foreground repair waiting behind it would arm the same checkpoint again.
      visibilityReturnReconciledGeneration = returnGeneration;
    }
    if (!restored && holdsCheckpointReapply()) {
      // This device's own share start holds the restore: the start owes it if
      // no share starts, and a live share's end restores again.
      oweCheckpointReapply({ youtubeOnly: true, preparePaused: true });
      return true;
    }
    if (restored || !liveness.isCurrent()) return true;
    const snapshot = playlistManager?.snapshot ?? controller.snapshot;
    if (!snapshot) return false;
    if (snapshot.playback.state === 'idle' || snapshot.playback.queueItemId === null) return true;
    const item = snapshot?.playlist.find(
      (candidate) => candidate.queueItemId === snapshot.playback.queueItemId,
    );
    // File playback deliberately remains paused after sharing. A fresh
    // checkpoint with no YouTube target completes this restoration intent.
    return item?.source.kind === 'pro-r2';
  },
  holdCheckpointReapplyForLocalShare,
  oweCheckpointReapplyAfterFailedShareStart,
);
const bridge = proRoomServerBridge;

function observeProRoomRuntimeTask(operation: Promise<unknown>, context: string): void {
  operation.catch((error) => {
    log.warn(`[PRO] ${context} escaped its operation boundary`, error);
  });
}

let active = false;
/**
 * Playback frames of a control channel that opened while its room is still
 * being entered. finalizeOpenedRoom replays them; a newly opened channel, whose
 * ticket carries the room's pending transition, starts over.
 */
let entryPlaybackFrames: { frame: ProServerEventEnvelope; receivedAtMs: number }[] = [];
const ENTRY_PLAYBACK_FRAMES_MAX = 8;
let refreshInFlight = false;
let visibilityBound = false;
let visibilityPlaybackRecoveryPending = false;
let visibilityPlaybackRecoveryAttempt = 0;
/**
 * Media covered by the pending foreground repair. Showing the page starts a
 * YouTube-only pass at once (a hidden WebKit iframe can stop while the room
 * advances); local-file output must first pass the app's AudioContext
 * inspection, after which the background-return Sync widens the same pending
 * repair to every medium.
 */
let visibilityPlaybackRecoveryScope: 'youtube' | 'all' = 'youtube';
/** Identity of the repair pass currently awaiting reconciliation. */
let visibilityPlaybackRecoveryFlight: object | null = null;
/** Advances on every hidden transition: one value per background return. */
let visibilityReturnGeneration = 0;
/**
 * The return whose checkpoint a foreground repair, or a post-share restore
 * applied while that return was shown, has already re-applied.
 */
let visibilityReturnReconciledGeneration = -1;
/**
 * What the RO-21 hold for this device's own share start owes (2026-11-18):
 * the merged options of the re-apply passes the press stopped, or the hold
 * refused while the start was pending, and the canonical revision they were
 * for. The start's settlement spends it: a share that went live replaced the
 * playback (the controller settles what the press took over as the share's
 * stop left it), and a start that did not re-applies it once. A share that went
 * live in the room meanwhile narrows it to what a share's end does, and the
 * service's post-share restore of the idle view, when it runs one, takes it.
 */
interface OwedCheckpointReapply {
  revision: number | null;
  youtubeOnly: boolean;
  preparePaused: boolean;
  /** The foreground repair's scope when the hold stopped one. */
  visibilityRepair: 'youtube' | 'all' | null;
}
let owedCheckpointReapply: OwedCheckpointReapply | null = null;
/**
 * What a start that did not go live still owes while the room's share view is
 * not idle: another device's share preparing, or this device's own lease until
 * the room answers its release. The view's next idle spends it; another
 * device's share going live drops it, since the listener restore after that
 * share re-applies the checkpoint.
 */
let checkpointReapplyAwaitingIdleShare: OwedCheckpointReapply | null = null;
/** The re-apply after a start that did not go live, while it runs. */
let checkpointRearm: { readonly owed: OwedCheckpointReapply } | null = null;
/** Manual Sync and local-output rejoin requests still running. */
let reconciliationRequestsInFlight = 0;
/** One owner for every manual Sync, so a second press joins the first. */
const manualReconciliationOwner: ProRoomPlaybackReconciliationLiveness = {
  identity: {},
  isCurrent: () => true,
};
let playlistManager: ProRoomPlaylistStateManager | null = null;
let playlistProjection: ProRoomPlaylistProjection | null = null;
let mediaTransfer: ProRoomMediaTransfer | null = null;
/** The downloaded files of a room this tab is entering again (memory only). */
let reentryFiles: { roomCode: string; cache: ProRoomMediaTransfer['cache'] } | null = null;
let playlistRoomCode: string | null = null;
let playlistSignature = '';
let playlistRuntimeAbort: AbortController | null = null;
type PlaylistRuntimeLease = ProRoomPlaybackPlaylistLease;
let playlistRuntimeGeneration = 0;
let playlistRuntimeLease: PlaylistRuntimeLease | null = null;
// Each persisted resource owns one serial mutation lock and one coalescing
// refresh flight. Its domain predicates stay in this module, next to the
// checkpoint algorithms that deliberately differ between the two resources.
const effectsLane = new PersistedResourceLane<ProRoomSnapshot>({
  runtimeGeneration: () => playlistRuntimeGeneration,
  refreshStillRequired: effectsRefreshStillRequired,
  newerRefreshSnapshot: newerEffectsRefreshSnapshot,
});
const queueModeLane = new PersistedResourceLane<ProRoomSnapshot>({
  runtimeGeneration: () => playlistRuntimeGeneration,
  refreshStillRequired: queueModeRefreshStillRequired,
  newerRefreshSnapshot: newerQueueModeRefreshSnapshot,
});
let acceptedEffects: ProRoomSettingsSyncSnapshot | null = null;
let effectsNotificationGeneration = 0;
let effectsSilentThroughRevision = -1;
let effectsNotificationBaselinePending = false;
let effectsSilentRefreshPending = false;
let suppressEffectsCheckpoint = false;
const effectsIntent = new RoomSettingsIntentTracker();
const effectsCheckpointState = new SettingsSyncCheckpointState();
/** Whose unsaved room-effects change waits while the account is being confirmed. */
let effectsCheckpointHeldFor: string | null = null;
let acceptedQueueMode: ProRoomQueueModeSnapshot | null = null;
let suppressQueueModeCheckpoint = false;
let queueModeCheckpointDirty = false;
let queueModeCheckpointGeneration = 0;
let queueModeIntentRevision = 0;
type QueueModeIntentField = 'repeatMode' | 'shuffleEnabled';
let queueModeFieldIntentRevision: Record<QueueModeIntentField, number> = {
  repeatMode: 0,
  shuffleEnabled: 0,
};
let queueModeCheckpointRetryAttempt = 0;
/**
 * Whose unsaved repeat or shuffle change crosses an in-room re-entry, from the
 * presence expiry until the re-entered room settles who this is. The change
 * keeps the mode it was made on, so the room still wins where it moved on.
 */
let queueModeReentryOwner: { participantId: string; memberId: string } | null = null;
let terminalRecoveryOwner: symbol | null = null;
/** Cancels a session-end explanation once another open or leave owns the tab. */
let terminalRecoveryDialogAbort: AbortController | null = null;
let presenceRecoveryAbort: AbortController | null = null;
/** Ends the wait before an in-room re-entry's next try; null when none waits. */
let wakeReentryRetry: (() => void) | null = null;
/**
 * Presence heartbeat requests in a row that got no answer (RO-29). One that
 * has its answer resets it, even when a channel rebuild after it fails: the
 * room renewed the presence.
 */
let heartbeatFailureStreak = 0;
/** When the room last answered this presence. A locked phone stands still, so this grows old. */
let presenceAnsweredAtMs = 0;
/**
 * The control channel's recovery (RO-29): `recovering` holds the heartbeat
 * slot for its bounded attempts; `exhausted` has spent them, returned the
 * slot to the presence loop and rebuilds the channel on its own slow timer.
 */
let controlChannelRecoveryPhase: 'idle' | 'recovering' | 'exhausted' = 'idle';
let networkRefreshBound = false;
let controlChannelRecoveryAttempt = 0;
let controlChannelRecoveryGeneration: number | null = null;
let accountAuthorityStatus: 'confirmed' | 'pending' | 'denied' = 'confirmed';
let accountLeaseRenewalOwner: symbol | null = null;
let accountIdentityLeaseExpiresAtMs: number | null = null;
let accountIdentityLeaseRetryAttempt = 0;
/** Invalidates lease responses issued for an older App-account projection. */
let accountIdentityGeneration = 0;
/** Who this device was in the room when its authority was confirmed last. */
let confirmedViewer: ProRoomSnapshot['viewer'] = null;
let accountMediaHookRenewal: ReturnType<typeof invalidateProRoomMediaHookSession> = null;
let accountMediaHookRecovery: {
  renewal: NonNullable<ReturnType<typeof invalidateProRoomMediaHookSession>>;
  identityGeneration: number;
  sessionLease: number;
  roomCode: string;
  playlistLease: PlaylistRuntimeLease;
} | null = null;
/**
 * The App-account session whose attachment this room confirmed last, and the
 * member it became. A later attach under the same session (a changed nickname)
 * is the same person, so it needs no closed authority.
 */
let confirmedAccountAttachment: { statsScope: string; memberId: string } | null = null;
/** An attach that kept the authority open has no answer yet and is owed again. */
let sameAccountAttachOwed = false;
let acceptedAccountIdentityProjectionKey = proRoomAccountIdentityProjectionKey(
  getAccountSnapshot(),
  getAccountStatsScope(),
);
const heartbeatSingleFlight = new ProRoomHeartbeatSingleFlight();
const playlistProjectionListeners = new Set<() => void>();
let acceptedProPresence:
  | (ProPresenceMemberProjection & {
      roomCode: string;
      revision: number;
    })
  | null = null;
let acceptedProAdministrators: ProRoomAdministrator[] = [];
let publishedProMembershipSnapshot: ProRoomSnapshot | null = null;
/** The caller's object behind publishedProMembershipSnapshot. */
let publishedProMembershipSource: ProRoomSnapshot | null = null;
const seenQueueAdditionEventIds = new Set<string>();
const pendingQueueAdditions = new Map<string, ProQueueAdditionFrame>();
let lastAnnouncedQueueAdditionOrder = 0;
interface PendingFileDownload {
  queueItemId: QueueItemId;
  leaseGeneration: number;
  roomCode: string;
  controller: AbortController;
  promise: Promise<File | null>;
  mode: 'foreground' | 'preload';
  /** Admission intent never changes when an in-flight preload is promoted. */
  startedAsPreload: boolean;
  /** `networkReturnCount` at the start: a later return can precede the failure. */
  startedAtNetworkReturn: number;
  source: ProRoomR2Source | null;
  progress: number;
  loaderId: string | null;
}
let pendingFileDownload: PendingFileDownload | null = null;
let pendingPreloadDownload: PendingFileDownload | null = null;
/** How often the network has answered this room again after a loss. */
let networkReturnCount = 0;
/** The next track's download failed; the network's next return tries it again. */
let failedPreloadOwed = false;
interface DeferredPreloadRequest {
  queueItemId: QueueItemId;
  leaseGeneration: number;
  roomCode: string;
  generation: number;
  promise: Promise<File | null>;
}
let deferredPreloadRequest: DeferredPreloadRequest | null = null;
let deferredPreloadGeneration = 0;
/**
 * The files this person is uploading to this room. The queue outlives one
 * authority projection and one playlist runtime: it waits (held) while
 * the account is being confirmed and while an expired presence re-enters, and
 * goes on only for the same person in the same room. A right that is really
 * lost, a successor account and leaving the room drop it.
 */
interface ProRoomUploadOwner {
  readonly queue: ProRoomUploadQueue;
  readonly roomCode: string;
  readonly participantId: string;
  readonly memberId: string;
  readonly loaderIds: Map<string, string>;
  /** Where the next file goes; null while the queue is held. */
  target: { readonly manager: ProRoomPlaylistStateManager; readonly signal: AbortSignal } | null;
  /** Set from the presence expiry until the re-entered room settles who this is. */
  awaitingReentry: boolean;
}
let proRoomUploadOwner: ProRoomUploadOwner | null = null;
/** Closes the open upload failure dialogs with the room they belong to. */
let uploadFailureDialogsAbort = new AbortController();
let reconcileUploadAuthority: (() => void) | null = null;
let transferLoaderSequence = 0;
const activeTransferLoaderIds = new Set<string>();
let youtubeManifestUpgradeTail: Promise<void> = Promise.resolve();
const attemptedYouTubeManifestUpgrades = new Set<QueueItemId>();

function openTransferLoader(kind: 'upload' | 'download', text: () => string): string {
  const id = `pro-room-${kind}-${++transferLoaderSequence}`;
  activeTransferLoaderIds.add(id);
  // An upload's text counts its files instead of showing a percent.
  if (kind === 'download') {
    showLoader(true, text, id, { transferPercent: 0 });
  } else {
    showLoader(true, text, id);
    updateLoader(0, id);
  }
  return id;
}

function reportTransferProgress(id: string, fraction: number): void {
  if (!activeTransferLoaderIds.has(id)) return;
  // PUT/GET byte completion is followed by server verification, canonical
  // snapshot acceptance, and (for downloads) File publication. Reserve 100%
  // for the completion of that whole operation rather than claiming success
  // as soon as the last network byte arrives.
  const percent = Math.round(Math.max(0, Math.min(0.99, fraction)) * 100);
  updateLoader(percent, id);
}

function closeTransferLoader(id: string, completed = false): void {
  if (!activeTransferLoaderIds.delete(id)) return;
  if (completed) updateLoader(100, id);
  showLoader(false, undefined, id);
}

function closeAllTransferLoaders(): void {
  for (const id of activeTransferLoaderIds) showLoader(false, undefined, id);
  activeTransferLoaderIds.clear();
}

function holdProRoomUploads(): void {
  const owner = proRoomUploadOwner;
  if (!owner) return;
  owner.target = null;
  owner.queue.hold();
  for (const loaderId of owner.loaderIds.values()) closeTransferLoader(loaderId, false);
  owner.loaderIds.clear();
}

function retireProRoomUploads(): void {
  const owner = proRoomUploadOwner;
  if (!owner) return;
  holdProRoomUploads();
  proRoomUploadOwner = null;
  setActiveProRoomUploadQueue(null);
  owner.queue.reset();
}

/** A dialog left open would offer a Retry that no room can take any more. */
function closeProRoomUploadFailureDialogs(): void {
  uploadFailureDialogsAbort.abort();
  uploadFailureDialogsAbort = new AbortController();
}

/** The right to upload is gone: drop the files and say why, once. */
function dropProRoomUploadsWithoutRight(): void {
  const hadFiles = proRoomUploadOwner?.queue.hasUnfinishedFiles === true;
  retireProRoomUploads();
  if (hadFiles) bus.emit('ui:show-toast', t('toast.media_management_required'));
}

/**
 * The header loader of a Start-screen entry (owner request 2026-12-03): the
 * page says it is connecting to the server from the moment an entry starts
 * until the room is usable. The Start screen covers the header while the entry
 * runs, so the room screen carries it from its first frame whenever something
 * is still on its way. An entry opens it (enterFromStartScreen) and it closes
 * on the first of: the entered room's playback needs no download on this
 * device once the room's first snapshot is applied (checked again on every
 * snapshot accepted after that), the track's download loader taking over, a
 * system-audio share going live in the room, the entry failing, or the room
 * ending (stopLifecycle). An in-room re-entry, a channel recovery and a
 * background return never open it. It keeps no timer: the entry's deadline,
 * the heartbeat loop and the room's teardown bound every wait it covers.
 */
const ENTRY_CONNECTING_LOADER_ID = 'pro-room-entry-connecting';

interface EntryConnectingLoader {
  /** Set once the room's first snapshot is applied and a file is still to come. */
  awaitingDownload: boolean;
}

/** The open entry loader. A newer entry replaces it, so an older one cannot close it. */
let entryConnectingLoader: EntryConnectingLoader | null = null;

function openEntryConnectingLoader(): EntryConnectingLoader {
  const loader: EntryConnectingLoader = { awaitingDownload: false };
  entryConnectingLoader = loader;
  showLoader(true, () => t('pro.connecting_server'), ENTRY_CONNECTING_LOADER_ID);
  return loader;
}

function closeEntryConnectingLoader(loader = entryConnectingLoader): void {
  if (!loader || loader !== entryConnectingLoader) return;
  entryConnectingLoader = null;
  showLoader(false, undefined, ENTRY_CONNECTING_LOADER_ID);
}

/**
 * Whether this device has yet to download the room file the checkpoint plays
 * or holds: a file row with no resident or cached copy that has not already
 * failed here. A checkpoint at revision 0 is never restored, and a video
 * needs no download.
 */
function playbackAwaitsFileDownload(playback: ProRoomPlaybackCheckpoint): boolean {
  const queueItemId = playback.queueItemId;
  if (playback.state === 'idle' || playback.revision === 0 || queueItemId === null) return false;
  const item = getState('playlist.items').find(
    (candidate) => candidate.queueItemId === queueItemId,
  );
  if (!item || item.type !== 'file' || item.file || isTrackFailed(getTrackKeyFromItem(item))) {
    return false;
  }
  const source = playlistProjection?.sourceFor(queueItemId);
  const cache = mediaTransfer?.cache;
  return source?.kind === 'pro-r2' && !!cache && !cache.get(source, item.name);
}

/**
 * The room's first snapshot is applied: the entry's loader stays only while
 * the playback the room lands on still has a file to download here.
 */
function settleEntryConnectingLoader(
  loader: EntryConnectingLoader,
  playback: ProRoomPlaybackCheckpoint,
): void {
  if (loader !== entryConnectingLoader) return;
  if (playbackAwaitsFileDownload(playback)) loader.awaitingDownload = true;
  else closeEntryConnectingLoader(loader);
}

/** A snapshot accepted after the entry: close once its playback needs no download here. */
function reconcileEntryConnectingLoader(snapshot: ProRoomSnapshot): void {
  const loader = entryConnectingLoader;
  if (loader?.awaitingDownload && !playbackAwaitsFileDownload(snapshot.playback)) {
    closeEntryConnectingLoader(loader);
  }
}

/**
 * Run one Start-screen entry under the connecting loader. finalizeOpenedRoom
 * settles the loader once the room's first snapshot is applied; a failed
 * entry closes it.
 */
async function enterFromStartScreen(
  enter: (loader: EntryConnectingLoader) => Promise<ProRoomSnapshot>,
): Promise<ProRoomSnapshot> {
  const loader = openEntryConnectingLoader();
  try {
    return await enter(loader);
  } catch (error) {
    closeEntryConnectingLoader(loader);
    throw error;
  }
}

function createRoomLinkedAbortController(parent?: AbortSignal): {
  controller: AbortController;
  detach: () => void;
} {
  const controller = new AbortController();
  const abort = (): void => controller.abort();
  if (parent?.aborted) controller.abort();
  else parent?.addEventListener('abort', abort, { once: true });
  return {
    controller,
    detach: () => parent?.removeEventListener('abort', abort),
  };
}

function cancelSupersededFileDownload(queueItemId: QueueItemId | null): void {
  const pending = pendingFileDownload;
  if (!pending || pending.queueItemId === queueItemId) return;
  pending.controller.abort();
}

function cancelPendingPreloadDownload(queueItemId?: QueueItemId): void {
  const pending = pendingPreloadDownload;
  if (!pending || (queueItemId !== undefined && pending.queueItemId !== queueItemId)) return;
  pending.controller.abort();
}

function shouldRetainPendingProDownload(roomCode: string, context: RoomContext): boolean {
  return context.kind === 'pro' && context.roomId === roomCode;
}

export function shouldRetainPendingProDownloadForTests(
  roomCode: string,
  context: RoomContext,
): boolean {
  return shouldRetainPendingProDownload(roomCode, context);
}

function isDownloadLeaseCurrent(lease: PlaylistRuntimeLease): boolean {
  const context = getState('room.context');
  return (
    isPlaylistLeaseCurrent(lease) && context.kind === 'pro' && context.roomId === lease.roomCode
  );
}

function sameR2Source(left: ProRoomR2Source, right: ProRoomR2Source): boolean {
  return (
    left.assetId === right.assetId &&
    left.version === right.version &&
    left.byteLength === right.byteLength &&
    left.mime === right.mime &&
    left.sha256 === right.sha256
  );
}

function pendingDownloadMatches(
  pending: PendingFileDownload,
  queueItemId: QueueItemId,
  lease: PlaylistRuntimeLease,
): boolean {
  if (
    pending.queueItemId !== queueItemId ||
    pending.leaseGeneration !== lease.generation ||
    pending.roomCode !== lease.roomCode ||
    pending.controller.signal.aborted
  ) {
    return false;
  }

  const liveSource = playlistProjection?.sourceFor(queueItemId) ?? null;
  return (
    pending.source === null ||
    (liveSource?.kind === 'pro-r2' && sameR2Source(pending.source, liveSource))
  );
}

async function resolveCanonicalR2Source(
  queueItemId: QueueItemId,
  lease: PlaylistRuntimeLease,
): Promise<ProRoomR2Source | null> {
  const current = playlistProjection?.sourceFor(queueItemId) ?? null;
  if (current?.kind === 'pro-r2') return current;

  // A newly connected participant can receive the legacy queue projection a
  // moment before its own authenticated heartbeat carries the canonical media
  // source. Refresh once; never accept an asset identity supplied by a peer.
  await runHeartbeat(true, true);
  if (!isDownloadLeaseCurrent(lease)) return null;
  const refreshed = playlistProjection?.sourceFor(queueItemId) ?? null;
  return refreshed?.kind === 'pro-r2' ? refreshed : null;
}

function isPlaylistLeaseCurrent(lease: PlaylistRuntimeLease): boolean {
  return (
    playlistRuntimeLease?.generation === lease.generation &&
    playlistRuntimeLease.roomCode === lease.roomCode &&
    playlistRoomCode === lease.roomCode
  );
}

function renewAccountMediaHooksIfCurrent(
  renewal: ReturnType<typeof invalidateProRoomMediaHookSession>,
  identityGeneration: number,
  sessionLease: number,
  playlistLease: PlaylistRuntimeLease | null,
  expectedIdentity: ProRoomAccountCommitIdentity,
): boolean {
  if (
    !renewal ||
    accountMediaHookRenewal !== renewal ||
    identityGeneration !== accountIdentityGeneration ||
    !active ||
    !controller.isSessionLeaseCurrent(sessionLease, expectedIdentity.roomCode) ||
    !playlistLease ||
    playlistRuntimeLease !== playlistLease ||
    !isPlaylistLeaseCurrent(playlistLease) ||
    !isAccountMediaHookCommitIdentityCurrent(expectedIdentity)
  ) {
    return false;
  }
  const renewed = renewProRoomMediaHookSession(renewal);
  if (accountMediaHookRecovery?.renewal === renewal) accountMediaHookRecovery = null;
  if (accountMediaHookRenewal === renewal) accountMediaHookRenewal = null;
  return renewed;
}

function isAccountMediaHookCommitIdentityCurrent(expected: ProRoomAccountCommitIdentity): boolean {
  return proRoomAccountCommitIdentityMatchesSnapshot(expected, controller.snapshot);
}

function recoverAccountMediaHooksFromCanonicalSnapshot(snapshot: ProRoomSnapshot): void {
  const recovery = accountMediaHookRecovery;
  if (!recovery) return;
  if (
    recovery.renewal !== accountMediaHookRenewal ||
    recovery.identityGeneration !== accountIdentityGeneration ||
    snapshot.roomCode !== recovery.roomCode
  ) {
    if (accountMediaHookRecovery === recovery) accountMediaHookRecovery = null;
    return;
  }
  const viewer = snapshot.viewer;
  const account = getAccountSnapshot();
  // Public PRO snapshots intentionally omit accountId. An authenticated
  // heartbeat therefore cannot distinguish old account A from a same-nickname
  // successor B after an uncertain attach; only an explicit attach retry may
  // renew that transition. A still-current definitive detach target plus a
  // signed anonymous viewer is sufficient proof for a lost detach response.
  // This includes an incomplete successor account shedding old account A
  // before onboarding; it is not evidence that successor B was attached.
  if (
    !isProRoomAccountDetachRecoveryTarget(account) ||
    !viewer ||
    viewer.isAuthenticated === true
  ) {
    return;
  }
  const renewed = renewAccountMediaHooksIfCurrent(
    recovery.renewal,
    recovery.identityGeneration,
    recovery.sessionLease,
    recovery.playlistLease,
    projectProRoomAccountCommitIdentity(snapshot)!,
  );
  if (!renewed) return;
  // The reconciler failed before it could invoke acceptAnonymous(), so the
  // heartbeat observer projected this signed anonymous snapshot through the
  // still-latched fail-closed filter. Restore its legitimate anonymous (and
  // potentially one-shot delegated) capabilities only after the same exact
  // transaction has renewed successfully.
  accountAuthorityStatus = 'confirmed';
  const context = controller.context;
  if (active && context) applyAuthority(context);
}

function projectedSignature(snapshot: ProRoomSnapshot): string {
  return JSON.stringify([snapshot.playlist, snapshot.currentQueueItemId]);
}

function isLegacyYouTubeSourceCurrent(
  queueItemId: QueueItemId,
  playlistId: string,
  videoId: string,
): boolean {
  const source = playlistProjection?.sourceFor(queueItemId);
  return (
    source?.kind === 'youtube' &&
    source.playlistId === playlistId &&
    source.videoId === videoId &&
    source.videoIds === undefined
  );
}

function scheduleLegacyYouTubeManifestUpgrades(
  snapshot: ProRoomSnapshot,
  lease: PlaylistRuntimeLease,
): void {
  const manager = playlistManager;
  const operationSignal = playlistRuntimeAbort?.signal;
  if (!manager || !operationSignal || operationSignal.aborted || !isPlaylistLeaseCurrent(lease)) {
    return;
  }

  for (const { queueItemId, playlistId, videoId } of claimLegacyYouTubeManifestCandidates(
    snapshot,
    attemptedYouTubeManifestUpgrades,
  )) {
    const operation = youtubeManifestUpgradeTail.then(async () => {
      if (
        operationSignal.aborted ||
        !isPlaylistLeaseCurrent(lease) ||
        !isLegacyYouTubeSourceCurrent(queueItemId, playlistId, videoId)
      ) {
        return;
      }

      const resolved = await resolveYouTubePlaylistManifest(playlistId, operationSignal);
      if (
        operationSignal.aborted ||
        !isPlaylistLeaseCurrent(lease) ||
        resolved.playlistId !== playlistId ||
        !isLegacyYouTubeSourceCurrent(queueItemId, playlistId, videoId)
      ) {
        return;
      }
      if (!resolved.videoIds.includes(videoId)) {
        log.warn(
          `[PRO] Legacy YouTube entry ${videoId} is absent from resolved playlist ${playlistId}`,
        );
        return;
      }
      await manager.updateYouTubeManifest(
        queueItemId,
        { playlistId, videoId, videoIds: resolved.videoIds },
        { signal: operationSignal },
      );
    });
    youtubeManifestUpgradeTail = operation.catch((error) => {
      if (!operationSignal.aborted && isPlaylistLeaseCurrent(lease)) {
        log.warn('[PRO] Legacy YouTube manifest upgrade failed', error);
      }
    });
  }
}

function attachCachedFiles(snapshot: ProRoomSnapshot): void {
  if (!mediaTransfer) return;
  const sourceById = new Map(snapshot.playlist.map((item) => [item.queueItemId, item]));
  const currentQueueItemId = getState('playlist.currentQueueItemId');
  const current = getState('playlist.items');
  let changed = false;
  const next = current.map((item) => {
    const wire = sourceById.get(item.queueItemId);
    if (!wire || wire.source.kind !== 'pro-r2') return item;
    // A playlist row is not a second cache. Only the selected occurrence may
    // expose a File to the legacy decoder; background assets remain owned by
    // ProRoomAssetCache so its byte-bounded LRU cannot be bypassed by row refs.
    if (item.queueItemId !== currentQueueItemId) {
      if (!item.file) return item;
      const { file: _discardedFile, ...withoutFile } = item;
      changed = true;
      return withoutFile;
    }
    const file = mediaTransfer?.cache.get(wire.source, wire.name) ?? null;
    if (!file || item.file === file) return item;
    changed = true;
    return { ...item, file };
  });
  if (changed) setState('playlist.items', next);
}

function pruneNonCurrentProRoomFileRows(): void {
  if (!playlistProjection || getState('room.context').kind !== 'pro') return;
  const currentQueueItemId = getState('playlist.currentQueueItemId');
  const items = getState('playlist.items');
  let changed = false;
  const next = items.map((item) => {
    if (!item.file || item.queueItemId === currentQueueItemId) return item;
    if (playlistProjection?.sourceFor(item.queueItemId)?.kind !== 'pro-r2') return item;
    const { file: _discardedFile, ...withoutFile } = item;
    changed = true;
    return withoutFile;
  });
  if (changed) setState('playlist.items', next);
}

function reconcileRemovedProRoomQueueState(removedQueueItemIds: readonly QueueItemId[]): void {
  if (removedQueueItemIds.length === 0) return;
  const removedIds = new Set(removedQueueItemIds);
  if (pendingFileDownload && removedIds.has(pendingFileDownload.queueItemId)) {
    pendingFileDownload.controller.abort();
  }
  if (pendingPreloadDownload && removedIds.has(pendingPreloadDownload.queueItemId)) {
    pendingPreloadDownload.controller.abort();
  }

  // A PRO mutation is projected locally before the legacy-compatible
  // PLAYLIST_UPDATE relay. That later frame is a duplicate revision, so the
  // ordinary guest cleanup path cannot be relied upon to release background
  // bytes owned by a deleted occurrence.
  const preloadOwnsRemovedItem =
    removedIds.has(getState('preload.nextQueueItemId') ?? '') ||
    removedIds.has(getState('preload.ready')?.queueItemId ?? '') ||
    removedIds.has(getState('preload.activeTarget')?.queueItemId ?? '');
  if (preloadOwnsRemovedItem) clearPreloadState();

  const recoveryTarget = getState('playback.pendingRecoveryTarget');
  if (recoveryTarget?.queueItemId && removedIds.has(recoveryTarget.queueItemId)) {
    setPendingRecoveryTarget(null);
    setState('recovery.pending', false);
  }

  const connectedPeers = getState('network.connectedPeers');
  if (
    connectedPeers.some((peer) =>
      [...removedIds].some((queueItemId) => peer.preloadedQueueItemIds.has(queueItemId)),
    )
  ) {
    setState(
      'network.connectedPeers',
      connectedPeers.map((peer) => {
        const preloadedQueueItemIds = new Set(peer.preloadedQueueItemIds);
        let changed = false;
        for (const queueItemId of removedIds) {
          changed = preloadedQueueItemIds.delete(queueItemId) || changed;
        }
        return changed ? { ...peer, preloadedQueueItemIds } : peer;
      }),
    );
  }
}

/** @internal Focused regression seam for accepted PRO removal projections. */
export function reconcileRemovedProRoomQueueStateForTests(
  removedQueueItemIds: readonly QueueItemId[],
): void {
  reconcileRemovedProRoomQueueState(removedQueueItemIds);
}

function shouldStopForAuthoritativeDeselection(
  firstProjection: boolean,
  previousCurrentQueueItemId: QueueItemId | null,
  authoritativeCurrentQueueItemId: QueueItemId | null,
  survivingQueueItemIds: ReadonlySet<QueueItemId>,
): boolean {
  return (
    !firstProjection &&
    previousCurrentQueueItemId !== null &&
    authoritativeCurrentQueueItemId === null &&
    survivingQueueItemIds.has(previousCurrentQueueItemId)
  );
}

/** @internal Focused regression seam for authoritative selection invalidation. */
export function shouldStopForAuthoritativeDeselectionForTests(
  firstProjection: boolean,
  previousCurrentQueueItemId: QueueItemId | null,
  authoritativeCurrentQueueItemId: QueueItemId | null,
  survivingQueueItemIds: ReadonlySet<QueueItemId>,
): boolean {
  return shouldStopForAuthoritativeDeselection(
    firstProjection,
    previousCurrentQueueItemId,
    authoritativeCurrentQueueItemId,
    survivingQueueItemIds,
  );
}

/**
 * Mirror the room's playlist summaries and storage use for the playlist UI.
 * Unchanged values are not re-emitted on every heartbeat.
 */
function publishProRoomPlaylistSlots(snapshot: ProRoomSnapshot): void {
  const slots = snapshot.playlistSlots;
  if (JSON.stringify(getState('playlist.slots')) !== JSON.stringify(slots)) {
    setState('playlist.slots', slots);
  }
  const usage: PlaylistStorageUsage = {
    usedBytes: snapshot.quota.usedBytes,
    limitBytes: snapshot.quota.limitBytes,
  };
  if (JSON.stringify(getState('playlist.storageUsage')) !== JSON.stringify(usage)) {
    setState('playlist.storageUsage', usage);
  }
}

function isPlaylistSlot(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isSafeInteger(value) &&
    value >= 0 &&
    value < PLAYLIST_SLOT_COUNT
  );
}

async function applyProjectedPlaylist(
  snapshot: ProRoomSnapshot,
  playlist: PlaylistItem[],
  lease: PlaylistRuntimeLease,
): Promise<void> {
  if (!isPlaylistLeaseCurrent(lease) || snapshot.roomCode !== lease.roomCode) return;
  publishProRoomPlaylistSlots(snapshot);
  hydrateProRoomYouTubeManifests(snapshot);
  scheduleLegacyYouTubeManifestUpgrades(snapshot, lease);
  const nextSignature = projectedSignature(snapshot);
  const firstProjection = playlistSignature === '';
  if (firstProjection || nextSignature !== playlistSignature) {
    const previousItems = getState('playlist.items');
    const previousCurrent = getState('playlist.currentQueueItemId');
    const removedQueueItemIds = firstProjection
      ? []
      : findRemovedProRoomQueueItemIds(previousItems, playlist);
    const survivingQueueItemIds = new Set(playlist.map((item) => item.queueItemId));
    const projectedCurrent = firstProjection
      ? snapshot.currentQueueItemId
      : playbackController.resolveProjectedQueueItemId(snapshot);
    const authoritativeDeselection = shouldStopForAuthoritativeDeselection(
      firstProjection,
      previousCurrent,
      projectedCurrent,
      survivingQueueItemIds,
    );
    const removalTransition = firstProjection
      ? { removedCurrent: false, successorQueueItemId: null }
      : resolveProRoomRemovalTransition(previousItems, playlist, previousCurrent, null);
    const payload = {
      list: playlist,
      // The room revision, unlike playlistRevision, also advances when the
      // selected item changes. It is therefore the safe legacy queue clock.
      revision: snapshot.revision,
      currentQueueItemId: projectedCurrent,
    };
    const outcome = applyPlaylistProjection(payload, firstProjection ? 'rebase' : 'monotonic');
    if (outcome === 'invalid' || outcome === 'stale' || outcome === 'conflict') {
      throw new Error(`PRO_ROOM_PLAYLIST_PROJECTION_${outcome.toUpperCase()}`);
    }
    if (getState('playlist.isShuffle')) reconcileShuffleOrderForCurrentPlaylist();
    // A row dropped here is still on its way to the server: keep it in its place.
    if (playlistManager) {
      applyLocalQueueOrder(
        playlistManager.applyPendingMoves(playlist.map((item) => item.queueItemId)),
      );
    }
    reconcileRemovedProRoomQueueState(removedQueueItemIds);
    playlistSignature = nextSignature;
    attachCachedFiles(snapshot);
    // Playlist projection is local state only. The server independently emits
    // a revision-fenced playback PREPARE/COMMIT when selection must change.
    const stopProjectedMedia = (): void => {
      if (isSystemAudioHoldingPlayer()) {
        // Only the replaced media goes; a share, sent or received here, goes
        // on with its own title.
        setCurrentAudioBuffer(null);
        setState('files.current', null);
        setState('transfer.meta', null);
        return;
      }
      bus.emit('player:stop-all-media', { cancelInFlight: true, clearBuffer: true });
      // PRO mutations bypass playlist.ts's ordinary removal teardown and
      // the server's later relay is a duplicate revision. Clear the
      // invalidated occurrence's presentation and resident metadata here so
      // a deselected room cannot keep displaying or replaying the old title.
      setPlaybackTrackMeta(null);
      setState('files.current', null);
      setState('transfer.meta', null);
      if (playlist.length === 0) bus.emit('ui:play-btn-state', false);
    };
    if (authoritativeDeselection) {
      stopProjectedMedia();
    } else if (removalTransition.removedCurrent) {
      stopProjectedMedia();
    }
    // Every equal endpoint preloads directly from R2. The cache remains local
    // and byte-bounded; no participant uploads or relays it for another.
    schedulePreload();
    return;
  }
  attachCachedFiles(snapshot);
}

/**
 * Re-sort the local rows into `order`. Only the order changes: when `order`
 * names a different set of rows, the projection of the newer snapshot owns
 * them instead.
 */
function applyLocalQueueOrder(order: readonly QueueItemId[]): void {
  const items = getState('playlist.items');
  if (order.length !== items.length) return;
  const itemById = new Map(items.map((item) => [item.queueItemId, item]));
  const ordered: PlaylistItem[] = [];
  for (const queueItemId of order) {
    const item = itemById.get(queueItemId);
    if (!item) return;
    ordered.push(item);
  }
  if (ordered.every((item, index) => item === items[index])) return;
  setState('playlist.items', ordered);
  if (getState('playlist.isShuffle')) reconcileShuffleOrderForCurrentPlaylist();
}

function playlistErrorCode(error: unknown): unknown {
  return error && typeof error === 'object' ? (error as { code?: unknown }).code : null;
}

function playlistErrorKey(code: unknown): I18nKey {
  switch (code) {
    case 'PRO_ROOM_MEDIA_UPLOAD_SIZE_INVALID':
      return 'pro.file_too_large';
    case 'ROOM_QUOTA_EXCEEDED':
      return 'pro.quota_exceeded';
    case 'ROOM_STATE_CAPACITY_EXCEEDED':
      // Usually the room's receipt ledger is full (RO-53). Nothing changed in
      // the playlist, and receipts expire within minutes.
      return 'pro.room_state_limit';
    case 'PLAYLIST_CAPACITY_EXCEEDED':
    case 'PRO_ROOM_PLAYLIST_LIMIT_REACHED':
    case 'REQUEST_TOO_LARGE':
      return 'playlist.queue_full';
    case 'REVISION_CONFLICT':
    case 'PRO_ROOM_PLAYLIST_CONFLICT_REFRESH_STALE':
    case 'PRO_ROOM_PLAYLIST_SWITCHED':
    case 'PRO_ROOM_PLAYLIST_TRANSFER_STALE':
    case 'PRO_ROOM_PLAYLIST_QUEUE_ITEM_NOT_FOUND':
      return 'playlist.mutation_retry';
    case 'PERMISSION_REQUIRED':
    case 'CAPABILITY_REQUIRED':
    case 'ADMINISTRATOR_REQUIRED':
      return 'toast.media_management_required';
    case 'SERVICE_MAINTENANCE':
      return 'error.service_maintenance';
    default:
      return 'pro.connect_failed';
  }
}

/**
 * Whether the server, or a check before the request, turned the change down.
 * Without a usable answer the change may still have been applied.
 */
function isDefinitePlaylistRefusal(error: unknown): boolean {
  if (typeof playlistErrorCode(error) !== 'string') return false;
  const { status } = error as { status?: unknown };
  return typeof status !== 'number' || status >= 400;
}

function reportPlaylistError(error: unknown): void {
  log.warn('[PRO] Persistent playlist operation failed', error);
  bus.emit('ui:show-toast', t(playlistErrorKey(playlistErrorCode(error))));
}

/** A change the room answers sooner than this shows no wait, so nothing flashes. */
const PLAYLIST_CHANGE_WAIT_DELAY_MS = 600;
let playlistChangeWaitSequence = 0;

/**
 * Switching playlists and copying or moving tracks close their window before
 * the room answers, so a slow answer shows the header loader meanwhile. A
 * switch first waits for the file this device is uploading; the request's own
 * deadline bounds the rest.
 */
function showPlaylistChangeWait<T>(change: Promise<T>): Promise<T> {
  const id = `pro-room-playlist-change-${++playlistChangeWaitSequence}`;
  let shown = false;
  setManagedTimer(
    id,
    () => {
      shown = true;
      showLoader(true, () => t('pro.playlist_changing'), id);
    },
    PLAYLIST_CHANGE_WAIT_DELAY_MS,
  );
  return change.finally(() => {
    clearManagedTimer(id);
    if (shown) showLoader(false, undefined, id);
  });
}

function ensureForegroundDownloadLoader(owner: PendingFileDownload): void {
  if (owner.loaderId !== null) return;
  owner.loaderId = openTransferLoader('download', () => t('pro.downloading'));
  reportTransferProgress(owner.loaderId, owner.progress);
  // The track's download takes over from an entry's connecting loader. It is
  // already in front, so the bar never empties and the two never alternate.
  closeEntryConnectingLoader();
}

function promotePendingPreload(owner: PendingFileDownload): Promise<File | null> {
  const foreground = pendingFileDownload;
  if (foreground && foreground !== owner) foreground.controller.abort();
  if (pendingPreloadDownload === owner) pendingPreloadDownload = null;
  owner.mode = 'foreground';
  pendingFileDownload = owner;
  ensureForegroundDownloadLoader(owner);
  return owner.promise;
}

function startProRoomFileDownload(
  queueItemId: QueueItemId,
  lease: PlaylistRuntimeLease,
  mode: PendingFileDownload['mode'],
): PendingFileDownload | null {
  const transfer = mediaTransfer;
  const projection = playlistProjection;
  const context = getState('room.context');
  const item = getState('playlist.items').find(
    (candidate) => candidate.queueItemId === queueItemId,
  );
  if (
    !transfer ||
    !projection ||
    !item ||
    item.type !== 'file' ||
    !isPlaylistLeaseCurrent(lease) ||
    context.kind !== 'pro' ||
    context.roomId !== lease.roomCode
  ) {
    return null;
  }

  const linkedAbort = createRoomLinkedAbortController(playlistRuntimeAbort?.signal);
  const owner: PendingFileDownload = {
    queueItemId,
    leaseGeneration: lease.generation,
    roomCode: lease.roomCode,
    controller: linkedAbort.controller,
    promise: Promise.resolve(null),
    mode,
    startedAsPreload: mode === 'preload',
    startedAtNetworkReturn: networkReturnCount,
    source: null,
    progress: 0,
    loaderId: null,
  };
  if (mode === 'foreground') ensureForegroundDownloadLoader(owner);
  else failedPreloadOwed = false;

  let published = false;
  const download = resolveCanonicalR2Source(queueItemId, lease)
    .then(async (source) => {
      if (!source || !isDownloadLeaseCurrent(lease) || owner.controller.signal.aborted) return null;
      owner.source = source;
      const currentResident = getState('files.current');
      const retainedEncodedBytes =
        currentResident?.queueItemId !== queueItemId ? (currentResident?.blob.size ?? 0) : 0;
      if (owner.mode === 'preload') {
        if (retainedEncodedBytes + source.byteLength > transfer.cache.maxTotalBytes) {
          log.debug('[PRO] Background media preload skipped: encoded RAM budget is occupied');
          return null;
        }
      }

      let receiveReservation: ReturnType<typeof reserveEncodedReceiveMemoryWithinBudget> | null =
        null;
      try {
        // A background GET assembles byte chunks while the current PCM remains
        // live. Reuse the shared receive ledger for that overlap; foreground
        // selection already releases the old PCM before resolving this hook.
        if (owner.startedAsPreload) {
          receiveReservation = reserveEncodedReceiveMemoryWithinBudget(source.byteLength, {
            fileName: item.name,
            retainedPcmBytes: liveAudioBufferPcmBytes(),
          });
        }
        const file = await transfer.download({
          code: lease.roomCode,
          name: item.name,
          source,
          onProgress: (fraction) => {
            owner.progress = fraction;
            if (owner.loaderId !== null) reportTransferProgress(owner.loaderId, fraction);
          },
          signal: owner.controller.signal,
          retainedEncodedBytes,
        });
        if (!isDownloadLeaseCurrent(lease) || owner.controller.signal.aborted) return null;

        const liveSource = projection.sourceFor(queueItemId);
        if (!liveSource || liveSource.kind !== 'pro-r2' || !sameR2Source(liveSource, source)) {
          log.warn('[PRO] Downloaded asset no longer matches the canonical playlist source');
          return null;
        }

        // A completed background body remains cache-only. resolveFile attaches
        // it to the selected row only when playback adopts this occurrence.
        if (owner.mode === 'preload') {
          published = true;
          return file;
        }

        const items = getState('playlist.items');
        const index = items.findIndex((candidate) => candidate.queueItemId === queueItemId);
        if (index < 0 || items[index]?.type !== 'file') return null;
        const next = [...items];
        next[index] = { ...next[index]!, file };
        setState('playlist.items', next);
        published = true;
        if (isTrackLoadFailureNoticed(queueItemId)) forgetTrackLoadFailureNotice();
        return file;
      } finally {
        receiveReservation?.release();
      }
    })
    .catch((error) => {
      if (owner.controller.signal.aborted || !isDownloadLeaseCurrent(lease)) return null;
      if (owner.mode === 'preload') {
        if (isAudioDecodeAdmissionError(error)) {
          log.debug('[PRO] Background media preload skipped by RAM admission');
        } else {
          log.warn('[PRO] Background media preload failed', error);
          if (owner.startedAtNetworkReturn !== networkReturnCount && bridge.connected) {
            schedulePreload();
          } else {
            failedPreloadOwed = true;
          }
        }
        return null;
      }
      log.warn('[PRO] Track download failed', error);
      if (
        getState('playlist.currentQueueItemId') === queueItemId &&
        claimTrackLoadFailureNotice(queueItemId)
      ) {
        bus.emit('ui:show-toast', t('pro.track_load_failed'));
      }
      throw error;
    })
    .finally(() => {
      linkedAbort.detach();
      if (owner.loaderId !== null) closeTransferLoader(owner.loaderId, published);
      if (pendingFileDownload === owner) pendingFileDownload = null;
      if (pendingPreloadDownload === owner) pendingPreloadDownload = null;
    });
  owner.promise = download;
  if (mode === 'foreground') pendingFileDownload = owner;
  else pendingPreloadDownload = owner;
  return owner;
}

/**
 * The network answers this room again: the control channel opened, a window
 * 'online' event, or a heartbeat answered after a failed one. A next-track
 * download that the loss ended starts again here, once per return, so the
 * track change does not wait for it. The schedule keeps it behind the current
 * track's own download.
 */
function retryPreloadAfterNetworkReturn(): void {
  networkReturnCount += 1;
  if (!failedPreloadOwed) return;
  failedPreloadOwed = false;
  schedulePreload();
}

function deferProRoomFilePreload(
  queueItemId: QueueItemId,
  lease: PlaylistRuntimeLease,
): Promise<File | null> {
  const existing = deferredPreloadRequest;
  if (
    existing?.queueItemId === queueItemId &&
    existing.leaseGeneration === lease.generation &&
    existing.roomCode === lease.roomCode
  ) {
    return existing.promise;
  }

  const generation = ++deferredPreloadGeneration;
  const request: DeferredPreloadRequest = {
    queueItemId,
    leaseGeneration: lease.generation,
    roomCode: lease.roomCode,
    generation,
    promise: Promise.resolve(null),
  };
  deferredPreloadRequest = request;
  request.promise = (async () => {
    try {
      // Foreground media owns the receive budget. Wait for every foreground
      // owner that races this hint, then begin exactly the newest deferred
      // preload instead of dropping the one-shot server queue event.
      while (pendingFileDownload) {
        const foreground = pendingFileDownload;
        try {
          await foreground.promise;
        } catch {
          // A failed current track still releases the lane for the next hint.
        }
        if (
          deferredPreloadRequest !== request ||
          deferredPreloadGeneration !== generation ||
          !isPlaylistLeaseCurrent(lease)
        ) {
          return null;
        }
      }

      if (deferredPreloadRequest !== request || !isPlaylistLeaseCurrent(lease)) return null;
      const item = getState('playlist.items').find(
        (candidate) => candidate.queueItemId === queueItemId,
      );
      if (!item || item.type !== 'file') return null;
      if (item.file) return item.file;

      const source = playlistProjection?.sourceFor(queueItemId);
      if (source?.kind === 'pro-r2') {
        const cached = mediaTransfer?.cache.get(source, item.name);
        if (cached) return cached;
      }

      const warm = pendingPreloadDownload;
      if (warm && pendingDownloadMatches(warm, queueItemId, lease)) return warm.promise;
      if (warm) warm.controller.abort();
      return startProRoomFileDownload(queueItemId, lease, 'preload')?.promise ?? null;
    } finally {
      if (deferredPreloadRequest === request) deferredPreloadRequest = null;
    }
  })();
  return request.promise;
}

function cancelDeferredProRoomPreload(queueItemId?: QueueItemId): void {
  const deferred = deferredPreloadRequest;
  if (!deferred || (queueItemId && deferred.queueItemId !== queueItemId)) return;
  deferredPreloadGeneration++;
  deferredPreloadRequest = null;
}

function reconcileAuthoritativePresenceMessages(
  snapshot: ProRoomSnapshot,
  participants: readonly ProRoomPresenceParticipant[],
): void {
  const current = projectProPresenceMembers(participants);
  const previous = acceptedProPresence;

  // The first authenticated snapshot is a baseline, not a burst of historical
  // "joined" messages. A new room also starts from a clean baseline.
  if (!previous || previous.roomCode !== snapshot.roomCode) {
    acceptedProPresence = {
      roomCode: snapshot.roomCode,
      revision: snapshot.presence.revision,
      members: current.members,
      participantMemberKeys: current.participantMemberKeys,
    };
    return;
  }

  // SessionController already rejects stale snapshots. Keep a local fence too
  // because presence messages are user-visible and must never be duplicated by
  // repeated invalidations carrying the same authoritative revision.
  if (snapshot.presence.revision <= previous.revision) return;

  if (active) {
    const delta = diffProPresenceMembers(previous, current);
    for (const member of delta.joined) {
      announceSystemMessageLocally('chat.peer_connected', {
        name: member.displayName,
      });
    }
    for (const member of delta.departed) {
      announceSystemMessageLocally('chat.peer_disconnected', {
        name: member.displayName,
      });
    }
    for (const member of delta.renamed) {
      // The person who renamed already has an answer of their own.
      if (member.memberId === snapshot.viewer?.memberId) continue;
      announceSystemMessageLocally('chat.peer_renamed', {
        old: member.previousName,
        name: member.displayName,
      });
    }
  }

  acceptedProPresence = {
    roomCode: snapshot.roomCode,
    revision: snapshot.presence.revision,
    members: current.members,
    participantMemberKeys: current.participantMemberKeys,
  };
}

function reconcileAuthoritativePeers(snapshot: ProRoomSnapshot): void {
  const { participants, list, ownIndex, ownParticipant } = projectAuthoritativeProDevices(snapshot);
  reconcileAuthoritativePresenceMessages(snapshot, participants);
  batchSetState({
    'network.connectedPeers': [],
    'network.lastKnownDeviceList': list,
    'network.peerLabels': Object.fromEntries(
      participants.map((participant) => [participant.participantId, participant.displayName]),
    ),
    // Apply the server-owned identity in the same synchronous projection as
    // the member directory. Account attach/detach is the only path that
    // changes a live participant's display identity.
    'network.myDeviceLabel':
      snapshot.viewer?.displayName ||
      ownParticipant?.displayName ||
      getState('network.myDeviceLabel') ||
      'Peer',
    'network.myJoinOrder': ownParticipant?.memberDisplayNumber ?? (ownIndex >= 0 ? ownIndex : 0),
    'network.myMemberId': snapshot.viewer?.memberId ?? ownParticipant?.memberId ?? null,
    'network.myMemberDisplayNumber':
      snapshot.viewer?.memberDisplayNumber ?? ownParticipant?.memberDisplayNumber ?? null,
    'network.myMemberAuthenticated':
      snapshot.viewer?.isAuthenticated === true || ownParticipant?.isAuthenticated === true,
  });
  bus.emit('network:device-list-update', list);
}

function publishProRoomAdministratorDirectory(
  administrators: readonly ProRoomAdministrator[],
): ProRoomAdministrator[] {
  const reconciliation = reconcileProRoomAdministratorDirectory(
    acceptedProAdministrators,
    administrators,
  );
  if (!reconciliation.changed) return reconciliation.projection;
  acceptedProAdministrators = reconciliation.accepted;
  bus.emit('pro-room:administrators-updated', reconciliation.projection);
  return reconciliation.projection;
}

function publishProRoomMembership(snapshot: ProRoomSnapshot): void {
  // An unchanged heartbeat hands back the object published last time.
  if (snapshot === publishedProMembershipSource) return;
  // Session reads and committed mutations have separate acceptance lanes. An
  // older heartbeat must not resurrect a participant already removed by a
  // successful kick, or roll the administrator directory back with it.
  const result = applyProRoomSnapshotMonotonically(publishedProMembershipSnapshot, snapshot);
  if (result.outcome === 'invalid' || result.outcome === 'conflict') {
    log.warn(`[PRO] Membership snapshot rejected: ${result.outcome}`);
    return;
  }
  if (result.outcome === 'duplicate') publishedProMembershipSource = snapshot;
  if (result.outcome !== 'applied' || !result.snapshot) return;
  const previous = publishedProMembershipSnapshot;
  publishedProMembershipSnapshot = result.snapshot;
  publishedProMembershipSource = snapshot;
  if (previous && result.snapshot.viewer?.role === 'owner') {
    const name = administratorEndedByLogin(
      previous.presence.participants,
      result.snapshot.presence.participants,
    );
    if (name) showToast(t('network.op_ended_by_login', { name }));
  }
  setState('network.roomPasswordRequired', result.snapshot.passwordRequired);
  reconcileAuthoritativePeers(result.snapshot);
  publishProRoomAdministratorDirectory(result.snapshot.administrators);
}

function createProRoomUploadOwner(
  roomCode: string,
  participantId: string,
  memberId: string,
): ProRoomUploadOwner {
  const loaderIds = new Map<string, string>();
  const queue = new ProRoomUploadQueue({
    run: async ({ id, file, retryState }, context) => {
      const target = owner.target;
      if (!target) return;
      const { manager } = target;
      // The owner has just confirmed the same person in the same room, so a
      // continuation from before a re-entry belongs to its new manager too.
      if (retryState.target && retryState.target.owner !== manager) {
        retryState.target = { ...retryState.target, owner: manager };
      }
      let uploaded = 0;
      let confirming = false;
      let shownTotal = context.total;
      // A function, so the shown text follows a language change too.
      const progressText = () =>
        t(confirming ? 'pro.upload.confirming' : 'pro.upload.batch_progress', {
          current: context.current,
          total: context.total,
        });
      const loaderId = loaderIds.get(context.batchId) ?? openTransferLoader('upload', progressText);
      loaderIds.set(context.batchId, loaderId);
      const showProgress = () => {
        showLoader(true, progressText, loaderId);
        reportTransferProgress(loaderId, (context.current - 1 + uploaded) / context.total);
      };
      showProgress();
      // Cancelling another file of the batch changes the numbers of this one.
      const stopFollowingCancels = queue.subscribe(() => {
        if (context.signal.aborted || owner.target !== target) return;
        if (context.total === shownTotal) return;
        shownTotal = context.total;
        showProgress();
      });
      try {
        await manager.addLocalFile(
          {
            queueItemId: id,
            file,
            retryState,
            onProgress: (fraction) => {
              if (context.signal.aborted || owner.target !== target) return;
              context.onProgress(fraction);
              uploaded = Math.max(0, Math.min(1, fraction));
              if (fraction >= 1 && !confirming) {
                confirming = true;
                showLoader(true, progressText, loaderId);
              }
              reportTransferProgress(loaderId, (context.current - 1 + uploaded) / context.total);
            },
          },
          {
            signal: context.signal,
            refreshBeforeUpload: context.isRetry,
          },
        );
      } catch (error) {
        // A phone that was locked hears here first, before any heartbeat, that
        // its presence or its sign-in lapsed, or only that the transfer broke
        // off. Ask the room once: when the presence is gone, the re-entry holds
        // the files and goes on with them.
        if (
          !context.signal.aborted &&
          Date.now() - presenceAnsweredAtMs > 2 * HEARTBEAT_INTERVAL_MS
        ) {
          await runHeartbeat(true);
        }
        throw error;
      } finally {
        stopFollowingCancels();
        // The playlist this file met may name an earlier one whose add was
        // answered too late. The playlist view reports it as well, but draws
        // nothing on a hidden page. This file settles with its own result.
        if (!context.signal.aborted && owner.target === target) {
          const arrived = new Set(getState('playlist.items').map((item) => item.queueItemId));
          arrived.delete(id);
          queue.acknowledgeCommitted(arrived);
        }
      }
    },
    reportFailure(error) {
      log.warn('[PRO] Persistent local upload failed', error);
    },
    onBatchSettled(result) {
      const loaderId = loaderIds.get(result.batchId);
      if (loaderId) {
        loaderIds.delete(result.batchId);
        closeTransferLoader(loaderId, result.failedCount === 0 && result.cancelledCount === 0);
      }
      if (result.failedCount === 0) {
        // Once per selection, as in a Standard room.
        const count = result.requestedCount - result.cancelledCount;
        if (count > 0 && proRoomUploadOwner === owner) {
          bus.emit('ui:show-toast', t('toast.added_tracks', { count }));
        }
        return;
      }
      const canRetry = result.retryableCount > 0;
      observeProRoomRuntimeTask(
        resolveProRoomUploadFailureDialog({
          queue,
          batchId: result.batchId,
          canRetry,
          show: () => showProRoomUploadFailures(result.failures, result, canRetry),
          isCurrent: () => proRoomUploadOwner === owner,
          explainDropped: () => explainDroppedProRoomUploads(result),
          reportPresentationFailure: (error) =>
            log.warn('[PRO] Upload failure dialog could not be presented', error),
        }),
        'upload failure dialog',
      );
    },
  });
  const owner: ProRoomUploadOwner = {
    queue,
    roomCode,
    participantId,
    memberId,
    loaderIds,
    target: null,
    awaitingReentry: false,
  };
  proRoomUploadOwner = owner;
  setActiveProRoomUploadQueue(queue);
  return owner;
}

/**
 * The files of an open failure dialog went with the right to upload or with
 * the person. Its Retry answers with what to do now instead of with nothing.
 */
function explainDroppedProRoomUploads(result: ProRoomUploadBatchSettledResult): void {
  const code = roomCapabilityStatus('asset.upload') === 'denied' ? 'PERMISSION_REQUIRED' : null;
  const failures = result.failures
    .filter((failure) => failure.retryable)
    .map((failure) => ({ ...failure, code, retryable: false }));
  observeProRoomRuntimeTask(
    showProRoomUploadFailures(
      failures,
      { requestedCount: failures.length, cancelledCount: 0 },
      false,
    ),
    'dropped upload dialog',
  );
}

function showProRoomUploadFailures(
  failures: Parameters<typeof describeProRoomUploadFailures>[0],
  batch: { readonly requestedCount: number; readonly cancelledCount: number },
  canRetry: boolean,
): ReturnType<typeof showDialog> {
  // The count says something only when other files went up.
  const allFailed = failures.length >= batch.requestedCount - batch.cancelledCount;
  return showDialog({
    title: t(allFailed ? 'pro.upload.all_failed_title' : 'pro.upload.batch_failed_title'),
    message: describeProRoomUploadFailures(
      failures,
      t,
      allFailed
        ? []
        : [
            t('pro.upload.batch_failed_message', {
              total: batch.requestedCount,
              failed: failures.length,
            }),
          ],
    ).join('\n'),
    buttonText: t(canRetry ? 'common.retry' : 'common.close'),
    ...(canRetry ? { secondaryText: t('common.close'), defaultFocus: 'secondary' as const } : {}),
    contentLayout: 'reading',
    signal: uploadFailureDialogsAbort.signal,
  });
}

function installMediaHooks(
  manager: ProRoomPlaylistStateManager,
  lease: PlaylistRuntimeLease,
): void {
  // A room can outlive a controller's grant. Queued writes belong to the
  // uninterrupted grant that admitted them, not whichever grant exists later.
  const roomSignal = playlistRuntimeAbort!.signal;
  let mutationLifetime: ReturnType<typeof createRoomLinkedAbortController> | null = null;
  const reportCurrentPlaylistError = (signal: AbortSignal) => (error: unknown) => {
    if (!signal.aborted && isPlaylistLeaseCurrent(lease)) reportPlaylistError(error);
  };
  const releaseMutationLifetime = () => {
    mutationLifetime?.controller.abort();
    mutationLifetime?.detach();
    mutationLifetime = null;
  };
  const reconcileUploads = (signal: AbortSignal) => {
    const viewer = controller.snapshot?.viewer;
    const owner = proRoomUploadOwner;
    if (owner?.target?.manager === manager && owner.target.signal === signal) return;
    if (owner?.awaitingReentry && !active) return;
    if (
      !viewer ||
      !hasRoomCapability('asset.upload') ||
      (owner &&
        (owner.roomCode !== lease.roomCode ||
          owner.participantId !== viewer.participantId ||
          owner.memberId !== viewer.memberId))
    ) {
      retireProRoomUploads();
    }
    if (!viewer || !hasRoomCapability('asset.upload')) return;
    const next =
      proRoomUploadOwner ??
      createProRoomUploadOwner(lease.roomCode, viewer.participantId, viewer.memberId);
    next.awaitingReentry = false;
    next.target = { manager, signal };
    next.queue.release();
  };
  const reconcileMutationAuthority = () => {
    const context = getState('room.context');
    if (
      roomSignal.aborted ||
      !isPlaylistLeaseCurrent(lease) ||
      context.kind !== 'pro' ||
      context.roomId !== lease.roomCode
    ) {
      releaseMutationLifetime();
      if (!proRoomUploadOwner?.awaitingReentry) retireProRoomUploads();
      return;
    }
    if (!hasRoomCapability('queue.mutate')) {
      releaseMutationLifetime();
      if (proRoomUploadOwner?.awaitingReentry && !active) return;
      // An account that is still being confirmed has not lost its rights.
      if (roomCapabilityStatus('asset.upload') === 'pending') holdProRoomUploads();
      else dropProRoomUploadsWithoutRight();
      return;
    }
    mutationLifetime ??= createRoomLinkedAbortController(roomSignal);
    if (hasRoomCapability('asset.upload')) reconcileUploads(mutationLifetime.controller.signal);
    else dropProRoomUploadsWithoutRight();
  };
  const unsubscribeAuthority = bus.on('state:room.context', reconcileMutationAuthority);
  roomSignal.addEventListener(
    'abort',
    () => {
      unsubscribeAuthority();
      reconcileMutationAuthority();
    },
    { once: true },
  );
  reconcileUploadAuthority = reconcileMutationAuthority;
  reconcileMutationAuthority();
  const captureMutationSignal = (): AbortSignal | null => {
    reconcileMutationAuthority();
    return mutationLifetime?.controller.signal ?? null;
  };
  const hooks: ProRoomMediaHooks = {
    addFiles(files, rejectedCount) {
      const owner = captureMutationSignal() ? proRoomUploadOwner : null;
      if (!owner) return true;
      if (files.length === 0) return true;
      if (rejectedCount > 0) {
        bus.emit('ui:show-toast', t('toast.unsupported_files_excluded', { count: rejectedCount }));
      }
      const { allowed, refused } = splitProRoomUploadSizes(files);
      if (allowed.length > 0) owner.queue.enqueueFiles(allowed);
      if (refused.length > 0) {
        observeProRoomRuntimeTask(
          showProRoomUploadFailures(
            refused,
            { requestedCount: files.length, cancelledCount: 0 },
            false,
          ),
          'refused upload dialog',
        );
      }
      return true;
    },
    addYouTube(item, _sourceUrl, completeVideoIds, onAdded, targetSlot) {
      const signal = captureMutationSignal();
      if (!signal) return true;
      if (item.type !== 'youtube' || !item.videoId) return false;
      const currentIds = item.playlistId
        ? getState('youtube.subItemsMap')[item.playlistId]?.ids
        : undefined;
      const videoIds =
        completeVideoIds &&
        currentIds &&
        completeVideoIds.includes(item.videoId) &&
        sameStringArray(completeVideoIds, currentIds)
          ? [...currentIds]
          : undefined;
      void manager
        .addYouTube({
          queueItemId: item.queueItemId,
          name: item.name,
          videoId: item.videoId,
          ...(item.playlistId ? { playlistId: item.playlistId } : {}),
          ...(videoIds ? { videoIds } : {}),
          ...(item.title === undefined ? {} : { title: item.title }),
          ...(item.artist === undefined ? {} : { artist: item.artist }),
          ...(item.thumbnail === undefined ? {} : { thumbnail: item.thumbnail }),
          ...(targetSlot === undefined ? {} : { targetSlot }),
          signal,
        })
        .then(() => {
          if (!signal.aborted) onAdded?.();
        })
        .catch(reportCurrentPlaylistError(signal));
      return true;
    },
    updateTrackMetadata(queueItemId, metadata) {
      const signal = captureMutationSignal();
      if (!signal) return true;
      void manager
        .updateMetadata(
          queueItemId,
          {
            name: metadata.name,
            ...(metadata.title === undefined ? {} : { title: metadata.title }),
            ...(metadata.artist === undefined ? {} : { artist: metadata.artist }),
            ...(metadata.thumbnail === undefined ? {} : { thumbnail: metadata.thumbnail }),
          },
          { signal },
        )
        .catch((error: unknown) => {
          // The app fills in titles by itself. Nobody asked for this write, so
          // its failure must not cover the message of what the person did.
          log.warn('[PRO] Track details were not saved', error);
        });
      return true;
    },
    removeTracks(queueItemIds) {
      const signal = captureMutationSignal();
      if (!signal) return true;
      const report = reportCurrentPlaylistError(signal);
      void manager.removeMany(queueItemIds, { signal }).catch((error: unknown) => {
        report(error);
        if (isDefinitePlaylistRefusal(error)) bus.emit('playlist:removal-refused', queueItemIds);
      });
      return true;
    },
    switchPlaylist(slot) {
      const signal = captureMutationSignal();
      if (!signal || getState('playlist.slots') === null || !isPlaylistSlot(slot)) return false;
      void showPlaylistChangeWait(manager.switchPlaylist(slot, { signal })).catch(
        reportCurrentPlaylistError(signal),
      );
      return true;
    },
    transferTracks(queueItemIds, targetSlots, mode, onDone) {
      const signal = captureMutationSignal();
      if (
        !signal ||
        getState('playlist.slots') === null ||
        queueItemIds.length === 0 ||
        targetSlots.length === 0 ||
        !targetSlots.every(isPlaylistSlot) ||
        (mode !== 'copy' && mode !== 'move')
      ) {
        return false;
      }
      void showPlaylistChangeWait(
        manager.transferTracks(queueItemIds, targetSlots, mode, { signal }),
      )
        .then(({ count }) => {
          if (!signal.aborted) onDone?.(count);
        })
        .catch(reportCurrentPlaylistError(signal));
      return true;
    },
    reorderTrack(queueItemId, beforeQueueItemId, baseRevision) {
      const signal = captureMutationSignal();
      if (!signal) return true;
      if (baseRevision !== getState('playlist.revision')) return false;
      const reordered = moveQueueItemBefore(queueItemId, beforeQueueItemId);
      if (!reordered) return true;
      const order = reordered.map((item) => item.queueItemId);
      // Show the dropped order at once instead of redrawing the old one until
      // the server answers. The projection redraws only when the canonical
      // playlist changes, so same-revision heartbeats keep this order, and it
      // re-applies every pending drop over an earlier accepted change.
      applyLocalQueueOrder(order);
      const showServerOrder = (): void => {
        // The server's latest order, not the one of this drop: another
        // participant may have changed the queue meanwhile.
        const canonical = manager.snapshot;
        if (!canonical || !isPlaylistLeaseCurrent(lease)) return;
        applyLocalQueueOrder(
          manager.applyPendingMoves(canonical.playlist.map((item) => item.queueItemId)),
        );
      };
      const sent = manager.reorder(queueItemId, order, { baseRevision, signal });
      void sent.then(showServerOrder, (error: unknown) => {
        // A newer drop carries this move and decides the outcome.
        if (manager.hasPendingMoves || !isPlaylistLeaseCurrent(lease)) return;
        showServerOrder();
        // Revoked queue authority aborts the request; restore without a toast.
        if (signal.aborted) return;
        log.warn('[PRO] Playlist reorder failed', error);
        bus.emit(
          'ui:show-toast',
          t(
            playlistErrorCode(error) === 'ROOM_STATE_CAPACITY_EXCEEDED'
              ? 'pro.room_state_limit'
              : isServiceMaintenance(error)
                ? 'error.service_maintenance'
                : 'playlist.reorder_failed',
          ),
        );
      });
      return true;
    },
    handlesPersistentFile(queueItemId) {
      if (!isPlaylistLeaseCurrent(lease)) return false;
      const context = getState('room.context');
      const item = getState('playlist.items').find(
        (candidate) => candidate.queueItemId === queueItemId,
      );
      return context.kind === 'pro' && context.roomId === lease.roomCode && item?.type === 'file';
    },
    resolveFile(queueItemId) {
      if (!isPlaylistLeaseCurrent(lease)) return null;
      if (!mediaTransfer || !playlistProjection) return null;
      const context = getState('room.context');
      if (context.kind !== 'pro' || context.roomId !== lease.roomCode) return null;
      const item = getState('playlist.items').find(
        (candidate) => candidate.queueItemId === queueItemId,
      );
      if (!item || item.type !== 'file') return null;

      const existing = pendingFileDownload;
      if (existing && pendingDownloadMatches(existing, queueItemId, lease)) return existing.promise;
      if (item.file) return Promise.resolve(item.file);

      // A completed self-preload is cache-only. Adopt the exact canonical
      // asset into the selected legacy row without opening a foreground loader
      // or issuing a second presign/GET.
      const source = playlistProjection.sourceFor(queueItemId);
      if (source?.kind === 'pro-r2') {
        const cached = mediaTransfer.cache.get(source, item.name);
        if (cached) {
          const items = getState('playlist.items');
          const index = items.findIndex((candidate) => candidate.queueItemId === queueItemId);
          if (index >= 0 && getState('playlist.currentQueueItemId') === queueItemId) {
            const next = [...items];
            next[index] = { ...next[index]!, file: cached };
            setState('playlist.items', next);
          }
          // FILE_PREPARE resolves the canonical asset before the legacy queue
          // selection is committed. The cache hit is still authoritative even
          // when the row is not selected yet; the caller performs selection
          // and final adoption without issuing a second GET.
          return Promise.resolve(cached);
        }
      }

      const warm = pendingPreloadDownload;
      if (warm && pendingDownloadMatches(warm, queueItemId, lease)) {
        return promotePendingPreload(warm);
      }

      if (existing) existing.controller.abort();
      if (warm) warm.controller.abort();
      return startProRoomFileDownload(queueItemId, lease, 'foreground')?.promise ?? null;
    },
    preloadFile(queueItemId) {
      if (!isPlaylistLeaseCurrent(lease)) return null;
      const projection = playlistProjection;
      const transfer = mediaTransfer;
      if (!projection || !transfer) return null;
      const context = getState('room.context');
      if (context.kind !== 'pro' || context.roomId !== lease.roomCode) return null;
      const item = getState('playlist.items').find(
        (candidate) => candidate.queueItemId === queueItemId,
      );
      if (!item || item.type !== 'file') return null;

      // A cache hit still changes the speculative target. Retire the old
      // request before returning, or it can later evict this ready asset.
      // Promoted/current downloads live in pendingFileDownload and continue.
      const warm = pendingPreloadDownload;
      if (warm && !pendingDownloadMatches(warm, queueItemId, lease)) warm.controller.abort();
      const deferred = deferredPreloadRequest;
      if (
        deferred &&
        (deferred.queueItemId !== queueItemId ||
          deferred.leaseGeneration !== lease.generation ||
          deferred.roomCode !== lease.roomCode)
      ) {
        cancelDeferredProRoomPreload();
      }

      if (item.file) return Promise.resolve(item.file);

      const source = projection.sourceFor(queueItemId);
      if (source?.kind === 'pro-r2') {
        const cached = transfer.cache.get(source, item.name);
        if (cached) return Promise.resolve(cached);
      }

      const foreground = pendingFileDownload;
      if (foreground) {
        return pendingDownloadMatches(foreground, queueItemId, lease)
          ? foreground.promise
          : deferProRoomFilePreload(queueItemId, lease);
      }

      if (warm && pendingDownloadMatches(warm, queueItemId, lease)) return warm.promise;
      return startProRoomFileDownload(queueItemId, lease, 'preload')?.promise ?? null;
    },
    hasPreloadedFile(queueItemId) {
      if (!isPlaylistLeaseCurrent(lease)) return false;
      const item = getState('playlist.items').find(
        (candidate) => candidate.queueItemId === queueItemId,
      );
      if (!item || item.type !== 'file') return false;
      if (item.file) return true;
      const warm = pendingPreloadDownload;
      if (warm && pendingDownloadMatches(warm, queueItemId, lease)) return true;
      const source = playlistProjection?.sourceFor(queueItemId);
      return source?.kind === 'pro-r2' && !!mediaTransfer?.cache.get(source, item.name);
    },
    cancelPreload(queueItemId) {
      if (!isPlaylistLeaseCurrent(lease)) return;
      cancelDeferredProRoomPreload(queueItemId);
      cancelPendingPreloadDownload(queueItemId);
    },
    cancelFileResolution() {
      if (!isPlaylistLeaseCurrent(lease)) return;
      pendingFileDownload?.controller.abort();
    },
    async releaseUnreadableFile(queueItemId, file) {
      const cache = mediaTransfer?.cache;
      if (!isPlaylistLeaseCurrent(lease) || !cache?.isUploadedOriginal(file)) return false;
      try {
        // A file that was deleted, moved, changed or unplugged rejects any read.
        await file.slice(0, 1).arrayBuffer();
        return false;
      } catch (error) {
        log.warn('[PRO] The uploaded file is gone from this device', error);
      }
      if (!isPlaylistLeaseCurrent(lease)) return false;
      const source = playlistProjection?.sourceFor(queueItemId);
      if (source?.kind !== 'pro-r2') return false;
      cache.deleteUploadedOriginal(source);
      setState(
        'playlist.items',
        getState('playlist.items').map((item) => {
          if (item.queueItemId !== queueItemId || item.file !== file) return item;
          const { file: _unreadableFile, ...withoutFile } = item;
          return withoutFile;
        }),
      );
      return true;
    },
  };
  accountMediaHookRenewal = null;
  accountMediaHookRecovery = null;
  registerProRoomMediaHooks(hooks);
}

/**
 * `keepsRoom` is an in-room re-entry: the downloaded files and an unsaved
 * repeat or shuffle change wait for the same room's next runtime, and the
 * playlist switcher stays on screen. The files are used again only for a source
 * that the new signed snapshot names.
 */
function resetPlaylistRuntime(keepsRoom = false): void {
  // An expired presence keeps its files for the same person's re-entry.
  if (!proRoomUploadOwner?.awaitingReentry) retireProRoomUploads();
  reconcileUploadAuthority = null;
  playlistRuntimeGeneration += 1;
  playlistRuntimeLease = null;
  cancelDeferredProRoomPreload();
  pendingFileDownload?.controller.abort();
  pendingFileDownload = null;
  pendingPreloadDownload?.controller.abort();
  pendingPreloadDownload = null;
  failedPreloadOwed = false;
  playlistRuntimeAbort?.abort();
  playlistRuntimeAbort = null;
  closeAllTransferLoaders();
  youtubeManifestUpgradeTail = Promise.resolve();
  attemptedYouTubeManifestUpgrades.clear();
  accountMediaHookRenewal = null;
  accountMediaHookRecovery = null;
  registerProRoomMediaHooks(null);
  const kept =
    keepsRoom && mediaTransfer && playlistRoomCode
      ? { roomCode: playlistRoomCode, cache: mediaTransfer.cache }
      : keepsRoom
        ? reentryFiles
        : null;
  if (!kept) {
    mediaTransfer?.cache.clear();
    reentryFiles?.cache.clear();
  }
  reentryFiles = kept;
  playlistManager = null;
  playlistProjection = null;
  mediaTransfer = null;
  playlistRoomCode = null;
  playlistSignature = '';
  if (!keepsRoom) {
    if (getState('playlist.slots') !== null) setState('playlist.slots', null);
    if (getState('playlist.storageUsage') !== null) setState('playlist.storageUsage', null);
  }
  seenQueueAdditionEventIds.clear();
  pendingQueueAdditions.clear();
  lastAnnouncedQueueAdditionOrder = 0;
  clearManagedTimer(QUEUE_ADDITION_FLUSH_TIMER);
  effectsLane.reset();
  acceptedEffects = null;
  effectsNotificationGeneration += 1;
  effectsSilentThroughRevision = -1;
  effectsNotificationBaselinePending = false;
  effectsSilentRefreshPending = false;
  cancelSettingsChangeNotification();
  suppressEffectsCheckpoint = false;
  effectsIntent.reset(captureRoomSettingsSyncState());
  effectsCheckpointState.cancel();
  effectsCheckpointHeldFor = null;
  clearManagedTimer(EFFECTS_CHECKPOINT_DEBOUNCE_TIMER);
  queueModeLane.reset();
  suppressQueueModeCheckpoint = false;
  queueModeCheckpointGeneration += 1;
  queueModeCheckpointRetryAttempt = 0;
  if (!keepsRoom || !queueModeReentryOwner) {
    queueModeReentryOwner = null;
    acceptedQueueMode = null;
    queueModeCheckpointDirty = false;
    queueModeFieldIntentRevision = { repeatMode: 0, shuffleEnabled: 0 };
  }
  clearManagedTimer(QUEUE_MODE_CHECKPOINT_DEBOUNCE_TIMER);
  playbackController.resetPlaylistRuntime(keepsRoom);
}

function ensurePlaylistManager(snapshot: ProRoomSnapshot): ProRoomPlaylistStateManager {
  if (playlistManager && playlistRoomCode === snapshot.roomCode) return playlistManager;
  resetPlaylistRuntime(reentryFiles?.roomCode === snapshot.roomCode);
  const keptFiles = reentryFiles?.cache;
  reentryFiles = null;
  // This is the pre-hydration device baseline. If the initial GET fails and
  // the user edits a control, only the delta from this baseline is rebased
  // onto canonical state; untouched local defaults never overwrite the room.
  effectsIntent.reset(captureRoomSettingsSyncState());
  playlistRuntimeAbort = new AbortController();
  playlistRoomCode = snapshot.roomCode;
  const lease: PlaylistRuntimeLease = {
    generation: playlistRuntimeGeneration,
    roomCode: snapshot.roomCode,
  };
  playlistRuntimeLease = lease;
  playlistProjection = new ProRoomPlaylistProjection();
  mediaTransfer = new ProRoomMediaTransfer({ api, ...(keptFiles ? { cache: keptFiles } : {}) });
  const manager = new ProRoomPlaylistStateManager({
    code: snapshot.roomCode,
    api,
    mediaTransfer,
    projection: playlistProjection,
    sink: async ({ snapshot: accepted, playlist }) => {
      await applyProjectedPlaylist(accepted, playlist, lease);
      if (isPlaylistLeaseCurrent(lease)) reconcileEntryConnectingLoader(accepted);
    },
    reportMediaCleanupError: ({ assetId, error }) => {
      if (isPlaylistLeaseCurrent(lease)) {
        log.warn(`[PRO] Could not clean unused asset ${assetId}`, error);
      }
    },
    requestFirstAppendSelection: (request, signal) =>
      playbackController.requestFirstAppendSelection(request, signal, lease),
    reportFirstAppendSelectionError: ({ request, error }) => {
      if (isPlaylistLeaseCurrent(lease)) {
        log.warn(
          `[PRO Playback] First appended item ${request.queueItemId} could not be selected`,
          error,
        );
      }
    },
  });
  playlistManager = manager;
  installMediaHooks(manager, lease);
  return manager;
}

async function acceptPlaylistSnapshot(snapshot: ProRoomSnapshot, committed = false): Promise<void> {
  const manager = ensurePlaylistManager(snapshot);
  const lease = playlistRuntimeLease;
  const sessionLease = controller.captureSessionLease();
  if (!lease) return;
  const accepted = committed
    ? await manager.acceptCommittedSnapshot(snapshot)
    : await manager.acceptSnapshot(snapshot);
  if (
    !isPlaylistLeaseCurrent(lease) ||
    !controller.isSessionLeaseCurrent(sessionLease, snapshot.roomCode)
  ) {
    return;
  }
  publishProRoomMembership(accepted);
  // Coalesce signaling requests that completed out of order before rendering
  // their rows. The accepted snapshot remains the authority fence.
  scheduleAcceptedQueueAdditionFlush();
  for (const listener of [...playlistProjectionListeners]) listener();
}

function queueAdditionOrder(frame: ProQueueAdditionFrame): number {
  const eventIdParts = frame.eventId.split('_');
  const revision = Number(eventIdParts[eventIdParts.length - 1]);
  return Number.isSafeInteger(revision) ? revision : frame.playlistRevision;
}

function rememberSeenQueueAddition(eventId: string): void {
  seenQueueAdditionEventIds.add(eventId);
  while (seenQueueAdditionEventIds.size > 128) {
    const oldest = seenQueueAdditionEventIds.values().next().value as string | undefined;
    if (!oldest) break;
    seenQueueAdditionEventIds.delete(oldest);
  }
}

/**
 * A signaling hint is not authoritative playlist state. Announce it only
 * after the corresponding (or newer) snapshot has been accepted, and sort a
 * concurrently delivered group by server revision before fanout.
 */
function flushAcceptedQueueAdditions(acceptedPlaylistRevision: number): void {
  const ready = [...pendingQueueAdditions.values()]
    .filter((frame) => frame.playlistRevision <= acceptedPlaylistRevision)
    .sort(
      (left, right) =>
        left.playlistRevision - right.playlistRevision ||
        queueAdditionOrder(left) - queueAdditionOrder(right) ||
        left.eventId.localeCompare(right.eventId),
    );
  for (const frame of ready) {
    pendingQueueAdditions.delete(frame.eventId);
    rememberSeenQueueAddition(frame.eventId);
    const order = queueAdditionOrder(frame);
    // Internal invalidation requests may reach signaling out of order. A late
    // older row is more misleading than omitting that stale notification.
    if (order <= lastAnnouncedQueueAdditionOrder) continue;
    lastAnnouncedQueueAdditionOrder = order;
    announceTracksAddedLocally(frame.actorName, frame.count, frame.firstTitle);
  }
}

function scheduleAcceptedQueueAdditionFlush(): void {
  clearManagedTimer(QUEUE_ADDITION_FLUSH_TIMER);
  setManagedTimer(
    QUEUE_ADDITION_FLUSH_TIMER,
    () => {
      const acceptedPlaylistRevision = playlistManager?.snapshot?.playlistRevision;
      if (acceptedPlaylistRevision !== undefined) {
        flushAcceptedQueueAdditions(acceptedPlaylistRevision);
      }
    },
    QUEUE_ADDITION_REORDER_WINDOW_MS,
  );
}

function effectsRuntimeSnapshot(): ProRoomSnapshot | null {
  return playlistManager?.snapshot ?? controller.snapshot;
}

function applyCanonicalRoomEffects(
  effects: RoomEffectsState,
  masterVolume: number,
  notifyRemoteChange = false,
): boolean {
  suppressEffectsCheckpoint = true;
  try {
    // PRO settings state is server-fanned-out. Applying it locally must never
    // create a second browser-originated broadcast path.
    return acceptCanonicalRoomSettings(effects, masterVolume, { notifyRemoteChange });
  } finally {
    effectsIntent.observe(captureRoomSettingsSyncState());
    suppressEffectsCheckpoint = false;
  }
}

function shouldNotifyCanonicalEffects(
  previousBase: ProRoomSettingsSyncSnapshot | null,
  canonical: ProRoomSettingsSyncSnapshot,
  notificationGeneration: number,
): boolean {
  // Initial hydration and reconnect/opt-in baselines are silent. Own PUT ACKs
  // never apply audio; reconciliation preserves local intent before this check.
  return (
    previousBase !== null &&
    canonical.revision > previousBase.revision &&
    canonical.revision > effectsSilentThroughRevision &&
    !effectsNotificationBaselinePending &&
    !effectsSilentRefreshPending &&
    notificationGeneration === effectsNotificationGeneration
  );
}

function completeCanonicalEffectsBaseline(canonical: ProRoomSettingsSyncSnapshot): void {
  if (!effectsNotificationBaselinePending && canonical.revision >= effectsSilentThroughRevision) {
    // A GET started before opt-in may still satisfy the fresh heartbeat head.
    // Its generation suppresses its toast, not completion of this baseline.
    effectsSilentRefreshPending = false;
  }
}

function cancelEffectsCheckpoint(lease = playlistRuntimeLease): void {
  // Async cleanup belongs to the runtime that scheduled it. An older room's
  // completion must not clear a successor's dirty intent or debounce timer.
  if (lease !== playlistRuntimeLease) return;
  clearManagedTimer(EFFECTS_CHECKPOINT_DEBOUNCE_TIMER);
  effectsCheckpointState.cancel();
  effectsCheckpointHeldFor = null;
  effectsIntent.reset(captureRoomSettingsSyncState());
}

/** Put the room's settings back on this device, without calling it a change. */
function followRoomEffects(): void {
  const snapshot = effectsRuntimeSnapshot();
  if (!snapshot) return;
  if (acceptedEffects?.roomCode === snapshot.roomCode) {
    applyCanonicalRoomEffects(acceptedEffects.effects, acceptedEffects.masterVolume);
    return;
  }
  void refreshPersistedEffects(snapshot).catch((error) => {
    log.warn('[PRO] Settings sync refresh failed', error);
  });
}

/**
 * This device may not save its change now. An account that is still being
 * confirmed has not lost its rights, so the change waits for the answer.
 * Otherwise the change ends, and the device follows the room again.
 */
function releaseEffectsCheckpoint(lease = playlistRuntimeLease): void {
  if (lease !== playlistRuntimeLease) return;
  const unsaved =
    active && lease !== null && effectsCheckpointState.dirty && isSettingsSyncEnabled();
  if (unsaved && roomCapabilityStatus('effects.control') === 'pending') {
    clearManagedTimer(EFFECTS_CHECKPOINT_DEBOUNCE_TIMER);
    effectsCheckpointHeldFor ??= controller.snapshot?.viewer?.memberId ?? null;
    return;
  }
  cancelEffectsCheckpoint(lease);
  if (unsaved && !canPublishSynchronizedSettings()) followRoomEffects();
}

/** Saves the change that waited for the account, unless somebody else signed in. */
function resumeHeldEffectsCheckpoint(): void {
  const heldFor = effectsCheckpointHeldFor;
  if (heldFor === null) return;
  effectsCheckpointHeldFor = null;
  if (controller.snapshot?.viewer?.memberId === heldFor) {
    armEffectsCheckpoint(EFFECTS_CHECKPOINT_DEBOUNCE_MS);
    return;
  }
  cancelEffectsCheckpoint();
  followRoomEffects();
}

function isCurrentEffectsCheckpointToken(token: SettingsSyncCheckpointToken): boolean {
  return effectsCheckpointState.dirty && token.revision === effectsCheckpointState.revision;
}

/**
 * Retire fields owned by this failed attempt. A newer audio edit keeps its
 * field intent, dirty revision, and debounce timer; only the current attempt
 * may cancel the whole checkpoint.
 */
function cancelCurrentEffectsCheckpoint(
  token: SettingsSyncCheckpointToken,
  lease: PlaylistRuntimeLease,
): boolean {
  if (!isPlaylistLeaseCurrent(lease)) return false;
  effectsIntent.settle(token.revision);
  if (!isCurrentEffectsCheckpointToken(token)) return false;
  cancelEffectsCheckpoint(lease);
  return true;
}

/**
 * The server turned a save down for good. The device follows the room again,
 * unless a newer change took over: that one brings the retired fields back to
 * the room's values and has its own answer.
 */
function refuseEffectsCheckpoint(
  token: SettingsSyncCheckpointToken,
  error: unknown,
  lease: PlaylistRuntimeLease,
): void {
  log.warn('[PRO] Room effects checkpoint failed', error);
  if (!cancelCurrentEffectsCheckpoint(token, lease)) return;
  followRoomEffects();
  if (error instanceof ProRoomApiError && error.code === 'ROOM_STATE_CAPACITY_EXCEEDED') {
    bus.emit('ui:show-toast', t('pro.room_state_limit'));
  }
}

function hasEffectsCheckpointAuthority(lease: PlaylistRuntimeLease | null): boolean {
  return !!(
    active &&
    lease &&
    isPlaylistLeaseCurrent(lease) &&
    isSettingsSyncEnabled() &&
    canPublishSynchronizedSettings()
  );
}

function armEffectsCheckpoint(delayMs: number, lease = playlistRuntimeLease): void {
  if (!hasEffectsCheckpointAuthority(lease) || !lease || !effectsCheckpointState.dirty) {
    releaseEffectsCheckpoint(lease);
    return;
  }
  const generation = lease.generation;
  const roomCode = lease.roomCode;
  setManagedTimer(
    EFFECTS_CHECKPOINT_DEBOUNCE_TIMER,
    () => {
      const currentLease = playlistRuntimeLease;
      if (
        !currentLease ||
        currentLease.generation !== generation ||
        currentLease.roomCode !== roomCode ||
        !hasEffectsCheckpointAuthority(currentLease)
      ) {
        releaseEffectsCheckpoint(lease);
        return;
      }
      return persistRoomEffects();
    },
    delayMs,
  );
}

/**
 * A failed room-effects save waits out a backoff of up to a minute. A
 * reconnect or a page shown again is a better moment, so a waiting save
 * retries at once. Its backoff continues if that attempt fails as well.
 */
function retryWaitingEffectsCheckpoint(): void {
  if (!effectsCheckpointState.dirty || !getManagedTimer(EFFECTS_CHECKPOINT_DEBOUNCE_TIMER)) return;
  armEffectsCheckpoint(EFFECTS_CHECKPOINT_DEBOUNCE_MS);
}

function scheduleEffectsCheckpointRetry(
  token: SettingsSyncCheckpointToken,
  error: unknown,
  lease: PlaylistRuntimeLease,
): void {
  if (!hasEffectsCheckpointAuthority(lease)) {
    releaseEffectsCheckpoint(lease);
    return;
  }
  // A newer edit already installed its own debounce timer and reset backoff.
  if (token.revision !== effectsCheckpointState.revision) return;
  const retryAfterMs =
    error instanceof ProRoomApiError && error.retryAfterSeconds !== null
      ? error.retryAfterSeconds * 1_000
      : 0;
  const delay = effectsCheckpointState.nextRetryDelay(token, retryAfterMs);
  if (delay === null) return;
  armEffectsCheckpoint(delay, lease);
}

function reconcileEffectsCheckpointEpoch(
  token: SettingsSyncCheckpointToken,
  error: ProRoomApiError,
  lease: PlaylistRuntimeLease,
): void {
  if (!isPlaylistLeaseCurrent(lease)) return;
  void runHeartbeat(true, true)
    .then(() => {
      if (!isPlaylistLeaseCurrent(lease)) return;
      if (!hasEffectsCheckpointAuthority(lease)) {
        releaseEffectsCheckpoint(lease);
        return;
      }
      // The heartbeat repaired room authority for the runtime, but this
      // request no longer owns retry scheduling when a newer edit exists.
      if (!isCurrentEffectsCheckpointToken(token)) return;
      armEffectsCheckpoint(EFFECTS_CHECKPOINT_DEBOUNCE_MS, lease);
    })
    .catch((heartbeatError) => {
      if (!isPlaylistLeaseCurrent(lease)) return;
      if (hasEffectsCheckpointAuthority(lease)) {
        scheduleEffectsCheckpointRetry(token, heartbeatError, lease);
      } else {
        releaseEffectsCheckpoint(lease);
      }
      log.warn('[PRO] Settings checkpoint epoch reconciliation failed', error);
    });
}

async function persistRoomEffects(): Promise<void> {
  const lease = playlistRuntimeLease;
  if (!hasEffectsCheckpointAuthority(lease) || !lease || suppressEffectsCheckpoint) {
    releaseEffectsCheckpoint(lease);
    return;
  }
  const token = effectsCheckpointState.begin();
  if (!token) return;
  const notificationGeneration = effectsNotificationGeneration;
  await effectsLane.enqueue(async () => {
    if (!effectsCheckpointState.isLive(token)) return;
    const snapshot = effectsRuntimeSnapshot();
    if (
      !hasEffectsCheckpointAuthority(lease) ||
      suppressEffectsCheckpoint ||
      snapshot?.roomCode !== lease.roomCode
    ) {
      releaseEffectsCheckpoint(lease);
      return;
    }
    let desired = captureRoomEffectsState();
    let desiredVolume = getState('audio.masterVolume');
    const forceFullPublish = token.fullPublishIntent !== 0;
    let base = acceptedEffects?.roomCode === snapshot.roomCode ? acceptedEffects : null;
    try {
      if (!base || snapshot.effectsRevision > base.revision) {
        const previousBase = base;
        const canonical = await api.getSettingsSync(
          snapshot.roomCode,
          playlistRuntimeAbort?.signal,
        );
        if (!effectsCheckpointState.isLive(token)) return;
        if (!hasEffectsCheckpointAuthority(lease)) {
          releaseEffectsCheckpoint(lease);
          return;
        }
        const latestLocal = captureRoomEffectsState();
        const latestLocalVolume = getState('audio.masterVolume');
        const rebased = effectsIntent.reconcile(
          { effects: latestLocal, masterVolume: latestLocalVolume },
          canonical,
          forceFullPublish,
        );
        desired = rebased.effects;
        desiredVolume = rebased.masterVolume;
        base = canonical;
        acceptedEffects = canonical;
        if (!roomEffectsEqual(latestLocal, desired) || latestLocalVolume !== desiredVolume) {
          applyCanonicalRoomEffects(
            desired,
            desiredVolume,
            shouldNotifyCanonicalEffects(previousBase, canonical, notificationGeneration),
          );
        }
        completeCanonicalEffectsBaseline(canonical);
      }

      // A canceled edit may remain audible locally. Only fields owned by a
      // current gesture (or explicit full-state takeover) may enter this PUT.
      const normalized = effectsIntent.reconcile(
        { effects: desired, masterVolume: desiredVolume },
        base,
        forceFullPublish,
      );
      if (
        !roomEffectsEqual(desired, normalized.effects) ||
        desiredVolume !== normalized.masterVolume
      ) {
        applyCanonicalRoomEffects(normalized.effects, normalized.masterVolume);
      }
      desired = normalized.effects;
      desiredVolume = normalized.masterVolume;
      for (let attempt = 0; attempt < 2; attempt += 1) {
        if (!hasEffectsCheckpointAuthority(lease)) {
          releaseEffectsCheckpoint(lease);
          return;
        }
        if (roomEffectsEqual(base.effects, desired) && base.masterVolume === desiredVolume) {
          effectsIntent.settle(token.revision);
          effectsCheckpointState.succeed(token);
          return;
        }
        try {
          const accepted = await api.updateSettingsSync(
            {
              code: snapshot.roomCode,
              coordinatorEpoch: snapshot.presence.coordinatorEpoch,
              baseRevision: base.revision,
              masterVolume: desiredVolume,
              effects: desired,
            },
            playlistRuntimeAbort?.signal,
          );
          if (!effectsCheckpointState.isLive(token)) return;
          if (hasEffectsCheckpointAuthority(lease)) {
            acceptedEffects = accepted;
            effectsIntent.settle(token.revision);
            effectsCheckpointState.succeed(token);
          } else {
            releaseEffectsCheckpoint(lease);
          }
          return;
        } catch (error) {
          if (!effectsCheckpointState.isLive(token) || !isPlaylistLeaseCurrent(lease)) return;
          if (!hasEffectsCheckpointAuthority(lease)) {
            releaseEffectsCheckpoint(lease);
            return;
          }
          const revisionConflict =
            error instanceof ProRoomApiError && error.code === 'SETTINGS_SYNC_REVISION_CONFLICT';
          const transient = isTransientSettingsSyncFailure(error);
          if (!revisionConflict && !transient) {
            if (error instanceof ProRoomApiError && error.code === 'ROOM_EPOCH_MISMATCH') {
              reconcileEffectsCheckpointEpoch(token, error, lease);
              return;
            }
            refuseEffectsCheckpoint(token, error, lease);
            return;
          }
          if (revisionConflict && attempt !== 0) {
            scheduleEffectsCheckpointRetry(token, error, lease);
            return;
          }

          const previousBase = base;
          let canonical: ProRoomSettingsSyncSnapshot;
          try {
            // A transient PUT may have committed before its response was lost.
            // Read canonical first; only retry if local intent is still absent.
            canonical = await api.getSettingsSync(snapshot.roomCode, playlistRuntimeAbort?.signal);
          } catch (reconcileError) {
            if (!effectsCheckpointState.isLive(token)) return;
            if (transient && isTransientSettingsSyncFailure(reconcileError)) {
              scheduleEffectsCheckpointRetry(token, error, lease);
              return;
            }
            if (hasEffectsCheckpointAuthority(lease)) {
              refuseEffectsCheckpoint(token, reconcileError, lease);
            } else releaseEffectsCheckpoint(lease);
            return;
          }
          if (!effectsCheckpointState.isLive(token)) return;
          if (!hasEffectsCheckpointAuthority(lease)) {
            releaseEffectsCheckpoint(lease);
            return;
          }
          const latestLocal = captureRoomEffectsState();
          const latestLocalVolume = getState('audio.masterVolume');
          const rebased = effectsIntent.reconcile(
            { effects: latestLocal, masterVolume: latestLocalVolume },
            canonical,
            forceFullPublish,
          );
          desired = rebased.effects;
          desiredVolume = rebased.masterVolume;
          base = canonical;
          acceptedEffects = canonical;
          if (!roomEffectsEqual(latestLocal, desired) || latestLocalVolume !== desiredVolume) {
            applyCanonicalRoomEffects(
              desired,
              desiredVolume,
              shouldNotifyCanonicalEffects(previousBase, canonical, notificationGeneration),
            );
          }
          completeCanonicalEffectsBaseline(canonical);
          if (transient) {
            if (roomEffectsEqual(base.effects, desired) && base.masterVolume === desiredVolume) {
              effectsIntent.settle(token.revision);
              effectsCheckpointState.succeed(token);
            } else {
              scheduleEffectsCheckpointRetry(token, error, lease);
            }
            return;
          }
          // A true CAS conflict gets one immediate retry against the accepted
          // canonical revision; repeated conflict is terminal for this pass.
        }
      }
    } catch (error) {
      if (!effectsCheckpointState.isLive(token) || !isPlaylistLeaseCurrent(lease)) return;
      if (!hasEffectsCheckpointAuthority(lease)) {
        // Actual authority/room-lease loss invalidates every pending intent.
        releaseEffectsCheckpoint(lease);
      } else if (isTransientSettingsSyncFailure(error)) {
        scheduleEffectsCheckpointRetry(token, error, lease);
      } else {
        refuseEffectsCheckpoint(token, error, lease);
        return;
      }
      if (active && isPlaylistLeaseCurrent(lease)) {
        log.warn('[PRO] Room effects checkpoint failed', error);
      }
    }
  });
}

function scheduleEffectsCheckpoint(): void {
  if (suppressEffectsCheckpoint) return;
  const lease = playlistRuntimeLease;
  if (!hasEffectsCheckpointAuthority(lease)) {
    if (effectsCheckpointState.dirty) releaseEffectsCheckpoint();
    effectsIntent.observe(captureRoomSettingsSyncState());
    return;
  }
  effectsCheckpointState.markDirty();
  effectsIntent.markChanged(captureRoomSettingsSyncState(), effectsCheckpointState.revision);
  armEffectsCheckpoint(EFFECTS_CHECKPOINT_DEBOUNCE_MS, lease);
}

async function refreshPersistedEffectsUnlocked(
  snapshot: ProRoomSnapshot,
  notificationGeneration: number,
): Promise<boolean> {
  const lease = playlistRuntimeLease;
  if (!lease || !isPlaylistLeaseCurrent(lease) || lease.roomCode !== snapshot.roomCode)
    return false;
  const previousBase = acceptedEffects?.roomCode === snapshot.roomCode ? acceptedEffects : null;
  const accepted = await api.getSettingsSync(snapshot.roomCode, playlistRuntimeAbort?.signal);
  const current = effectsRuntimeSnapshot();
  if (!isPlaylistLeaseCurrent(lease) || current?.roomCode !== snapshot.roomCode) return false;
  const latestLocal = captureRoomEffectsState();
  const latestLocalVolume = getState('audio.masterVolume');
  let desired = accepted.effects;
  let desiredVolume = accepted.masterVolume;
  // A controller can have a debounced local edit while an invalidation GET is
  // queued ahead of its checkpoint. Rebase that intent instead of erasing it.
  if (
    isSettingsSyncEnabled() &&
    (canPublishSynchronizedSettings() || effectsCheckpointHeldFor !== null) &&
    effectsCheckpointState.dirty
  ) {
    const rebased = effectsIntent.reconcile(
      { effects: latestLocal, masterVolume: latestLocalVolume },
      accepted,
      effectsCheckpointState.pendingFullPublishIntent !== 0,
    );
    desired = rebased.effects;
    desiredVolume = rebased.masterVolume;
  }
  acceptedEffects = accepted;
  if (
    !applyCanonicalRoomEffects(
      desired,
      desiredVolume,
      shouldNotifyCanonicalEffects(previousBase, accepted, notificationGeneration),
    )
  )
    return false;
  completeCanonicalEffectsBaseline(accepted);
  if (
    isSettingsSyncEnabled() &&
    canPublishSynchronizedSettings() &&
    (!roomEffectsEqual(desired, accepted.effects) || desiredVolume !== accepted.masterVolume)
  ) {
    armEffectsCheckpoint(EFFECTS_CHECKPOINT_DEBOUNCE_MS, lease);
  }
  return true;
}

function effectsRefreshStillRequired(snapshot: ProRoomSnapshot): boolean {
  return (
    !acceptedEffects ||
    acceptedEffects.roomCode !== snapshot.roomCode ||
    snapshot.effectsRevision > acceptedEffects.revision
  );
}

function newerEffectsRefreshSnapshot(
  current: ProRoomSnapshot,
  candidate: ProRoomSnapshot,
): ProRoomSnapshot {
  if (candidate.roomCode !== current.roomCode) return candidate;
  if (candidate.effectsRevision !== current.effectsRevision) {
    return candidate.effectsRevision > current.effectsRevision ? candidate : current;
  }
  return candidate.revision > current.revision ? candidate : current;
}

async function refreshPersistedEffects(snapshot: ProRoomSnapshot): Promise<boolean> {
  // A caller that joins an in-flight refresh does not pass its own
  // notification generation; the creator's value applies to every pass.
  const notificationGeneration = effectsNotificationGeneration;
  return effectsLane.refresh(snapshot, (target) =>
    refreshPersistedEffectsUnlocked(target, notificationGeneration),
  );
}

function hasQueueModeCheckpointAuthority(lease: PlaylistRuntimeLease | null): boolean {
  return !!(active && lease && isPlaylistLeaseCurrent(lease) && hasRoomCapability('queue.mutate'));
}

function restoreAcceptedQueueModeWithPendingIntent(): void {
  const snapshot = playlistManager?.snapshot;
  // If the playlist changed, its pending canonical GET will reconcile the
  // canceled fields before any subsequent PUT can use the new revision.
  if (!snapshot || !acceptedQueueMode || !queueModeMatchesPlaylist(acceptedQueueMode, snapshot)) {
    return;
  }
  suppressQueueModeCheckpoint = true;
  try {
    const local = capturePlaylistQueueModeState();
    const keepShuffle = queueModeFieldIntentRevision.shuffleEnabled > 0;
    applyPlaylistQueueModeState(
      {
        repeatMode:
          queueModeFieldIntentRevision.repeatMode > 0
            ? local.repeatMode
            : acceptedQueueMode.repeatMode,
        shuffleEnabled: keepShuffle ? local.shuffleEnabled : acceptedQueueMode.shuffleEnabled,
        shuffleOrder: keepShuffle ? local.shuffleOrder : acceptedQueueMode.shuffleOrder,
      },
      false,
    );
  } finally {
    suppressQueueModeCheckpoint = false;
  }
}

function cancelQueueModeCheckpoint(): void {
  clearManagedTimer(QUEUE_MODE_CHECKPOINT_DEBOUNCE_TIMER);
  queueModeCheckpointGeneration += 1;
  queueModeCheckpointDirty = false;
  queueModeFieldIntentRevision = { repeatMode: 0, shuffleEnabled: 0 };
  queueModeCheckpointRetryAttempt = 0;
  restoreAcceptedQueueModeWithPendingIntent();
}

function retireQueueModeFieldIntent(revision: number): void {
  for (const field of ['repeatMode', 'shuffleEnabled'] as const) {
    if (queueModeFieldIntentRevision[field] <= revision) {
      queueModeFieldIntentRevision[field] = 0;
    }
  }
}

async function persistQueueModeCheckpoint(): Promise<void> {
  const manager = playlistManager;
  const lease = playlistRuntimeLease;
  const signal = playlistRuntimeAbort?.signal;
  if (
    !hasQueueModeCheckpointAuthority(lease) ||
    suppressQueueModeCheckpoint ||
    !manager ||
    !lease ||
    !signal
  ) {
    return;
  }
  const generation = queueModeCheckpointGeneration;
  const isCurrent = () =>
    generation === queueModeCheckpointGeneration &&
    hasQueueModeCheckpointAuthority(lease) &&
    !signal.aborted;
  // Without an answer, or while the room's epoch settles, the save stays owed:
  // giving up would leave the change on this device's screen only.
  const retryCurrentIntent = (intentRevision: number, error?: unknown): void => {
    if (!isCurrent() || !queueModeCheckpointDirty || queueModeIntentRevision !== intentRevision) {
      return;
    }
    const refused =
      error !== undefined &&
      !isTransientSettingsSyncFailure(error) &&
      !(
        error instanceof ProRoomApiError &&
        // A lapsed presence is entered again by the heartbeat that hears of it.
        (error.code === 'ROOM_EPOCH_MISMATCH' || error.code === 'PRESENCE_EXPIRED')
      );
    if (refused && queueModeCheckpointRetryAttempt >= QUEUE_MODE_CHECKPOINT_REFUSED_RETRIES) {
      cancelQueueModeCheckpoint();
      return;
    }
    const retryAfterMs =
      error instanceof ProRoomApiError && error.retryAfterSeconds !== null
        ? error.retryAfterSeconds * 1_000
        : 0;
    const delayMs = settingsSyncRetryDelayMs(queueModeCheckpointRetryAttempt, retryAfterMs);
    queueModeCheckpointRetryAttempt += 1;
    armQueueModeCheckpoint(delayMs);
  };
  await queueModeLane.enqueue(async () => {
    if (!isCurrent() || suppressQueueModeCheckpoint || !queueModeCheckpointDirty) {
      return;
    }
    let snapshot = manager.snapshot;
    if (!snapshot) return;
    let intentRevision = queueModeIntentRevision;
    let accepted: ProRoomQueueModeSnapshot;
    try {
      if (
        !acceptedQueueMode ||
        acceptedQueueMode.roomCode !== snapshot.roomCode ||
        !queueModeMatchesPlaylist(acceptedQueueMode, snapshot)
      ) {
        if (
          !(await refreshPersistedQueueModeUnlocked(snapshot, {
            checkpointGeneration: generation,
          }))
        ) {
          // Another append can invalidate the GET while its body is pending.
          // Do not pair stale local fields with the newer playlist revision.
          retryCurrentIntent(intentRevision);
          return;
        }
      }
      if (!isCurrent()) return;
      // A playlist mutation can commit while its queue-mode GET is pending.
      // Build the PUT against that accepted playlist, not the pre-read revision.
      snapshot = manager.snapshot ?? snapshot;
      const baseRevision = acceptedQueueMode?.revision;
      if (baseRevision === undefined) return;
      const local = capturePlaylistQueueModeState();
      // A failed read only owns the intent that started it. A successful read
      // can include newer gestures, which now belong to this actual PUT.
      intentRevision = queueModeIntentRevision;
      accepted = await api.updateQueueMode(
        {
          code: snapshot.roomCode,
          coordinatorEpoch: snapshot.presence.coordinatorEpoch,
          baseRevision,
          playlistRevision: snapshot.playlistRevision,
          repeatMode: local.repeatMode,
          shuffleEnabled: local.shuffleEnabled,
          shuffleOrder: local.shuffleOrder,
        },
        signal,
      );
    } catch (error) {
      if (!isCurrent()) return;
      if (
        error instanceof ProRoomApiError &&
        (error.code === 'QUEUE_MODE_REVISION_CONFLICT' ||
          error.code === 'PLAYLIST_REVISION_CONFLICT')
      ) {
        // The server wins a conflict even if its follow-up GET fails. Retire
        // rejected fields before awaiting it so a later gesture cannot revive
        // them; gestures newer than this PUT still own their debounce.
        retireQueueModeFieldIntent(intentRevision);
        try {
          await refreshPersistedQueueModeUnlocked(snapshot, {
            checkpointGeneration: generation,
            preservePendingIntent: false,
            discardedIntentRevision: intentRevision,
          });
        } catch (refreshError) {
          if (isCurrent()) {
            restoreAcceptedQueueModeWithPendingIntent();
            // The conflict proved this baseline stale. A fresh gesture must
            // read again instead of submitting another already-invalid CAS.
            acceptedQueueMode = null;
          }
          throw refreshError;
        } finally {
          if (isCurrent()) {
            restoreAcceptedQueueModeWithPendingIntent();
            if (queueModeIntentRevision === intentRevision) {
              queueModeCheckpointDirty = false;
              queueModeCheckpointRetryAttempt = 0;
            }
          }
        }
        return;
      }
      if (error instanceof ProRoomApiError && (error.status === 401 || error.status === 403)) {
        if (error.code === 'CAPABILITY_REQUIRED') {
          // After a long outage the account's lease can have lapsed together with
          // the presence. The heartbeat then enters the room again, and the
          // change crosses with it; otherwise the refusal stands.
          await runHeartbeat(true);
          if (!isCurrent()) return;
        }
        if (queueModeIntentRevision === intentRevision) {
          cancelQueueModeCheckpoint();
        } else {
          // A fresh shuffle gesture must not re-send a denied repeat edit (or
          // vice versa) just because both fields share a snapshot PUT.
          retireQueueModeFieldIntent(intentRevision);
          restoreAcceptedQueueModeWithPendingIntent();
        }
        throw error;
      }
      retryCurrentIntent(intentRevision, error);
      throw error;
    }
    if (!isCurrent()) return;
    acceptedQueueMode = accepted;
    retireQueueModeFieldIntent(intentRevision);
    if (queueModeIntentRevision === intentRevision) {
      queueModeCheckpointDirty = false;
      queueModeCheckpointRetryAttempt = 0;
    }
    // The server starts a new shuffle order at its own current row.
    restoreAcceptedQueueModeWithPendingIntent();
  });
}

function armQueueModeCheckpoint(delayMs: number): void {
  setManagedTimer(
    QUEUE_MODE_CHECKPOINT_DEBOUNCE_TIMER,
    () => {
      void persistQueueModeCheckpoint().catch((error) => {
        log.warn('[PRO] Queue mode checkpoint failed', error);
      });
    },
    delayMs,
  );
}

/** The repeat and shuffle twin of retryWaitingEffectsCheckpoint. */
function retryWaitingQueueModeCheckpoint(): void {
  if (!queueModeCheckpointDirty || !getManagedTimer(QUEUE_MODE_CHECKPOINT_DEBOUNCE_TIMER)) return;
  armQueueModeCheckpoint(QUEUE_MODE_CHECKPOINT_DEBOUNCE_MS);
}

/** Saves the change that crossed a re-entry once the same person may, or drops it. */
function settleReentryQueueMode(): void {
  const owner = queueModeReentryOwner;
  // An account that is still being confirmed has not lost its rights.
  if (!active || !owner || roomCapabilityStatus('queue.mutate') === 'pending') return;
  queueModeReentryOwner = null;
  const viewer = controller.snapshot?.viewer;
  if (
    hasQueueModeCheckpointAuthority(playlistRuntimeLease) &&
    viewer?.participantId === owner.participantId &&
    viewer.memberId === owner.memberId
  ) {
    armQueueModeCheckpoint(QUEUE_MODE_CHECKPOINT_DEBOUNCE_MS);
  } else {
    cancelQueueModeCheckpoint();
  }
}

function scheduleQueueModeCheckpoint(field: QueueModeIntentField): void {
  if (!hasQueueModeCheckpointAuthority(playlistRuntimeLease) || suppressQueueModeCheckpoint) return;
  queueModeCheckpointDirty = true;
  queueModeIntentRevision += 1;
  queueModeFieldIntentRevision[field] = queueModeIntentRevision;
  queueModeCheckpointRetryAttempt = 0;
  armQueueModeCheckpoint(QUEUE_MODE_CHECKPOINT_DEBOUNCE_MS);
}

async function refreshPersistedQueueModeUnlocked(
  snapshot: ProRoomSnapshot,
  options: {
    broadcast?: boolean;
    checkpointGeneration?: number;
    preservePendingIntent?: boolean;
    discardedIntentRevision?: number;
  } = {},
): Promise<boolean> {
  const lease = playlistRuntimeLease;
  if (!lease || lease.roomCode !== snapshot.roomCode || !isPlaylistLeaseCurrent(lease))
    return false;
  const previousAccepted = acceptedQueueMode;
  const intentBeforeRead = options.discardedIntentRevision ?? queueModeIntentRevision;
  const accepted = await api.getQueueMode(snapshot.roomCode, playlistRuntimeAbort?.signal);
  const currentSnapshot = playlistManager?.snapshot;
  if (
    !isPlaylistLeaseCurrent(lease) ||
    (options.checkpointGeneration !== undefined &&
      (options.checkpointGeneration !== queueModeCheckpointGeneration ||
        !hasQueueModeCheckpointAuthority(lease))) ||
    !currentSnapshot ||
    currentSnapshot.roomCode !== snapshot.roomCode ||
    !queueModeMatchesPlaylist(accepted, currentSnapshot)
  ) {
    return false;
  }
  const local = capturePlaylistQueueModeState();
  // Values alone cannot distinguish a fresh gesture from a revoked one that
  // chose the same value. Track each field's intent through the pending read.
  const preserveField = (key: QueueModeIntentField): boolean =>
    queueModeCheckpointDirty &&
    (hasQueueModeCheckpointAuthority(lease) || queueModeReentryOwner !== null) &&
    queueModeFieldIntentRevision[key] > 0 &&
    (queueModeFieldIntentRevision[key] > intentBeforeRead ||
      (options.preservePendingIntent !== false &&
        (previousAccepted === null ||
          (accepted[key] === previousAccepted[key] && local[key] !== previousAccepted[key]))));
  const repeatMode = preserveField('repeatMode') ? local.repeatMode : accepted.repeatMode;
  const shuffleEnabled = preserveField('shuffleEnabled')
    ? local.shuffleEnabled
    : accepted.shuffleEnabled;
  suppressQueueModeCheckpoint = true;
  try {
    if (
      !applyPlaylistQueueModeState(
        {
          repeatMode,
          shuffleEnabled,
          shuffleOrder: !shuffleEnabled
            ? []
            : accepted.shuffleEnabled
              ? accepted.shuffleOrder
              : local.shuffleOrder,
        },
        // A change that somebody else made is told here too, as in a Standard
        // room. The first read after entering only takes over the room's modes.
        previousAccepted !== null,
      )
    ) {
      return false;
    }
    acceptedQueueMode = accepted;
    // The server invalidation reaches every equal endpoint; never fan this
    // state through a browser participant.
    void options;
    return true;
  } finally {
    suppressQueueModeCheckpoint = false;
  }
}

function queueModeRefreshStillRequired(snapshot: ProRoomSnapshot): boolean {
  return (
    !acceptedQueueMode ||
    acceptedQueueMode.roomCode !== snapshot.roomCode ||
    snapshot.queueModeRevision > acceptedQueueMode.revision ||
    !queueModeMatchesPlaylist(acceptedQueueMode, snapshot)
  );
}

function newerQueueModeRefreshSnapshot(
  current: ProRoomSnapshot,
  candidate: ProRoomSnapshot,
): ProRoomSnapshot {
  if (candidate.roomCode !== current.roomCode) return candidate;
  if (candidate.queueModeRevision !== current.queueModeRevision) {
    return candidate.queueModeRevision > current.queueModeRevision ? candidate : current;
  }
  if (candidate.playlistRevision !== current.playlistRevision) {
    return candidate.playlistRevision > current.playlistRevision ? candidate : current;
  }
  return candidate.revision > current.revision ? candidate : current;
}

async function refreshPersistedQueueMode(
  snapshot: ProRoomSnapshot,
  options: { broadcast?: boolean } = {},
): Promise<boolean> {
  // As with effects, only the flight creator's options reach coalesced passes.
  return queueModeLane.refresh(snapshot, (target) =>
    refreshPersistedQueueModeUnlocked(target, options),
  );
}

/** @internal Exact first-append command seam for coordinator-free regressions. */
export function requestFirstAppendSelectionForTests(
  request: Readonly<ProRoomFirstAppendSelectionRequest>,
  signal?: AbortSignal,
): Promise<void> {
  return playbackController.requestFirstAppendSelection(request, signal);
}

/**
 * Fetch a fresh canonical PRO checkpoint and align only this participant.
 * No playback command or room revision is created.
 */
export function requestActiveProRoomPlaybackReconciliation(
  options: Readonly<{
    showLoading?: boolean;
    liveness?: ProRoomPlaybackReconciliationLiveness;
  }> = {},
): Promise<boolean> {
  // An RO-21 pass: held while this device's own share starts or is live.
  const operation = playbackController.requestReconciliation({
    ...options,
    liveness: heldForLocalShare(options.liveness ?? manualReconciliationOwner),
  });
  reconciliationRequestsInFlight += 1;
  return operation
    .then((reconciled) => {
      if (!reconciled && holdsCheckpointReapply()) {
        oweCheckpointReapply({ youtubeOnly: false, preparePaused: false });
      }
      return reconciled;
    })
    .finally(() => {
      reconciliationRequestsInFlight -= 1;
    });
}

function noticeOwnAdministratorChange(): void {
  const viewer = controller.snapshot?.viewer;
  if (!viewer) return;
  const previous = confirmedViewer;
  confirmedViewer = viewer;
  const change = previous && ownAdministratorChange(previous, viewer);
  if (change === 'granted') showToast(t('network.op_granted'));
  else if (change === 'revoked') {
    showToast(t('network.op_revoked'), { keepReadable: true });
    bus.emit('network:administrator-rights-ended');
  }
}

function applyAuthority(context: RoomContext, authorityStatus = accountAuthorityStatus): void {
  const pending = pendingFileDownload;
  if (pending && !shouldRetainPendingProDownload(pending.roomCode, context)) {
    pending.controller.abort();
  }
  const preload = pendingPreloadDownload;
  if (preload && !shouldRetainPendingProDownload(preload.roomCode, context)) {
    preload.controller.abort();
  }
  const acceptedContext =
    authorityStatus !== 'confirmed' && context.kind === 'pro'
      ? {
          ...context,
          // Unresolved or revoked account identity cannot retain local control.
          // Ordinary PRO members have no implicit control baseline, so fail
          // closed until the exact account projection is accepted.
          capabilities: [],
        }
      : context;
  setRoomContext(acceptedContext, authorityStatus === 'pending' ? 'pending' : 'confirmed');
  batchSetState({
    'network.sessionCode': acceptedContext.roomId ?? '',
    'network.lastJoinCode': acceptedContext.roomId ?? '',
    // Compatibility flag for legacy controls. Real authorization remains the
    // server-projected capability set in room.context.
    'network.isOperator': acceptedContext.role === 'member',
  });
  if (authorityStatus === 'confirmed') noticeOwnAdministratorChange();
}

function stopLifecycle(): void {
  presenceRecoveryAbort?.abort();
  presenceRecoveryAbort = null;
  active = false;
  closeEntryConnectingLoader();
  visibilityPlaybackRecoveryPending = false;
  visibilityPlaybackRecoveryAttempt = 0;
  visibilityPlaybackRecoveryScope = 'youtube';
  visibilityPlaybackRecoveryFlight = null;
  owedCheckpointReapply = null;
  checkpointReapplyAwaitingIdleShare = null;
  checkpointRearm = null;
  playbackController.stopLifecycle();
  accountReconciler.stop();
  accountIdentityGeneration += 1;
  accountAuthorityStatus = 'confirmed';
  accountMediaHookRenewal = null;
  accountMediaHookRecovery = null;
  confirmedAccountAttachment = null;
  sameAccountAttachOwed = false;
  accountLeaseRenewalOwner = null;
  accountIdentityLeaseExpiresAtMs = null;
  accountIdentityLeaseRetryAttempt = 0;
  heartbeatSingleFlight.reset();
  refreshInFlight = false;
  heartbeatFailureStreak = 0;
  controlChannelRecoveryPhase = 'idle';
  controlChannelRecoveryAttempt = 0;
  controlChannelRecoveryGeneration = null;
  clearManagedTimer(HEARTBEAT_TIMER);
  clearManagedTimer(INVALIDATION_HEARTBEAT_TIMER);
  clearManagedTimer(CONTROL_CHANNEL_REBUILD_TIMER);
  clearManagedTimer(VISIBILITY_PLAYBACK_RECOVERY_TIMER);
  clearManagedTimer(ACCOUNT_IDENTITY_LEASE_TIMER);
  clearManagedTimer(QUEUE_MODE_CHECKPOINT_DEBOUNCE_TIMER);
}

const observer: ProRoomSessionObserver = {
  snapshot(snapshot) {
    // Runtime entry points accept playlist state transactionally. The observer
    // only refreshes session-scoped adjunct state, avoiding a duplicate async
    // playlist projection of the same snapshot racing that explicit accept.
    bindProSystemAudioSession(snapshot);
    publishProRoomMembership(snapshot);
  },
  authority(context) {
    applyAuthority(context);
  },
  systemAudio(state, snapshot) {
    acceptProSystemAudioHeartbeatState(state, snapshot);
  },
  cleared() {
    confirmedViewer = null;
    acceptedProPresence = null;
    acceptedProAdministrators = [];
    publishedProMembershipSnapshot = null;
    publishedProMembershipSource = null;
    setState('network.roomPasswordRequired', false);
    bus.emit('pro-room:administrators-updated', []);
    stopLifecycle();
    resetProSystemAudioService();
    retireProRoomUploads();
    closeProRoomUploadFailureDialogs();
    resetPlaylistRuntime();
    resetProRoomTransportRecovery();
    resetRoomContext();
  },
};

const controller = new ProRoomSessionController(api, bridge, observer);
const playbackController = new ProRoomPlaybackController({
  isActive: () => active,
  getCanonicalSnapshot: () => playlistManager?.snapshot ?? controller.snapshot,
  getPlaylistSnapshot: () => playlistManager?.snapshot ?? null,
  capturePlaylistLease: () => playlistRuntimeLease,
  isPlaylistLeaseCurrent: (lease) => isPlaylistLeaseCurrent(lease),
  getRoomAbortSignal: () => playlistRuntimeAbort?.signal,
  subscribePlaylistProjection(listener) {
    playlistProjectionListeners.add(listener);
    return () => playlistProjectionListeners.delete(listener);
  },
  runHeartbeat: (force, includePersistedState, playbackIsCurrent) =>
    runHeartbeat(force, includePersistedState, playbackIsCurrent),
  reportPlaybackTransitionReady: (input) => api.reportPlaybackTransitionReady(input),
  reportMediaDuration: (input, signal) => api.reportMediaDuration(input, signal),
  executePlaybackCommand: (input, signal) => api.executePlaybackCommand(input, signal),
  recoverTerminalSession: (error) => recoverTerminalSession(error),
  reportPlaybackCommandLimit: () => bus.emit('ui:show-toast', t('pro.room_state_limit')),
  reportPlaybackCommandUnreachable: () => bus.emit('ui:show-toast', t('pro.connect_failed')),
  reportPlaybackCommandMaintenance: () => bus.emit('ui:show-toast', t('error.service_maintenance')),
  holdsCheckpointReapply: () => holdsCheckpointReapply(),
  getQueueOrder,
});

/**
 * True when an attach only renews the account this room already confirmed, as
 * after a nickname change: the same App session, still projected as the member
 * it became, under a confirmed authority.
 */
function isConfirmedAccountAttach(): boolean {
  const viewer = controller.snapshot?.viewer;
  return (
    active &&
    accountAuthorityStatus === 'confirmed' &&
    !accountMediaHookRenewal &&
    confirmedAccountAttachment !== null &&
    confirmedAccountAttachment.statsScope === getAccountStatsScope() &&
    viewer?.isAuthenticated === true &&
    viewer.memberId === confirmedAccountAttachment.memberId
  );
}

/**
 * Attach the same account again without closing its authority, so running
 * uploads, queued edits and YouTube lookups go on. Returns false when the
 * answer is not that account and the full transition has to decide.
 */
async function renewConfirmedAccountAttachment(signal: AbortSignal): Promise<boolean> {
  const lease = controller.captureSessionLease();
  const identityGeneration = accountIdentityGeneration;
  const previous = projectProRoomAccountCommitIdentity(controller.snapshot!);
  sameAccountAttachOwed = true;
  let snapshot: ProRoomSnapshot;
  try {
    snapshot = await controller.attachCurrentAccount(signal);
  } catch (error) {
    // A definite refusal is no longer proof of this account. No answer, a busy
    // server or an ended session says nothing about it.
    if (
      error instanceof ProRoomApiError &&
      error.status >= 400 &&
      error.status < 500 &&
      error.status !== 429 &&
      !isTerminalSessionError(error)
    ) {
      return false;
    }
    throw error;
  }
  const isCurrent = () =>
    !signal.aborted &&
    identityGeneration === accountIdentityGeneration &&
    controller.isSessionLeaseCurrent(lease, snapshot.roomCode);
  if (!isCurrent()) return true;
  const accepted = projectProRoomAccountCommitIdentity(snapshot);
  if (!previous || !accepted || !sameProRoomAccountCommitIdentity(previous, accepted)) return false;
  sameAccountAttachOwed = false;
  await acceptPlaylistSnapshot(snapshot);
  if (isCurrent()) refreshHeartbeatAdjunctState(snapshot);
  return true;
}

/**
 * A detach answered with `snapshot: null` is committed, but this device's
 * presence is gone. That is the lapse a heartbeat hears, so it takes the same
 * in-room re-entry, whose restarted lifecycle reconciles the account again.
 */
function detachedPresenceGone(): ProRoomApiError {
  return new ProRoomApiError('PRESENCE_EXPIRED', 409);
}

async function acceptAccountReconciliationSnapshot(
  operation: 'attach' | 'detach',
  signal: AbortSignal,
): Promise<void> {
  if (operation === 'attach' && isConfirmedAccountAttach()) {
    if (await renewConfirmedAccountAttachment(signal)) return;
    if (signal.aborted) return;
  }
  confirmedAccountAttachment = null;
  sameAccountAttachOwed = false;
  const attachingStatsScope = getAccountStatsScope();
  const lease = controller.captureSessionLease();
  const identityGeneration = accountIdentityGeneration;
  const playlistLease = playlistRuntimeLease;
  // The App cookie may already name a successor account while the room still
  // projects its predecessor. Keep all account-derived authority closed from
  // the first synchronous edge until one exact final server identity settles.
  accountAuthorityStatus = 'pending';
  const initialContext = controller.context;
  if (active && initialContext) applyAuthority(initialContext);
  const renewal = invalidateProRoomMediaHookSession();
  accountMediaHookRecovery = null;
  accountMediaHookRenewal = renewal;
  const finalCommit: { identity: ProRoomAccountCommitIdentity | null } = { identity: null };
  let finalCommitRejected = false;
  const finalCommitIdentity = (committed: ProRoomSnapshot): void => {
    finalCommit.identity = projectProRoomAccountCommitIdentity(committed);
  };
  const acceptCommittedAccountAuthority = (committed: ProRoomSnapshot, isFinalCommit = true) => {
    // Record signed proof only. The awaited channel/playlist acceptance below
    // can still be superseded by a newer canonical identity.
    if (
      signal.aborted ||
      committed.viewer?.isAuthenticated !== true ||
      !controller.isSessionLeaseCurrent(lease, committed.roomCode)
    ) {
      return;
    }
    if (isFinalCommit) finalCommitIdentity(committed);
  };
  const acceptCommittedAnonymousAuthority = (committed: ProRoomSnapshot, isFinalCommit = true) => {
    // Record signed proof only; do not reopen authority while its channel
    // replacement can still be overtaken by a newer authenticated snapshot.
    if (
      signal.aborted ||
      committed.viewer?.isAuthenticated === true ||
      !controller.isSessionLeaseCurrent(lease, committed.roomCode)
    ) {
      return;
    }
    if (isFinalCommit) finalCommitIdentity(committed);
  };
  let snapshot: ProRoomSnapshot;
  try {
    if (operation === 'attach') {
      try {
        snapshot = await controller.attachCurrentAccount(signal, acceptCommittedAccountAuthority);
      } catch (error) {
        if (!(error instanceof ProRoomApiError) || error.code !== 'SESSION_ACCOUNT_CONFLICT') {
          throw error;
        }
        // A Google callback can replace the global HttpOnly account without an
        // explicit logout in this tab. Public snapshots intentionally do not
        // expose accountId, so atomically shed the old room identity before
        // proving the new one. Persistent grants for both accounts stay server
        // owned; this physical session carries neither across the switch.
        accountAuthorityStatus = 'pending';
        const context = controller.context;
        if (active && context) applyAuthority(context);
        let anonymousDetachCommitted = false;
        let detachedSnapshot: ProRoomSnapshot | null | undefined;
        try {
          const detached = await controller.detachCurrentAccount(signal, (committed) => {
            anonymousDetachCommitted = true;
            // This anonymous commit is only an intermediate fence in an
            // account switch. The queue mutation handlers and captured hook
            // sessions stay revoked until the final authenticated account
            // commits and its channel settles. The registered file hooks
            // (resolveFile, preloadFile, hasPreloadedFile, cancelPreload,
            // handlesPersistentFile and cancelFileResolution) stay live.
            acceptCommittedAnonymousAuthority(committed, false);
          });
          anonymousDetachCommitted = true;
          detachedSnapshot = detached.snapshot;
        } catch (detachError) {
          // Once the signed anonymous snapshot is committed, only the optional
          // control-channel replacement can still fail. Continue proving the
          // newly selected account instead of leaving this tab anonymous until
          // the next lease cycle.
          if (!anonymousDetachCommitted) throw detachError;
        }
        if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
        if (detachedSnapshot === null) throw detachedPresenceGone();
        snapshot = await controller.attachCurrentAccount(signal, acceptCommittedAccountAuthority);
      }
    } else {
      const detached = await controller.detachCurrentAccount(
        signal,
        acceptCommittedAnonymousAuthority,
      );
      if (detached.snapshot === null) throw detachedPresenceGone();
      snapshot = detached.snapshot;
    }
    const acceptedIdentity = projectProRoomAccountCommitIdentity(snapshot);
    const committedIdentity = finalCommit.identity;
    if (
      signal.aborted ||
      identityGeneration !== accountIdentityGeneration ||
      !controller.isSessionLeaseCurrent(lease, snapshot.roomCode)
    ) {
      return;
    }
    if (
      !acceptedIdentity ||
      !committedIdentity ||
      !sameProRoomAccountCommitIdentity(acceptedIdentity, committedIdentity) ||
      !isAccountMediaHookCommitIdentityCurrent(committedIdentity) ||
      (operation === 'attach' && snapshot.viewer?.isAuthenticated !== true) ||
      (operation === 'detach' && snapshot.viewer?.isAuthenticated === true)
    ) {
      finalCommitRejected = true;
      accountAuthorityStatus = 'pending';
      const context = controller.context;
      if (active && context) applyAuthority(context);
      throw new ProRoomApiError('INVALID_RESPONSE');
    }
    await acceptPlaylistSnapshot(snapshot);
    if (
      signal.aborted ||
      identityGeneration !== accountIdentityGeneration ||
      !controller.isSessionLeaseCurrent(lease, snapshot.roomCode) ||
      !isAccountMediaHookCommitIdentityCurrent(committedIdentity)
    ) {
      if (
        !signal.aborted &&
        identityGeneration === accountIdentityGeneration &&
        controller.isSessionLeaseCurrent(lease, snapshot.roomCode)
      ) {
        finalCommitRejected = true;
        throw new ProRoomApiError('INVALID_RESPONSE');
      }
      return;
    }
    refreshHeartbeatAdjunctState(snapshot);
  } finally {
    const committedIdentity = finalCommit.identity;
    if (
      !finalCommitRejected &&
      !signal.aborted &&
      identityGeneration === accountIdentityGeneration &&
      committedIdentity &&
      controller.isSessionLeaseCurrent(lease, committedIdentity.roomCode) &&
      isAccountMediaHookCommitIdentityCurrent(committedIdentity)
    ) {
      accountAuthorityStatus = 'confirmed';
      if (
        operation === 'attach' &&
        committedIdentity.isAuthenticated &&
        attachingStatsScope !== null &&
        attachingStatsScope === getAccountStatsScope()
      ) {
        confirmedAccountAttachment = {
          statsScope: attachingStatsScope,
          memberId: committedIdentity.memberId,
        };
      }
      const context = controller.context;
      if (active && context) applyAuthority(context);
      renewAccountMediaHooksIfCurrent(
        renewal,
        identityGeneration,
        lease,
        playlistLease,
        committedIdentity,
      );
    }
  }
}

/**
 * The wait before an attach or detach that got no usable answer is sent again:
 * the lease's own short retries, or undefined for its ordinary interval once
 * they are spent or when the answer was a refusal. Authority stays as the
 * failed operation left it meanwhile.
 */
function takeAccountMutationRetryDelayMs(error: unknown): number | undefined {
  if (!isTransientSettingsSyncFailure(error)) return undefined;
  const delay = getProAccountIdentityLeaseRetryDelayMs(
    accountIdentityLeaseRetryAttempt,
    Date.now(),
    null,
  );
  if (delay === null) return undefined;
  accountIdentityLeaseRetryAttempt += 1;
  const retryAfterMs =
    error instanceof ProRoomApiError ? (error.retryAfterSeconds ?? 0) * 1_000 : 0;
  return Math.max(delay, Math.min(retryAfterMs, PRO_ACCOUNT_IDENTITY_LEASE_RENEW_INTERVAL_MS));
}

function recoverAccountMediaHooksAfterUncertainMutation(
  operation: 'attach' | 'detach',
  error: unknown,
): void {
  const renewal = accountMediaHookRenewal;
  const snapshot = controller.snapshot;
  const playlistLease = playlistRuntimeLease;
  const account = getAccountSnapshot();
  if (
    operation === 'detach' &&
    isProRoomAccountDetachRecoveryTarget(account) &&
    renewal &&
    snapshot &&
    playlistLease
  ) {
    accountMediaHookRecovery = {
      renewal,
      identityGeneration: accountIdentityGeneration,
      sessionLease: controller.captureSessionLease(),
      roomCode: snapshot.roomCode,
      playlistLease,
    };
  } else {
    accountMediaHookRecovery = null;
  }
  if (renewal || sameAccountAttachOwed) {
    accountIdentityLeaseExpiresAtMs = null;
    scheduleAccountIdentityLeaseRenewal(takeAccountMutationRetryDelayMs(error));
  }
  // A mutation response can be lost after commit. The accepted canonical
  // heartbeat is the only safe fallback proof for renewing the exact hook
  // handle; ordinary later heartbeats can retry the same fenced recovery.
  observeProRoomRuntimeTask(runHeartbeat(true), 'media-hook recovery heartbeat');
}

const accountReconciler = new ProRoomAccountReconciler({
  isActive: () => active && controller.snapshot !== null,
  viewer: () => controller.snapshot?.viewer ?? null,
  attach: (signal) => acceptAccountReconciliationSnapshot('attach', signal),
  detach: (signal) => acceptAccountReconciliationSnapshot('detach', signal),
  failClosed: () => {
    accountAuthorityStatus = 'pending';
    const context = controller.context;
    if (active && context) applyAuthority(context);
  },
  acceptAuthenticated: () => {
    accountAuthorityStatus = 'confirmed';
    accountIdentityLeaseRetryAttempt = 0;
    const context = controller.context;
    if (active && context) applyAuthority(context);
  },
  acceptAnonymous: () => {
    accountAuthorityStatus = 'confirmed';
    accountIdentityLeaseRetryAttempt = 0;
    const context = controller.context;
    if (active && context) applyAuthority(context);
  },
  failed: (operation, error) => {
    if (isTerminalSessionError(error)) {
      observeProRoomRuntimeTask(recoverTerminalSession(error), 'terminal account recovery');
      return;
    }
    log.warn(`[PRO] Account identity ${operation} deferred`, error);
    recoverAccountMediaHooksAfterUncertainMutation(operation, error);
  },
});

onProRoomTabTakeover((roomCode) => {
  if (!active || controller.snapshot?.roomCode !== roomCode) return;
  // Delivery may lag a newer entry. Only the server can decide whether this
  // tab's captured participant/incarnation has actually been superseded.
  observeProRoomRuntimeTask(runHeartbeat(true), 'tab takeover validation');
});

function releaseTerminalRecovery(): void {
  terminalRecoveryOwner = null;
  terminalRecoveryDialogAbort?.abort();
  terminalRecoveryDialogAbort = null;
}

function isTerminalSessionError(error: unknown): error is ProRoomApiError {
  return (
    error instanceof ProRoomApiError &&
    (error.code === 'SESSION_REQUIRED' ||
      error.code === 'PRESENCE_EXPIRED' ||
      error.code === 'PRESENCE_SUPERSEDED' ||
      isProRoomClosed(error))
  );
}

/**
 * The wait before the next try of an in-room re-entry whose entry got no
 * answer, or one that says nothing about the session (RO-29). It holds the
 * heartbeat slot and shows the reconnecting state meanwhile, then the exhausted
 * one, whose Reconnect tries at once like 'online' and a visible return. Local
 * media goes on, and only an answer about the session ends the room. An answer
 * this App cannot read is not repeated for ever: a reload may bring a newer App.
 */
function waitForReentryRetry(
  error: unknown,
  failedAttempts: number,
  signal: AbortSignal,
): Promise<boolean> {
  if (
    !isTransientSettingsSyncFailure(error) ||
    (error instanceof ProRoomApiError &&
      error.code === 'INVALID_RESPONSE' &&
      failedAttempts >= SIGNALING_RECOVERY_MAX_ATTEMPTS)
  ) {
    return Promise.resolve(false);
  }
  log.warn('[PRO] Expired presence re-entry will be tried again', error);
  publishProRoomMaintenance(isServiceMaintenance(error));
  if (failedAttempts < SIGNALING_RECOVERY_MAX_ATTEMPTS) {
    publishSignalingReconnectAttempt(failedAttempts + 1, SIGNALING_RECOVERY_MAX_ATTEMPTS);
  } else {
    markProRoomTransportExhausted();
  }
  const delay =
    CONTROL_CHANNEL_RECOVERY_RETRY_MS[
      Math.min(failedAttempts, CONTROL_CHANNEL_RECOVERY_RETRY_MS.length) - 1
    ] ?? HEARTBEAT_INTERVAL_MS;
  const retryAfterMs =
    error instanceof ProRoomApiError ? (error.retryAfterSeconds ?? 0) * 1_000 : 0;
  return new Promise((resolve) => {
    const settle = (retry: boolean): void => {
      if (wakeReentryRetry !== wake) return;
      wakeReentryRetry = null;
      clearManagedTimer(HEARTBEAT_TIMER);
      signal.removeEventListener('abort', stop);
      resolve(retry);
    };
    const wake = () => settle(true);
    const stop = () => settle(false);
    wakeReentryRetry = wake;
    signal.addEventListener('abort', stop, { once: true });
    setManagedTimer(
      HEARTBEAT_TIMER,
      wake,
      withRecoveryJitter(
        Math.max(delay, Math.min(retryAfterMs, CONTROL_CHANNEL_REBUILD_INTERVAL_MS)),
      ),
    );
  });
}

/** One name for every try of a re-entry; without one a lost answer is not recognised. */
function createReentryKey(): string | undefined {
  try {
    return createProRoomIdempotencyKey();
  } catch {
    return undefined;
  }
}

async function recoverTerminalSession(error: ProRoomApiError): Promise<void> {
  if (terminalRecoveryOwner) return;
  const recoveryOwner = Symbol();
  terminalRecoveryOwner = recoveryOwner;
  // Capture who this tab was before teardown clears the snapshot.
  const endedSnapshot = controller.snapshot;
  const endedRoomCode = endedSnapshot?.roomCode ?? null;
  const endedAsOwner = endedSnapshot?.viewer?.role === 'owner';
  const playingCheckpoint = playbackController.capturePlayingCheckpoint();
  stopLifecycle();
  if (error.code === 'PRESENCE_EXPIRED') {
    const recoveryAbort = new AbortController();
    presenceRecoveryAbort = recoveryAbort;
    const context = controller.context;
    if (context) applyAuthority(context, 'pending');
    if (proRoomUploadOwner) proRoomUploadOwner.awaitingReentry = true;
    // The server closed the channel with the presence, but after a sleep this
    // answer can come before the socket's own close, which the stopped
    // lifecycle then ignores. Report the loss here, so the recovery below is
    // published and the chat can say that messages are missing.
    publishSignalingReconnectAttempt(1, SIGNALING_RECOVERY_MAX_ATTEMPTS);
    // The room ended this device's share with its presence. The reset stays
    // silent, as when a room is left; the room going on below says so.
    const endedOwnShare = isSystemAudioCaptureActive();
    const viewer = endedSnapshot?.viewer;
    if (queueModeCheckpointDirty && viewer) {
      queueModeReentryOwner ??= {
        participantId: viewer.participantId,
        memberId: viewer.memberId,
      };
    }
    const announcedShareRoom = resetProSystemAudioService();
    resetPlaylistRuntime(true);
    try {
      // Exact-identity expiry is recoverable. The normal entry endpoint still
      // rejects a live sibling tab; recovery never requests takeover. The
      // re-entry is an entry, also while the page is hidden. Once its new
      // presence committed, a ticket or socket that fails without a terminal
      // answer only lost the channel (owner decision 2026-12-01): the new
      // presence stays, with no fenced close and no reload, and the room goes
      // on without a channel in the exhausted phase (RO-29). An entry that got
      // no answer is tried again with the room still open; an answer that the
      // session ended, or that another tab has it, ends below.
      let failedAttempts = 0;
      const snapshot = await controller.reenterAfterDetachedPresence(recoveryAbort.signal, {
        keepsEntryAfterChannelFailure: (failure) => !isTerminalSessionError(failure),
        idempotencyKey: createReentryKey(),
        playingCheckpoint,
        retryEntry: (failure) =>
          waitForReentryRetry(failure, ++failedAttempts, recoveryAbort.signal),
      });
      if (recoveryAbort.signal.aborted) return;
      publishProRoomMaintenance(false);
      const controlChannel = bridge.connected ? 'open' : 'lost';
      await finalizeOpenedRoom(snapshot, controlChannel);
      if (controlChannel === 'open' && bridge.connected) markProRoomTransportRecovered();
      if (announcedShareRoom) announceProSystemAudioShareEnd(announcedShareRoom);
      // The right of an account is back once this device attaches it again.
      const mayShareAgain =
        snapshot.viewer?.capabilities.includes('playback.control') ||
        planProAccountIdentityLease(getAccountSnapshot(), snapshot.viewer) === 'reattach';
      if (endedOwnShare && mayShareAgain) {
        bus.emit('ui:show-toast', t('system_audio.connection_lost_stopped'));
      }
      return;
    } catch (recoveryError) {
      if (terminalRecoveryOwner !== recoveryOwner) return;
      if (
        recoveryError instanceof Error &&
        (recoveryError.name === 'AbortError' ||
          recoveryError.message === 'PRO_ROOM_SESSION_SUPERSEDED' ||
          (recoveryError instanceof ProRoomApiError && recoveryError.code === 'ABORTED'))
      ) {
        return;
      }
      log.warn('[PRO] Expired presence re-entry failed', recoveryError);
      error =
        recoveryError instanceof ProRoomApiError &&
        (recoveryError.code === 'PRESENCE_ACTIVE_ELSEWHERE' ||
          recoveryError.code === 'PRESENCE_SUPERSEDED')
          ? new ProRoomApiError('PRESENCE_SUPERSEDED', 409)
          : recoveryError instanceof ProRoomApiError &&
              (recoveryError.code === 'SESSION_REQUIRED' ||
                recoveryError.code === APP_UPDATE_REQUIRED_CODE ||
                isProRoomClosed(recoveryError))
            ? // Keep the server's reason: the session ended or the room closed
              // while presence lapsed, or this App is below the build floor by now.
              recoveryError
            : new ProRoomApiError('SESSION_REQUIRED', 401);
    } finally {
      if (presenceRecoveryAbort === recoveryAbort) presenceRecoveryAbort = null;
    }
  }
  log.warn(`[PRO] Session is no longer valid (${error.code}); re-authentication required`);
  try {
    await controller.terminate();
  } catch (disconnectError) {
    log.warn('[PRO] Terminal session transport cleanup failed', disconnectError);
  }
  // Disconnect can yield while this document leaves or opens another session.
  if (terminalRecoveryOwner !== recoveryOwner) return;
  // Another tab with the same HttpOnly cookie explicitly took ownership.
  // Leave this document inert and navigate home; reloading the room URL would
  // immediately challenge the new tab and recreate the takeover loop.
  if (error.code === 'PRESENCE_SUPERSEDED') {
    if (typeof window !== 'undefined') {
      scheduleSessionReset(t('pro.active_tab_replaced'), {
        // A successor session may open while the reset paints.
        isCurrent: () => terminalRecoveryOwner === recoveryOwner,
        navigate: () => navigateToAppHome(),
      });
    }
    return;
  }
  // The room can no longer pause this device, and a notice below can stay open
  // for long. Stop only now, after teardown, so the stop is this tab's own and
  // not a playback change of the room.
  bus.emit('system-audio:force-stop');
  bus.emit('player:stop-all-media', { cancelInFlight: true, clearBuffer: true });
  // Below the App build floor the forced update window says why, in a room too,
  // and its Apply returns to this room. When the machine declines (the loop
  // guard), the plain reload below answers as before.
  if (
    error.code === APP_UPDATE_REQUIRED_CODE &&
    requestForcedAppUpdate({
      minAppBuild: error.minAppBuild,
      admitted: true,
      returnCode: endedRoomCode,
    })
  ) {
    return;
  }
  const endReason = error.sessionEndReason;
  const removalReason = isProRoomRemovalReason(endReason) ? endReason : null;
  if (typeof window !== 'undefined' && (removalReason || isProRoomClosed(error))) {
    // Removed by the owner/an administrator or by a sibling device, or the
    // room is closed. Never reload /CODE: that would rejoin a public room with
    // one Start tap, or meet the closed room again.
    // Leave the room URL first so a refresh during the dialog lands home.
    try {
      history.replaceState(history.state, '', '/');
    } catch {
      // The navigation below still replaces the room URL.
    }
    const dialogAbort = new AbortController();
    terminalRecoveryDialogAbort = dialogAbort;
    const result = await (removalReason
      ? showProRoomRemovalNotice(removalReason, dialogAbort.signal)
      : showProRoomClosedNotice(dialogAbort.signal));
    if (terminalRecoveryDialogAbort === dialogAbort) terminalRecoveryDialogAbort = null;
    if (terminalRecoveryOwner !== recoveryOwner || result.action === 'superseded') return;
    if (removalReason && endedRoomCode) acknowledgeProRoomRemoval(endedRoomCode);
    scheduleSessionReset(t('dialog.leaving_session'), {
      isCurrent: () => terminalRecoveryOwner === recoveryOwner,
      navigate: () => navigateToAppHome(),
    });
    return;
  }
  if (typeof window !== 'undefined' && isProRoomPinRemovalReason(endReason)) {
    const dialogAbort = new AbortController();
    terminalRecoveryDialogAbort = dialogAbort;
    const result = await showProRoomPinRemovalNotice(endReason, endedAsOwner, dialogAbort.signal);
    if (terminalRecoveryDialogAbort === dialogAbort) terminalRecoveryDialogAbort = null;
    if (terminalRecoveryOwner !== recoveryOwner || result.action === 'superseded') return;
  }
  if (typeof window !== 'undefined') {
    scheduleDocumentReload(t('dialog.refreshing_session'));
  }
}

/**
 * One forced authenticated read, for joining and for a realtime invalidation.
 * Every presence heartbeat carries the same state, which replaces the former
 * periodic safety read as the backstop for a lost invalidation.
 */
async function refreshSystemAudioState(): Promise<void> {
  if (!active || !playlistRuntimeLease) return;
  await refreshProSystemAudioState(undefined, true);
}

function refreshHeartbeatAdjunctState(
  snapshot: ProRoomSnapshot,
  playbackIsCurrent?: () => boolean,
): void {
  if (effectsRefreshStillRequired(snapshot)) {
    void refreshPersistedEffects(snapshot).catch((error) => {
      // Effects are a dedicated rolling-deploy resource. A transient read
      // failure must not tear down presence or media playback.
      log.warn('[PRO] Room effects refresh failed', error);
    });
  }
  if (queueModeRefreshStillRequired(snapshot)) {
    void refreshPersistedQueueMode(snapshot).catch((error) => {
      log.warn('[PRO] Queue mode refresh failed', error);
    });
  }
  void playbackController.restorePersistedPlayback(snapshot, playbackIsCurrent).catch((error) => {
    log.warn('[PRO] Server playback reconciliation failed', error);
  });
}

async function runHeartbeat(
  forceFollowUp = false,
  propagateFailure = false,
  playbackIsCurrent?: () => boolean,
): Promise<void> {
  const lease = playlistRuntimeLease;
  if (!active || !lease) return;
  const sessionLease = controller.captureSessionLease();
  const isCurrent = () =>
    active &&
    isPlaylistLeaseCurrent(lease) &&
    controller.isSessionLeaseCurrent(sessionLease, lease.roomCode);
  try {
    await heartbeatSingleFlight.run(
      async () => {
        if (!isCurrent()) return;
        // A request that starts after an invalidation arrived answers it.
        clearManagedTimer(INVALIDATION_HEARTBEAT_TIMER);
        let answered = false;
        let snapshot: ProRoomSnapshot;
        try {
          snapshot = await controller.heartbeat(undefined, {
            timeoutMs: HEARTBEAT_REQUEST_TIMEOUT_MS,
            // With the recovery budget spent, a heartbeat keeps the presence
            // and the room's state only. The channel is rebuilt as its own
            // step, so a failed rebuild cannot discard this snapshot.
            rebuildControlChannel: controlChannelRecoveryPhase !== 'exhausted',
            onAnswered: () => {
              answered = true;
              if (!isCurrent()) return;
              if (heartbeatFailureStreak > 0) retryPreloadAfterNetworkReturn();
              heartbeatFailureStreak = 0;
              presenceAnsweredAtMs = Date.now();
              publishProRoomMaintenance(false);
            },
          });
        } catch (error) {
          // Counted once per request (callers that joined this flight share
          // it), and only when the presence request itself got no answer.
          if (isCurrent() && !answered && !isTerminalSessionError(error)) {
            heartbeatFailureStreak += 1;
            publishProRoomMaintenance(isServiceMaintenance(error));
          }
          throw error;
        }
        if (!isCurrent()) return;
        await acceptPlaylistSnapshot(snapshot);
      },
      { forceFollowUp },
    );
    // Keep the heartbeat single-flight critical section limited to the
    // authoritative playlist/presence projection. Every caller consumes the
    // fresh accepted snapshot with its own playback liveness after the shared
    // network flight, so a local recovery cannot lend its owner to another
    // caller (and an ordinary heartbeat remains room-authoritative).
    const snapshot = controller.snapshot;
    if (isCurrent() && snapshot && snapshot.roomCode === lease.roomCode) {
      recoverAccountMediaHooksFromCanonicalSnapshot(snapshot);
      if (effectsNotificationBaselinePending) {
        effectsSilentThroughRevision = Math.max(
          effectsSilentThroughRevision,
          snapshot.effectsRevision,
        );
        effectsNotificationBaselinePending = false;
        // A reconnect/opt-in GET may already see a newer revision than this
        // heartbeat. Keep that first successful baseline read silent as well.
        effectsSilentRefreshPending = effectsRefreshStillRequired(snapshot);
      }
      refreshHeartbeatAdjunctState(snapshot, playbackIsCurrent);
    }
  } catch (error) {
    // Both successful reads and failures belong to the session that requested
    // them; an old flight must never recover or terminate a successor.
    if (!isCurrent()) {
      if (propagateFailure) throw error;
      return;
    }
    if (isTerminalSessionError(error)) {
      await recoverTerminalSession(error);
    } else {
      // Presence is eventually reconciled by the DO TTL. A transient heartbeat
      // failure must not tear down healthy local media during the ordinary loop.
      log.warn('[PRO] Presence heartbeat failed', error);
    }
    if (propagateFailure) throw error;
  } finally {
    if (isCurrent()) scheduleHeartbeatLoop();
  }
}

/** A uniform random wait in [minMs, maxMs]: the one jitter source of RO-29. */
function randomDelayMs(minMs: number, maxMs: number): number {
  return Math.round(minMs + Math.random() * (maxMs - minMs));
}

function withRecoveryJitter(delayMs: number): number {
  return randomDelayMs(delayMs, delayMs * (1 + CONTROL_CHANNEL_RECOVERY_JITTER_RATIO));
}

/**
 * Arm the presence loop in the RO-29 slot after a heartbeat settled:
 * HEARTBEAT_INTERVAL_MS, or a failure window after one or two failed requests
 * in a row (`failuresInRow`, the failure count unless a caller passes its own).
 * A running control-channel recovery holds the slot instead; it arms the loop
 * itself when it succeeds or spends its budget.
 */
function scheduleHeartbeatLoop(failuresInRow = heartbeatFailureStreak): void {
  if (controlChannelRecoveryPhase === 'recovering') return;
  const retryWindow = HEARTBEAT_FAILURE_RETRY_WINDOWS_MS[failuresInRow - 1];
  setManagedTimer(
    HEARTBEAT_TIMER,
    () => runHeartbeat(),
    retryWindow ? randomDelayMs(retryWindow[0], retryWindow[1]) : HEARTBEAT_INTERVAL_MS,
  );
}

/**
 * The heartbeat that answers a realtime invalidation. Every phone in the room
 * receives the same broadcast, so each waits a random 0 to 3 s; the forced
 * heartbeat's re-arm then carries that offset into the 15 s loop, so the
 * room's phones do not stay in step. A wait already running keeps its time,
 * and a heartbeat request that starts first answers it (it clears this timer).
 */
function scheduleInvalidationHeartbeat(): void {
  if (getManagedTimer(INVALIDATION_HEARTBEAT_TIMER) !== null) return;
  setManagedTimer(
    INVALIDATION_HEARTBEAT_TIMER,
    () => observeProRoomRuntimeTask(runHeartbeat(true), 'realtime invalidation heartbeat'),
    randomDelayMs(0, INVALIDATION_HEARTBEAT_MAX_DELAY_MS),
  );
}

async function runControlChannelRecovery(generation: number): Promise<void> {
  const lease = playlistRuntimeLease;
  if (!active || !lease || generation !== controlChannelRecoveryGeneration) return;
  clearManagedTimer(HEARTBEAT_TIMER);
  try {
    await runHeartbeat(true, true);
    if (
      !active ||
      !isPlaylistLeaseCurrent(lease) ||
      generation !== controlChannelRecoveryGeneration
    )
      return;
    // A transition may have started while this socket was offline. Its exact
    // descriptor is carried by the replacement one-use ticket, not by the
    // heartbeat snapshot, so consume it only after the channel is installed.
    const pendingTransition = bridge.consumePendingPlaybackTransition();
    if (pendingTransition) playbackController.acceptPrepare(pendingTransition);
    controlChannelRecoveryAttempt = 0;
    controlChannelRecoveryPhase = 'idle';
    scheduleHeartbeatLoop();
    if (bridge.connected) {
      playbackController.completeControlChannelRecovery(generation);
      markProRoomTransportRecovered();
    }
  } catch {
    if (
      !active ||
      !isPlaylistLeaseCurrent(lease) ||
      generation !== controlChannelRecoveryGeneration
    )
      return;
    controlChannelRecoveryAttempt += 1;
    if (controlChannelRecoveryAttempt >= SIGNALING_RECOVERY_MAX_ATTEMPTS) {
      // The bounded budget is spent, but the presence must not lapse: the
      // ordinary loop takes the slot back (its heartbeats no longer rebuild
      // the channel) and the channel is retried on its own slow timer, on
      // 'online' and on a visible return. Reconnect restarts the budget.
      controlChannelRecoveryPhase = 'exhausted';
      markProRoomTransportExhausted();
      // With a failure count above zero (the recovery's last presence request
      // had no answer), the last accepted heartbeat can be over 30 s old by
      // now, and a network that returns without 'online' must still renew it
      // before the room's 45 s lapse: the phase's first heartbeat waits the
      // first failure window, not the interval. The loop and its failure
      // margin go on from it. With a count of zero (only the channel failed)
      // it keeps the interval.
      scheduleHeartbeatLoop(heartbeatFailureStreak > 0 ? 1 : 0);
      scheduleControlChannelRebuild();
      return;
    }
    const delay =
      CONTROL_CHANNEL_RECOVERY_RETRY_MS[
        Math.min(controlChannelRecoveryAttempt - 1, CONTROL_CHANNEL_RECOVERY_RETRY_MS.length - 1)
      ] ?? HEARTBEAT_INTERVAL_MS;
    // Every ticket is a one-use server-control-channel credential. Retry via
    // heartbeat to mint a fresh ticket until this participant's channel is
    // attached again, the authenticated presence expires, or the bounded
    // automatic budget is spent. The jitter keeps phones that lost their
    // sockets together from retrying together.
    setManagedTimer(
      HEARTBEAT_TIMER,
      () => {
        publishSignalingReconnectAttempt(
          controlChannelRecoveryAttempt + 1,
          SIGNALING_RECOVERY_MAX_ATTEMPTS,
        );
        return runControlChannelRecovery(generation);
      },
      withRecoveryJitter(delay),
    );
  }
}

function beginControlChannelRecovery(): Promise<void> {
  // Reconnect during an in-room re-entry: its next try is what brings the
  // channel back, and it owns the slot until the room is entered again.
  if (wakeReentryRetry) {
    wakeReentryRetry();
    return Promise.resolve();
  }
  effectsNotificationGeneration += 1;
  effectsNotificationBaselinePending = true;
  cancelSettingsChangeNotification();
  controlChannelRecoveryAttempt = 0;
  controlChannelRecoveryPhase = 'recovering';
  clearManagedTimer(HEARTBEAT_TIMER);
  clearManagedTimer(CONTROL_CHANNEL_REBUILD_TIMER);
  const generation = playbackController.beginControlChannelRecovery();
  controlChannelRecoveryGeneration = generation;
  // The authenticated server channel is known dead even when the room
  // incarnation is unchanged. Force the next accepted heartbeat to rebuild it.
  controller.invalidateControlChannel();
  return runControlChannelRecovery(generation);
}

function scheduleControlChannelRebuild(): void {
  setManagedTimer(
    CONTROL_CHANNEL_REBUILD_TIMER,
    () => rebuildExhaustedControlChannel(),
    withRecoveryJitter(CONTROL_CHANNEL_REBUILD_INTERVAL_MS),
  );
}

/**
 * One channel rebuild after the recovery budget is spent: a fresh one-use
 * ticket and socket for the accepted snapshot (refreshSignaling), with no
 * presence request. A failure here only waits for the next attempt: the
 * session, its presence and its accepted snapshot stay, and nothing closes the
 * session. A terminal answer to its ticket goes to recoverTerminalSession
 * instead, like one to a loop heartbeat of this phase, also while the page is
 * hidden: PRESENCE_EXPIRED runs the in-room re-entry, which is an entry (see
 * there). A channel that opens while the last heartbeat failed also renews the
 * presence at once.
 */
async function rebuildExhaustedControlChannel(): Promise<void> {
  if (!active || controlChannelRecoveryPhase !== 'exhausted') return;
  clearManagedTimer(CONTROL_CHANNEL_REBUILD_TIMER);
  const generation = controlChannelRecoveryGeneration;
  const rebuilt = await refreshSignalingCredential();
  if (!active || generation !== controlChannelRecoveryGeneration) return;
  if (rebuilt && bridge.connected) {
    // The socket's open may already have ended the phase (its listener).
    if (controlChannelRecoveryPhase === 'exhausted') endExhaustedControlChannelRecovery();
    // The network answers again, and 'online' often never fires on a weak signal.
    renewPresenceAfterNetworkReturn('rebuilt channel heartbeat');
    return;
  }
  if (controlChannelRecoveryPhase === 'exhausted') scheduleControlChannelRebuild();
}

function endExhaustedControlChannelRecovery(): void {
  controlChannelRecoveryPhase = 'idle';
  controlChannelRecoveryAttempt = 0;
  clearManagedTimer(CONTROL_CHANNEL_REBUILD_TIMER);
  markProRoomTransportRecovered();
  restoreAcceptedPlayback();
}

/**
 * A running checkpoint needs the channel's clock, so a heartbeat answered
 * without a channel could not start the track the room moved to meanwhile.
 * Restore the accepted snapshot now that the channel is open, as the next
 * heartbeat would. The controller waits for the first clock sample.
 */
function restoreAcceptedPlayback(): void {
  const snapshot = controller.snapshot;
  if (!active || !snapshot) return;
  void playbackController.restorePersistedPlayback(snapshot).catch((error) => {
    log.warn('[PRO] Playback restore after the channel rebuild failed', error);
  });
}

/**
 * A committed in-room re-entry whose ticket or socket then failed kept its new
 * presence without a channel (owner decision 2026-12-01). The room goes on in
 * the exhausted phase, as after a spent recovery budget: heartbeats keep the
 * presence and the room's state without a ticket, the channel is rebuilt on
 * the slow timer, on 'online' and on a visible return, and the one-shot of the
 * transport recovery is held, so a failed rebuild's close starts no new
 * budget. Reconnect restarts the budget as after any exhaustion.
 */
function continueWithoutControlChannel(): void {
  controlChannelRecoveryPhase = 'exhausted';
  controlChannelRecoveryAttempt = 0;
  controlChannelRecoveryGeneration = playbackController.beginControlChannelRecovery();
  markProRoomTransportExhausted();
  scheduleControlChannelRebuild();
}

/**
 * The network answers again after a failed presence heartbeat (RO-29): a window
 * 'online' event, or a channel that a rebuild opened. One heartbeat at once
 * through the single flight renews a presence whose loop would still wait,
 * before it lapses. It runs only after a failed request, and not while a
 * recovery holds the slot (that recovery's next attempt is a heartbeat).
 */
function renewPresenceAfterNetworkReturn(context: string): void {
  if (!active || controlChannelRecoveryPhase === 'recovering' || heartbeatFailureStreak === 0) {
    return;
  }
  observeProRoomRuntimeTask(runHeartbeat(), context);
}

function scheduleAccountIdentityLeaseRenewal(delayMs?: number | null): void {
  if (!active) return;
  clearManagedTimer(ACCOUNT_IDENTITY_LEASE_TIMER);
  const resolvedDelayMs =
    delayMs === undefined
      ? getProAccountIdentityLeaseRenewDelayMs(
          getProRoomServerNow(),
          accountIdentityLeaseExpiresAtMs,
        )
      : delayMs;
  if (resolvedDelayMs === null) return;
  setManagedTimer(ACCOUNT_IDENTITY_LEASE_TIMER, () => renewAccountIdentityLease(), resolvedDelayMs);
}

async function renewAccountIdentityLease(): Promise<void> {
  if (!active || accountLeaseRenewalOwner) return;
  const account = getAccountSnapshot();
  const snapshot = controller.snapshot;
  if (!snapshot) {
    scheduleAccountIdentityLeaseRenewal();
    return;
  }
  if (
    accountMediaHookRenewal &&
    isProRoomAccountDetachRecoveryTarget(account) &&
    snapshot.viewer?.isAuthenticated === true
  ) {
    // A signed authenticated heartbeat cannot prove that a lost detach
    // response committed. Retry the actual detach on this bounded lease pass;
    // the exact media-hook renewal remains fenced until anonymous proof wins.
    // The retry count goes on from the failure that owes this pass.
    accountIdentityLeaseExpiresAtMs = null;
    accountReconciler.update(account);
    scheduleAccountIdentityLeaseRenewal();
    return;
  }
  if (
    (accountMediaHookRenewal || sameAccountAttachOwed) &&
    account.status === 'authenticated' &&
    account.account?.profileComplete === true &&
    !!account.account.nickname
  ) {
    // An authenticated heartbeat cannot prove which HttpOnly App account is
    // attached because the public room projection intentionally omits
    // accountId. After an uncertain response, keep the queue mutation
    // handlers and captured hook sessions revoked, and use the bounded lease
    // cadence to issue a real attach request instead. The registered file
    // hooks (resolveFile, preloadFile, hasPreloadedFile, cancelPreload,
    // handlesPersistentFile and cancelFileResolution) stay live meanwhile.
    // The retry count goes on from the failure that owes this pass.
    accountIdentityLeaseExpiresAtMs = null;
    accountReconciler.update(account);
    scheduleAccountIdentityLeaseRenewal();
    return;
  }
  const action = planProAccountIdentityLease(account, snapshot.viewer);
  if (action === 'none') {
    accountIdentityLeaseExpiresAtMs = null;
    accountIdentityLeaseRetryAttempt = 0;
    scheduleAccountIdentityLeaseRenewal();
    return;
  }
  if (action === 'reattach') {
    // A backgrounded document can outlive the server lease. The persistent
    // account member remains in the room, so a normal signed attachment
    // restores this device without touching playback or other participants.
    accountIdentityLeaseExpiresAtMs = null;
    accountIdentityLeaseRetryAttempt = 0;
    accountReconciler.update(account);
    scheduleAccountIdentityLeaseRenewal();
    return;
  }

  const roomCode = snapshot.roomCode;
  const sessionLease = controller.captureSessionLease();
  const identityGeneration = accountIdentityGeneration;
  const renewalOwner = Symbol('account-identity-lease-renewal');
  let nextRenewalDelayMs: number | null | undefined;
  accountLeaseRenewalOwner = renewalOwner;
  try {
    const renewed = await api.renewCurrentAccountLease(roomCode);
    if (
      identityGeneration !== accountIdentityGeneration ||
      !controller.isSessionLeaseCurrent(sessionLease, roomCode)
    ) {
      return;
    }
    accountIdentityLeaseExpiresAtMs = renewed.leaseExpiresAtMs;
    accountIdentityLeaseRetryAttempt = 0;
    nextRenewalDelayMs = getProAccountIdentityLeaseRenewDelayMs(
      getProRoomServerNow(),
      renewed.leaseExpiresAtMs,
    );
    if (accountAuthorityStatus === 'denied') {
      // The login the room refused before is proven again.
      accountAuthorityStatus = 'confirmed';
      const context = controller.context;
      if (active && context) applyAuthority(context);
    }
  } catch (error) {
    if (
      identityGeneration !== accountIdentityGeneration ||
      !controller.isSessionLeaseCurrent(sessionLease, roomCode)
    ) {
      return;
    }
    const failure = classifyProAccountIdentityLeaseFailure(error);
    if (failure === 'terminal-room-session' && isTerminalSessionError(error)) {
      await recoverTerminalSession(error);
      return;
    }
    if (failure === 'reattach') {
      accountAuthorityStatus = 'pending';
      accountIdentityLeaseExpiresAtMs = null;
      accountIdentityLeaseRetryAttempt = 0;
      const context = controller.context;
      if (active && context) applyAuthority(context);
      accountReconciler.update(account);
      return;
    }
    if (failure === 'revoke-local') {
      // The App account was revoked (possibly by logout-all on another device)
      // or is no longer provable. Stop trusting account-only local controls now;
      // the Worker lease independently removes server authority within its
      // bounded window even if this tab never receives a cross-tab event.
      accountAuthorityStatus = 'denied';
      accountIdentityLeaseExpiresAtMs = null;
      accountIdentityLeaseRetryAttempt = 0;
      const context = controller.context;
      if (active && context) applyAuthority(context);
      // The account's own read decides whether the login ended. If it did not,
      // the ordinary cadence asks the room again.
      noteAccountSessionRefused();
      return;
    }
    // Preserve the remaining server lease as a short outage grace. Repeated
    // failures cannot extend it and the next heartbeat will accept the
    // server-side anonymous downgrade after expiry.
    log.warn('[PRO] Account identity lease renewal deferred', error);
    const shortRetryDelayMs = getProAccountIdentityLeaseRetryDelayMs(
      accountIdentityLeaseRetryAttempt,
      getProRoomServerNow(),
      accountIdentityLeaseExpiresAtMs,
    );
    // Once the short retry budget is exhausted, fall back to a quiet recovery
    // cadence. The Worker lease still expires fail-closed; this later pass only
    // notices the anonymous projection and reattaches if App auth recovered.
    nextRenewalDelayMs = shortRetryDelayMs ?? PRO_ACCOUNT_IDENTITY_LEASE_RENEW_INTERVAL_MS;
    accountIdentityLeaseRetryAttempt += 1;
  } finally {
    // stopLifecycle() deliberately clears ownership so a new room incarnation
    // can renew immediately. A late finally from the old request must not
    // release that new flight or schedule a competing timer.
    if (accountLeaseRenewalOwner === renewalOwner) {
      accountLeaseRenewalOwner = null;
      if (controller.isSessionLeaseCurrent(sessionLease, roomCode)) {
        scheduleAccountIdentityLeaseRenewal(nextRenewalDelayMs);
      }
    }
  }
}

async function refreshSignalingCredential(): Promise<boolean> {
  const lease = playlistRuntimeLease;
  if (!active || refreshInFlight || !lease) return false;
  // A signaling ticket is a one-use WebSocket handshake credential, not a
  // renewable socket session. Mint one only for a disconnected channel;
  // periodic creation while connected produced unused server-side tickets.
  if (bridge.connected) return true;
  const recoveryGeneration = controlChannelRecoveryGeneration;
  refreshInFlight = true;
  try {
    await controller.refreshSignaling();
    if (
      !active ||
      !isPlaylistLeaseCurrent(lease) ||
      recoveryGeneration !== controlChannelRecoveryGeneration
    )
      return false;
    const pendingTransition = bridge.consumePendingPlaybackTransition();
    if (pendingTransition) playbackController.acceptPrepare(pendingTransition);
    if (bridge.connected && recoveryGeneration !== null) {
      playbackController.completeControlChannelRecovery(recoveryGeneration);
    }
    return true;
  } catch (error) {
    if (isTerminalSessionError(error)) {
      await recoverTerminalSession(error);
      return false;
    }
    // A disconnected server control channel cannot receive canonical room
    // events. Retry soon with a fresh one-use credential.
    log.warn('[PRO] Signaling credential refresh failed', error);
    return false;
  } finally {
    if (isPlaylistLeaseCurrent(lease)) {
      refreshInFlight = false;
    }
  }
}

function activeSnapshotNeedsVisibilityRecovery(scope: 'youtube' | 'all'): boolean {
  const snapshot = playlistManager?.snapshot ?? controller.snapshot;
  if (!snapshot) return true;
  const playback = snapshot.playback;
  if (playback.state === 'idle' || !playback.queueItemId) return false;
  const item = snapshot.playlist.find(
    (candidate) => candidate.queueItemId === playback.queueItemId,
  );
  // A temporarily missing projection still needs another authoritative pass.
  return !item || scope === 'all' || item.source.kind === 'youtube';
}

function isPageVisible(): boolean {
  return typeof document !== 'undefined' && document.visibilityState === 'visible';
}

function settleVisibilityPlaybackRecovery(): void {
  visibilityPlaybackRecoveryPending = false;
  visibilityPlaybackRecoveryAttempt = 0;
  visibilityPlaybackRecoveryScope = 'youtube';
}

function scheduleVisibilityPlaybackRecoveryRetry(): void {
  if (
    !active ||
    !visibilityPlaybackRecoveryPending ||
    typeof document === 'undefined' ||
    document.visibilityState !== 'visible'
  ) {
    return;
  }
  if (
    visibilityPlaybackRecoveryScope === 'all' &&
    visibilityPlaybackRecoveryAttempt >= VISIBILITY_PLAYBACK_RECOVERY_RETRY_MS.length
  ) {
    // The widened Sync is bounded like the button it stands in for. A YouTube
    // item keeps the original unbounded iframe repair below.
    visibilityPlaybackRecoveryScope = 'youtube';
    if (!activeSnapshotNeedsVisibilityRecovery('youtube')) {
      settleVisibilityPlaybackRecovery();
      return;
    }
  }
  const delay =
    VISIBILITY_PLAYBACK_RECOVERY_RETRY_MS[
      Math.min(visibilityPlaybackRecoveryAttempt, VISIBILITY_PLAYBACK_RECOVERY_RETRY_MS.length - 1)
    ] ?? HEARTBEAT_INTERVAL_MS;
  visibilityPlaybackRecoveryAttempt += 1;
  clearManagedTimer(VISIBILITY_PLAYBACK_RECOVERY_TIMER);
  setManagedTimer(VISIBILITY_PLAYBACK_RECOVERY_TIMER, () => recoverVisibleProRoomPlayback(), delay);
}

async function recoverVisibleProRoomPlayback(): Promise<void> {
  if (
    !active ||
    !visibilityPlaybackRecoveryPending ||
    typeof document === 'undefined' ||
    document.visibilityState !== 'visible'
  ) {
    return;
  }
  clearManagedTimer(VISIBILITY_PLAYBACK_RECOVERY_TIMER);
  // One pass at a time: a duplicate visible event or a widening Sync joins
  // the running pass, which re-checks the scope when it settles.
  if (visibilityPlaybackRecoveryFlight) return;
  if (holdsCheckpointReapply()) {
    holdVisibilityPlaybackRecovery();
    return;
  }
  const flight = {};
  visibilityPlaybackRecoveryFlight = flight;
  const scope = visibilityPlaybackRecoveryScope;
  const generation = visibilityReturnGeneration;
  let reconciled = false;
  let failed = false;
  try {
    // Rejoin through the planned local rendezvous: a direct seek-and-play
    // would start this iframe late by its seek latency for the whole track.
    // The pass is its own reconcile owner and goes stale once this return is
    // reconciled, also by the post-share restore it may wait behind (RO-21):
    // the scheduler then drops it, or it stops at its next boundary.
    reconciled = await playbackController.reconcile({
      showLoading: false,
      youtubeOnly: scope === 'youtube',
      rendezvous: true,
      liveness: {
        identity: flight,
        isCurrent: () =>
          visibilityReturnReconciledGeneration !== generation && !holdsCheckpointReapply(),
      },
    });
  } catch (error) {
    failed = true;
    log.warn('[PRO Playback] Foreground reconciliation failed', error);
  }
  // A lifecycle restart discards the pass it inherited.
  if (visibilityPlaybackRecoveryFlight !== flight) return;
  visibilityPlaybackRecoveryFlight = null;
  if (!active || document.visibilityState !== 'visible' || !visibilityPlaybackRecoveryPending) {
    return;
  }
  if (!reconciled && holdsCheckpointReapply()) {
    holdVisibilityPlaybackRecovery();
    return;
  }
  if (generation !== visibilityReturnGeneration) {
    // The page was hidden and shown again during this pass. Its result is
    // for the previous return, so repair the newer one now.
    await recoverVisibleProRoomPlayback();
    return;
  }
  if (reconciled || visibilityReturnReconciledGeneration === generation) {
    // Repaired by this pass or, while it waited, by the post-share restore.
    visibilityReturnReconciledGeneration = generation;
    settleVisibilityPlaybackRecovery();
    return;
  }
  if (!failed) {
    if (scope !== visibilityPlaybackRecoveryScope) {
      // The background-return Sync widened this repair while a YouTube-only
      // pass that could not cover the current item was running.
      await recoverVisibleProRoomPlayback();
      return;
    }
    if (!activeSnapshotNeedsVisibilityRecovery(scope)) {
      settleVisibilityPlaybackRecovery();
      return;
    }
  }
  // Keep the hidden-session repair intent until media actually converges.
  // Retrying on its own timer avoids requiring a second hide/show cycle.
  scheduleVisibilityPlaybackRecoveryRetry();
}

// ─── RO-21 hold for this device's own share (2026-11-18) ───────────
//
// From the press of this device's own PRO share until its start settles, and
// while the share it started is live, no checkpoint re-apply pass prepares
// this device's media endpoint: the foreground repair (and the
// background-return Sync that widens it), manual Sync and the local-output
// rejoin, the post-share restore and the re-arm below; nor does the
// controller start the recovery of the applied checkpoint after a cancelled
// PREPARE, or a catch-up of a revision this device knew at the press (its
// `holdsCheckpointReapply` port). A preparation's playTrack starts a new load
// epoch, which the pending start takes for a newer playback choice and drops
// its capture for, and stops every medium, a live share included. The hold
// keeps no state of its own: it reads the capture's own start slot and stream
// through the audio policy boundary (the controller keeps the revision the
// last press knew, which holds catch-ups only while the hold is on and bounds
// what a share that replaced the playback settles).

function holdsCheckpointReapply(): boolean {
  return active && (isSystemAudioCaptureStartPending() || isSystemAudioCaptureActive());
}

function heldForLocalShare(
  liveness: ProRoomPlaybackReconciliationLiveness,
): ProRoomPlaybackReconciliationLiveness {
  return {
    identity: liveness.identity,
    isCurrent: () => liveness.isCurrent() && !holdsCheckpointReapply(),
  };
}

function currentCheckpointRevision(): number | null {
  const snapshot = playlistManager?.snapshot ?? controller.snapshot;
  return snapshot ? snapshot.playback.revision : null;
}

function widerVisibilityScope(
  left: 'youtube' | 'all' | null,
  right: 'youtube' | 'all' | null,
): 'youtube' | 'all' | null {
  return left === 'all' || right === 'all' ? 'all' : (left ?? right);
}

/**
 * A pass the hold stopped while the start is pending. The press itself owes
 * what it stops before the start's slot is set (`pressing`).
 */
function oweCheckpointReapply(
  options: Readonly<{
    youtubeOnly: boolean;
    preparePaused: boolean;
    visibilityRepair?: 'youtube' | 'all' | null;
  }>,
  pressing = false,
): void {
  if (!active || (!pressing && !isSystemAudioCaptureStartPending())) return;
  const owed = owedCheckpointReapply;
  owedCheckpointReapply = {
    revision: currentCheckpointRevision(),
    youtubeOnly: (owed?.youtubeOnly ?? true) && options.youtubeOnly,
    preparePaused: (owed?.preparePaused ?? false) || options.preparePaused,
    visibilityRepair: widerVisibilityScope(
      owed?.visibilityRepair ?? null,
      options.visibilityRepair ?? null,
    ),
  };
}

/**
 * The hold stops the foreground repair: no retry; a pending start owes its
 * pass. The visibility handler left the presence heartbeat loop to the pass's
 * forced heartbeat, which a held pass never ran when the hold refused it before
 * it started or the scheduler dropped it from its queue, so the ordinary
 * heartbeat re-arms the loop when it is not armed.
 */
function holdVisibilityPlaybackRecovery(): void {
  const scope = visibilityPlaybackRecoveryScope;
  oweCheckpointReapply({
    youtubeOnly: scope === 'youtube',
    preparePaused: false,
    visibilityRepair: scope,
  });
  settleVisibilityPlaybackRecovery();
  if (getManagedTimer(HEARTBEAT_TIMER) === null) {
    observeProRoomRuntimeTask(runHeartbeat(), 'held foreground heartbeat');
  }
}

/**
 * RO-21 requester: the press of this device's own PRO share, through the
 * capture bridge in the press's own turn, before the start reads the load
 * epoch. From the next turn the start's slot holds every pass; this stops the
 * foreground repair's retry, takes over the post-share restore and cancels
 * the re-apply preparation in flight (a rendezvous, the recovery of the
 * applied checkpoint after a cancelled PREPARE, or a pass's catch-up of a
 * COMMIT this device missed), whose endpoint cancel then starts its new load
 * epoch before the read instead of after it. What they were doing, and a
 * re-apply still waiting for the room's share view to turn idle, is owed
 * until the start settles.
 */
function holdCheckpointReapplyForLocalShare(): void {
  if (!active) return;
  const scope = visibilityPlaybackRecoveryScope;
  const repairWaiting =
    visibilityPlaybackRecoveryPending &&
    (visibilityPlaybackRecoveryFlight !== null ||
      getManagedTimer(VISIBILITY_PLAYBACK_RECOVERY_TIMER) !== null);
  clearManagedTimer(VISIBILITY_PLAYBACK_RECOVERY_TIMER);
  if (repairWaiting) {
    oweCheckpointReapply(
      { youtubeOnly: scope === 'youtube', preparePaused: false, visibilityRepair: scope },
      true,
    );
    // A running pass settles when the hold refuses it at its next boundary.
    if (!visibilityPlaybackRecoveryFlight) settleVisibilityPlaybackRecovery();
  }
  if (handOverProSystemAudioPlaybackRestore()) {
    oweCheckpointReapply({ youtubeOnly: true, preparePaused: true }, true);
  }
  if (reconciliationRequestsInFlight > 0) {
    oweCheckpointReapply({ youtubeOnly: false, preparePaused: false }, true);
  }
  if (checkpointRearm) oweCheckpointReapply(checkpointRearm.owed, true);
  if (checkpointReapplyAwaitingIdleShare) {
    oweCheckpointReapply(checkpointReapplyAwaitingIdleShare, true);
    checkpointReapplyAwaitingIdleShare = null;
  }
  // Never a server PREPARE: a newer playback choice, which stays. A cancelled
  // recovery stays owed in the authority hooks, and the controller starts none
  // while the hold is on.
  if (cancelParticipantLocalProPlaybackPreparation()) {
    oweCheckpointReapply({ youtubeOnly: false, preparePaused: false }, true);
  }
  // The newer revision a held pass's forced heartbeat found and is catching up
  // was known at the press: the press takes it over (every medium), and the
  // controller starts no catch-up of it while the hold is on. A catch-up the
  // room heartbeat or a COMMIT frame started goes on, as before the hold.
  if (playbackController.holdCatchUpForLocalShare()) {
    oweCheckpointReapply({ youtubeOnly: false, preparePaused: false }, true);
  }
}

/**
 * RO-21 requester: this device's own share start ends without a share after
 * the capture's STOP of every medium, through the capture bridge while the
 * start is still pending. The other devices of the room go on with the
 * checkpoint, so this one owes it too, a file included. A share the room had
 * live before its publication failed ended for every device, so then only what
 * a share's end does is owed.
 */
function oweCheckpointReapplyAfterFailedShareStart(): void {
  oweCheckpointReapply({
    youtubeOnly: getProSystemAudioViewState().phase === 'live',
    preparePaused: true,
  });
}

type RoomShareView = Readonly<{
  initialized: boolean;
  phase: 'idle' | 'preparing' | 'live';
  isLocalOwner: boolean;
  localRequestPending: boolean;
}>;

/**
 * The room's share view is idle: no share prepares or is live, and no lease
 * request of this device is pending (the same idle the service's post-share
 * restore waits for).
 */
function isRoomShareViewIdle(view: RoomShareView = getProSystemAudioViewState()): boolean {
  return view.initialized && view.phase === 'idle' && !view.localRequestPending;
}

/**
 * Another device's share is live: this device listens to it, and the
 * service's listener restore re-applies the checkpoint when it ends.
 */
function isOtherDeviceShareLive(view: RoomShareView): boolean {
  return view.phase === 'live' && !view.isLocalOwner;
}

/**
 * What a re-apply owes once a share replaced the playback: what the share's
 * end does on every device (the post-share and listener restores re-arm a
 * video, and a file stays stopped).
 */
function checkpointReapplyAfterShare(
  owed: OwedCheckpointReapply | null,
): OwedCheckpointReapply | null {
  return (
    owed && {
      revision: owed.revision,
      youtubeOnly: true,
      preparePaused: true,
      visibilityRepair: owed.visibilityRepair && 'youtube',
    }
  );
}

/**
 * A share went live in the room after this device's press: its own, after the
 * capture's STOP of every medium, or another device's, whose reception stopped
 * every medium here. It replaced the playback the press stopped, as on
 * eae02e897, where the catch-up or recovery the press now takes over applied
 * before that stop: the controller settles the checkpoint known at the press
 * as that stop left it, and what the start owes narrows to what the share's
 * end does. The share's end, or a start that did not go live, then leaves a
 * file stopped instead of playing it on this device alone.
 */
function replaceCheckpointReapplyWithShare(): void {
  playbackController.settleCheckpointReplacedByShare();
  owedCheckpointReapply = checkpointReapplyAfterShare(owedCheckpointReapply);
  checkpointReapplyAwaitingIdleShare = checkpointReapplyAfterShare(
    checkpointReapplyAwaitingIdleShare,
  );
}

function mergeOwedCheckpointReapply(
  waiting: OwedCheckpointReapply | null,
  owed: OwedCheckpointReapply,
): OwedCheckpointReapply {
  // A re-apply for an older revision is spent: a newer choice owns the endpoint.
  if (!waiting || waiting.revision !== owed.revision) return owed;
  return {
    revision: owed.revision,
    youtubeOnly: waiting.youtubeOnly && owed.youtubeOnly,
    preparePaused: waiting.preparePaused || owed.preparePaused,
    visibilityRepair: widerVisibilityScope(waiting.visibilityRepair, owed.visibilityRepair),
  };
}

/**
 * A start that did not go live re-applies what it owes once the room's share
 * view is idle: now when it is, or else when the view next turns idle (the
 * share-state listener below). Another device's share can still be preparing,
 * having won the lease race, and a Stop while the share prepared settles the
 * start before the room answers its release. A share the room had live
 * replaced this device's playback instead, and the controller settles what the
 * press took over as that share's stop left it: another device's live share
 * leaves the re-apply to the listener restore, and an idle view the service
 * restores after such a share (a Stop after the room committed this device's
 * share live, before its start settled) to that restore.
 */
function reapplyCheckpointOnceShareIdle(owed: OwedCheckpointReapply): void {
  if (!active) return;
  const view = getProSystemAudioViewState();
  if (isOtherDeviceShareLive(view)) {
    // Its reception stopped this device's playback.
    playbackController.settleCheckpointReplacedByShare();
    return;
  }
  if (!isRoomShareViewIdle(view)) {
    checkpointReapplyAwaitingIdleShare = mergeOwedCheckpointReapply(
      checkpointReapplyAwaitingIdleShare,
      owed,
    );
    return;
  }
  if (isProSystemAudioPlaybackRestoreCurrent()) {
    // The service restores this idle view after a share the room had live:
    // this device's own, which a Stop ended after the room committed it live
    // and before its start settled, or another device's. One re-apply, and
    // that share replaced this device's playback.
    playbackController.settleCheckpointReplacedByShare();
    return;
  }
  observeProRoomRuntimeTask(
    reapplyCheckpointAfterLocalShareStart(owed),
    'checkpoint re-apply after a local share start',
  );
}

/**
 * The re-arm: a start that settled without a share re-applies, once, what the
 * hold stopped, unless a newer playback choice owns the endpoint (a newer
 * revision). It runs while the room's share view is idle, and waits for the
 * next idle view again when a share starts preparing during it. Applied while
 * this return is shown, it repairs the return as the post-share restore does;
 * not applied, a foreground repair it stood in for goes on with its own
 * retries.
 */
async function reapplyCheckpointAfterLocalShareStart(owed: OwedCheckpointReapply): Promise<void> {
  if (!active || owed.revision !== currentCheckpointRevision()) return;
  const rearm = { owed };
  checkpointRearm = rearm;
  const returnGeneration = visibilityReturnGeneration;
  const isCurrent = (): boolean =>
    active &&
    checkpointRearm === rearm &&
    !holdsCheckpointReapply() &&
    currentCheckpointRevision() === owed.revision &&
    isRoomShareViewIdle();
  let applied = false;
  try {
    applied = await playbackController.reconcile({
      showLoading: false,
      youtubeOnly: owed.youtubeOnly,
      rendezvous: true,
      preparePaused: owed.preparePaused,
      liveness: { identity: rearm, isCurrent },
    });
  } catch (error) {
    log.warn('[PRO Playback] Re-apply after a local share start failed', error);
  }
  const owner = checkpointRearm === rearm;
  if (owner) checkpointRearm = null;
  // A press during the pass took over what it owed; a newer revision or the
  // room's end spends it.
  if (
    !owner ||
    !active ||
    holdsCheckpointReapply() ||
    currentCheckpointRevision() !== owed.revision
  ) {
    return;
  }
  if (!isRoomShareViewIdle()) {
    // Another device's share began during the pass.
    reapplyCheckpointOnceShareIdle(owed);
    return;
  }
  if (applied) {
    if (isPageVisible() && returnGeneration === visibilityReturnGeneration) {
      visibilityReturnReconciledGeneration = returnGeneration;
    }
    return;
  }
  if (owed.visibilityRepair) {
    visibilityPlaybackRecoveryPending = true;
    visibilityPlaybackRecoveryScope = owed.visibilityRepair;
    visibilityPlaybackRecoveryAttempt = 0;
    scheduleVisibilityPlaybackRecoveryRetry();
  }
}

/**
 * Background-return Sync for a PRO room: the Sync button's reconciliation of
 * every medium (youtubeOnly false, planned rendezvous), without its panel,
 * toast, or loading state. It widens this return's foreground repair rather
 * than starting a second one, so a YouTube checkpoint the visibility pass
 * already re-applied is not re-applied again, and keeps that repair's retry.
 */
export function requestProRoomBackgroundReturnSync(): void {
  if (!active || typeof document === 'undefined' || document.visibilityState !== 'visible') {
    return;
  }
  if (visibilityReturnReconciledGeneration === visibilityReturnGeneration) return;
  visibilityPlaybackRecoveryPending = true;
  visibilityPlaybackRecoveryScope = 'all';
  if (visibilityPlaybackRecoveryFlight) return;
  visibilityPlaybackRecoveryAttempt = 0;
  observeProRoomRuntimeTask(recoverVisibleProRoomPlayback(), 'background-return sync');
}

function bindVisibilityRefresh(): void {
  if (visibilityBound || typeof document === 'undefined') return;
  visibilityBound = true;
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') {
      if (active) {
        visibilityReturnGeneration += 1;
        visibilityPlaybackRecoveryPending = true;
        visibilityPlaybackRecoveryAttempt = 0;
        visibilityPlaybackRecoveryScope = 'youtube';
        clearManagedTimer(VISIBILITY_PLAYBACK_RECOVERY_TIMER);
      }
      return;
    }
    wakeReentryRetry?.();
    if (!active) return;
    const recoverPlayback = visibilityPlaybackRecoveryPending;
    retryWaitingEffectsCheckpoint();
    retryWaitingQueueModeCheckpoint();
    // A playback restoration after a share ended waits while hidden.
    resumeHiddenProSystemAudioPlaybackRestore();
    // A running control-channel recovery keeps the slot and its next attempt;
    // otherwise the heartbeat below re-arms the presence loop from now.
    const rearmsPresence = controlChannelRecoveryPhase !== 'recovering';
    if (rearmsPresence) clearManagedTimer(HEARTBEAT_TIMER);
    // A hidden WebKit iframe may be locally paused while the exact same server
    // revision keeps advancing. A normal heartbeat intentionally deduplicates
    // that revision, so foreground recovery must explicitly re-apply it.
    // A pass still running from an earlier return repairs this one when it
    // settles; keep the heartbeat loop alive meanwhile.
    if (recoverPlayback && !visibilityPlaybackRecoveryFlight) {
      observeProRoomRuntimeTask(recoverVisibleProRoomPlayback(), 'foreground playback recovery');
      // A pass that waits behind another one (a Sync that still downloads its
      // file) sends no heartbeat until that one settles, which can take longer
      // than the presence lives.
      if (rearmsPresence && !heartbeatSingleFlight.inFlight) {
        observeProRoomRuntimeTask(runHeartbeat(), 'queued foreground heartbeat');
      }
    } else {
      observeProRoomRuntimeTask(runHeartbeat(), 'foreground heartbeat');
    }
    if (controlChannelRecoveryPhase === 'exhausted') {
      observeProRoomRuntimeTask(rebuildExhaustedControlChannel(), 'foreground channel rebuild');
    }
    clearManagedTimer(ACCOUNT_IDENTITY_LEASE_TIMER);
    observeProRoomRuntimeTask(renewAccountIdentityLease(), 'foreground account lease renewal');
  });
}

/**
 * A network that comes back renews a presence whose last heartbeat failed and
 * retries a control channel whose recovery budget is spent (RO-29). A phone
 * can also lose its network without these events, so the failure windows, the
 * loop and the slow rebuild timer remain the backstop.
 */
function bindNetworkRefresh(): void {
  if (networkRefreshBound || typeof window === 'undefined') return;
  networkRefreshBound = true;
  window.addEventListener('online', () => {
    wakeReentryRetry?.();
    if (!active) return;
    renewPresenceAfterNetworkReturn('online heartbeat');
    retryPreloadAfterNetworkReturn();
    if (controlChannelRecoveryPhase !== 'exhausted') return;
    observeProRoomRuntimeTask(rebuildExhaustedControlChannel(), 'online channel rebuild');
  });
}

/**
 * Whether an opened room has its server control channel. A committed in-room
 * re-entry can keep its new presence after its channel failed (RO-29).
 */
type OpenedRoomControlChannel = 'open' | 'lost';

function startLifecycle(controlChannel: OpenedRoomControlChannel = 'open'): void {
  active = true;
  visibilityPlaybackRecoveryPending =
    typeof document !== 'undefined' && document.visibilityState !== 'visible';
  visibilityPlaybackRecoveryAttempt = 0;
  visibilityPlaybackRecoveryScope = 'youtube';
  visibilityPlaybackRecoveryFlight = null;
  owedCheckpointReapply = null;
  checkpointReapplyAwaitingIdleShare = null;
  checkpointRearm = null;
  if (visibilityPlaybackRecoveryPending) visibilityReturnGeneration += 1;
  clearManagedTimer(VISIBILITY_PLAYBACK_RECOVERY_TIMER);
  playbackController.startLifecycle();
  releaseTerminalRecovery();
  bindVisibilityRefresh();
  bindNetworkRefresh();
  heartbeatFailureStreak = 0;
  presenceAnsweredAtMs = Date.now();
  controlChannelRecoveryPhase = 'idle';
  clearManagedTimer(INVALIDATION_HEARTBEAT_TIMER);
  clearManagedTimer(CONTROL_CHANNEL_REBUILD_TIMER);
  clearManagedTimer(HEARTBEAT_TIMER);
  setManagedTimer(HEARTBEAT_TIMER, () => runHeartbeat(), HEARTBEAT_INTERVAL_MS);
  // Before the first heartbeat below reads the phase.
  if (controlChannel === 'lost') continueWithoutControlChannel();
  scheduleAccountIdentityLeaseRenewal();
  // Reconcile the authenticated display name immediately so queue notices
  // never stay pinned to the login-time generic "Peer" value.
  observeProRoomRuntimeTask(runHeartbeat(true), 'initial account-display heartbeat');
  accountReconciler.update(getAccountSnapshot());
  // An account still to be confirmed has turned the authority pending by now.
  reconcileUploadAuthority?.();
  settleReentryQueueMode();
}

export function getProRoomBootstrap(code: string, signal?: AbortSignal): Promise<ProRoomBootstrap> {
  return api.getBootstrap(code, signal);
}

/** Submit a BOT request through the already-authenticated tab-local API client. */
export async function requestActiveProRoomBotCommand(
  expectedRoomCode: string,
  prompt: string,
  requestIdOrSignal?: string | AbortSignal,
  maybeSignal?: AbortSignal,
): Promise<ProRoomBotCommandResult> {
  const code = controller.snapshot?.roomCode;
  if (!code || code !== expectedRoomCode) throw new ProRoomApiError('BOT_UNAVAILABLE');
  const lease = controller.captureSessionLease();
  const requestId =
    typeof requestIdOrSignal === 'string' ? requestIdOrSignal : createProRoomIdempotencyKey();
  const signal = typeof requestIdOrSignal === 'string' ? maybeSignal : requestIdOrSignal;
  const result = await api.runBotCommand({ code, prompt, requestId }, signal);
  if (!controller.isSessionLeaseCurrent(lease, code)) {
    throw new ProRoomApiError('BOT_SESSION_SUPERSEDED');
  }
  return result;
}

export function getActiveProRoomAdministrators(): ProRoomAdministrator[] {
  return cloneProRoomAdministrators(acceptedProAdministrators);
}

function requireActiveProRoomAuthorityLease(): { code: string; lease: number } {
  const code = controller.snapshot?.roomCode;
  if (!active || !code) throw new ProRoomApiError('PRO_ROOM_SESSION_INACTIVE');
  return { code, lease: controller.captureSessionLease() };
}

function finishAdministratorMutation(code: string, lease: number): ProRoomAdministrator[] {
  if (!controller.isSessionLeaseCurrent(lease, code)) {
    throw new ProRoomApiError('PRO_ROOM_SESSION_SUPERSEDED');
  }
  // Mutation replies contain no revision, so they cannot safely replace a
  // versioned directory in either response order. Publish the directory and
  // participant roles together from the forced follow-up snapshot instead.
  // A delayed/failed read must not make the already committed mutation fail.
  observeProRoomRuntimeTask(runHeartbeat(true), 'administrator-directory heartbeat');
  return getActiveProRoomAdministrators();
}

export async function updateActiveProRoomAdministrator(
  memberId: string,
  permissions: ProRoomPermissionSet,
  signal?: AbortSignal,
): Promise<ProRoomAdministrator[]> {
  const { code, lease } = requireActiveProRoomAuthorityLease();
  await api.updateAdministrator(code, memberId, permissions, signal);
  return finishAdministratorMutation(code, lease);
}

export async function revokeActiveProRoomAdministrator(
  memberId: string,
  signal?: AbortSignal,
): Promise<ProRoomAdministrator[]> {
  const { code, lease } = requireActiveProRoomAuthorityLease();
  await api.revokeAdministrator(code, memberId, signal);
  return finishAdministratorMutation(code, lease);
}

export async function kickActiveProRoomMember(
  memberId: string,
  signal?: AbortSignal,
): Promise<void> {
  const { code, lease } = requireActiveProRoomAuthorityLease();
  let snapshot: ProRoomSnapshot;
  try {
    snapshot = await api.kickMember(code, memberId, signal);
  } catch (error) {
    if (!controller.isSessionLeaseCurrent(lease, code)) {
      throw new ProRoomApiError('PRO_ROOM_SESSION_SUPERSEDED');
    }
    throw error;
  }
  if (!controller.isSessionLeaseCurrent(lease, code)) {
    throw new ProRoomApiError('PRO_ROOM_SESSION_SUPERSEDED');
  }
  await acceptPlaylistSnapshot(snapshot, true);
}

/** Disconnect exactly one live PRO presence without revoking member authority. */
export async function kickActiveProRoomPresence(
  participantId: string,
  signal?: AbortSignal,
): Promise<void> {
  const { code, lease } = requireActiveProRoomAuthorityLease();
  let snapshot: ProRoomSnapshot;
  try {
    snapshot = await api.kickPresence(code, participantId, signal);
  } catch (error) {
    if (!controller.isSessionLeaseCurrent(lease, code)) {
      throw new ProRoomApiError('PRO_ROOM_SESSION_SUPERSEDED');
    }
    throw error;
  }
  if (!controller.isSessionLeaseCurrent(lease, code)) {
    throw new ProRoomApiError('PRO_ROOM_SESSION_SUPERSEDED');
  }
  await acceptPlaylistSnapshot(snapshot, true);
}

async function finalizeOpenedRoom(
  snapshot: ProRoomSnapshot,
  controlChannel: OpenedRoomControlChannel = 'open',
  entryLoader: EntryConnectingLoader | null = null,
): Promise<ProRoomSnapshot> {
  const viewer = snapshot.viewer;
  const currentViewer = controller.snapshot?.viewer;
  if (
    !viewer ||
    !currentViewer ||
    currentViewer.participantId !== viewer.participantId ||
    currentViewer.presenceIncarnationId !== viewer.presenceIncarnationId
  ) {
    throw new Error('PRO_ROOM_SESSION_SUPERSEDED');
  }
  const sessionLease = controller.captureSessionLease();
  const isCurrent = () => controller.isSessionLeaseCurrent(sessionLease, snapshot.roomCode);
  if (!isCurrent()) throw new Error('PRO_ROOM_SESSION_SUPERSEDED');
  try {
    await acceptPlaylistSnapshot(snapshot);
  } catch (error) {
    if (!isCurrent()) throw new Error('PRO_ROOM_SESSION_SUPERSEDED', { cause: error });
    await controller.leave().catch(() => undefined);
    throw error;
  }
  // Playlist projection can yield while the user leaves or opens a successor.
  // An obsolete completion must neither restart timers nor tear down that room.
  if (!isCurrent()) throw new Error('PRO_ROOM_SESSION_SUPERSEDED');
  startLifecycle(controlChannel);
  // These dedicated resources are optional adjunct state. In particular, a
  // mobile document can suspend their fetches while an OAuth popup owns the
  // foreground. Never keep an already-authenticated room behind the setup
  // spinner; the heartbeat path coalesces and retries both reads.
  void refreshPersistedEffects(snapshot).catch((error) => {
    log.warn('[PRO] Initial room effects refresh failed', error);
  });
  void refreshPersistedQueueMode(snapshot).catch((error) => {
    log.warn('[PRO] Initial queue mode refresh failed', error);
  });
  // A channel that did not open delivers no transition: the ticket that opens
  // it carries the room's pending one, and the snapshot's playback is restored.
  const ticketTransition =
    controlChannel === 'open' ? bridge.consumePendingPlaybackTransition() : null;
  // A transition that began after that ticket came over the open channel.
  const entryFrames = entryPlaybackFrames;
  entryPlaybackFrames = [];
  const pendingTransition =
    ticketTransition ??
    entryFrames
      .map(({ frame }) =>
        isRoomFrame(frame) ? parseProRoomPlaybackPrepareEvent(frame.event) : null,
      )
      .find((prepare) => prepare !== null);
  // The room's first snapshot is applied. A Start-screen entry's loader stays
  // only while the playback the room lands on (a pending PREPARE's target
  // first) still has a file to download here.
  if (entryLoader) {
    settleEntryConnectingLoader(entryLoader, pendingTransition?.target ?? snapshot.playback);
  }
  if (ticketTransition) playbackController.acceptPrepare(ticketTransition);
  for (const { frame, receivedAtMs } of entryFrames)
    acceptProRoomRealtimeFrame(frame, receivedAtMs);
  void refreshSystemAudioState().catch((error) => {
    log.warn('[PRO] Initial system-audio state refresh failed', error);
  });
  if (!pendingTransition) {
    void playbackController.restorePersistedPlayback(snapshot).catch((error) => {
      log.warn('[PRO] Persistent playback restore failed', error);
    });
  }
  return snapshot;
}

export async function resumeProRoom(
  code: string,
  options: EnterProRoomPresenceOptions = {},
): Promise<ProRoomSnapshot> {
  return enterFromStartScreen(async (loader) => {
    releaseTerminalRecovery();
    await prepareRoomSessionFeatures(options.signal);
    const snapshot = await controller.resume(code, options);
    return finalizeOpenedRoom(snapshot, 'open', loader);
  });
}

export async function joinProRoom(
  input: CreateProRoomSessionInput,
  signal?: AbortSignal,
): Promise<ProRoomSnapshot> {
  return enterFromStartScreen(async (loader) => {
    releaseTerminalRecovery();
    await prepareRoomSessionFeatures(signal);
    const snapshot = await controller.join(input, signal);
    return finalizeOpenedRoom(snapshot, 'open', loader);
  });
}

export async function activateProRoom(
  input: ActivateProRoomInput,
  signal?: AbortSignal,
  onClaimAccepted?: ProRoomClaimAccepted,
): Promise<ProRoomSnapshot> {
  return enterFromStartScreen(async (loader) => {
    releaseTerminalRecovery();
    await prepareRoomSessionFeatures(signal);
    const snapshot = await controller.activate(input, signal, onClaimAccepted);
    return finalizeOpenedRoom(snapshot, 'open', loader);
  });
}

export async function recoverProRoomOwner(
  input: RecoverProRoomOwnerInput,
  signal?: AbortSignal,
  onClaimAccepted?: ProRoomClaimAccepted,
): Promise<ProRoomSnapshot> {
  return enterFromStartScreen(async (loader) => {
    releaseTerminalRecovery();
    await prepareRoomSessionFeatures(signal);
    const snapshot = await controller.recoverOwner(input, signal, onClaimAccepted);
    return finalizeOpenedRoom(snapshot, 'open', loader);
  });
}

export async function transferProRoomOwner(
  input: TransferProRoomOwnerInput,
  signal?: AbortSignal,
  onClaimAccepted?: ProRoomClaimAccepted,
): Promise<ProRoomSnapshot> {
  return enterFromStartScreen(async (loader) => {
    releaseTerminalRecovery();
    await prepareRoomSessionFeatures(signal);
    const snapshot = await controller.transferOwner(input, signal, onClaimAccepted);
    return finalizeOpenedRoom(snapshot, 'open', loader);
  });
}

export async function changeActiveProRoomPin(
  pin: string | null,
  signal?: AbortSignal,
  existingParticipants?: ProRoomPinMembershipChoice,
): Promise<void> {
  const code = controller.snapshot?.roomCode;
  if (!code) throw new Error('PRO_ROOM_SESSION_INACTIVE');
  const lease = controller.captureSessionLease();
  let pinMutationCompleted = false;
  try {
    // Without a choice, enabling or rotating the PIN revokes every other
    // cookie session and advances the room incarnation; `keep_present` keeps
    // the people present and revokes only dormant cookies, with no new
    // incarnation. Either way, pull the resulting presence snapshot through
    // the authority-aware heartbeat path, and do not report success until
    // that read (and any transport rebuild it requires) has completed.
    const completed = await completeProRoomPinRotation({
      changePin: async () => {
        // A refused choice is never retried as "everyone rejoins": the owner
        // chose to keep people in the room.
        await api.changePin(code, pin, signal, existingParticipants);
        pinMutationCompleted = true;
      },
      isSessionCurrent: () => controller.isSessionLeaseCurrent(lease, code),
      // Join the same single-flight used by timers/epoch-close events. The
      // forced pass guarantees one authoritative post-PIN read even if an
      // old-epoch heartbeat was already in progress, and strict propagation
      // prevents a failed transport rebuild from looking successful.
      heartbeat: () => runHeartbeat(true, true),
    });
    if (!completed || !controller.isSessionLeaseCurrent(lease, code)) return;
  } catch (error) {
    const leaseCurrent = controller.isSessionLeaseCurrent(lease, code);
    // A failed transport rebuild clears the controller lease itself. Once the
    // server has accepted the new PIN, that must still reject this operation
    // rather than being mistaken for a harmless stale-tab completion.
    if (!leaseCurrent && !pinMutationCompleted) return;
    if (leaseCurrent && isTerminalSessionError(error)) await recoverTerminalSession(error);
    throw error;
  }
}

function leaveActiveProRoom(signal?: AbortSignal): Promise<void> {
  releaseTerminalRecovery();
  // `leave()` also supersedes an authentication/transport open that has not
  // published a snapshot yet. Skipping it when snapshot is null can let a
  // cancelled setup request finish later and silently re-enter the room.
  // Start one atomic presence-close fetch with the old room's cookie before
  // invalidating local authority. This avoids a later async leave request
  // accidentally authenticating with a newly-created same-room cookie.
  const snapshot = playlistManager?.snapshot ?? controller.snapshot;
  // Release a locally-owned media lease promptly. Presence removal is the
  // authoritative fallback when this best-effort request races navigation.
  void releaseLocalProSystemAudioLease().catch(() => undefined);
  const atomicPresenceClose = active && snapshot ? startAtomicPresenceClose(snapshot) : null;
  const presenceClose = atomicPresenceClose
    ? waitForProRoomPresenceClose(atomicPresenceClose, EXPLICIT_LEAVE_CLOSE_TIMEOUT_MS)
    : null;
  stopLifecycle();
  return controller.leave(signal, presenceClose ?? undefined);
}

function startAtomicPresenceClose(snapshot: ProRoomSnapshot): Promise<void> | null {
  const viewer = snapshot.viewer;
  if (!viewer) {
    log.warn('[PRO] Refused atomic presence close without an authenticated participant');
    return null;
  }
  let idempotencyKey: string;
  try {
    idempotencyKey = createProRoomIdempotencyKey();
  } catch (error) {
    log.warn('[PRO] Could not create atomic presence close key', error);
    return null;
  }

  // The close carries no playback observation. The DO derives the freeze
  // position from its own canonical server-time anchor when the final
  // presence leaves; a browser observation would reintroduce browser
  // authority and background-tab clock drift.
  return api.closePresenceOnUnload({
    code: snapshot.roomCode,
    expectedParticipantId: viewer.participantId,
    expectedPresenceIncarnationId: viewer.presenceIncarnationId,
    idempotencyKey,
  });
}

/**
 * Start the one unload-safe server mutation before the app-wide pagehide
 * teardown destroys player/network state. Returning true tells the lifecycle
 * hook not to race this request with the ordinary async leave sequence.
 */
function hardCloseActiveProRoom(): boolean {
  const snapshot = playlistManager?.snapshot ?? controller.snapshot;
  if (!active || !snapshot) return false;
  releaseTerminalRecovery();
  // Calling the async API method synchronously reaches fetch() before it
  // yields. Only after the keepalive request has started may local teardown
  // abort managers, timers, and the server control channel.
  const closeRequest = startAtomicPresenceClose(snapshot);
  if (!closeRequest) return false;
  stopLifecycle();
  void controller.closeForUnload().catch((error) => {
    log.warn('[PRO] Unload transport cleanup failed', error);
  });
  void closeRequest.catch((error) => {
    // Nothing else can be made more reliable during unload; the DO presence
    // TTL remains the final fallback if the browser drops even keepalive.
    log.warn('[PRO] Atomic unload close failed', error);
  });
  return true;
}

bus.on('state:playlist.currentQueueItemId', () => {
  cancelSupersededFileDownload(getState('playlist.currentQueueItemId'));
  pruneNonCurrentProRoomFileRows();
});

bus.on('state:playlist.repeatMode', () => scheduleQueueModeCheckpoint('repeatMode'));
bus.on('state:playlist.isShuffle', () => scheduleQueueModeCheckpoint('shuffleEnabled'));
bus.on('playlist:shuffle-order-changed', () => scheduleQueueModeCheckpoint('shuffleEnabled'));

subscribeAccount((snapshot) => {
  const projectionKey = proRoomAccountIdentityProjectionKey(snapshot, getAccountStatsScope());
  // `/api/auth/session` can publish the same profile on every foreground
  // refresh. Treat that as lease observation, not an authority transition: it
  // must neither abort an in-flight renewal nor keep postponing the timer.
  if (projectionKey === acceptedAccountIdentityProjectionKey) return;
  acceptedAccountIdentityProjectionKey = projectionKey;
  accountIdentityGeneration += 1;
  accountIdentityLeaseExpiresAtMs = null;
  accountIdentityLeaseRetryAttempt = 0;
  accountReconciler.update(snapshot);
  if (active) scheduleAccountIdentityLeaseRenewal();
});

for (const event of [
  'state:audio.masterVolume',
  'state:audio.reverbMix',
  'state:audio.reverbDecay',
  'state:audio.reverbPreDelay',
  'state:audio.reverbLowCut',
  'state:audio.reverbHighCut',
  'state:audio.eqValues',
  'state:audio.stereoWidth',
  'state:audio.virtualBass',
  'state:audio.exciter',
] as const) {
  bus.on(event, () => scheduleEffectsCheckpoint());
}

// A controller switching ON publishes its complete local snapshot even when
// none of the individual audio fields changed at toggle time.
bus.on('settings-sync:publish-local', () => scheduleEffectsCheckpoint());

bus.on('settings-sync:changed', (enabled) => {
  effectsNotificationGeneration += 1;
  if (!enabled) {
    cancelEffectsCheckpoint();
    return;
  }
  if (!active) return;
  // Controllers publish their retained local state; applying the previous
  // canonical snapshot here would erase the very state they are promoting.
  if (canPublishSynchronizedSettings()) {
    effectsCheckpointState.beginFullPublishIntent();
    return;
  }
  effectsNotificationBaselinePending = true;
  followRoomEffects();
});

// The capture settles each start attempt once, where its slot clears (RO-21).
bus.on('system-audio:start-settled', ({ started }) => {
  const owed = owedCheckpointReapply;
  owedCheckpointReapply = null;
  if (!active) return;
  if (started) {
    // A share that went live replaced this device's playback after its own
    // STOP of every medium. The controller settles what the press took over,
    // or the hold refused, as eae02e897 left it after that STOP (applied, then
    // stopped), and the share's end restores the checkpoint through the
    // post-share restore, as before.
    playbackController.settleCheckpointReplacedByShare();
    return;
  }
  if (!owed) return;
  // After the settling stop's own teardown, which can still hold the capture
  // in this turn. Its release is a round trip, which the idle wait covers.
  queueMicrotask(() => reapplyCheckpointOnceShareIdle(owed));
});

// RO-21: a share going live in the room replaces what the press stopped, and
// the room's share view turning idle spends what a start that did not go live
// still owes.
bus.on('pro-system-audio:state-changed', (view) => {
  // A live share replaces the checkpoint's media: no file download follows.
  if (view.phase === 'live') closeEntryConnectingLoader();
  if (
    active &&
    view.phase === 'live' &&
    (holdsCheckpointReapply() || checkpointReapplyAwaitingIdleShare !== null)
  ) {
    replaceCheckpointReapplyWithShare();
  }
  const owed = checkpointReapplyAwaitingIdleShare;
  if (!owed) return;
  if (!active || isOtherDeviceShareLive(view)) {
    // Spent with the room, or left to the listener restore after that share.
    checkpointReapplyAwaitingIdleShare = null;
    return;
  }
  if (!isRoomShareViewIdle(view)) return;
  checkpointReapplyAwaitingIdleShare = null;
  // After the service's own handling of this idle view.
  queueMicrotask(() => reapplyCheckpointOnceShareIdle(owed));
});

bus.on('state:room.context', () => {
  settleReentryQueueMode();
  if (
    active &&
    queueModeCheckpointDirty &&
    !queueModeReentryOwner &&
    !hasQueueModeCheckpointAuthority(playlistRuntimeLease)
  ) {
    cancelQueueModeCheckpoint();
  }
  if (active && effectsCheckpointState.dirty) {
    if (hasEffectsCheckpointAuthority(playlistRuntimeLease)) resumeHeldEffectsCheckpoint();
    else releaseEffectsCheckpoint();
  }
});

function acceptQueueAddition(frame: ProQueueAdditionFrame): void {
  const context = getState('room.context');
  if (
    context.kind !== 'pro' ||
    context.roomId !== frame.roomCode ||
    context.epoch !== frame.coordinatorEpoch ||
    seenQueueAdditionEventIds.has(frame.eventId) ||
    pendingQueueAdditions.has(frame.eventId)
  ) {
    return;
  }
  pendingQueueAdditions.set(frame.eventId, frame);
  while (pendingQueueAdditions.size > 128) {
    const oldest = pendingQueueAdditions.keys().next().value as string | undefined;
    if (!oldest) break;
    pendingQueueAdditions.delete(oldest);
  }
  scheduleAcceptedQueueAdditionFlush();
}

onProRoomRealtimeConnection((connected) => {
  if (connected) entryPlaybackFrames = [];
  if (!active) return;
  if (connected) {
    // A channel that opened ends a spent recovery's slow rebuild (RO-29).
    if (controlChannelRecoveryPhase === 'exhausted') endExhaustedControlChannelRecovery();
    markProRoomTransportRecovered();
    // The network is likely back: restart waiting retries from their start.
    retryWaitingEffectsCheckpoint();
    retryWaitingQueueModeCheckpoint();
    resetProSystemAudioRetries();
    retryPreloadAfterNetworkReturn();
    return;
  }
  requestProRoomTransportRecovery();
});

function isRoomFrame(frame: ProServerEventEnvelope | ProRealtimeRelayEnvelope): boolean {
  const context = getState('room.context');
  return (
    context.kind === 'pro' &&
    context.roomId === frame.roomCode &&
    context.epoch === frame.coordinatorEpoch
  );
}

function acceptProRoomRealtimeFrame(
  frame: ProServerEventEnvelope | ProRealtimeRelayEnvelope,
  receivedAtMs = Date.now(),
): void {
  if (!active) {
    if (frame.type === 'pro-server-event' && frame.event.type.startsWith('pro-playback-')) {
      entryPlaybackFrames.push({ frame, receivedAtMs });
      if (entryPlaybackFrames.length > ENTRY_PLAYBACK_FRAMES_MAX) entryPlaybackFrames.shift();
    }
    return;
  }
  if (!isRoomFrame(frame)) return;

  if (frame.type === 'pro-realtime') {
    receiveProRoomRealtimeChat(frame);
    return;
  }

  const prepareEvent = parseProRoomPlaybackPrepareEvent(frame.event);
  if (prepareEvent) {
    playbackController.acceptPrepare(prepareEvent, receivedAtMs);
    return;
  }
  const commitEvent = parseProRoomPlaybackCommitEvent(frame.event);
  if (commitEvent) {
    playbackController.acceptCommit(commitEvent);
    return;
  }
  const cancelEvent = parseProRoomPlaybackCancelEvent(frame.event);
  if (cancelEvent) {
    playbackController.acceptCancel(cancelEvent.transitionId);
    return;
  }

  const queueAddition = parseProQueueAdditionFrame(frame.event.addition);
  if (queueAddition) acceptQueueAddition(queueAddition);

  if (frame.event.type === 'pro-room-invalidated' || frame.event.type === 'pro-presence-snapshot') {
    scheduleInvalidationHeartbeat();
    return;
  }
  if (frame.event.type === 'system-audio-invalidated') {
    void refreshSystemAudioState().catch((error) => {
      log.warn('[PRO] Realtime system-audio refresh failed', error);
    });
  }
}

/** @internal Exact server-channel seam for runtime integration regressions. */
export function acceptProRoomRealtimeFrameForTests(
  frame: ProServerEventEnvelope | ProRealtimeRelayEnvelope,
): void {
  acceptProRoomRealtimeFrame(frame);
}

onProRoomRealtimeEvent((frame) => acceptProRoomRealtimeFrame(frame));

bus.on('pro-room:kick-member', (memberIdOrLegacyParticipantId) => {
  const context = getState('room.context');
  if (!active || context.kind !== 'pro' || !context.roomId) return;
  const snapshot = playlistManager?.snapshot ?? controller.snapshot;
  const memberId = snapshot?.presence.participants.find(
    (participant) =>
      participant.memberId === memberIdOrLegacyParticipantId ||
      participant.participantId === memberIdOrLegacyParticipantId,
  )?.memberId;
  if (!memberId) return;
  void kickActiveProRoomMember(memberId).catch((error) => {
    if (isTerminalSessionError(error)) {
      observeProRoomRuntimeTask(recoverTerminalSession(error), 'terminal kick recovery');
      return;
    }
    log.warn('[PRO] Could not remove participant', error);
    // The room this belonged to is gone, so nobody waits for an answer.
    if (error instanceof ProRoomApiError && error.code === 'PRO_ROOM_SESSION_SUPERSEDED') return;
    bus.emit(
      'chat:system-message',
      t(isServiceMaintenance(error) ? 'error.service_maintenance' : 'error.network_generic'),
    );
  });
});

registerProRoomHardCloseHandler(() => hardCloseActiveProRoom());
registerProRoomLeaveHandler(() => leaveActiveProRoom());
registerProRoomSignalingReconnectHandler(() => refreshSignalingCredential());
registerProRoomSignalingEpochAdvanceHandler(() => beginControlChannelRecovery());

/** @internal The share hold tests take their waiting time from this. */
export { VISIBILITY_PLAYBACK_RECOVERY_RETRY_MS as visibilityPlaybackRecoveryRetryMsForTests };
