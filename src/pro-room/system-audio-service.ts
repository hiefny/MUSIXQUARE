import { initAudio } from '../audio/engine.ts';
import { broadcastSystemMessage } from '../chat/protocol.ts';
import { MAX_SYSTEM_AUDIO_DEVICES, SYSTEM_AUDIO_SHARE_LIMIT_MS } from '../core/constants.ts';
import { bus } from '../core/events.ts';
import { log } from '../core/log.ts';
import { getState } from '../core/state.ts';
import { clearManagedTimer, getManagedTimer, setManagedTimer } from '../core/timers.ts';
import { t } from '../i18n/index.ts';
import {
  beginProSystemAudioSfuPublisherPreflight,
  cancelProSystemAudioSfuPublisherPreflight,
  isProSystemAudioSfuPublisherHoldReady,
  onProSystemAudioSfuEvent,
  publishProSystemAudioSfu,
  releaseProSystemAudioSfuPublisherHold,
  reportProSystemAudioSfuPublisherCommitted,
  stopProSystemAudioSfuPublisher,
  stopProSystemAudioSfuSubscriber,
  subscribeProSystemAudioSfu,
  updateProSystemAudioSfuPublisherExpiry,
  type ProSystemAudioSfuPublicationDescriptor,
  type ProSystemAudioSfuPublisherPreflight,
} from '../network/pro-system-audio-sfu.ts';
import {
  activateProSystemAudioDirectPublication,
  attemptProSystemAudioDirectPublication,
  configureProSystemAudioDirectTransport,
  reconcileProSystemAudioDirectTargets,
  resetProSystemAudioDirectTransport as resetProSystemAudioDirectTransportInternal,
  type ProSystemAudioDirectFallbackEvent,
  type ProSystemAudioDirectInboundOfferContext,
  type ProSystemAudioDirectInboundSignalContext,
  type ProSystemAudioDirectRouteStoppedEvent,
  type ProSystemAudioDirectTarget,
  type ProSystemAudioDirectTrackReadyEvent,
} from '../network/pro-system-audio-direct.ts';
// The PRO coordinator reaches the Standard receive routes only through the
// receive slot (Phase 5 C4-7): it imports neither system-audio-guest.ts nor
// system-audio-sfu.ts (scripts/check-import-graph.mts RULE D).
import { SYSTEM_AUDIO_RECEIVE_TIMEOUT_MS } from '../network/system-audio-media.ts';
import {
  adoptSystemAudioReceiveRoute,
  attachSystemAudioSource,
  awaitTrustedSystemAudioReceptionBoundary,
  beginTrustedSystemAudioReception,
  detachSystemAudioRoute,
  endTrustedSystemAudioReception,
  getSystemAudioReceiveRouteSnapshot,
  hasTrustedSystemAudioReception,
  interruptTrustedSystemAudioReception,
  primeSystemAudioDecoder,
  resumeSystemAudioRoute,
} from '../network/system-audio-receive-slot.ts';
import { getAudioTrackStreamKey } from '../network/webrtc-audio-decoder-primer.ts';
import { isSystemAudioPlaceholderMeta } from '../player/ownership.ts';
import type { ProRoomApiClient } from './api.ts';
import { ProRoomApiError } from './api-error.ts';
import type { ProRoomPlaybackReconciliationLiveness } from './playback-controller.ts';
import type {
  ProRoomSnapshot,
  ProRoomSystemAudioPublication,
  ProRoomSystemAudioPublicationTrack,
  ProRoomSystemAudioState,
} from './contracts.ts';
import {
  isProRoomSystemAudioDirectPublication,
  isProRoomSystemAudioSfuPublication,
} from './contracts.ts';
import {
  ProRoomSystemAudioController,
  ProRoomSystemAudioControllerError,
  type ProRoomSystemAudioLeaseLossReason,
  type ProRoomSystemAudioViewState,
} from './system-audio-controller.ts';
import {
  configureProSystemAudioBridge,
  type ProSystemAudioLeaseAttempt,
} from './system-audio-bridge.ts';

const LEASE_HEARTBEAT_TIMER = 'pro-system-audio-lease-heartbeat';
const LEASE_RELEASE_RETRY_TIMER = 'pro-system-audio-lease-release-retry';
const SUBSCRIBER_RETRY_TIMER = 'pro-system-audio-subscriber-retry';
const PUBLISHER_RETRY_TIMER = 'pro-system-audio-publisher-retry';
const DIRECT_PROMOTION_RETRY_TIMER = 'pro-system-audio-direct-promotion-retry';
const SUBSCRIBER_DISCONNECT_TIMER = 'pro-system-audio-subscriber-disconnect';
const DIRECT_RECEIVE_DEADLINE_TIMER = 'pro-system-audio-direct-receive-deadline';
// A LAN-direct listener reports a missing track after the receive deadline the
// slot's watchdog uses (its home is system-audio-media.ts).
const DIRECT_RECEIVE_DEADLINE_MS = SYSTEM_AUDIO_RECEIVE_TIMEOUT_MS;
// The coordinator's route in the receive slot, which holds the source and the
// decoder primer of the track either transport (SFU or LAN-direct) delivered.
const COORDINATOR_ROUTE = 'pro-coordinator';
const PLAYBACK_RESTORE_TIMER = 'pro-system-audio-playback-restore';
const PLAYBACK_RESTORE_DELAYS_MS = [250, 1_000, 2_500, 5_000, 15_000] as const;
const LEASE_HEARTBEAT_MS = 15_000;
// The room keeps a claim for 45 seconds from the press and never extends it.
// One older than this when the share window returns is taken anew, so the stop
// of the previous media and the publication never race its end.
const LEASE_CLAIM_RENEW_AGE_MS = 25_000;
// LAN-direct has no duration cap, so a lost Cloudflare authority plane must
// not leave an orphaned local publication running forever. Four missed normal
// heartbeat intervals allow brief edge/API recovery while remaining bounded.
const DIRECT_AUTHORITY_LOSS_GRACE_MS = LEASE_HEARTBEAT_MS * 4;
const RECOVERY_DELAY_MS = 2_500;
// Each SFU re-subscribe and each promotion of a LAN-direct share to the SFU
// fetches TURN credentials and opens a new Realtime session, so its retry
// doubles from RECOVERY_DELAY_MS up to this delay.
const SUBSCRIBER_RETRY_MAX_DELAY_MS = 30_000;
const MAX_DIRECT_TARGETS = MAX_SYSTEM_AUDIO_DEVICES - 1;

let controller: ProRoomSystemAudioController | null = null;
let latestSnapshot: ProRoomSnapshot | null = null;
let latestView: ProRoomSystemAudioViewState = idleView();
let remoteOwnerDisplayName: string | null = null;
let refreshFlight: Promise<ProRoomSystemAudioState> | null = null;
let queuedForcedRefresh: Promise<ProRoomSystemAudioState> | null = null;
let listenersRegistered = false;
let serviceSessionEpoch = 0;
const expectedLeaseTransitions = new Map<number, number>();
let localTrack: MediaStreamTrack | null = null;
let localPublicationId: string | null = null;
/**
 * The room whose chat was told that this device's share started, until it is
 * told that the share ended. A recovery publishes the same share again.
 */
let announcedShareRoom: string | null = null;
let localPublishFlight: {
  epoch: number;
  token: symbol;
  controller: ProRoomSystemAudioController;
  identity: LocalLeaseIdentity;
  recoveryToken: symbol | null;
} | null = null;
let publisherRecoveryFlight: PublisherRecoveryFlight | null = null;
let boundSessionKey: string | null = null;
let leaseHeartbeatFailureNotified = false;
let directAuthorityHeartbeatFailureStartedAt: number | null = null;
/**
 * Doubt whether this account may still share: the snapshot shows it may not, or
 * the room has refused one lease heartbeat for it. An account check looks the
 * same for about a second, so only a second refusal in a row ends the share.
 */
let shareRightDoubt: 'snapshot' | 'refused' | null = null;
let subscriberFailureGeneration: number | null = null;
let subscriberRetryAttempt = 0;
/** Publication whose re-subscribe backoff `subscriberRetryAttempt` counts. */
let subscriberRetryKey: string | null = null;
/** The re-subscribe waiting on SUBSCRIBER_RETRY_TIMER, if any. */
let pendingSubscriberRetry: CoordinatorPublicationIdentity | null = null;
let localLeaseAttemptOwner: LocalLeaseAttemptOwner | null = null;
let directPromotionFlight: Promise<void> | null = null;
/** Failed promotions in a row of `directPromotionRetryPublicationId`. */
let directPromotionRetryAttempt = 0;
let directPromotionRetryPublicationId: string | null = null;
let activeLocalDirectPublicationKey: string | null = null;
let oversizedDirectRefreshFlight: Promise<ProRoomSystemAudioState | void> | null = null;
let ambiguousDirectPromotionPublicationId: string | null = null;
let failedSfuPublisherSessionId: string | null = null;
let restoreYouTubePlayback:
  ((liveness: ProRoomPlaybackReconciliationLiveness) => Promise<boolean>) | null = null;
/** RO-21's operation for the press of this device's own share (runtime.ts). */
let holdLocalSharePlaybackRepair: (() => void) | null = null;
let pendingLocalPlaybackRestore: {
  epoch: number;
  generation: number;
  /** Asked for during a publisher recovery, whose lease generations it outlives. */
  recovering: boolean;
  isCurrent: () => boolean;
} | null = null;
let playbackRestore: ProRoomPlaybackReconciliationLiveness | null = null;
/** A playback restoration retry that waits for the page to be shown. */
let hiddenPlaybackRestoreRetry: (() => void) | null = null;
let interruptedReceiverPlayback: { roomCode: string | null; generation: number } | null = null;

let coordinatorSubscriptionKey: string | null = null;
/**
 * When this listener learned of the SFU publication it subscribes to: its
 * reception start. Diagnostic only: the subscription's stage line counts from
 * here, retries included, until a subscription of that publication succeeds;
 * a later re-subscription counts from its own call. Set only beside the SFU
 * branch's key, cleared with the key (a null value only moves a line's
 * baseline to the call; no behaviour reads it).
 */
let coordinatorShareNoticeAt: number | null = null;
let coordinatorSubscriptionFlight: { key: string; promise: Promise<void> } | null = null;
/**
 * The publication whose reception a force-stop or a refused SFU track ended
 * (5B-G2): a heartbeat, a room-context re-emission or a retry neither
 * subscribes nor begins again for it. Every key change clears it
 * (cleanupCoordinatorGraph), so a new publication is never blocked.
 */
let coordinatorEndedKey: string | null = null;
/**
 * Above zero while the coordinator's own reception start runs: its
 * stopAllMedia emits system-audio:force-stop while local capture runs, and
 * that force-stop must not end the reception the start is beginning.
 */
let coordinatorBeginDepth = 0;

function observeSystemAudioTask(operation: Promise<unknown>, context: string): void {
  operation.catch((error) => {
    log.warn(`[PRO SystemAudio] ${context} escaped its operation boundary`, error);
  });
}

interface LocalLeaseIdentity {
  epoch: number;
  roomCode: string;
  generation: number;
}

interface LocalLeaseAttemptOwner {
  token: symbol;
  epoch: number;
  controller: ProRoomSystemAudioController | null;
  identity: LocalLeaseIdentity | null;
  publisherPreflight: ProSystemAudioSfuPublisherPreflight | null;
}

function cancelLeaseAttemptPublisherPreflight(owner: LocalLeaseAttemptOwner | null): void {
  if (!owner?.publisherPreflight) return;
  cancelProSystemAudioSfuPublisherPreflight(owner.publisherPreflight);
  owner.publisherPreflight = null;
}

interface CoordinatorPublicationIdentity {
  epoch: number;
  roomCode: string;
  generation: number;
  ownerParticipantId: string;
  /** The SFU media deadline; null for a LAN-direct publication. */
  liveExpiresAt: number | null;
  publicationId: string;
  publication: ProRoomSystemAudioPublication;
}

function clonePublication(
  publication: ProRoomSystemAudioPublication,
): ProRoomSystemAudioPublication {
  return isProRoomSystemAudioSfuPublication(publication)
    ? {
        publicationId: publication.publicationId,
        sessionId: publication.sessionId,
        track: { ...publication.track },
      }
    : { ...publication };
}

interface PublisherRecoveryFlight {
  epoch: number;
  token: symbol;
  controller: ProRoomSystemAudioController;
  initialLease: LocalLeaseIdentity;
  abortController: AbortController;
}

function beginExpectedLeaseTransition(epoch: number): void {
  expectedLeaseTransitions.set(epoch, (expectedLeaseTransitions.get(epoch) ?? 0) + 1);
}

function endExpectedLeaseTransition(epoch: number): void {
  const count = expectedLeaseTransitions.get(epoch) ?? 0;
  if (count <= 1) expectedLeaseTransitions.delete(epoch);
  else expectedLeaseTransitions.set(epoch, count - 1);
}

function isServiceSessionCurrent(epoch: number): boolean {
  return epoch === serviceSessionEpoch;
}

function isLocalLeaseCurrent(identity: LocalLeaseIdentity): boolean {
  if (!isServiceSessionCurrent(identity.epoch)) return false;
  const lease = controller?.getCurrentLease();
  return Boolean(
    lease &&
    lease.hasCredential &&
    lease.roomCode === identity.roomCode &&
    lease.generation === identity.generation,
  );
}

function ownsLocalPublishFlight(flight: NonNullable<typeof localPublishFlight>): boolean {
  return (
    localPublishFlight?.token === flight.token &&
    controller === flight.controller &&
    isServiceSessionCurrent(flight.epoch)
  );
}

function captureCoordinatorPublicationIdentity(
  state: Extract<ProRoomSystemAudioState, { status: 'live' }>,
): CoordinatorPublicationIdentity | null {
  const roomCode = latestSnapshot?.roomCode;
  if (!roomCode) return null;
  return {
    epoch: serviceSessionEpoch,
    roomCode,
    generation: state.generation,
    ownerParticipantId: state.ownerParticipantId,
    liveExpiresAt: state.liveExpiresAt,
    publicationId: state.publication.publicationId,
    publication: clonePublication(state.publication),
  };
}

function coordinatorPublicationMatches(
  identity: CoordinatorPublicationIdentity,
  state: ProRoomSystemAudioState | null = controller?.getCurrentState() ?? null,
): state is Extract<ProRoomSystemAudioState, { status: 'live' }> {
  if (
    !isActiveProRoom() ||
    !isServiceSessionCurrent(identity.epoch) ||
    latestSnapshot?.roomCode !== identity.roomCode ||
    !state ||
    state.status !== 'live' ||
    state.generation !== identity.generation ||
    state.ownerParticipantId !== identity.ownerParticipantId ||
    state.liveExpiresAt !== identity.liveExpiresAt ||
    state.publication.publicationId !== identity.publicationId ||
    JSON.stringify(state.publication) !== JSON.stringify(identity.publication)
  ) {
    return false;
  }
  return true;
}

function descriptorMatchesPublication(
  descriptor: ProSystemAudioSfuPublicationDescriptor,
  state: Extract<ProRoomSystemAudioState, { status: 'live' }>,
): boolean {
  const publication = state.publication;
  if (!isProRoomSystemAudioSfuPublication(publication)) return false;
  if (
    descriptor.generation !== state.generation ||
    descriptor.sessionId !== publication.sessionId ||
    descriptor.expiresAt !== state.liveExpiresAt
  ) {
    return false;
  }
  return (
    publication.track.trackName === descriptor.track.trackName &&
    (publication.track.mid ?? null) === (descriptor.track.mid ?? null)
  );
}

function idleView(): ProRoomSystemAudioViewState {
  return {
    roomCode: null,
    initialized: false,
    phase: 'idle',
    generation: null,
    ownerParticipantId: null,
    isLocalOwner: false,
    localRequestPending: false,
    canStart: false,
    canStop: false,
    claimExpiresAt: null,
    liveExpiresAt: null,
    publication: null,
  };
}

function isActiveProRoom(): boolean {
  return getState('room.context').kind === 'pro' && latestSnapshot?.status === 'active';
}

function localParticipantId(): string | null {
  return latestSnapshot?.viewer?.participantId ?? null;
}

function directPublicationKey(
  ownerParticipantId: string,
  generation: number,
  publicationId: string,
): string {
  return `${ownerParticipantId}:${generation}:${publicationId}`;
}

/** How a reset closes the LAN-direct routes: silently, or telling peers why. */
interface DirectTransportReset {
  notifyPeers?: boolean;
  reason?: 'stopped' | 'fallback' | 'superseded';
  /** The room's state, whose share in preparation keeps the routes it negotiates. */
  roomState?: NonNullable<
    Parameters<typeof resetProSystemAudioDirectTransportInternal>[0]
  >['roomState'];
}

function resetProSystemAudioDirectTransport(options: DirectTransportReset = {}): void {
  activeLocalDirectPublicationKey = null;
  resetProSystemAudioDirectTransportInternal(options);
}

function rejectOversizedDirectPresence(): void {
  resetProSystemAudioDirectTransport({ notifyPeers: true, reason: 'fallback' });
  if (oversizedDirectRefreshFlight) return;
  const flight = refreshProSystemAudioState(undefined, true)
    .catch((error) => log.warn('[PRO SystemAudio] Oversized presence refresh failed', error))
    .finally(() => {
      if (oversizedDirectRefreshFlight === flight) oversizedDirectRefreshFlight = null;
    });
  oversizedDirectRefreshFlight = flight;
}

function canPublishProSystemAudioWithCurrentCoordinator(): boolean {
  return Boolean(
    isActiveProRoom() && latestSnapshot?.viewer?.capabilities.includes('playback.control'),
  );
}

function currentDirectTargets(): ProSystemAudioDirectTarget[] {
  const localId = localParticipantId();
  if (!localId) return [];
  return (
    latestSnapshot?.presence.participants
      .filter((participant) => participant.participantId !== localId)
      .map((participant) => ({
        participantId: participant.participantId,
        routeToken: `joined-at:${participant.joinedAtMs}`,
      })) ?? []
  );
}

function isCurrentPresenceParticipant(participantId: string): boolean {
  return Boolean(
    latestSnapshot?.presence.participants.some(
      (participant) => participant.participantId === participantId,
    ),
  );
}

function authorizeInboundDirectSignal(context: ProSystemAudioDirectInboundSignalContext): boolean {
  const localId = localParticipantId();
  if (
    !isActiveProRoom() ||
    !localId ||
    context.targetParticipantId !== localId ||
    context.senderParticipantId === localId ||
    !isCurrentPresenceParticipant(context.senderParticipantId)
  ) {
    return false;
  }

  const state = controller?.getCurrentState() ?? null;
  if (context.direction === 'subscriber') {
    return Boolean(
      state &&
      state.status !== 'idle' &&
      state.ownerParticipantId === localId &&
      state.generation === context.generation &&
      localPublicationId === context.publicationId &&
      (state.status === 'preparing' ||
        (isProRoomSystemAudioDirectPublication(state.publication) &&
          state.publication.publicationId === context.publicationId)),
    );
  }

  if (state && state.generation > context.generation) return false;
  if (!state || state.status === 'idle' || state.generation < context.generation) {
    // The signaling Worker has already checked the exact active lease owner.
    // A local invalidation/GET can trail the targeted offer by one task.
    void refreshProSystemAudioState().catch(() => undefined);
    return !state || context.generation >= state.generation;
  }
  if (
    state.generation !== context.generation ||
    state.ownerParticipantId !== context.senderParticipantId
  ) {
    return false;
  }
  return (
    state.status === 'preparing' ||
    (isProRoomSystemAudioDirectPublication(state.publication) &&
      state.publication.publicationId === context.publicationId)
  );
}

function authorizeInboundDirectOffer(context: ProSystemAudioDirectInboundOfferContext): boolean {
  return (
    context.direction === 'publisher' &&
    context.ownerParticipantId === context.senderParticipantId &&
    authorizeInboundDirectSignal(context)
  );
}

function coordinatorPublicationKey(identity: CoordinatorPublicationIdentity): string {
  return JSON.stringify([
    identity.epoch,
    identity.roomCode,
    identity.generation,
    identity.ownerParticipantId,
    identity.liveExpiresAt,
    identity.publicationId,
    identity.publication,
  ]);
}

function ownsPublisherRecovery(flight: PublisherRecoveryFlight): boolean {
  return (
    publisherRecoveryFlight?.token === flight.token &&
    controller === flight.controller &&
    isServiceSessionCurrent(flight.epoch)
  );
}

function cancelPublisherRecovery(abort = true): void {
  const flight = publisherRecoveryFlight;
  if (!flight) return;
  publisherRecoveryFlight = null;
  if (abort) flight.abortController.abort();
}

// The local publication's teardown is three named operations (Phase 5 C4-12,
// which retired the hand-copied blocks of registry exception RO-40). Every
// place that tears this device's publication down composes them in its own
// order: the explicit stop (releaseLocalProSystemAudioLeaseInternal), the
// controller's lease loss (onLocalLeaseLost), a new presence incarnation
// (bindProSystemAudioSession), the service reset (resetProSystemAudioService),
// a terminated publisher recovery (terminateOwnedPublisherRecovery), a failed
// publish (publishLocalProSystemAudio) and leaving the PRO room context. What a
// partial teardown leaves to a full one is named at its call. The held SFU
// fallback a share prepares beside its LAN-direct attempt (9.0.28) is the
// singleton SFU publisher, so each of them stops it too, except leaving the
// PRO room context, which keeps the SFU publisher (kept: 'sfu-publisher'), so
// the flight releases and commits the fallback as the sequential publish did.
// A proven LAN-direct stops it unused before the lan-direct commit.

/** Clears the four timers a local publication arms. */
function clearLocalPublicationTimers(): void {
  clearManagedTimer(LEASE_HEARTBEAT_TIMER);
  clearManagedTimer(LEASE_RELEASE_RETRY_TIMER);
  clearManagedTimer(PUBLISHER_RETRY_TIMER);
  clearManagedTimer(DIRECT_PROMOTION_RETRY_TIMER);
}

/**
 * What a partial teardown keeps for a later full one:
 * - 'sfu-publisher': the SFU publisher;
 * - 'promotion': the direct-to-SFU promotion in flight, the reconciliation of
 *   an ambiguous promotion and the failed SFU publisher's recheck;
 * - 'promotion-recovery': the reconciliation of an ambiguous promotion and the
 *   failed SFU publisher's recheck.
 */
type LocalMediaKept = 'sfu-publisher' | 'promotion' | 'promotion-recovery';

/**
 * Retires this device's publication media: the singleton SFU publisher, the
 * LAN-direct routes (closed as `directReset` says), the promotion in flight,
 * the ambiguous-promotion reconciliation and the failed SFU publisher's
 * recheck, except what `kept` names. The SFU and LAN-direct transports share
 * no state and neither calls back into the service, so their order is free.
 */
function retireLocalMedia(directReset: DirectTransportReset, kept?: LocalMediaKept): void {
  if (kept !== 'sfu-publisher') stopProSystemAudioSfuPublisher();
  resetProSystemAudioDirectTransport(directReset);
  if (kept === 'promotion') return;
  directPromotionFlight = null;
  if (kept === 'promotion-recovery') return;
  ambiguousDirectPromotionPublicationId = null;
  failedSfuPublisherSessionId = null;
}

/** Clears the heartbeat-failure toast latch, the LAN-direct authority-loss window and the share-right doubt. */
function resetPublicationHealth(): void {
  shareRightDoubt = null;
  leaseHeartbeatFailureNotified = false;
  directAuthorityHeartbeatFailureStartedAt = null;
}

function terminateOwnedPublisherRecovery(
  flight: PublisherRecoveryFlight,
  track: MediaStreamTrack,
): void {
  if (!ownsPublisherRecovery(flight) || localTrack !== track) {
    return;
  }
  const state = flight.controller.getCurrentState();
  const reason =
    state &&
    state.status !== 'idle' &&
    state.ownerParticipantId !== latestSnapshot?.viewer?.participantId
      ? 'authoritative-revocation'
      : 'publisher-failed';
  // A partial teardown: it clears no timer and keeps the promotion's
  // reconciliation. The release that capture's stop makes on this lease loss
  // retires both.
  retireLocalMedia({ notifyPeers: true, reason: 'fallback' }, 'promotion-recovery');
  localPublishFlight = null;
  localTrack = null;
  localPublicationId = null;
  resetPublicationHealth();
  // Capture's stop asks for the room's playback, which needs this flight to
  // tell a share that was live from a start that never was.
  bus.emit('pro-system-audio:lease-lost', reason);
  if (publisherRecoveryFlight?.token === flight.token) publisherRecoveryFlight = null;
}

function ownerDisplayName(state: ProRoomSystemAudioState | null): string | null {
  if (!state || state.status === 'idle') return null;
  return (
    latestSnapshot?.presence.participants.find(
      (participant) => participant.participantId === state.ownerParticipantId,
    )?.displayName ??
    remoteOwnerDisplayName ??
    state.ownerParticipantId
  );
}

function notifyMutation(state: ProRoomSystemAudioState): void {
  // The Durable Object broadcasts a state invalidation. Reconcile locally as
  // well so the initiating endpoint does not wait for the WebSocket echo.
  reconcileCoordinatorState(state);
}

function cleanupCoordinatorGraph(): void {
  clearSubscriberRetry();
  clearManagedTimer(SUBSCRIBER_DISCONNECT_TIMER);
  clearManagedTimer(DIRECT_RECEIVE_DEADLINE_TIMER);
  detachSystemAudioRoute(COORDINATOR_ROUTE);
  coordinatorSubscriptionKey = null;
  coordinatorShareNoticeAt = null;
  coordinatorSubscriptionFlight = null;
  coordinatorEndedKey = null;
  stopProSystemAudioSfuSubscriber();
  // The 'system-audio' playback owner is also a local share's claim. On this
  // device's own publication the reception ends only while the slot still
  // holds one (5B-G4, gap 6: a sharing claim made while still receiving), and
  // the slot's end then leaves the sharer's claim alone. Every reconcile of
  // the own publication runs this cleanup (each heartbeat), so the end is not
  // run there unasked. resetProSystemAudioService runs this cleanup before it
  // forgets the local owner.
  if (
    getState('playback.mode') === 'system-audio' &&
    (!latestView.isLocalOwner || hasTrustedSystemAudioReception())
  ) {
    endTrustedSystemAudioReception();
  }
}

function cleanupCoordinatorSubscriptionForRetry(): void {
  clearSubscriberRetry();
  clearManagedTimer(SUBSCRIBER_DISCONNECT_TIMER);
  clearManagedTimer(DIRECT_RECEIVE_DEADLINE_TIMER);
  detachSystemAudioRoute(COORDINATOR_ROUTE);
  // Keep coordinatorSubscriptionKey: the retry re-subscribes the same
  // publication inside the receive placeholder it already holds. Clearing the
  // key made every retry tear the placeholder down and begin it again, which
  // re-ran stopAllMedia, the transfer cancels and 'system-audio:host-started'.
  coordinatorSubscriptionFlight = null;
  stopProSystemAudioSfuSubscriber();
  adoptSystemAudioReceiveRoute(COORDINATOR_ROUTE);
}

/**
 * The reception of the publication the coordinator receives has ended
 * without the publication changing (5B-G2, owner decision P5-D5 A, gaps 4
 * and 5): a force-stop, or the slot refused that publication's SFU track.
 * Ends the coordinator's route (its pending retry, the disconnect grace, the
 * direct receive deadline, its source and primer, the subscribe in flight and
 * the SFU subscription) and marks the publication ended, so nothing
 * subscribes or begins again until the publication changes. It keeps the
 * publication key, ends no reception and shows no notice. A LAN-direct
 * receiver route stays open (closing it would fail the route over to the SFU
 * or invite a re-offer; a re-offered track meets the slot's attach fence).
 */
function endCoordinatorRoute(): void {
  clearSubscriberRetry();
  clearManagedTimer(SUBSCRIBER_DISCONNECT_TIMER);
  clearManagedTimer(DIRECT_RECEIVE_DEADLINE_TIMER);
  detachSystemAudioRoute(COORDINATOR_ROUTE);
  coordinatorSubscriptionFlight = null;
  coordinatorEndedKey = coordinatorSubscriptionKey;
  stopProSystemAudioSfuSubscriber();
}

/**
 * The slot refused a track of the live SFU publication (its trust boundary
 * or its attach fence: the reception ended, or another owner plays). Nothing
 * will play that subscription, so close it for this publication, with no
 * retry and no notice (5B-G2, gap 5). A LAN-direct track keeps its route.
 */
function endRefusedCoordinatorSubscription(
  identity: CoordinatorPublicationIdentity,
  descriptorTrack: ProRoomSystemAudioPublicationTrack | null,
  isCurrent: () => boolean,
): void {
  if (
    descriptorTrack === null ||
    !isCurrent() ||
    !coordinatorPublicationMatches(identity) ||
    coordinatorSubscriptionKey !== coordinatorPublicationKey(identity)
  ) {
    return;
  }
  endCoordinatorRoute();
}

async function attachCoordinatorTrack(
  identity: CoordinatorPublicationIdentity,
  descriptorTrack: ProRoomSystemAudioPublicationTrack | null,
  track: MediaStreamTrack,
  isCurrent: () => boolean = () => true,
): Promise<void> {
  if (!isCurrent()) return;
  const trustedReceptionReady = await awaitTrustedSystemAudioReceptionBoundary('pro-stereo');
  if (!trustedReceptionReady) {
    endRefusedCoordinatorSubscription(identity, descriptorTrack, isCurrent);
    return;
  }
  if (!isCurrent() || !coordinatorPublicationMatches(identity)) return;
  await initAudio();
  if (!isCurrent()) return;
  const state = controller?.getCurrentState();
  if (
    !coordinatorPublicationMatches(identity, state) ||
    (descriptorTrack !== null &&
      (!isProRoomSystemAudioSfuPublication(identity.publication) ||
        identity.publication.track.trackName !== descriptorTrack.trackName ||
        (identity.publication.track.mid ?? null) !== (descriptorTrack.mid ?? null))) ||
    state.ownerParticipantId === localParticipantId() ||
    !isCurrent()
  ) {
    return;
  }
  // The receive slot swaps the coordinator's source for the track
  // (synchronously, so nothing separates the checks above from the graph).
  // Every coordinator attach starts the reception again, whichever transport
  // delivered the track.
  const attached = attachSystemAudioSource(
    COORDINATOR_ROUTE,
    { track },
    {
      startsReception: 'every-attach',
      onGraphReady: () => {
        primeSystemAudioDecoder(COORDINATOR_ROUTE, [track], {
          streamKey: getAudioTrackStreamKey('pro-stereo', [track]),
          label: 'stereo',
          logPrefix: '[ProSysAudio]',
        });
      },
      onConnected: () => clearManagedTimer(DIRECT_RECEIVE_DEADLINE_TIMER),
    },
  );
  // A refused attach (5B-G1: the reception ended or another owner plays)
  // fails nothing: the slot dropped the coordinator's source and primer, and
  // no retry, fallback or notice follows. Since 5B-G2 a refused SFU track
  // closes its subscription for this publication; a LAN-direct route stays.
  if (attached === 'not-receiving') {
    endRefusedCoordinatorSubscription(identity, descriptorTrack, isCurrent);
    return;
  }
  if (attached === 'graph-unavailable') throw new Error('PRO_SYSTEM_AUDIO_GRAPH_UNAVAILABLE');
}

async function attachDirectCoordinatorTrack(
  event: ProSystemAudioDirectTrackReadyEvent,
): Promise<void> {
  if (!event.isCurrent()) return;
  const state = controller?.getCurrentState();
  if (
    state?.status !== 'live' ||
    !isProRoomSystemAudioDirectPublication(state.publication) ||
    state.generation !== event.generation ||
    state.ownerParticipantId !== event.ownerParticipantId ||
    state.publication.publicationId !== event.publicationId
  ) {
    return;
  }
  const identity = captureCoordinatorPublicationIdentity(state);
  if (!identity || !event.isCurrent() || !coordinatorPublicationMatches(identity, state)) return;
  await attachCoordinatorTrack(identity, null, event.track, event.isCurrent);
}

function sfuDescriptor(
  state: Extract<ProRoomSystemAudioState, { status: 'live' }>,
): ProSystemAudioSfuPublicationDescriptor {
  // Only a numeric SFU live has a media deadline to describe; the parser
  // refuses an SFU live without one, and a LAN-direct live has none.
  if (!isProRoomSystemAudioSfuPublication(state.publication) || state.liveExpiresAt === null) {
    throw new Error('PRO_SYSTEM_AUDIO_SFU_PUBLICATION_REQUIRED');
  }
  return {
    version: 2,
    sessionId: state.publication.sessionId,
    track: { ...state.publication.track },
    generation: state.generation,
    expiresAt: state.liveExpiresAt,
  };
}

function stateMatchesSfuPublication(
  state: ProRoomSystemAudioState,
  publication: ProRoomSystemAudioPublication,
): state is Extract<ProRoomSystemAudioState, { status: 'live' }> {
  if (state.status !== 'live') return false;
  const currentPublication = state.publication;
  if (
    !isProRoomSystemAudioSfuPublication(currentPublication) ||
    !isProRoomSystemAudioSfuPublication(publication) ||
    currentPublication.publicationId !== publication.publicationId ||
    currentPublication.sessionId !== publication.sessionId
  ) {
    return false;
  }
  return (
    currentPublication.track.trackName === publication.track.trackName &&
    (currentPublication.track.mid ?? null) === (publication.track.mid ?? null)
  );
}

function scheduleFailedSfuPublisherRecheck(sessionId: string): void {
  clearManagedTimer(PUBLISHER_RETRY_TIMER);
  setManagedTimer(
    PUBLISHER_RETRY_TIMER,
    () => {
      const current = controller?.getCurrentState();
      if (failedSfuPublisherSessionId !== sessionId) return;
      if (localPublishFlight || directPromotionFlight || ambiguousDirectPromotionPublicationId) {
        scheduleFailedSfuPublisherRecheck(sessionId);
        return;
      }
      const failedSessionIsCanonical = Boolean(
        current?.status === 'live' &&
        current.ownerParticipantId === localParticipantId() &&
        isProRoomSystemAudioSfuPublication(current.publication) &&
        current.publication.sessionId === sessionId,
      );
      failedSfuPublisherSessionId = null;
      if (failedSessionIsCanonical) {
        observeSystemAudioTask(recoverLocalPublisher(), 'publisher recovery');
      }
    },
    RECOVERY_DELAY_MS,
  );
}

function settleCanonicalSfuPublisher(
  state: Extract<ProRoomSystemAudioState, { status: 'live' }>,
): void {
  // The publisher deadline comes only from a numeric SFU live, as in
  // sfuDescriptor(): a null deadline would stop the publisher at once.
  if (!isProRoomSystemAudioSfuPublication(state.publication) || state.liveExpiresAt === null) {
    return;
  }
  const sessionId = state.publication.sessionId;
  updateProSystemAudioSfuPublisherExpiry(state.liveExpiresAt);
  clearManagedTimer(PUBLISHER_RETRY_TIMER);
  if (failedSfuPublisherSessionId !== sessionId) {
    failedSfuPublisherSessionId = null;
    return;
  }
  scheduleFailedSfuPublisherRecheck(sessionId);
}

interface DirectPromotionReconciliation {
  controller: ProRoomSystemAudioController;
  identity: LocalLeaseIdentity;
  localParticipantId: string;
  publication: ProRoomSystemAudioPublication;
  reason: string;
}

function isDirectPromotionSourceCurrent(context: DirectPromotionReconciliation): boolean {
  const current = context.controller.getCurrentState();
  return Boolean(
    controller === context.controller &&
    isLocalLeaseCurrent(context.identity) &&
    current?.status === 'live' &&
    current.generation === context.identity.generation &&
    current.ownerParticipantId === context.localParticipantId &&
    isProRoomSystemAudioDirectPublication(current.publication) &&
    current.publication.publicationId === context.publication.publicationId,
  );
}

function isCanonicalPromotedState(
  context: DirectPromotionReconciliation,
  state: ProRoomSystemAudioState | null,
): state is Extract<ProRoomSystemAudioState, { status: 'live' }> {
  return Boolean(
    controller === context.controller &&
    state &&
    state.generation === context.identity.generation &&
    state.ownerParticipantId === context.localParticipantId &&
    stateMatchesSfuPublication(state, context.publication),
  );
}

function acceptPromotedSfuPublication(
  state: Extract<ProRoomSystemAudioState, { status: 'live' }>,
  reason: string,
  reconciledAfterLostResponse = false,
): void {
  ambiguousDirectPromotionPublicationId = null;
  settleCanonicalSfuPublisher(state);
  // Direct fallback retains healthy listeners while publication/commit is
  // pending. Only authenticated SFU authority may retire those incumbents.
  resetProSystemAudioDirectTransport({ notifyPeers: false });
  clearManagedTimer(DIRECT_PROMOTION_RETRY_TIMER);
  directPromotionRetryPublicationId = null;
  resetPublicationHealth();
  notifyMutation(state);
  log.info(
    `[PRO SystemAudio] Promoted LAN-direct publication to SFU (${reason}${
      reconciledAfterLostResponse ? ', reconciled' : ''
    })`,
  );
}

function sfuRetryDelay(attempt: number): number {
  return Math.min(RECOVERY_DELAY_MS * 2 ** attempt, SUBSCRIBER_RETRY_MAX_DELAY_MS);
}

/** Tries the promotion again, later after every failure of the same publication. */
function scheduleDirectPromotionRetry(publicationId: string): void {
  if (directPromotionRetryPublicationId !== publicationId) {
    directPromotionRetryPublicationId = publicationId;
    directPromotionRetryAttempt = 0;
  }
  const delay = sfuRetryDelay(directPromotionRetryAttempt);
  directPromotionRetryAttempt += 1;
  setManagedTimer(
    DIRECT_PROMOTION_RETRY_TIMER,
    () => requestDirectPromotion('promotion-retry'),
    delay,
  );
}

async function reconcileAmbiguousDirectPromotion(
  context: DirectPromotionReconciliation,
): Promise<void> {
  const publicationId = context.publication.publicationId;
  if (ambiguousDirectPromotionPublicationId !== publicationId) return;

  let authoritative: ProRoomSystemAudioState;
  try {
    authoritative = await refreshProSystemAudioState(undefined, true);
  } catch (error) {
    if (ambiguousDirectPromotionPublicationId !== publicationId) return;
    const current = context.controller.getCurrentState();
    if (isCanonicalPromotedState(context, current)) {
      acceptPromotedSfuPublication(current, context.reason, true);
      return;
    }
    if (!isDirectPromotionSourceCurrent(context)) {
      ambiguousDirectPromotionPublicationId = null;
      stopProSystemAudioSfuPublisher();
      return;
    }
    log.warn('[PRO SystemAudio] Failed to reconcile an ambiguous SFU promotion', error);
    clearManagedTimer(DIRECT_PROMOTION_RETRY_TIMER);
    setManagedTimer(
      DIRECT_PROMOTION_RETRY_TIMER,
      () => reconcileAmbiguousDirectPromotion(context),
      RECOVERY_DELAY_MS,
    );
    return;
  }

  if (ambiguousDirectPromotionPublicationId !== publicationId) return;
  if (isCanonicalPromotedState(context, authoritative)) {
    acceptPromotedSfuPublication(authoritative, context.reason, true);
    return;
  }

  ambiguousDirectPromotionPublicationId = null;
  stopProSystemAudioSfuPublisher();
  if (isDirectPromotionSourceCurrent(context)) {
    scheduleDirectPromotionRetry(publicationId);
  }
}

async function ensureCoordinatorSubscription(
  state: Extract<ProRoomSystemAudioState, { status: 'live' }>,
  identity = captureCoordinatorPublicationIdentity(state),
): Promise<void> {
  if (!isActiveProRoom() || !identity || !coordinatorPublicationMatches(identity)) return;
  const key = coordinatorPublicationKey(identity);
  if (
    isProRoomSystemAudioDirectPublication(state.publication) &&
    currentDirectTargets().length > MAX_DIRECT_TARGETS
  ) {
    rejectOversizedDirectPresence();
    return;
  }
  if (subscriberFailureGeneration !== null && subscriberFailureGeneration !== state.generation) {
    subscriberFailureGeneration = null;
  }
  if (state.ownerParticipantId === localParticipantId()) {
    cleanupCoordinatorGraph();
    if (isProRoomSystemAudioDirectPublication(state.publication)) {
      const targets = currentDirectTargets();
      const publicationKey = directPublicationKey(
        state.ownerParticipantId,
        state.generation,
        state.publication.publicationId,
      );
      if (activeLocalDirectPublicationKey === publicationKey) {
        const reconciled = await reconcileProSystemAudioDirectTargets(targets);
        if (!coordinatorPublicationMatches(identity)) return;
        if (!reconciled) requestDirectPromotion('direct-target-fallback');
        return;
      }
      const activationTargets = currentDirectTargets();
      const activated = await activateProSystemAudioDirectPublication({
        ownerParticipantId: state.ownerParticipantId,
        generation: state.generation,
        publicationId: state.publication.publicationId,
        targets: activationTargets,
      });
      if (!coordinatorPublicationMatches(identity)) return;
      if (!activated) {
        requestDirectPromotion('direct-activation-failed');
        return;
      }
      activeLocalDirectPublicationKey = publicationKey;
      const reconciled = await reconcileProSystemAudioDirectTargets(currentDirectTargets());
      if (!coordinatorPublicationMatches(identity)) return;
      if (!reconciled) requestDirectPromotion('direct-target-fallback');
    } else {
      resetProSystemAudioDirectTransport({ notifyPeers: false });
    }
    return;
  }
  if (isProRoomSystemAudioDirectPublication(state.publication)) {
    stopProSystemAudioSfuSubscriber();
    if (coordinatorSubscriptionKey !== key) {
      cleanupCoordinatorGraph();
      coordinatorSubscriptionKey = key;
      // The coordinator owns this publication's receive deadline. The slot's
      // receive deadline would end the placeholder while a late offer is still
      // on its way, and an unchanged live state never re-enters it, so that
      // offer's track would attach nowhere. The depth keeps a force-stop
      // nested in this start from ending the route it begins (5B-G2).
      coordinatorBeginDepth += 1;
      try {
        beginTrustedSystemAudioReception(undefined, { deadline: 'route' });
      } finally {
        coordinatorBeginDepth -= 1;
      }
      armDirectReceiveDeadline(identity, key);
    }
    await activateProSystemAudioDirectPublication({
      ownerParticipantId: state.ownerParticipantId,
      generation: state.generation,
      publicationId: state.publication.publicationId,
    });
    if (!coordinatorPublicationMatches(identity)) return;
    subscriberFailureGeneration = null;
    subscriberRetryAttempt = 0;
    return;
  }
  // A newer share's offer can come before the state that starts it.
  resetProSystemAudioDirectTransport({
    notifyPeers: false,
    roomState: { generation: state.generation, preparingOwnerParticipantId: null },
  });
  if (coordinatorSubscriptionKey !== key) {
    cleanupCoordinatorGraph();
    coordinatorSubscriptionKey = key;
    coordinatorShareNoticeAt = Date.now();
    // This subscription and its backed-off retries own the receive deadline;
    // the slot's receive deadline would fire while a longer retry still waits.
    // The depth keeps a force-stop nested in this start from ending the
    // subscription it begins (5B-G2).
    coordinatorBeginDepth += 1;
    try {
      beginTrustedSystemAudioReception(undefined, { deadline: 'route' });
    } finally {
      coordinatorBeginDepth -= 1;
    }
  }
  // A force-stop or a refused track ended this publication's reception
  // (5B-G2): subscribe again only for a new publication.
  if (coordinatorEndedKey === key) return;
  let flight = coordinatorSubscriptionFlight;
  if (!flight || flight.key !== key) {
    let promise: Promise<void>;
    try {
      promise = subscribeProSystemAudioSfu(
        sfuDescriptor(state),
        coordinatorShareNoticeAt === null ? {} : { noticeAt: coordinatorShareNoticeAt },
      );
    } catch (error) {
      // A descriptor rejected before the attempt starts (for example one that
      // expired by the server's clock) reports no `failed` event. Take
      // the same backed-off retry path, or nothing would end the placeholder.
      retryCoordinatorSubscription(identity);
      throw error;
    }
    flight = { key, promise };
    coordinatorSubscriptionFlight = flight;
  }
  try {
    await flight.promise;
  } finally {
    if (coordinatorSubscriptionFlight === flight) coordinatorSubscriptionFlight = null;
  }
  if (!coordinatorPublicationMatches(identity)) return;
  // Subscribed: a later re-subscription counts from its own call.
  if (coordinatorSubscriptionKey === key) coordinatorShareNoticeAt = null;
  subscriberFailureGeneration = null;
  subscriberRetryAttempt = 0;
}

function notifySubscriberFailure(
  state: Extract<ProRoomSystemAudioState, { status: 'live' }>,
): void {
  if (subscriberFailureGeneration === state.generation) return;
  subscriberFailureGeneration = state.generation;
  const name = ownerDisplayName(state) ?? state.ownerParticipantId;
  bus.emit('ui:show-toast', t('system_audio.connection_unstable', { name }));
}

/**
 * A LAN-direct listener waits in one receive placeholder for the publisher's
 * offer, which can come late (a late join, or a page that slept). When no
 * track has attached by the receive deadline, say so once per generation
 * and keep the placeholder, so a late track still attaches; the publisher
 * promotes a listener it cannot reach to the SFU, which is a new publication.
 * An attached track, a failed route (which reports on its own), another
 * publication or state, a force-stop, leaving and teardown end this deadline.
 */
function armDirectReceiveDeadline(identity: CoordinatorPublicationIdentity, key: string): void {
  setManagedTimer(
    DIRECT_RECEIVE_DEADLINE_TIMER,
    () => {
      const state = controller?.getCurrentState() ?? null;
      if (
        getSystemAudioReceiveRouteSnapshot(COORDINATOR_ROUTE).sourceAttached ||
        coordinatorSubscriptionKey !== key ||
        !isSystemAudioPlaceholderMeta(getState('player.currentTrackMeta')) ||
        !coordinatorPublicationMatches(identity, state)
      ) {
        return;
      }
      notifySubscriberFailure(state);
    },
    DIRECT_RECEIVE_DEADLINE_MS,
  );
}

function clearSubscriberRetry(): void {
  clearManagedTimer(SUBSCRIBER_RETRY_TIMER);
  pendingSubscriberRetry = null;
}

/**
 * Re-subscribe after a failed SFU subscription. Every attempt fetches TURN
 * credentials and opens a new Realtime session, so the delay doubles from
 * 2.5 to 30 seconds for the same publication. It deliberately keeps running
 * while the page is hidden, because a background receiver must keep playing.
 */
function scheduleCoordinatorSubscriptionRetry(identity: CoordinatorPublicationIdentity): void {
  const key = coordinatorPublicationKey(identity);
  if (subscriberRetryKey !== key) {
    subscriberRetryKey = key;
    subscriberRetryAttempt = 0;
  }
  const delay = sfuRetryDelay(subscriberRetryAttempt);
  subscriberRetryAttempt += 1;
  pendingSubscriberRetry = identity;
  setManagedTimer(
    SUBSCRIBER_RETRY_TIMER,
    () => {
      pendingSubscriberRetry = null;
      if (!coordinatorPublicationMatches(identity)) return;
      const current = controller?.getCurrentState();
      if (current?.status === 'live') {
        void ensureCoordinatorSubscription(current, identity).catch((error) => {
          // A stop that ended this publication aborted the attempt (5B-G2).
          if (coordinatorEndedKey === coordinatorPublicationKey(identity)) return;
          log.warn('[PRO SystemAudio] Coordinator subscription retry failed', error);
        });
      }
    },
    delay,
  );
}

/**
 * The room's control channel is connected again, so the network is likely
 * back. Restart the SFU backoffs and retry a waiting subscription or promotion
 * after the first, shortest delay.
 */
export function resetProSystemAudioRetries(): void {
  subscriberRetryAttempt = 0;
  const identity = pendingSubscriberRetry;
  if (identity && coordinatorPublicationMatches(identity)) {
    scheduleCoordinatorSubscriptionRetry(identity);
  }
  directPromotionRetryAttempt = 0;
  if (
    directPromotionRetryPublicationId &&
    !ambiguousDirectPromotionPublicationId &&
    getManagedTimer(DIRECT_PROMOTION_RETRY_TIMER) !== null
  ) {
    scheduleDirectPromotionRetry(directPromotionRetryPublicationId);
  }
}

function retryCoordinatorSubscription(identity: CoordinatorPublicationIdentity): void {
  const state = controller?.getCurrentState();
  if (
    state?.status !== 'live' ||
    !coordinatorPublicationMatches(identity, state) ||
    state.ownerParticipantId === localParticipantId()
  )
    return;
  cleanupCoordinatorSubscriptionForRetry();
  interruptTrustedSystemAudioReception({ deadline: 'route' });
  notifySubscriberFailure(state);
  scheduleCoordinatorSubscriptionRetry(identity);
}

function handleDirectRouteFallback(event: ProSystemAudioDirectFallbackEvent): void {
  const state = controller?.getCurrentState();
  if (
    state?.status !== 'live' ||
    !isProRoomSystemAudioDirectPublication(state.publication) ||
    state.generation !== event.generation ||
    state.publication.publicationId !== event.publicationId
  ) {
    return;
  }
  if (event.role === 'publisher' && state.ownerParticipantId === localParticipantId()) {
    requestDirectPromotion(event.reason);
    return;
  }
  if (event.role === 'receiver' && state.ownerParticipantId !== localParticipantId()) {
    clearManagedTimer(DIRECT_RECEIVE_DEADLINE_TIMER);
    detachSystemAudioRoute(COORDINATOR_ROUTE);
    interruptTrustedSystemAudioReception({ deadline: 'route' });
    notifySubscriberFailure(state);
  }
}

/**
 * The remote LAN-direct publisher closed this listener's route with
 * 'stopped' (5B-G6, owner decision P5-D5 A, gap 11). It sends that only from
 * its explicit stop, before it releases the share, and no later delivery
 * exists for the publication, so end the reception now rather than at the
 * server's idle state: clear the direct receive deadline (the stop is no
 * failure to report), drop the source and primer, and end the slot while it
 * still holds a reception (its end leaves a successor alone). No notice. The
 * publication key stays, so a heartbeat of the unchanged live state begins
 * nothing again, and the post-share restore still follows the idle state.
 */
function handleDirectRouteStopped(event: ProSystemAudioDirectRouteStoppedEvent): void {
  const state = controller?.getCurrentState();
  if (
    state?.status !== 'live' ||
    !isProRoomSystemAudioDirectPublication(state.publication) ||
    state.generation !== event.generation ||
    state.publication.publicationId !== event.publicationId ||
    state.ownerParticipantId !== event.participantId ||
    state.ownerParticipantId === localParticipantId()
  ) {
    return;
  }
  const identity = captureCoordinatorPublicationIdentity(state);
  if (!identity || coordinatorSubscriptionKey !== coordinatorPublicationKey(identity)) return;
  clearManagedTimer(DIRECT_RECEIVE_DEADLINE_TIMER);
  detachSystemAudioRoute(COORDINATOR_ROUTE);
  if (hasTrustedSystemAudioReception()) endTrustedSystemAudioReception();
}

function promoteLocalDirectPublicationToSfu(reason: string): Promise<void> {
  if (directPromotionFlight) return directPromotionFlight;
  if (ambiguousDirectPromotionPublicationId) return Promise.resolve();
  const activeController = controller;
  const state = activeController?.getCurrentState();
  const lease = activeController?.getCurrentLease();
  const track = localTrack;
  const localId = localParticipantId();
  if (
    !activeController ||
    state?.status !== 'live' ||
    !isProRoomSystemAudioDirectPublication(state.publication) ||
    !lease?.hasCredential ||
    lease.status !== 'live' ||
    lease.generation !== state.generation ||
    state.ownerParticipantId !== localId ||
    !track
  ) {
    return Promise.resolve();
  }

  const identity: LocalLeaseIdentity = {
    epoch: serviceSessionEpoch,
    roomCode: lease.roomCode,
    generation: lease.generation,
  };
  const publicationId = state.publication.publicationId;
  let attemptedPublication: ProRoomSystemAudioPublication | null = null;
  const flight = Promise.resolve().then(async () => {
    try {
      const descriptor = await publishProSystemAudioSfu({
        track,
        generation: identity.generation,
        // A direct state has no media deadline. Use a provisional future
        // timer while creating the SFU session; the commit response below
        // immediately replaces it with the server-owned promotion deadline
        // through settleCanonicalSfuPublisher().
        expiresAt: Date.now() + SYSTEM_AUDIO_SHARE_LIMIT_MS,
        roomId: identity.roomCode,
      });
      const current = activeController.getCurrentState();
      if (
        directPromotionFlight !== flight ||
        controller !== activeController ||
        !isLocalLeaseCurrent(identity) ||
        current?.status !== 'live' ||
        current.ownerParticipantId !== localId ||
        !isProRoomSystemAudioDirectPublication(current.publication) ||
        current.publication.publicationId !== publicationId
      ) {
        throw new ProRoomSystemAudioControllerError('OPERATION_SUPERSEDED');
      }

      const publication: ProRoomSystemAudioPublication = {
        publicationId,
        sessionId: descriptor.sessionId,
        track: { ...descriptor.track },
      };
      attemptedPublication = publication;
      const promoted = await activeController.commitProSystemAudioPublication(publication);
      if (
        directPromotionFlight !== flight ||
        !isLocalLeaseCurrent(identity) ||
        promoted.status !== 'live' ||
        !isProRoomSystemAudioSfuPublication(promoted.publication) ||
        promoted.publication.publicationId !== publicationId
      ) {
        throw new ProRoomSystemAudioControllerError('OPERATION_SUPERSEDED');
      }
      acceptPromotedSfuPublication(promoted, reason);
    } catch (error) {
      if (directPromotionFlight !== flight) return;
      log.warn(`[PRO SystemAudio] LAN-direct to SFU promotion failed (${reason})`, error);
      if (attemptedPublication) {
        ambiguousDirectPromotionPublicationId = publicationId;
        await reconcileAmbiguousDirectPromotion({
          controller: activeController,
          identity,
          localParticipantId: localId,
          publication: attemptedPublication,
          reason,
        });
      } else {
        stopProSystemAudioSfuPublisher();
        const current = activeController.getCurrentState();
        if (
          isLocalLeaseCurrent(identity) &&
          current?.status === 'live' &&
          current.ownerParticipantId === localId &&
          isProRoomSystemAudioDirectPublication(current.publication) &&
          current.publication.publicationId === publicationId
        ) {
          scheduleDirectPromotionRetry(publicationId);
        }
      }
    } finally {
      if (directPromotionFlight === flight) directPromotionFlight = null;
    }
  });
  directPromotionFlight = flight;
  return flight;
}

function requestDirectPromotion(reason: string): void {
  // A lost route stays lost, so every heartbeat and room change asks again.
  // They must not run ahead of a retry that is already waiting.
  if (getManagedTimer(DIRECT_PROMOTION_RETRY_TIMER) !== null) return;
  observeSystemAudioTask(
    promoteLocalDirectPublicationToSfu(reason),
    `LAN-direct to SFU promotion (${reason})`,
  );
}

function reconcileCoordinatorState(state: ProRoomSystemAudioState): void {
  if (!isActiveProRoom()) return;
  if (state.status === 'live') {
    const identity = captureCoordinatorPublicationIdentity(state);
    if (!identity || !coordinatorPublicationMatches(identity, state)) return;
    void ensureCoordinatorSubscription(state, identity).catch((error) => {
      if (!coordinatorPublicationMatches(identity)) return;
      // A force-stop or a refused track ended this publication while its
      // subscribe was in flight, and stopping the subscriber aborted it: that
      // rejection is no subscription failure, so no warn, notice or retry
      // (5B-G2).
      if (coordinatorEndedKey === coordinatorPublicationKey(identity)) return;
      log.warn('[PRO SystemAudio] Coordinator subscription failed', error);
      notifySubscriberFailure(state);
      // A failed SFU subscription reports `failed` before it rejects, and that
      // event already scheduled this publication's next backed-off attempt.
      if (
        pendingSubscriberRetry &&
        coordinatorPublicationKey(pendingSubscriberRetry) === coordinatorPublicationKey(identity)
      ) {
        return;
      }
      scheduleCoordinatorSubscriptionRetry(identity);
    });
  } else {
    cleanupCoordinatorGraph();
    // Every new room snapshot comes through here, so the share being prepared
    // keeps its LAN-direct negotiation: without it the share would go through
    // Cloudflare, with its two-hour limit, for no reason.
    resetProSystemAudioDirectTransport({
      notifyPeers: false,
      roomState: {
        generation: state.generation,
        preparingOwnerParticipantId: state.ownerParticipantId,
        targets: currentDirectTargets(),
      },
    });
    subscriberFailureGeneration = null;
  }
}

function cancelPlaybackRestore(): void {
  playbackRestore = null;
  hiddenPlaybackRestoreRetry = null;
  clearManagedTimer(PLAYBACK_RESTORE_TIMER);
}

function isPageHidden(): boolean {
  return typeof document !== 'undefined' && document.visibilityState === 'hidden';
}

/**
 * RO-21 (2026-11-18): the press of this device's own share takes over the
 * post-share restore that is current, this device's or a listener's, which the
 * press's lease request would otherwise only cancel. The runtime owes its
 * re-apply until the start settles and makes it if no share starts; the
 * listener record goes, so the next idle view does not restore it a second
 * time. Returns whether one was current.
 */
export function handOverProSystemAudioPlaybackRestore(): boolean {
  if (!playbackRestore?.isCurrent()) return false;
  cancelPlaybackRestore();
  interruptedReceiverPlayback = null;
  return true;
}

/**
 * RO-21 (2026-11-18): this idle view has a post-share restore, this device's
 * own after a Stop of a share the room had live, or a listener's. The runtime's
 * re-apply after a start that did not go live yields to it, so the checkpoint
 * is re-applied once.
 */
export function isProSystemAudioPlaybackRestoreCurrent(): boolean {
  return playbackRestore?.isCurrent() === true;
}

/** The page is shown again: run a playback restoration retry it held back. */
export function resumeHiddenProSystemAudioPlaybackRestore(): void {
  const retry = hiddenPlaybackRestoreRetry;
  hiddenPlaybackRestoreRetry = null;
  retry?.();
}

/**
 * This device's capture ends and owes it the room's playback once the room's
 * share view is idle. A start that never went live asks for nothing here. A
 * publisher recovery runs only for a share that was live, but it releases and
 * re-acquires the lease, so the view can be idle or preparing when it fails or
 * a Stop ends it: the request then waits for the idle view that settles the
 * recovery's lease, or starts now when that view is already here. Another
 * device's live share leaves it to the listener record.
 */
function restorePlaybackAfterRelease(isCurrent: () => boolean): void {
  const { phase, isLocalOwner, generation } = latestView;
  const recovering = phase !== 'live' && publisherRecoveryFlight !== null;
  if ((!recovering && !(phase === 'live' && isLocalOwner)) || generation === null) return;
  pendingLocalPlaybackRestore = {
    epoch: serviceSessionEpoch,
    generation,
    recovering,
    isCurrent,
  };
  if (isShareViewIdle(latestView)) spendLocalPlaybackRestore(latestView);
}

function isShareViewIdle(view: ProRoomSystemAudioViewState): boolean {
  return view.initialized && view.phase === 'idle' && !view.localRequestPending;
}

/** Runs the restore this device's own ended share asked for, on an idle view. */
function spendLocalPlaybackRestore(view: ProRoomSystemAudioViewState): boolean {
  const restore = pendingLocalPlaybackRestore;
  pendingLocalPlaybackRestore = null;
  if (
    !restore ||
    restore.epoch !== serviceSessionEpoch ||
    view.generation === null ||
    view.generation < restore.generation ||
    (!restore.recovering && view.generation > restore.generation + 1) ||
    !restore.isCurrent()
  ) {
    return false;
  }
  resumePlaybackAfterShare(view, restore.isCurrent);
  return true;
}

function resumePlaybackAfterShare(
  view: ProRoomSystemAudioViewState,
  isOwnerCurrent: () => boolean,
  onComplete: () => void = () => {},
): void {
  if (!restoreYouTubePlayback) return;
  cancelPlaybackRestore();
  const epoch = serviceSessionEpoch;
  const liveness: ProRoomPlaybackReconciliationLiveness = {
    identity: {},
    isCurrent: () =>
      playbackRestore === liveness &&
      epoch === serviceSessionEpoch &&
      isActiveProRoom() &&
      latestView.roomCode === view.roomCode &&
      latestView.generation === view.generation &&
      latestView.phase === 'idle' &&
      !latestView.localRequestPending &&
      isOwnerCurrent(),
  };
  playbackRestore = liveness;
  let retry = 0;
  const retryRestore = () => {
    observeSystemAudioTask(restore(), 'playback restoration retry');
  };
  const restore = async (): Promise<void> => {
    if (!liveness.isCurrent()) return;
    let complete = false;
    try {
      complete = await restoreYouTubePlayback!(liveness);
    } catch (error) {
      log.debug('[PRO SystemAudio] Playback restoration will retry', error);
    }
    if (!liveness.isCurrent()) return;
    if (complete) {
      onComplete();
      cancelPlaybackRestore();
      return;
    }
    // A briefly unavailable API/clock must not leave the renderer permanently
    // cued. Keep one owned retry, capped at the normal lease heartbeat interval.
    // A hidden page waits to be shown instead of retrying in the background.
    if (isPageHidden()) {
      hiddenPlaybackRestoreRetry = retryRestore;
      return;
    }
    const delay =
      PLAYBACK_RESTORE_DELAYS_MS[Math.min(retry++, PLAYBACK_RESTORE_DELAYS_MS.length - 1)];
    setManagedTimer(
      PLAYBACK_RESTORE_TIMER,
      () => {
        if (isPageHidden()) hiddenPlaybackRestoreRetry = retryRestore;
        else retryRestore();
      },
      delay,
    );
  };
  // Explicit capture stop tears down its native graph synchronously after
  // initiating release. Never restore underneath that teardown.
  queueMicrotask(() => {
    observeSystemAudioTask(restore(), 'playback restoration');
  });
}

function announceShareStart(): void {
  const roomCode = latestSnapshot?.roomCode ?? null;
  if (roomCode === null || announcedShareRoom === roomCode) return;
  announcedShareRoom = roomCode;
  broadcastSystemMessage('chat.system_audio_started_system_message');
}

/**
 * Tells the room once that this device's announced share is over, whoever
 * ended it. A room re-entered after a lost presence passes what
 * resetProSystemAudioService() returned.
 */
export function announceProSystemAudioShareEnd(roomCode = announcedShareRoom): void {
  announcedShareRoom = null;
  if (roomCode === null || roomCode !== latestSnapshot?.roomCode) return;
  // Another device's share is on by now: this line would read as its end.
  const state = controller?.getCurrentState();
  if (state?.status === 'live' && state.ownerParticipantId !== localParticipantId()) return;
  broadcastSystemMessage('chat.system_audio_stopped_system_message');
}

function onControllerState(view: ProRoomSystemAudioViewState): void {
  latestView = view;
  if (view.phase === 'live' && view.generation !== null) {
    interruptedReceiverPlayback = view.isLocalOwner
      ? null
      : { roomCode: view.roomCode, generation: view.generation };
  }
  const state = controller?.getCurrentState() ?? null;
  bus.emit(
    'pro-system-audio:state-changed',
    {
      roomCode: view.roomCode,
      initialized: view.initialized,
      phase: view.phase,
      generation: view.generation,
      ownerParticipantId: view.ownerParticipantId,
      isLocalOwner: view.isLocalOwner,
      localRequestPending: view.localRequestPending,
      canStart: view.canStart,
      canStop: view.canStop,
      claimExpiresAt: view.claimExpiresAt,
      liveExpiresAt: view.liveExpiresAt,
    },
    ownerDisplayName(state),
  );
  if (state) reconcileCoordinatorState(state);
  if (!isShareViewIdle(view)) {
    cancelPlaybackRestore();
    const pending = pendingLocalPlaybackRestore;
    const kept = pending?.recovering
      ? view.phase !== 'live' || view.isLocalOwner
      : pending?.generation === view.generation && !view.localRequestPending;
    if (!kept) pendingLocalPlaybackRestore = null;
    return;
  }
  const receiverRestore = interruptedReceiverPlayback;
  if (playbackRestore?.isCurrent()) {
    pendingLocalPlaybackRestore = null;
    return;
  }
  if (spendLocalPlaybackRestore(view)) return;
  if (
    receiverRestore?.roomCode === view.roomCode &&
    view.generation !== null &&
    view.generation >= receiverRestore.generation
  ) {
    // An initial idle snapshot is not a playback action. Only receivers that
    // actually observed this live share resume when it ends.
    resumePlaybackAfterShare(
      view,
      () => true,
      () => {
        if (interruptedReceiverPlayback === receiverRestore) interruptedReceiverPlayback = null;
      },
    );
  }
}

function onLocalLeaseLost(reason: ProRoomSystemAudioLeaseLossReason): void {
  cancelLeaseAttemptPublisherPreflight(localLeaseAttemptOwner);
  clearLocalPublicationTimers();
  retireLocalMedia({ notifyPeers: true, reason: 'superseded' });
  localPublishFlight = null;
  localPublicationId = null;
  // During the service's own release or re-acquire (an expected lease
  // transition) only the authority-loss window closes: the capture track and
  // the heartbeat-failure toast latch stay, and capture is not told.
  directAuthorityHeartbeatFailureStartedAt = null;
  if ((expectedLeaseTransitions.get(serviceSessionEpoch) ?? 0) > 0) return;
  localTrack = null;
  resetPublicationHealth();
  bus.emit('pro-system-audio:lease-lost', reason);
  // Capture's stop releases what is left of the lease and announces the end.
  // A capture that had already stopped, with its release still being retried,
  // hears nothing of this loss.
  if (!controller?.getCurrentLease()?.hasCredential) announceProSystemAudioShareEnd();
}

function onLocalLeaseAuthorityConfirmed(): void {
  // A failed heartbeat POST may have lost only its response. The controller's
  // fallback authenticated GET still proves the exact generation/owner lease,
  // so that proof resets direct's bounded authority-loss window while the
  // normal heartbeat retry continues.
  directAuthorityHeartbeatFailureStartedAt = null;
}

export function configureProSystemAudioService(
  api: ProRoomApiClient,
  restorePlayback?: (liveness: ProRoomPlaybackReconciliationLiveness) => Promise<boolean>,
  holdPlaybackRepair?: () => void,
  owePlaybackAfterFailedStart?: () => void,
): void {
  if (controller) return;
  restoreYouTubePlayback = restorePlayback ?? null;
  holdLocalSharePlaybackRepair = holdPlaybackRepair ?? null;
  controller = new ProRoomSystemAudioController(api, {
    state: onControllerState,
    localLeaseLost: onLocalLeaseLost,
    localLeaseAuthorityConfirmed: onLocalLeaseAuthorityConfirmed,
  });
  configureProSystemAudioBridge({
    beginLeaseAttempt: beginLocalProSystemAudioLeaseAttempt,
    publish: publishLocalProSystemAudio,
    release: releaseLocalProSystemAudioLease,
    restorePlaybackAfterRelease,
    holdPlaybackRepair: () => holdLocalSharePlaybackRepair?.(),
    owePlaybackAfterFailedStart,
    view: getProSystemAudioViewState,
    ownerDisplayName: getProSystemAudioOwnerDisplayName,
    isLocalOwner: isLocalProSystemAudioOwner,
    coordinatorSupportsPublishing: canPublishProSystemAudioWithCurrentCoordinator,
  });
  configureProSystemAudioDirectTransport({
    getLocalIdentity: () => {
      const participantId = localParticipantId();
      return isActiveProRoom() && participantId ? { participantId } : null;
    },
    authorizeInboundOffer: authorizeInboundDirectOffer,
    authorizeInboundSignal: authorizeInboundDirectSignal,
    onReceiverTrackReady: attachDirectCoordinatorTrack,
    onLiveRouteFallback: handleDirectRouteFallback,
    onLiveRouteStopped: handleDirectRouteStopped,
  });
}

function sessionKeyFor(snapshot: ProRoomSnapshot): string | null {
  return snapshot.status === 'active' && snapshot.viewer
    ? `${snapshot.roomCode}:${snapshot.viewer.participantId}:${snapshot.viewer.presenceIncarnationId}`
    : null;
}

export function bindProSystemAudioSession(snapshot: ProRoomSnapshot): void {
  const nextSessionKey = sessionKeyFor(snapshot);
  if (boundSessionKey !== nextSessionKey) {
    // A request issued for the previous tab incarnation must never suppress
    // the first authoritative refresh for the newly bound incarnation.
    const hadLocalActivity = Boolean(localTrack || localPublishFlight || publisherRecoveryFlight);
    const controllerWillNotifyLeaseLoss = Boolean(controller?.getCurrentLease());
    refreshFlight = null;
    queuedForcedRefresh = null;
    oversizedDirectRefreshFlight = null;
    serviceSessionEpoch += 1;
    pendingLocalPlaybackRestore = null;
    interruptedReceiverPlayback = null;
    cancelPlaybackRestore();
    cancelLeaseAttemptPublisherPreflight(localLeaseAttemptOwner);
    localLeaseAttemptOwner = null;
    expectedLeaseTransitions.clear();
    cancelPublisherRecovery();
    localPublishFlight = null;
    clearLocalPublicationTimers();
    retireLocalMedia({ notifyPeers: false });
    localTrack = null;
    localPublicationId = null;
    resetPublicationHealth();
    cleanupCoordinatorGraph();
    subscriberFailureGeneration = null;
    if (hadLocalActivity && !controllerWillNotifyLeaseLoss) {
      bus.emit('pro-system-audio:lease-lost', 'session-changed');
    }
    boundSessionKey = nextSessionKey;
  }
  latestSnapshot = snapshot;
  remoteOwnerDisplayName = null;
  controller?.bindSession(snapshot);
  checkShareRight(snapshot);
  const state = controller?.getCurrentState();
  if (state) reconcileCoordinatorState(state);
}

/** Asks the room soon, once, when a snapshot shows that this device's live share lost its right. */
function checkShareRight(snapshot: ProRoomSnapshot): void {
  if (snapshot.viewer?.capabilities.includes('playback.control')) {
    if (shareRightDoubt === 'snapshot') shareRightDoubt = null;
    return;
  }
  const lease = controller?.getCurrentLease();
  if (shareRightDoubt || !lease?.hasCredential || lease.status !== 'live') return;
  shareRightDoubt = 'snapshot';
  scheduleLeaseHeartbeat(RECOVERY_DELAY_MS);
}

/**
 * Leaving the room ends the share without a line in its chat: the channel is
 * closed. Returns the room whose chat still waits for that line, for a lost
 * presence that enters the same room again.
 */
export function resetProSystemAudioService(): string | null {
  const announcedRoom = announcedShareRoom;
  announcedShareRoom = null;
  const hadLocalActivity = Boolean(localTrack || localPublishFlight || publisherRecoveryFlight);
  const controllerWillNotifyLeaseLoss = Boolean(controller?.getCurrentLease());
  serviceSessionEpoch += 1;
  pendingLocalPlaybackRestore = null;
  interruptedReceiverPlayback = null;
  cancelPlaybackRestore();
  cancelLeaseAttemptPublisherPreflight(localLeaseAttemptOwner);
  localLeaseAttemptOwner = null;
  expectedLeaseTransitions.clear();
  cancelPublisherRecovery();
  clearLocalPublicationTimers();
  cleanupCoordinatorGraph();
  subscriberRetryAttempt = 0;
  subscriberRetryKey = null;
  retireLocalMedia({ notifyPeers: false });
  controller?.reset();
  if (hadLocalActivity && !controllerWillNotifyLeaseLoss) {
    bus.emit('pro-system-audio:lease-lost', 'reset');
  }
  latestSnapshot = null;
  latestView = idleView();
  remoteOwnerDisplayName = null;
  refreshFlight = null;
  queuedForcedRefresh = null;
  oversizedDirectRefreshFlight = null;
  localTrack = null;
  localPublicationId = null;
  localPublishFlight = null;
  boundSessionKey = null;
  resetPublicationHealth();
  subscriberFailureGeneration = null;
  return announcedRoom;
}

export function getProSystemAudioViewState(): ProRoomSystemAudioViewState {
  return {
    ...latestView,
    publication: latestView.publication ? clonePublication(latestView.publication) : null,
  };
}

export function getProSystemAudioOwnerDisplayName(): string | null {
  return ownerDisplayName(controller?.getCurrentState() ?? null);
}

export function isLocalProSystemAudioOwner(): boolean {
  return latestView.isLocalOwner;
}

function beginProSystemAudioRefresh(signal?: AbortSignal): Promise<ProRoomSystemAudioState> {
  if (!controller) return Promise.reject(new Error('PRO_SYSTEM_AUDIO_NOT_CONFIGURED'));
  if (refreshFlight) return refreshFlight;
  const flight = controller.refreshProSystemAudioState(signal).finally(() => {
    if (refreshFlight === flight) refreshFlight = null;
  });
  refreshFlight = flight;
  return flight;
}

export function refreshProSystemAudioState(
  signal?: AbortSignal,
  forceAfterCurrent = false,
): Promise<ProRoomSystemAudioState> {
  if (!controller) return Promise.reject(new Error('PRO_SYSTEM_AUDIO_NOT_CONFIGURED'));
  if (!refreshFlight || !forceAfterCurrent) return beginProSystemAudioRefresh(signal);
  if (queuedForcedRefresh) return queuedForcedRefresh;
  const epoch = serviceSessionEpoch;
  const currentFlight = refreshFlight;
  const queued = currentFlight
    .catch(() => undefined)
    .then(() => {
      if (!isServiceSessionCurrent(epoch)) throw new Error('PRO_SYSTEM_AUDIO_REFRESH_SUPERSEDED');
      return beginProSystemAudioRefresh(signal);
    })
    .finally(() => {
      if (queuedForcedRefresh === queued) queuedForcedRefresh = null;
    });
  queuedForcedRefresh = queued;
  return queued;
}

/**
 * Apply the system-audio state that every authenticated presence heartbeat
 * carries. It is the same payload GET /system-audio returns and is accepted
 * the same way, so the 15-second heartbeat backstops a lost realtime
 * invalidation and a rebuilt control channel without a separate poll.
 */
export function acceptProSystemAudioHeartbeatState(
  state: ProRoomSystemAudioState,
  snapshot: ProRoomSnapshot,
): void {
  // Only the presence incarnation this service is bound to owns the reply.
  const sessionKey = sessionKeyFor(snapshot);
  if (!controller || sessionKey === null || sessionKey !== boundSessionKey) return;
  try {
    controller.acceptHeartbeatProSystemAudioState(state);
  } catch (error) {
    log.warn('[PRO SystemAudio] Heartbeat state was not applied', error);
  }
}

export async function acquireLocalProSystemAudioLease(
  signal?: AbortSignal,
): Promise<ProRoomSystemAudioState> {
  if (!controller) throw new Error('PRO_SYSTEM_AUDIO_NOT_CONFIGURED');
  if (!canPublishProSystemAudioWithCurrentCoordinator()) {
    throw new Error('PRO_SYSTEM_AUDIO_COORDINATOR_UPDATE_REQUIRED');
  }
  if (!controller.getCurrentState()) await refreshProSystemAudioState(signal);
  try {
    const state = await controller.acquireProSystemAudioLease(signal);
    notifyMutation(state);
    return state;
  } catch (error) {
    if (
      error instanceof ProRoomSystemAudioControllerError &&
      error.code === 'OWNED_BY_ANOTHER_PARTICIPANT'
    ) {
      throw error;
    }
    await refreshProSystemAudioState(signal).catch(() => undefined);
    throw error;
  }
}

/**
 * Bind one capture-start request to the exact authenticated lease it acquires.
 * A later request supersedes cleanup ownership even when the controller
 * deduplicates both calls onto the same in-flight server grant.
 */
function beginLocalProSystemAudioLeaseAttempt(signal?: AbortSignal): ProSystemAudioLeaseAttempt {
  const activeController = controller;
  const epoch = serviceSessionEpoch;
  const token = Symbol('local-system-audio-lease-attempt');
  const existingLease = activeController?.getCurrentLease();
  cancelLeaseAttemptPublisherPreflight(localLeaseAttemptOwner);
  const owner: LocalLeaseAttemptOwner = {
    token,
    epoch,
    controller: activeController,
    // The native display picker opens after this lease attempt begins. Warm
    // only capability/TURN configuration underneath that user-controlled
    // interval. The share's held SFU fallback consumes it beside the LAN-direct
    // attempt, so a LAN success usually asks for one Realtime publisher
    // session that never carries media, using one admission of the Worker's
    // per-capability new-session limit (owner decision 2026-10-31).
    publisherPreflight: activeController ? beginProSystemAudioSfuPublisherPreflight() : null,
    identity:
      existingLease?.hasCredential && isServiceSessionCurrent(epoch)
        ? {
            epoch,
            roomCode: existingLease.roomCode,
            generation: existingLease.generation,
          }
        : null,
  };
  localLeaseAttemptOwner = owner;
  const claimedAtMs = Date.now();

  const acquire = (): Promise<ProRoomSystemAudioState> =>
    acquireLocalProSystemAudioLease(signal).then(
      (state) => {
        const lease = activeController?.getCurrentLease();
        if (
          controller === activeController &&
          isServiceSessionCurrent(epoch) &&
          lease?.hasCredential &&
          state.status !== 'idle' &&
          lease.roomCode === latestSnapshot?.roomCode &&
          lease.generation === state.generation
        ) {
          owner.identity = {
            epoch,
            roomCode: lease.roomCode,
            generation: lease.generation,
          };
        }
        return state;
      },
      (error) => {
        cancelLeaseAttemptPublisherPreflight(owner);
        throw error;
      },
    );
  const result = acquire();
  // This attempt's newest request; its release waits for that one's grant.
  let requested: Promise<unknown> = result;
  let releaseFlight: Promise<ProRoomSystemAudioState | null> | null = null;

  const confirmClaim = async (): Promise<void> => {
    const ownsAttempt = (): boolean =>
      localLeaseAttemptOwner === owner &&
      controller === activeController &&
      isServiceSessionCurrent(epoch);
    const holdsClaim = (): boolean =>
      ownsAttempt() && owner.identity !== null && isLocalLeaseCurrent(owner.identity);
    if (holdsClaim() && Date.now() - claimedAtMs < LEASE_CLAIM_RENEW_AGE_MS) return;
    if (!activeController || !ownsAttempt()) throw new Error('PRO_SYSTEM_AUDIO_LEASE_UNAVAILABLE');
    beginExpectedLeaseTransition(epoch);
    try {
      if (holdsClaim()) notifyMutation(await activeController.releaseProSystemAudioLease());
      await acquire();
      if (!holdsClaim()) throw new Error('PRO_SYSTEM_AUDIO_LEASE_UNAVAILABLE');
      // The end of the first claim dropped the preflight warmed for it.
      owner.publisherPreflight ??= beginProSystemAudioSfuPublisherPreflight();
    } finally {
      endExpectedLeaseTransition(epoch);
    }
  };

  return {
    result,
    confirmClaim: () => {
      const confirmation = confirmClaim();
      requested = confirmation;
      return confirmation;
    },
    releaseIfCurrent: () => {
      if (releaseFlight) return releaseFlight;
      releaseFlight = requested
        .then(
          () => undefined,
          () => undefined,
        )
        .then(() => releaseLocalProSystemAudioLeaseInternal(null, owner));
      return releaseFlight;
    },
  };
}

function scheduleLeaseHeartbeat(delayMs = LEASE_HEARTBEAT_MS): void {
  clearManagedTimer(LEASE_HEARTBEAT_TIMER);
  setManagedTimer(
    LEASE_HEARTBEAT_TIMER,
    () => {
      const activeController = controller;
      const lease = activeController?.getCurrentLease();
      if (!activeController || !lease?.hasCredential || lease.status !== 'live') return;
      const identity: LocalLeaseIdentity = {
        epoch: serviceSessionEpoch,
        roomCode: lease.roomCode,
        generation: lease.generation,
      };
      void activeController
        .heartbeatProSystemAudioLease()
        .then((state) => {
          if (!isLocalLeaseCurrent(identity)) return;
          resetPublicationHealth();
          notifyMutation(state);
          if (isLocalLeaseCurrent(identity) && controller?.getCurrentLease()?.status === 'live') {
            scheduleLeaseHeartbeat();
          }
        })
        .catch((error) => {
          if (!isLocalLeaseCurrent(identity)) return;
          log.warn('[PRO SystemAudio] Lease heartbeat failed', error);
          if (error instanceof ProRoomApiError && error.code === 'CAPABILITY_REQUIRED') {
            // The room's own answer, so the connection is fine.
            if (shareRightDoubt === 'refused') {
              onLocalLeaseLost('owner-lost');
              return;
            }
            shareRightDoubt = 'refused';
            scheduleLeaseHeartbeat(RECOVERY_DELAY_MS);
            return;
          }
          const current = activeController.getCurrentState();
          const currentIsDirect = Boolean(
            current?.status === 'live' &&
            current.generation === identity.generation &&
            isProRoomSystemAudioDirectPublication(current.publication),
          );
          if (currentIsDirect) {
            const nowMs = Date.now();
            directAuthorityHeartbeatFailureStartedAt ??= nowMs;
            if (
              nowMs - directAuthorityHeartbeatFailureStartedAt >=
              DIRECT_AUTHORITY_LOSS_GRACE_MS
            ) {
              log.warn(
                '[PRO SystemAudio] LAN-direct authority heartbeat grace elapsed; stopping publication',
              );
              onLocalLeaseLost('connection-lost');
              return;
            }
          } else {
            // SFU still has its fixed authoritative media deadline. Do not
            // carry a previous direct-route watchdog window across promotion.
            directAuthorityHeartbeatFailureStartedAt = null;
          }
          if (!leaseHeartbeatFailureNotified) {
            leaseHeartbeatFailureNotified = true;
            const name = ownerDisplayName(controller?.getCurrentState() ?? null) ?? 'Peer';
            bus.emit('ui:show-toast', t('system_audio.connection_unstable', { name }));
          }
          scheduleLeaseHeartbeat(RECOVERY_DELAY_MS);
        });
    },
    delayMs,
  );
}

type HeldSfuPublication =
  { ok: true; descriptor: ProSystemAudioSfuPublicationDescriptor } | { ok: false; error: unknown };

interface HeldSfuFallback {
  /** The held publish's outcome as data: it never rejects. */
  readonly outcome: Promise<HeldSfuPublication>;
  /**
   * Whether it is already lost: its publish failed (a request, or a
   * synchronous refusal), or, prepared, the transport no longer holds it (its
   * connection failed while held). False while it is still in flight, and
   * while it is prepared and held.
   */
  isLost(): boolean;
}

/**
 * Starts the share's held SFU fallback with its sender holding no track
 * (RO-20). Its outcome becomes data at once: when LAN-direct proves, nobody
 * awaits it, and a synchronous refusal cancels the preflight it would have
 * consumed. It runs under the transport's own request deadlines and has no
 * timer, retry or timing value of its own.
 */
function startHeldSfuPublication(
  track: MediaStreamTrack,
  lease: { generation: number; roomCode: string },
  preflight: ProSystemAudioSfuPublisherPreflight | null,
): HeldSfuFallback {
  let settled: HeldSfuPublication | null = null;
  const settle = (result: HeldSfuPublication): HeldSfuPublication => (settled = result);
  let outcome: Promise<HeldSfuPublication>;
  try {
    const publishing = publishProSystemAudioSfu(
      {
        track,
        generation: lease.generation,
        // Provisional, as for a promotion: the commit response replaces it
        // with the server-owned deadline (settleCanonicalSfuPublisher).
        expiresAt: Date.now() + SYSTEM_AUDIO_SHARE_LIMIT_MS,
        roomId: lease.roomCode,
        holdMedia: true,
      },
      preflight ?? undefined,
    );
    outcome = Promise.resolve(publishing).then(
      (descriptor) => settle({ ok: true, descriptor }),
      (error: unknown) => settle({ ok: false, error }),
    );
  } catch (error) {
    cancelProSystemAudioSfuPublisherPreflight(preflight);
    outcome = Promise.resolve(settle({ ok: false, error }));
  }
  return {
    outcome,
    isLost: () => {
      const result: HeldSfuPublication | null = settled;
      if (!result) return false;
      return !result.ok || !isProSystemAudioSfuPublisherHoldReady(result.descriptor);
    },
  };
}

export async function publishLocalProSystemAudio(
  track: MediaStreamTrack,
): Promise<ProRoomSystemAudioState> {
  const activeController = controller;
  if (!activeController) throw new Error('PRO_SYSTEM_AUDIO_NOT_CONFIGURED');
  if (!canPublishProSystemAudioWithCurrentCoordinator()) {
    throw new Error('PRO_SYSTEM_AUDIO_COORDINATOR_UPDATE_REQUIRED');
  }
  const lease = activeController.getCurrentLease();
  if (!lease?.hasCredential || lease.status !== 'preparing') {
    throw new Error('PRO_SYSTEM_AUDIO_LEASE_UNAVAILABLE');
  }
  if (localPublishFlight && isServiceSessionCurrent(localPublishFlight.epoch)) {
    throw new Error('PRO_SYSTEM_AUDIO_PUBLISH_IN_PROGRESS');
  }
  const epoch = serviceSessionEpoch;
  const publicationId = localPublicationId ?? crypto.randomUUID();
  const flight = {
    epoch,
    token: Symbol('local-system-audio-publish'),
    controller: activeController,
    identity: {
      epoch,
      roomCode: lease.roomCode,
      generation: lease.generation,
    },
    recoveryToken:
      publisherRecoveryFlight && ownsPublisherRecovery(publisherRecoveryFlight)
        ? publisherRecoveryFlight.token
        : null,
  };
  localPublishFlight = flight;
  localTrack = track;
  localPublicationId = publicationId;
  try {
    const directTargets = currentDirectTargets();
    const leaseAttemptOwner = localLeaseAttemptOwner;
    let sfuPreflight: ProSystemAudioSfuPublisherPreflight | null = null;
    if (
      directTargets.length > 0 &&
      leaseAttemptOwner &&
      leaseAttemptOwner.controller === activeController &&
      leaseAttemptOwner.epoch === epoch &&
      leaseAttemptOwner.identity?.roomCode === lease.roomCode &&
      leaseAttemptOwner.identity.generation === lease.generation
    ) {
      sfuPreflight = leaseAttemptOwner.publisherPreflight;
      leaseAttemptOwner.publisherPreflight = null;
    } else if (directTargets.length > 0) {
      sfuPreflight = beginProSystemAudioSfuPublisherPreflight();
    } else {
      cancelLeaseAttemptPublisherPreflight(leaseAttemptOwner);
    }
    activeLocalDirectPublicationKey = null;
    // Local discovery is an optimization. Any unsupported or isolated LAN
    // topology (a refusal, thrown or rejected, included) falls back to the
    // established SFU publication path.
    const directAttempt = (async () =>
      attemptProSystemAudioDirectPublication({
        track,
        generation: lease.generation,
        publicationId,
        targets: directTargets,
      }))().catch((error: unknown) => {
      log.debug('[PRO SystemAudio] LAN-direct probe unavailable; using SFU', error);
      return null;
    });
    // In the same turn, the share's SFU attempt starts beside it with its
    // sender holding no track (9.0.28), so a LAN-direct failure no longer
    // waits for a whole SFU publish. A share without targets has no fallback
    // to prepare: its direct publication reaches nobody else.
    const heldSfu =
      directTargets.length > 0 ? startHeldSfuPublication(track, lease, sfuPreflight) : null;
    if (heldSfu) sfuPreflight = null;
    let publication: ProRoomSystemAudioPublication | null = await directAttempt;
    if (!ownsLocalPublishFlight(flight) || !isLocalLeaseCurrent(flight.identity)) {
      cancelProSystemAudioSfuPublisherPreflight(sfuPreflight);
      throw new ProRoomSystemAudioControllerError('OPERATION_SUPERSEDED');
    }
    let releasedFallback: ProSystemAudioSfuPublicationDescriptor | null = null;
    if (!publication) {
      let descriptor: ProSystemAudioSfuPublicationDescriptor;
      // At the LAN-direct failure, a held fallback still in flight or still
      // held is this share's one post-LAN SFU attempt. One already lost (its
      // request failed, or its connection failed while held) leaves the share
      // where 9.0.27 was at this moment, so it makes 9.0.27's one ordinary
      // publish below (release owner decision 2026-10-31 under the owner's
      // delegation: 9.0.28 is not less reliable than 9.0.27). No timer or
      // retry: at most one SFU attempt follows the LAN-direct failure.
      if (heldSfu && !heldSfu.isLost()) {
        const held = await heldSfu.outcome;
        if (!ownsLocalPublishFlight(flight) || !isLocalLeaseCurrent(flight.identity)) {
          throw new ProRoomSystemAudioControllerError('OPERATION_SUPERSEDED');
        }
        // A fallback that fails after the LAN-direct failure fails the share
        // as 9.0.27's failed publish did; no further publish is started.
        if (!held.ok) throw held.error;
        // The track is attached here, before the commit, as today's commit
        // followed a publish whose sender already carried it. The transport
        // reports the publication only after the commit (below).
        await releaseProSystemAudioSfuPublisherHold(held.descriptor);
        descriptor = held.descriptor;
        releasedFallback = held.descriptor;
      } else {
        // 9.0.27's publish: a share without a held fallback, or one whose held
        // fallback was already lost (it consumed the lease preflight, so this
        // publish reads the TURN configuration itself). It reports itself
        // published before the commit, as it always did.
        const fallbackPreflight = sfuPreflight;
        sfuPreflight = null;
        try {
          descriptor = await publishProSystemAudioSfu(
            {
              track,
              generation: lease.generation,
              expiresAt: Date.now() + SYSTEM_AUDIO_SHARE_LIMIT_MS,
              roomId: lease.roomCode,
            },
            fallbackPreflight ?? undefined,
          );
        } catch (error) {
          // A teardown or successor that aborted it ends this flight as
          // superseded, as after the held publish.
          if (!ownsLocalPublishFlight(flight) || !isLocalLeaseCurrent(flight.identity)) {
            throw new ProRoomSystemAudioControllerError('OPERATION_SUPERSEDED');
          }
          throw error;
        }
      }
      publication = {
        publicationId,
        sessionId: descriptor.sessionId,
        track: { ...descriptor.track },
      };
    } else {
      // The unused fallback closes before the lan-direct commit, so its
      // session never reaches the room. Its sender never carried the track.
      if (heldSfu) stopProSystemAudioSfuPublisher();
      cancelProSystemAudioSfuPublisherPreflight(sfuPreflight);
      sfuPreflight = null;
    }
    if (!ownsLocalPublishFlight(flight) || !isLocalLeaseCurrent(flight.identity)) {
      throw new ProRoomSystemAudioControllerError('OPERATION_SUPERSEDED');
    }
    const state = await activeController.commitProSystemAudioPublication(publication);
    if (!ownsLocalPublishFlight(flight) || !isLocalLeaseCurrent(flight.identity)) {
      throw new ProRoomSystemAudioControllerError('OPERATION_SUPERSEDED');
    }
    if (state.status === 'live' && isProRoomSystemAudioSfuPublication(state.publication)) {
      // Only a committed fallback is reported published (its line and event).
      if (releasedFallback && state.publication.sessionId === releasedFallback.sessionId) {
        reportProSystemAudioSfuPublisherCommitted(releasedFallback);
      }
      settleCanonicalSfuPublisher(state);
    } else if (state.status === 'live') {
      const activationTargets = currentDirectTargets();
      const activated = await activateProSystemAudioDirectPublication({
        ownerParticipantId: state.ownerParticipantId,
        generation: state.generation,
        publicationId: state.publication.publicationId,
        targets: activationTargets,
      });
      if (!ownsLocalPublishFlight(flight) || !isLocalLeaseCurrent(flight.identity)) {
        throw new ProRoomSystemAudioControllerError('OPERATION_SUPERSEDED');
      }
      if (!activated) requestDirectPromotion('post-commit-activation-failed');
      else {
        activeLocalDirectPublicationKey = directPublicationKey(
          state.ownerParticipantId,
          state.generation,
          state.publication.publicationId,
        );
        const reconciled = await reconcileProSystemAudioDirectTargets(currentDirectTargets());
        if (!ownsLocalPublishFlight(flight) || !isLocalLeaseCurrent(flight.identity)) {
          throw new ProRoomSystemAudioControllerError('OPERATION_SUPERSEDED');
        }
        if (!reconciled) requestDirectPromotion('post-commit-target-fallback');
      }
    }
    notifyMutation(state);
    if (state.status === 'live') announceShareStart();
    // A LAN-direct share's promotion retry may already wait: it stays.
    if (state.status === 'live' && isProRoomSystemAudioSfuPublication(state.publication)) {
      clearManagedTimer(DIRECT_PROMOTION_RETRY_TIMER);
    } else {
      clearManagedTimer(PUBLISHER_RETRY_TIMER);
    }
    resetPublicationHealth();
    scheduleLeaseHeartbeat();
    return state;
  } catch (error) {
    // A superseded publish can finish after a new tab incarnation has already
    // acquired and published. Only the flight that still owns the singleton
    // SFU publisher may tear it down or release its exact lease.
    if (ownsLocalPublishFlight(flight)) {
      // A partial teardown: the promotion's state stays for the release below
      // (while this lease is still current) or for its own settling.
      retireLocalMedia({ notifyPeers: true, reason: 'fallback' }, 'promotion');
      localTrack = null;
      localPublicationId = null;
      localPublishFlight = null;
      if (isLocalLeaseCurrent(flight.identity)) {
        await releaseLocalProSystemAudioLeaseInternal(flight.recoveryToken).catch(() => undefined);
      }
    }
    throw error;
  } finally {
    if (ownsLocalPublishFlight(flight)) localPublishFlight = null;
  }
}

async function releaseLocalProSystemAudioLeaseInternal(
  preserveRecoveryToken: symbol | null,
  scopedOwner: LocalLeaseAttemptOwner | null = null,
): Promise<ProRoomSystemAudioState | null> {
  if (scopedOwner) {
    cancelLeaseAttemptPublisherPreflight(scopedOwner);
    const identity = scopedOwner.identity;
    if (
      localLeaseAttemptOwner !== scopedOwner ||
      localLeaseAttemptOwner.token !== scopedOwner.token ||
      controller !== scopedOwner.controller ||
      !isServiceSessionCurrent(scopedOwner.epoch) ||
      !identity ||
      !isLocalLeaseCurrent(identity)
    ) {
      return controller?.getCurrentState() ?? null;
    }
    // Consume cleanup ownership before any singleton timer/SFU/flight state is
    // touched. A repeated or late release of this handle is therefore a noop.
    localLeaseAttemptOwner = null;
  }
  const epoch = serviceSessionEpoch;
  const lease = controller?.getCurrentLease();
  const identity: LocalLeaseIdentity | null = lease?.hasCredential
    ? { epoch, roomCode: lease.roomCode, generation: lease.generation }
    : null;
  // Explicit release owns teardown from this point. Invalidate an unfinished
  // publish before aborting the singleton SFU publisher so its rejection
  // cannot observe itself as current and release the same lease a second time.
  if (publisherRecoveryFlight?.token !== preserveRecoveryToken) {
    // Same-session explicit stop must still receive a pending acquire grant so
    // recovery can release its exact private lease instead of stranding the
    // server-side claim until TTL.
    cancelPublisherRecovery(false);
  }
  localPublishFlight = null;
  clearLocalPublicationTimers();
  resetPublicationHealth();
  retireLocalMedia({ notifyPeers: true, reason: 'stopped' });
  localTrack = null;
  localPublicationId = null;
  if (!identity) {
    // The room ended the share before this device did.
    announceProSystemAudioShareEnd();
    return controller?.getCurrentState() ?? null;
  }
  beginExpectedLeaseTransition(epoch);
  try {
    const state = await controller!.releaseProSystemAudioLease();
    notifyMutation(state);
    if (isServiceSessionCurrent(epoch)) announceProSystemAudioShareEnd();
    return state;
  } catch (error) {
    if (!isLocalLeaseCurrent(identity)) {
      // The request belonged to a room/tab incarnation that has already been
      // superseded. Its private credential was fenced by the controller; never
      // turn that stale failure into a retry against the new incarnation.
      if (isServiceSessionCurrent(epoch)) announceProSystemAudioShareEnd();
      return controller?.getCurrentState() ?? null;
    }
    // The publication is already closed locally, but a dropped release
    // response must not strand a live owner record until its two-hour TTL.
    // Keep the controller's private credential and retry only while it still
    // identifies the same live/preparing lease.
    if (isLocalLeaseCurrent(identity)) {
      setManagedTimer(
        LEASE_RELEASE_RETRY_TIMER,
        () => {
          if (!isLocalLeaseCurrent(identity)) return;
          void releaseLocalProSystemAudioLease().catch((retryError) =>
            log.warn('[PRO SystemAudio] Lease release retry failed', retryError),
          );
        },
        RECOVERY_DELAY_MS,
      );
    }
    throw error;
  } finally {
    endExpectedLeaseTransition(epoch);
  }
}

export function releaseLocalProSystemAudioLease(): Promise<ProRoomSystemAudioState | null> {
  // Explicit stop owns the current live capture, including a generation that
  // publisher recovery may have rotated beyond its original acquire handle.
  cancelLeaseAttemptPublisherPreflight(localLeaseAttemptOwner);
  localLeaseAttemptOwner = null;
  return releaseLocalProSystemAudioLeaseInternal(null);
}

async function recoverLocalPublisher(): Promise<void> {
  const activeController = controller;
  const lease = activeController?.getCurrentLease();
  if (!activeController || publisherRecoveryFlight || !localTrack || !lease?.hasCredential) {
    return;
  }
  const epoch = serviceSessionEpoch;
  const flight: PublisherRecoveryFlight = {
    epoch,
    token: Symbol('publisher-recovery'),
    controller: activeController,
    initialLease: {
      epoch,
      roomCode: lease.roomCode,
      generation: lease.generation,
    },
    abortController: new AbortController(),
  };
  publisherRecoveryFlight = flight;
  const track = localTrack;
  const name = latestSnapshot?.viewer?.displayName ?? 'Peer';
  bus.emit('ui:show-toast', t('system_audio.connection_unstable', { name }));
  beginExpectedLeaseTransition(epoch);
  let reacquiredIdentity: LocalLeaseIdentity | null = null;
  try {
    if (!ownsPublisherRecovery(flight) || !isLocalLeaseCurrent(flight.initialLease)) return;
    const idle = await activeController.releaseProSystemAudioLease(flight.abortController.signal);
    if (!ownsPublisherRecovery(flight)) return;
    if (idle.status !== 'idle' || idle.generation < flight.initialLease.generation) {
      terminateOwnedPublisherRecovery(flight, track);
      return;
    }
    notifyMutation(idle);
    const preparing = await activeController.acquireProSystemAudioLease(
      flight.abortController.signal,
    );
    const reacquired = activeController.getCurrentLease();
    if (!ownsPublisherRecovery(flight)) {
      // A user stop can cancel recovery while the acquire response is already
      // in flight. If that response still installed only the abandoned
      // recovery lease, fence it without touching a newer local publication
      // or a capture attempt that adopted the controller's shared acquire.
      if (
        isServiceSessionCurrent(epoch) &&
        controller === activeController &&
        !localPublishFlight &&
        !localLeaseAttemptOwner &&
        reacquired?.hasCredential &&
        reacquired.roomCode === flight.initialLease.roomCode &&
        reacquired.generation === preparing.generation
      ) {
        await releaseLocalProSystemAudioLeaseInternal(null).catch((error) =>
          log.warn('[PRO SystemAudio] Failed to fence cancelled recovery lease', error),
        );
      }
      return;
    }
    if (
      !reacquired?.hasCredential ||
      reacquired.roomCode !== flight.initialLease.roomCode ||
      reacquired.generation !== preparing.generation
    ) {
      terminateOwnedPublisherRecovery(flight, track);
      return;
    }
    reacquiredIdentity = {
      epoch,
      roomCode: reacquired.roomCode,
      generation: reacquired.generation,
    };
    if (!isLocalLeaseCurrent(reacquiredIdentity)) return;
    notifyMutation(preparing);
    localPublicationId = null;
    localTrack = track;
    await publishLocalProSystemAudio(track);
  } catch (error) {
    if (!ownsPublisherRecovery(flight)) return;
    const current = activeController.getCurrentState();
    const recoveryStateStillCurrent = reacquiredIdentity
      ? isLocalLeaseCurrent(reacquiredIdentity) ||
        Boolean(current?.status === 'idle' && current.generation >= reacquiredIdentity.generation)
      : isLocalLeaseCurrent(flight.initialLease) ||
        Boolean(current?.status === 'idle' && current.generation >= flight.initialLease.generation);
    if (!recoveryStateStillCurrent) {
      terminateOwnedPublisherRecovery(flight, track);
      return;
    }
    log.warn('[PRO SystemAudio] Publisher recovery failed', error);
    localTrack = null;
    localPublicationId = null;
    await releaseLocalProSystemAudioLeaseInternal(flight.token).catch((releaseError) =>
      log.warn('[PRO SystemAudio] Failed to release after publisher recovery', releaseError),
    );
    if (ownsPublisherRecovery(flight)) {
      bus.emit('pro-system-audio:lease-lost', 'publisher-failed');
    }
  } finally {
    endExpectedLeaseTransition(epoch);
    if (publisherRecoveryFlight?.token === flight.token) publisherRecoveryFlight = null;
  }
}

export function registerProSystemAudioServiceListeners(): void {
  if (listenersRegistered) return;
  listenersRegistered = true;

  bus.on('state:room.context', () => {
    const currentContext = getState('room.context');
    if (currentContext.kind !== 'pro') {
      cleanupCoordinatorGraph();
      // A partial teardown: no timer is cleared and the SFU publisher stays.
      retireLocalMedia({ notifyPeers: false }, 'sfu-publisher');
      subscriberFailureGeneration = null;
      return;
    }
    // The room turning PRO retires a Standard SFU subscription the Standard
    // room left behind. A PRO room starts none (network.hostConn stays null,
    // so the Standard adapter refuses a READY), so a live reconcile has
    // nothing to retire (5B-OV1); a retry's cleanup still adopts.
    adoptSystemAudioReceiveRoute(COORDINATOR_ROUTE);
    const state = controller?.getCurrentState();
    if (state) reconcileCoordinatorState(state);
    // The PRO runtime owns the authoritative initial read, and every presence
    // heartbeat carries the state afterwards. Fetching here as well would
    // only race those reads.
  });

  bus.on('system-audio:force-stop', () => {
    // The guest ends the receive placeholder for good; a direct track that
    // turns up afterwards stays detached, so there is nothing left to warn about.
    clearManagedTimer(DIRECT_RECEIVE_DEADLINE_TIMER);
    // A force-stop nested in the coordinator's own start (its stopAllMedia
    // while local capture runs) leaves the reception that start begins.
    // Otherwise, while the coordinator receives a remote publication, end its
    // route as well (5B-G2, gap 4): before, the source kept sounding under an
    // idle UI and the subscription stayed open until the room reset.
    if (coordinatorBeginDepth > 0 || coordinatorSubscriptionKey === null) return;
    endCoordinatorRoute();
  });

  onProSystemAudioSfuEvent((event) => {
    if (event.type === 'subscriber-track') {
      const state = controller?.getCurrentState();
      if (state?.status !== 'live' || !descriptorMatchesPublication(event.descriptor, state)) {
        return;
      }
      const identity = captureCoordinatorPublicationIdentity(state);
      const descriptorTrack = event.descriptor.track;
      if (!identity || !descriptorTrack) return;
      void attachCoordinatorTrack(identity, descriptorTrack, event.track, event.isCurrent).catch(
        (error) => {
          if (!event.isCurrent() || !coordinatorPublicationMatches(identity)) return;
          log.warn('[PRO SystemAudio] Track attach failed', error);
          // A received RTC track is emitted once per subscription. Retire the
          // failed graph/transport so the existing retry can attach it again.
          retryCoordinatorSubscription(identity);
        },
      );
      return;
    }
    if (
      event.type === 'subscriber-state' &&
      (event.state === 'disconnected' || event.state === 'subscribed')
    ) {
      const state = controller?.getCurrentState();
      if (
        state?.status !== 'live' ||
        !event.descriptor ||
        !descriptorMatchesPublication(event.descriptor, state) ||
        state.ownerParticipantId === localParticipantId()
      ) {
        return;
      }
      const identity = captureCoordinatorPublicationIdentity(state);
      if (!identity || !coordinatorPublicationMatches(identity, state)) return;
      if (event.state === 'subscribed') {
        clearManagedTimer(SUBSCRIBER_DISCONNECT_TIMER);
        // Plays again only on a source the coordinator still has attached,
        // and only while the slot's placeholder is current (5B-G1: otherwise
        // the slot drops that source and primer and claims nothing).
        resumeSystemAudioRoute(COORDINATOR_ROUTE);
        return;
      }
      setManagedTimer(
        SUBSCRIBER_DISCONNECT_TIMER,
        () => {
          if (!coordinatorPublicationMatches(identity)) return;
          // Keep the source: a 'subscribed' on the same session resumes it.
          interruptTrustedSystemAudioReception({ deadline: 'route' });
        },
        RECOVERY_DELAY_MS,
      );
      return;
    }
    if (event.type === 'subscriber-state' && event.state === 'failed') {
      const state = controller?.getCurrentState();
      if (
        state?.status !== 'live' ||
        !event.descriptor ||
        !descriptorMatchesPublication(event.descriptor, state) ||
        state.ownerParticipantId === localParticipantId()
      ) {
        return;
      }
      const identity = captureCoordinatorPublicationIdentity(state);
      if (!identity || !coordinatorPublicationMatches(identity, state)) return;
      retryCoordinatorSubscription(identity);
      return;
    }
    if (event.type === 'subscriber-state' && event.state === 'stopped') {
      // The subscriber stopped itself at its descriptor's live budget: the
      // share's two-hour limit, promoted or not. The server ends the share at
      // that instant and the publisher's capture stops then, but this timer
      // needs no network hop, so a listener usually gets here first at the
      // normal end of every PRO SFU share that reaches its limit (and longer
      // before a late idle state). It measures the server's clock, so the
      // clock of this device cannot end a share early.
      // Since 5B-G6 (gap 12) the slot hears it: drop the source and interrupt
      // under the coordinator's own deadlines, with no notice, keeping the
      // placeholder and the publication key, so listeners show the pending
      // state until the idle state ends the reception (or the next
      // heartbeat's refused subscribe shows its notice). An interrupt, not an
      // end: only the timer read the budget, no stop signal came, and
      // the view still holds the share live; an end would need the 5B-G2
      // ended mark so a late heartbeat would not notify over an idle slot.
      // The coordinator's own stops are no expiry; each does its slot work
      // itself.
      const state = controller?.getCurrentState();
      if (
        state?.status !== 'live' ||
        !event.descriptor ||
        event.expired !== true ||
        !descriptorMatchesPublication(event.descriptor, state) ||
        state.ownerParticipantId === localParticipantId()
      ) {
        return;
      }
      const identity = captureCoordinatorPublicationIdentity(state);
      if (!identity || !coordinatorPublicationMatches(identity, state)) return;
      const key = coordinatorPublicationKey(identity);
      if (coordinatorSubscriptionKey !== key || coordinatorEndedKey === key) return;
      clearManagedTimer(SUBSCRIBER_DISCONNECT_TIMER);
      detachSystemAudioRoute(COORDINATOR_ROUTE);
      interruptTrustedSystemAudioReception({ deadline: 'route' });
      return;
    }
    if (event.type === 'publisher-state' && event.state === 'published') {
      if (
        event.descriptor &&
        failedSfuPublisherSessionId !== null &&
        failedSfuPublisherSessionId !== event.descriptor.sessionId
      ) {
        failedSfuPublisherSessionId = null;
        clearManagedTimer(PUBLISHER_RETRY_TIMER);
      }
      return;
    }
    if (event.type === 'publisher-state' && event.state === 'failed') {
      const state = controller?.getCurrentState();
      const descriptorMatchesCurrent = Boolean(
        event.descriptor &&
        state?.status === 'live' &&
        isProRoomSystemAudioSfuPublication(state.publication) &&
        descriptorMatchesPublication(event.descriptor, state),
      );
      const currentIsLocalSfuPublisher = Boolean(
        state?.status === 'live' &&
        state.ownerParticipantId === localParticipantId() &&
        isProRoomSystemAudioSfuPublication(state.publication),
      );
      if (
        !localPublishFlight &&
        !directPromotionFlight &&
        !(state?.status === 'live' && isProRoomSystemAudioDirectPublication(state.publication)) &&
        !descriptorMatchesCurrent &&
        !currentIsLocalSfuPublisher
      ) {
        return;
      }
      if (event.descriptor) {
        failedSfuPublisherSessionId = event.descriptor.sessionId;
        scheduleFailedSfuPublisherRecheck(event.descriptor.sessionId);
        return;
      }
      if (
        localPublishFlight ||
        directPromotionFlight ||
        (state?.status === 'live' && isProRoomSystemAudioDirectPublication(state.publication))
      ) {
        clearManagedTimer(PUBLISHER_RETRY_TIMER);
        return;
      }
      setManagedTimer(PUBLISHER_RETRY_TIMER, () => recoverLocalPublisher(), RECOVERY_DELAY_MS);
    }
  });
}

/** @internal The share hold tests take their waiting time from this. */
export { PLAYBACK_RESTORE_DELAYS_MS as playbackRestoreDelaysMsForTests };
