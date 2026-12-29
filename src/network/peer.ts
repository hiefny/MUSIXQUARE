/**
 * MUSIXQUARE — WebRTC Transport Coordinator
 *
 * Orchestrates: network initialization, transport event wiring, session cleanup.
 * Re-exports public API from peer-state.ts, host.ts, guest.ts so that
 * external imports from '../network/peer.ts' continue to work unchanged.
 */

import { log } from '../core/log.ts';
import { t } from '../i18n/index.ts';
import { APP_UPDATE_REQUIRED_ERROR_TYPE } from '../../cloudflare/app-build-floor-contract.ts';
import { bus } from '../core/events.ts';
import { getState, setState, batchSetState, createInitialState } from '../core/state.ts';
import { scheduleDocumentReload } from '../core/session-reset.ts';
import { forgetJoinedRoom, isRoomStartCode, returnToRoomStart } from '../core/navigation.ts';
import { deactivateNoSleep } from '../core/wake-lock.ts';
import { showDialog } from '../ui/dialog.ts';
import { MAX_GUEST_SLOTS, SIGNALING_RECONNECT_ADMISSION_TIMEOUT_MS } from '../core/constants.ts';
import { clearAllManagedTimers, clearManagedTimer, setManagedTimer } from '../core/timers.ts';
import { stopWorkerTimer } from './sync-worker.ts';
import type { DataConnection, AnyProtocolMsg, PeerInstance } from '../types/index.ts';
import { getRuntimeTransportConfig } from './transport/config.ts';
import { createTransportPeer, type TransportPeerOptions } from './transport/index.ts';
import { prepareRoomSessionFeatures } from './room-session-feature-loader.ts';
import type { TransportBackgroundRecoveryResult } from './transport/types.ts';
import { setPlaybackIdle } from '../player/ownership.ts';
import { requestProRoomLeave } from '../pro-room/lifecycle-hook.ts';
import { isProRoomCode } from '../pro-room/room-code.ts';
import { requestProRoomTransportRecovery } from '../pro-room/transport-recovery.ts';
import { resetGuestSystemAudioShareRoute } from './system-audio-delivery.ts';
import { requestStandardRoomAccountAssertion } from '../account/room-identity.ts';
import { clearCurrentAccountLoginReturn } from '../account/login-return.ts';
import {
  acceptStandardRoomAccountAuthorityIdentity,
  getRoomContext,
  isCoordinator,
  isStandardRoomOpenHere,
  isStandardRoomMember,
} from '../rooms/authority.ts';
import {
  getStandardRoomTurnCredentials,
  prepareStandardRoomNetworkRouteRetry,
} from './standard-room-prerequisites.ts';
import {
  canRecoverSignalingInPlace,
  publishSignalingExhausted,
  publishSignalingExpired,
  publishSignalingReconnectAttempt,
  publishSignalingRecovered,
  resetSignalingHealth,
  SIGNALING_HINT_RETRY_MAX_MS,
  SIGNALING_RECOVERY_BACKOFF_MS,
  SIGNALING_RECOVERY_MAX_ATTEMPTS,
  SIGNALING_SLOW_RETRY_MAX_MS,
  SIGNALING_SLOW_RETRY_MIN_MS,
} from './signaling-health.ts';

// ─── Sub-module imports (only names used locally in this file) ───────

import {
  getPeer,
  setPeer,
  generateSessionCode,
  broadcast,
  broadcastExcept,
  broadcastHostIdentity,
  cancelConnectionTypeWaiters,
} from './peer-state.ts';

import { handleHostIncomingConnection } from './host.ts';
import {
  endFailedGuestJoin,
  setInitNetwork,
  initGuestProtocolHandlers,
  invalidateGuestJoinAttempt,
} from './guest.ts';
import { keepLinkCloseForNextPage } from './last-link-close.ts';

// ─── Re-exports (preserves external import surface) ─────────────────

export {
  broadcast,
  broadcastDeviceList,
  safeSend,
  sendToHost,
  canSendFileTo,
  filterEligiblePeers,
  isRemoteGuest,
  waitForGuestConnectionType,
} from './peer-state.ts';

export { joinSession } from './guest.ts';

type SystemAudioCallType = 'system-audio-stereo';

type IncomingMediaConnection = {
  peer?: string;
  metadata?: Record<string, unknown>;
  close: () => void;
};

const DEFAULT_PEER_OPEN_TIMEOUT_MS = 15_000;
const MAX_PEER_OPEN_TIMEOUT_MS = 25_000;

function isSystemAudioCallType(type: unknown): type is SystemAudioCallType {
  return type === 'system-audio-stereo';
}

export function isTrustedSystemAudioMediaCall(mediaConn: {
  peer?: string;
  metadata?: Record<string, unknown>;
}): boolean {
  if (!isSystemAudioCallType(mediaConn.metadata?.type)) return false;

  const hostConn = getState('network.hostConn');
  return !!hostConn && typeof mediaConn.peer === 'string' && mediaConn.peer === hostConn.peer;
}

function closeIncomingMediaCall(mediaConn: IncomingMediaConnection): void {
  try {
    mediaConn.close();
  } catch {
    /* noop */
  }
}

// ─── TURN Config Helpers ────────────────────────────────────────────

interface NetworkInitOwner {
  epoch: number;
  requestedId: string | null;
  controller: AbortController;
  peer: PeerInstance | null;
  peerOpenSettled: boolean;
  initSettled: boolean;
  deferredRtcConfigurationPending: boolean;
  peerReadyPublished: boolean;
  deferredRtcConfigurationError: unknown | null;
}

let _networkInitEpoch = 0;
let _activeNetworkInit: NetworkInitOwner | null = null;

function createNetworkInitCancelledError(cause?: unknown): Error {
  return cause === undefined
    ? new Error('NETWORK_INIT_CANCELLED')
    : new Error('NETWORK_INIT_CANCELLED', { cause });
}

function beginNetworkInit(requestedId: string | null): NetworkInitOwner {
  // A second setup attempt owns the singleton transport from this point on.
  // Abort is synchronous, so an older peer-open waiter settles before the new
  // attempt installs its own page-global timeout.
  _activeNetworkInit?.controller.abort();

  const owner: NetworkInitOwner = {
    epoch: ++_networkInitEpoch,
    requestedId,
    controller: new AbortController(),
    peer: null,
    peerOpenSettled: false,
    initSettled: false,
    deferredRtcConfigurationPending: false,
    peerReadyPublished: false,
    deferredRtcConfigurationError: null,
  };
  _activeNetworkInit = owner;
  return owner;
}

function invalidateNetworkInit(): void {
  _networkInitEpoch++;
  _activeNetworkInit?.controller.abort();
  _activeNetworkInit = null;
}

function isNetworkInitStillActive(owner: NetworkInitOwner): boolean {
  if (
    owner.controller.signal.aborted ||
    owner.epoch !== _networkInitEpoch ||
    _activeNetworkInit !== owner
  ) {
    return false;
  }

  const appRole = getState('network.appRole');
  if (owner.requestedId) return appRole === 'host';
  return appRole === 'guest' && getState('network.isConnecting');
}

function assertNetworkInitStillActive(owner: NetworkInitOwner): void {
  if (!isNetworkInitStillActive(owner)) {
    throw createNetworkInitCancelledError();
  }
}

function releaseSettledNetworkInitOwner(owner: NetworkInitOwner): void {
  if (owner.initSettled && !owner.deferredRtcConfigurationPending && _activeNetworkInit === owner) {
    _activeNetworkInit = null;
  }
}

async function settleDeferredHostRtcConfiguration(
  owner: NetworkInitOwner,
  peer: PeerInstance,
  setRtcConfiguration: (configuration: RTCConfiguration, expiresAt?: number) => void,
  baseIceServers: RTCIceServer[],
  turnCredentialsRequest: ReturnType<typeof getStandardRoomTurnCredentials>,
): Promise<void> {
  try {
    let turnCredentials = null;
    try {
      turnCredentials = await turnCredentialsRequest;
    } catch (error) {
      if (!isNetworkInitStillActive(owner) || getPeer() !== peer || peer.destroyed) return;
      log.warn(
        `[Network] TURN config request rejected; continuing with STUN only: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }

    if (!isNetworkInitStillActive(owner) || getPeer() !== peer || peer.destroyed) return;

    const iceServers = [...baseIceServers];
    if (turnCredentials) {
      iceServers.push(...turnCredentials.iceServers);
      log.info(
        `[Network] TURN ICE servers loaded (${turnCredentials.provider}) via ${turnCredentials.source}`,
      );
    } else {
      log.warn(
        '[Network] TURN config unavailable -- STUN only (P2P will likely fail behind symmetric NAT)',
      );
    }

    const configuration: RTCConfiguration = { iceServers, bundlePolicy: 'max-bundle' };
    setRtcConfiguration(configuration, turnCredentials?.expiresAt);
  } catch (error) {
    if (!isNetworkInitStillActive(owner) || getPeer() !== peer || peer.destroyed) return;
    owner.deferredRtcConfigurationError = error;
    if (!owner.peerReadyPublished) {
      owner.controller.abort(error);
      return;
    }

    log.error('[Network] Failed to release the deferred RTC configuration gate', error);
    if (getPeer() === peer) setPeer(null);
    try {
      if (!peer.destroyed) peer.destroy();
    } catch {
      /* noop */
    }
    bus.emit('network:error', error);
  } finally {
    owner.deferredRtcConfigurationPending = false;
    releaseSettledNetworkInitOwner(owner);
  }
}

function waitForPeerOpen(peer: PeerInstance, owner: NetworkInitOwner): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    let settled = false;
    const cleanup = () => {
      clearManagedTimer('peer-open-timeout');
      owner.controller.signal.removeEventListener('abort', onAbort);
      peer.off('open', onOpen);
      peer.off('error', onError);
    };
    const settleError = (err: unknown) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(err);
    };
    const onOpen = (id: string) => {
      if (settled) return;
      if (!isNetworkInitStillActive(owner) || getPeer() !== peer) {
        settleError(createNetworkInitCancelledError());
        return;
      }
      // From this exact event onward, setupPeerEvents owns subsequent peer
      // errors. Before it, the init promise is the single error owner.
      owner.peerOpenSettled = true;
      settled = true;
      cleanup();
      resolve(id);
    };
    const onError = (err: unknown) => settleError(err);
    const onAbort = () => settleError(createNetworkInitCancelledError());

    peer.on('open', onOpen);
    peer.on('error', onError);
    owner.controller.signal.addEventListener('abort', onAbort, { once: true });

    // A transport may be locally ready before initNetwork attaches this
    // waiter. The facade must tolerate either timing so setup never waits
    // forever.
    if (peer.open && peer.id) {
      onOpen(peer.id);
      return;
    }
    if (!isNetworkInitStillActive(owner)) {
      onAbort();
      return;
    }

    const recommendation = peer.recommendedPeerOpenTimeoutMs;
    const timeoutMs =
      typeof recommendation === 'number' && Number.isFinite(recommendation)
        ? Math.min(
            MAX_PEER_OPEN_TIMEOUT_MS,
            Math.max(DEFAULT_PEER_OPEN_TIMEOUT_MS, Math.trunc(recommendation)),
          )
        : DEFAULT_PEER_OPEN_TIMEOUT_MS;
    setManagedTimer('peer-open-timeout', () => onError(new Error('PEER_OPEN_TIMEOUT')), timeoutMs);
  });
}

// ─── Network Initialization ─────────────────────────────────────────

async function renewRoomRtcConfiguration(signal: AbortSignal) {
  const credentials = await getStandardRoomTurnCredentials(signal);
  if (!credentials) return null;
  return {
    configuration: {
      iceServers: [
        { urls: 'stun:stun.l.google.com:19302' },
        { urls: 'stun:stun.cloudflare.com:3478' },
        ...credentials.iceServers,
      ],
      bundlePolicy: 'max-bundle' as const,
    },
    expiresAt: credentials.expiresAt,
  };
}

/**
 * Initialize the configured WebRTC transport with optional requested ID.
 * Returns the assigned peer ID.
 */
async function initNetwork(requestedId: string | null = null): Promise<string> {
  bindBrowserConnectivityRecovery();
  // A guest's frozen system-audio share route belongs to one transport
  // generation, even if the room code or peer IDs happen to be reused.
  resetGuestSystemAudioShareRoute();
  const owner = beginNetworkInit(requestedId);
  // A new admission owns fresh health; terminal expiry belongs only to its predecessor.
  resetSignalingHealth();
  let ownedPeer: PeerInstance | null = null;

  // Clean up existing peer instance
  const oldPeer = getPeer();
  if (oldPeer) {
    // Revoke singleton ownership before destroy(), since some adapters emit
    // error/disconnected synchronously while being torn down.
    setPeer(null);
    try {
      oldPeer.destroy();
    } catch {
      /* noop */
    }
  }

  try {
    // The deferred room listener graph must be ready before signaling can
    // deliver media calls or protocol frames. This await is the fail-closed
    // race boundary for interactive, direct API, and autojoin use.
    try {
      await prepareRoomSessionFeatures(owner.controller.signal);
    } catch (error) {
      // Translate caller cancellation to the stable setup contract while
      // preserving a real terminal chunk failure for the reload UI.
      assertNetworkInitStillActive(owner);
      throw error;
    }
    assertNetworkInitStillActive(owner);

    // ICE servers: STUN always, TURN via the Cloudflare app Worker.
    const isE2eBuild = import.meta.env.MODE === 'e2e';
    const iceServers: RTCIceServer[] = isE2eBuild
      ? []
      : [{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'stun:stun.cloudflare.com:3478' }];

    const transportConfig = getRuntimeTransportConfig();
    const canClaimWhileTurnLoads =
      !isE2eBuild && requestedId !== null && transportConfig.provider === 'cloudflare';
    const turnCredentialsRequest = isE2eBuild
      ? Promise.resolve(null)
      : getStandardRoomTurnCredentials(owner.controller.signal);
    const rtcConfigurationProvider = isE2eBuild ? undefined : renewRoomRtcConfiguration;

    if (canClaimWhileTurnLoads) {
      // Claim the random room at the signaling edge while capability/TURN is
      // loading. The transport gate below prevents even a guessed-code offer
      // from constructing RTCPeerConnection with the provisional STUN list.
      void turnCredentialsRequest.catch(() => undefined);
      const peerOpts: TransportPeerOptions = {
        debug: 2,
        provider: transportConfig.provider,
        signalingUrl: transportConfig.signalingUrl,
        signalingFallbackUrl: transportConfig.signalingFallbackUrl,
        peerJsServer: transportConfig.peerJsServer,
        config: {
          iceServers: [...iceServers],
          bundlePolicy: 'max-bundle',
        },
        deferRtcUntilConfigured: true,
        rtcConfigurationProvider,
        prepareNetworkRouteRetry: prepareStandardRoomNetworkRouteRetry,
        standardRoomAssertionProvider: requestStandardRoomAccountAssertion,
      };

      assertNetworkInitStillActive(owner);
      log.info(`[Network] Initializing ${transportConfig.provider} transport`);
      const newPeer = await createTransportPeer(requestedId, peerOpts);
      ownedPeer = newPeer;
      assertNetworkInitStillActive(owner);
      owner.peer = newPeer;
      setPeer(newPeer);
      setupPeerEvents(newPeer);

      const setRtcConfiguration = newPeer.setRtcConfiguration?.bind(newPeer);
      if (!setRtcConfiguration) {
        throw new Error('RTC_CONFIGURATION_GATE_UNAVAILABLE');
      }

      const peerOpenRequest = waitForPeerOpen(newPeer, owner);
      owner.deferredRtcConfigurationPending = true;
      settleDeferredHostRtcConfiguration(
        owner,
        newPeer,
        setRtcConfiguration,
        iceServers,
        turnCredentialsRequest,
      ).catch((error) => {
        log.error('[Network] Deferred RTC configuration escaped its boundary', error);
      });
      const id = await peerOpenRequest;

      assertNetworkInitStillActive(owner);
      if (getPeer() !== newPeer || !newPeer.open || newPeer.destroyed || newPeer.disconnected) {
        throw new Error('PEER_NOT_OPEN_AFTER_PREREQUISITES');
      }
      if (owner.deferredRtcConfigurationError) {
        throw owner.deferredRtcConfigurationError;
      }
      // The invite code proves only that the edge accepted this exact host
      // signaling identity. TURN continues in the owned background task; the
      // transport gate keeps guessed-code offers from constructing RTC until
      // either TURN or the explicit STUN fallback has been installed.
      owner.peerReadyPublished = true;
      setState('network.myId', id);
      log.info('[Network] Peer opened:', id);
      bus.emit('network:peer-ready', id);
      return id;
    }

    assertNetworkInitStillActive(owner);
    const turnCredentials = await turnCredentialsRequest;
    assertNetworkInitStillActive(owner);
    if (turnCredentials) {
      iceServers.push(...turnCredentials.iceServers);
      log.info(
        `[Network] TURN ICE servers loaded (${turnCredentials.provider}) via ${turnCredentials.source}`,
      );
    } else {
      log.warn(
        '[Network] TURN config unavailable. STUN only (P2P will likely fail behind symmetric NAT)',
      );
    }

    const peerOpts: TransportPeerOptions = {
      debug: 2,
      provider: transportConfig.provider,
      signalingUrl: transportConfig.signalingUrl,
      peerJsServer: transportConfig.peerJsServer,
      config: {
        iceServers,
        bundlePolicy: 'max-bundle',
      },
      rtcConfigurationExpiresAt: turnCredentials?.expiresAt,
      rtcConfigurationProvider,
      ...(transportConfig.provider === 'cloudflare'
        ? {
            signalingFallbackUrl: transportConfig.signalingFallbackUrl,
            prepareNetworkRouteRetry: prepareStandardRoomNetworkRouteRetry,
          }
        : {}),
      standardRoomAssertionProvider: requestStandardRoomAccountAssertion,
    };

    assertNetworkInitStillActive(owner);
    log.info(`[Network] Initializing ${transportConfig.provider} transport`);
    const newPeer = await createTransportPeer(requestedId, peerOpts);
    ownedPeer = newPeer;
    assertNetworkInitStillActive(owner);
    owner.peer = newPeer;
    setPeer(newPeer);
    setupPeerEvents(newPeer);

    // Cancellation owns an explicit rejection path: destroy() is not required
    // to emit an error, and setup cancellation also clears the timeout.
    const id = await waitForPeerOpen(newPeer, owner);

    assertNetworkInitStillActive(owner);
    setState('network.myId', id);
    log.info('[Network] Peer opened:', id);
    bus.emit('network:peer-ready', id);
    return id;
  } catch (error) {
    // Settle both the peer-open waiter and any owned deferred RTC task. The
    // page-scoped TURN fetch may continue for reuse, but this peer can no
    // longer consume its result.
    owner.controller.abort(error);
    if (ownedPeer && getPeer() === ownedPeer) setPeer(null);
    try {
      if (ownedPeer && !ownedPeer.destroyed) ownedPeer.destroy();
    } catch {
      /* noop */
    }
    throw error;
  } finally {
    owner.initSettled = true;
    releaseSettledNetworkInitOwner(owner);
  }
}

// Inject initNetwork into guest.ts (late binding to avoid circular dep)
setInitNetwork(initNetwork);

// ─── Session Code ───────────────────────────────────────────────────

/**
 * Create a host session with a short 6-digit code.
 * Retries up to maxAttempts if ID is taken.
 */
export async function createHostSessionWithShortCode(maxAttempts = 12): Promise<string> {
  for (let i = 0; i < maxAttempts; i++) {
    const code = generateSessionCode();
    try {
      await initNetwork(code);
      return code;
    } catch (err) {
      if (err && typeof err === 'object' && (err as Record<string, unknown>).type === 'id-taken') {
        continue;
      }
      throw err;
    }
  }
  throw new Error('SESSION_CODE_UNAVAILABLE');
}

// ─── Transport Event Setup ──────────────────────────────────────────

// ─── Signaling Reconnect ────────────────────────────────────────────
//
// Some transports do not auto-reconnect to their signaling server when the
// WebSocket drops — the application has to call reconnect() manually. Without this,
// a brief network blip leaves the peer stuck disconnected: existing data
// channels keep working (they're direct WebRTC) but new peers can't join
// because the signaling handshake is unavailable.
//
// We retry with exponential backoff. Each retry checks `peer.disconnected`
// before calling reconnect() — if a prior attempt already succeeded (or
// the user left the session), we bail and reset the counter.
//
// Backoff total: 1+2+4+8+15 = 30s across 5 attempts (SIGNALING_RECOVERY_BACKOFF_MS
// in signaling-health.ts), plus the time the last attempt may take to be
// admitted. After that an active, recoverable room keeps its existing
// channels/media and exposes the failed signaling state in Connect, and a
// Standard room goes on trying quietly every 30 to 60 s: a line that returns
// while the page stays visible gives the browser nothing to report.
// A guest with no surviving room surface still falls through to the
// lost-session dialog below.
let _reconnectAttempts = 0;
/** A refusal no later attempt can turn: another room has the code, or this build is too old. */
let _signalingReconnectRefused = false;
const MAX_RECONNECT_ATTEMPTS = SIGNALING_RECOVERY_MAX_ATTEMPTS;
let _browserConnectivityRecoveryBound = false;

/** The transport owns the admission terminal reason; this owner cancels its retry work. */
function stopExpiredSignalingRecovery(peer: PeerInstance): boolean {
  if (
    getPeer() !== peer ||
    getRoomContext().kind !== 'standard' ||
    peer.getSignalingRecoveryBlockReason?.() !== 'room-expired'
  ) {
    return false;
  }
  clearManagedTimer('peer-signaling-reconnect');
  clearManagedTimer('peer-disconnect-grace');
  _reconnectAttempts = 0;
  publishSignalingExpired();
  return true;
}

function bindBrowserConnectivityRecovery(): void {
  if (_browserConnectivityRecoveryBound || typeof window === 'undefined') return;
  _browserConnectivityRecoveryBound = true;

  window.addEventListener('offline', () => {
    if (!isStandardRoomOpenHere()) return;
    const peer = getPeer();
    if (!peer || peer.destroyed) return;
    if (stopExpiredSignalingRecovery(peer)) return;
    if (peer.markSignalingUnavailable?.()) {
      log.warn('[Transport] Browser reported offline; host signaling recovery started');
    }
  });

  window.addEventListener('online', () => {
    const peer = getPeer();
    if (!peer || peer.destroyed) return;
    if (!isStandardRoomOpenHere()) {
      resumeExhaustedGuestSignaling(peer);
      return;
    }
    const health = getState('network.signalingHealth').status;
    if (!peer.disconnected && health !== 'exhausted') return;

    clearManagedTimer('peer-signaling-reconnect');
    retryPeerSignalingConnection();
  });
}

function performScheduledPeerReconnect(expectedPeer: PeerInstance): void {
  const peer = getPeer();
  if (peer !== expectedPeer) return;
  if (stopExpiredSignalingRecovery(peer)) return;
  if (peer.destroyed) {
    _reconnectAttempts = 0;
    return;
  }
  if (!peer.disconnected) {
    log.info('[Transport] Already reconnected before scheduled attempt');
    publishSignalingRecovered();
    _reconnectAttempts = 0;
    return;
  }

  log.info(`[Transport] Calling reconnect() (attempt ${_reconnectAttempts})`);
  try {
    peer.reconnect?.();
  } catch (error) {
    log.warn('[Transport] reconnect() threw:', (error as Error)?.message ?? error);
  }
  // Check after the next backoff window. If reconnect() succeeded, this sees
  // !peer.disconnected and resets the counter. The last attempt has no next
  // window: it is over only when its admission limit has passed.
  if (_reconnectAttempts >= MAX_RECONNECT_ATTEMPTS && peer.disconnected && !peer.destroyed) {
    if (stopExpiredSignalingRecovery(peer)) return;
    armSignalingReconnect(peer, attemptPeerReconnect, SIGNALING_RECONNECT_ADMISSION_TIMEOUT_MS);
    return;
  }
  attemptPeerReconnect();
}

function armSignalingReconnect(peer: PeerInstance, run: () => void, delay: number): void {
  setManagedTimer(
    'peer-signaling-reconnect',
    () => {
      // This timer belongs to the peer generation that scheduled it. A newer
      // init can replace the singleton before the backoff expires; never let
      // the old generation reconnect or reset counters for its successor.
      if (getPeer() !== peer) return;
      if (peer.destroyed) {
        _reconnectAttempts = 0;
        return;
      }
      run();
    },
    delay,
  );
}

function attemptPeerReconnect(): void {
  const peer = getPeer();
  if (!peer || peer.destroyed) {
    _reconnectAttempts = 0;
    return;
  }
  if (stopExpiredSignalingRecovery(peer)) return;
  if (!peer.disconnected) {
    if (_reconnectAttempts > 0) {
      log.info('[Transport] Signaling reconnected');
      publishSignalingRecovered();
    }
    _reconnectAttempts = 0;
    return;
  }
  if (_reconnectAttempts >= MAX_RECONNECT_ATTEMPTS) {
    log.warn(
      `[Transport] Signaling reconnect failed ${MAX_RECONNECT_ATTEMPTS} times. New peers can't join until it returns`,
    );
    publishSignalingExhausted(MAX_RECONNECT_ATTEMPTS);
    scheduleSlowSignalingRetry(peer);
    return;
  }

  const delay =
    SIGNALING_RECOVERY_BACKOFF_MS[_reconnectAttempts] ??
    SIGNALING_RECOVERY_BACKOFF_MS[SIGNALING_RECOVERY_BACKOFF_MS.length - 1];
  _reconnectAttempts++;
  publishSignalingReconnectAttempt(_reconnectAttempts, MAX_RECONNECT_ATTEMPTS);
  log.info(
    `[Transport] Scheduling signaling reconnect attempt ${_reconnectAttempts}/${MAX_RECONNECT_ATTEMPTS} in ${delay}ms`,
  );

  armSignalingReconnect(
    peer,
    () => {
      performScheduledPeerReconnect(peer);
    },
    delay,
  );
}

function canRetrySignalingSlowly(): boolean {
  if (_signalingReconnectRefused) return false;
  if (isStandardRoomOpenHere()) return true;
  return isStandardRoomMember() && getState('network.hostConn')?.open === true;
}

function scheduleSlowSignalingRetry(
  peer: PeerInstance,
  delay = SIGNALING_SLOW_RETRY_MIN_MS +
    Math.random() * (SIGNALING_SLOW_RETRY_MAX_MS - SIGNALING_SLOW_RETRY_MIN_MS),
): void {
  if (!canRetrySignalingSlowly()) return;
  armSignalingReconnect(peer, () => retrySignalingSlowly(peer), delay);
}

/** One attempt outside the budget: the published state stays 'exhausted' until it succeeds. */
function retrySignalingSlowly(peer: PeerInstance): void {
  if (stopExpiredSignalingRecovery(peer)) return;
  if (!peer.disconnected) {
    _reconnectAttempts = 0;
    publishSignalingRecovered();
    return;
  }
  if (!canRetrySignalingSlowly()) return;
  try {
    peer.reconnect?.();
  } catch (error) {
    log.warn('[Transport] reconnect() threw:', (error as Error)?.message ?? error);
  }
  scheduleSlowSignalingRetry(peer);
}

/** The host retries at once on a browser hint; its participants spread theirs out. */
function resumeExhaustedGuestSignaling(peer: PeerInstance): void {
  if (!isStandardRoomMember() || !peer.disconnected) return;
  if (getState('network.signalingHealth').status !== 'exhausted') return;
  scheduleSlowSignalingRetry(peer, Math.random() * SIGNALING_HINT_RETRY_MAX_MS);
}

/**
 * Restart bounded signaling recovery after a user retry or browser recovery hint.
 * Existing data channels and local media remain untouched.
 */
export function retryPeerSignalingConnection(): boolean {
  const peer = getPeer();
  if (
    !peer ||
    peer.destroyed ||
    (!getState('setup.sessionStarted') && !isStandardRoomOpenHere()) ||
    getState('room.context').kind !== 'standard'
  ) {
    return false;
  }
  if (stopExpiredSignalingRecovery(peer)) return false;
  if (!peer.disconnected) {
    publishSignalingRecovered();
    return true;
  }

  clearManagedTimer('peer-signaling-reconnect');
  _signalingReconnectRefused = false;
  _reconnectAttempts = 1;
  publishSignalingReconnectAttempt(_reconnectAttempts, MAX_RECONNECT_ATTEMPTS);
  performScheduledPeerReconnect(peer);
  return true;
}

function schedulePeerDisconnectGrace(peer: PeerInstance): void {
  setManagedTimer(
    'peer-disconnect-grace',
    () => {
      const currentPeer = getPeer();
      // Scope the grace period to the peer whose disconnect created it.
      // A replacement peer must be evaluated only by its own events.
      if (currentPeer !== peer || peer.destroyed || !peer.disconnected) return;
      if (stopExpiredSignalingRecovery(peer)) return;

      // Skip the dialog if we still have a working channel. The session
      // is functional even without signaling (no new peers can join, but
      // sync/playback for existing peers continues normally).
      const role = getState('network.appRole');
      if (role !== 'host' && role !== 'guest') return;
      if (role === 'host') {
        const peers = getState('network.connectedPeers') || [];
        const hasLive = peers.some((p) => (p.conn as DataConnection)?.open);
        if (hasLive) {
          log.info(
            '[Transport] Signaling disconnected but host has live data channels; skipping dialog',
          );
          return;
        }
      } else if (role === 'guest') {
        const hostConn = getState('network.hostConn');
        if (hostConn?.open) {
          log.info(
            '[Transport] Signaling disconnected but guest hostConn still open; skipping dialog',
          );
          return;
        }
      }

      if (getRoomContext().kind === 'standard' && canRecoverSignalingInPlace()) {
        log.info(
          '[Transport] Standard room can recover signaling in place; skipping lost-session dialog',
        );
        return;
      }

      if (requestProRoomTransportRecovery()) {
        log.info('[Transport] PRO signaling is unavailable; topology recovery requested');
        return;
      }

      // No data channel or local media survived, so this is a full session
      // loss rather than the partial signaling state shown in Connect.
      if (role === 'guest') {
        bus.emit('system-audio:force-stop');
        bus.emit('player:stop-all-media', { cancelInFlight: true, clearBuffer: true });
      }
      resetSignalingHealth();
      // [Go back | Restart], like the guest's host-disconnected dialog in
      // setup.ts. Go back and Back leave for the home screen. Restart returns
      // a guest to its room's start screen, where Start joins again; anyone
      // else, or a guest without a valid code, reloads into a new session.
      // The body says which (owner decision 2026-10-29): the code that picks
      // it is the one Restart uses.
      const code = role === 'guest' ? getState('network.lastJoinCode') : '';
      showDialog({
        title: t('network.disconnected'),
        message: t(
          isRoomStartCode(code) ? 'dialog.session_lost_guest_msg' : 'dialog.session_lost_msg',
        ),
        buttonText: t('dialog.session_lost_btn'),
        secondaryText: t('dialog.go_back'),
      })
        .then((res) => {
          if (res.action === 'ok') {
            const returned = returnToRoomStart(code, {
              message: t('dialog.refreshing_session'),
              reconnect: true,
              fallback: () => scheduleDocumentReload(t('dialog.refreshing_session')),
            });
            if (returned) keepLinkCloseForNextPage();
          } else if (res.action === 'secondary' || res.action === 'back') {
            forgetJoinedRoom();
            keepLinkCloseForNextPage();
            scheduleDocumentReload(t('dialog.leaving_session'));
          }
        })
        .catch((error) => {
          log.warn('[Transport] Session-loss dialog failed', error);
        });
    },
    5000,
  );
}

/**
 * Explicit hidden-to-visible transport reconciliation. The lifecycle owner
 * supplies elapsed time; providers remain independent of document visibility.
 */
export function recoverPeerAfterBackground(hiddenMs: number): TransportBackgroundRecoveryResult {
  const peer = getPeer();
  if (!peer || peer.destroyed || !Number.isFinite(hiddenMs)) {
    return { status: 'not-applicable' };
  }

  const result = peer.recoverAfterBackground?.(hiddenMs) ?? { status: 'not-applicable' };
  if (stopExpiredSignalingRecovery(peer)) return result;
  if (
    hiddenMs > 0 &&
    getPeer() === peer &&
    isStandardRoomOpenHere() &&
    peer.disconnected &&
    getState('network.signalingHealth').status === 'exhausted'
  ) {
    // Android can deny a background browser's network without reporting an
    // offline/online transition. Foreground return is a new recovery hint,
    // not a reason to leave an active host's exhausted signaling owner parked.
    // Keep the same room identity, channels, and bounded retry budget.
    retryPeerSignalingConnection();
  } else if (hiddenMs > 0 && getPeer() === peer) {
    resumeExhaustedGuestSignaling(peer);
  }
  if (result.status === 'stale-connection-closed') {
    // guest.ts owns the specific HOST_DISCONNECTED surface. Do not leave a
    // queued generic signaling-loss dialog behind it.
    clearManagedTimer('peer-disconnect-grace');
  } else if (result.status === 'monitoring' && peer.disconnected) {
    // The original one-shot signaling check may have fired while iOS still
    // exposed a stale-open hostConn. Re-arm it from the explicit foreground
    // recovery boundary so the post-resume state is evaluated once more.
    schedulePeerDisconnectGrace(peer);
  }
  return result;
}

function setupPeerEvents(peer: PeerInstance): void {
  bindBrowserConnectivityRecovery();

  peer.on('open', () => {
    if (getPeer() !== peer || getState('network.signalingHealth').status === 'healthy') return;
    if (stopExpiredSignalingRecovery(peer)) return;
    clearManagedTimer('peer-signaling-reconnect');
    clearManagedTimer('peer-disconnect-grace');
    _reconnectAttempts = 0;
    publishSignalingRecovered();
  });

  peer.on('signaling-recovery-blocked', () => {
    if (stopExpiredSignalingRecovery(peer)) {
      log.info(
        '[Transport] Confirmed room expiry; signaling retries cancelled, RTC/media retained',
      );
    }
  });

  peer.on('room-identity', (identity, clearReason) => {
    if (getPeer() !== peer || getRoomContext().kind === 'pro') return;
    batchSetState({
      'network.myMemberId': identity?.memberId ?? null,
      // The host numbers the people of its room and is number zero itself. A
      // guest reads its number from the host's device list.
      ...(isCoordinator() ? { 'network.myMemberDisplayNumber': identity ? 0 : null } : {}),
      'network.myMemberAuthenticated': identity?.isAuthenticated === true,
      ...(identity?.nickname
        ? { 'network.myDeviceLabel': identity.nickname }
        : getState('network.appRole') === 'host'
          ? { 'network.myDeviceLabel': 'HOST' }
          : {}),
    });
    acceptStandardRoomAccountAuthorityIdentity(identity?.memberId ?? null, clearReason);
    if (getState('network.appRole') === 'host') broadcastHostIdentity();
  });

  peer.on('room-member-deleted', (memberId) => {
    if (getPeer() !== peer || getRoomContext().kind !== 'standard') return;
    bus.emit('network:standard-room-account-deleted', { memberId });
  });

  peer.on('error', (err: unknown) => {
    if (getPeer() !== peer) return;
    // waitForPeerOpen rejects the owning setup promise with this same error.
    // Do not also emit network:error here: guest/host setup will translate the
    // rejected init once, producing one user-facing failure.
    if (_activeNetworkInit?.peer === peer && !_activeNetworkInit.peerOpenSettled) {
      log.debug('[Transport] Peer initialization error delegated to init owner');
      return;
    }
    if (peer.disconnected) {
      const type =
        err && typeof err === 'object' ? (err as Record<string, unknown>).type : undefined;
      if (type === 'id-taken' || type === APP_UPDATE_REQUIRED_ERROR_TYPE) {
        _signalingReconnectRefused = true;
      }
      if (getState('network.signalingHealth').status === 'exhausted') {
        // The Connect surface already shows the outage; a quiet retry adds nothing.
        log.warn('[Transport] Quiet signaling retry refused:', err);
        return;
      }
    }
    log.error('[Transport] Error:', err);
    const appRole = getState('network.appRole');
    const hostConn = getState('network.hostConn');

    // Defensive compatibility for callers that initialize before selecting a
    // role. Normal setup has already selected host/guest at this point.
    if (!appRole) return;

    if (appRole === 'host' && !hostConn) {
      if (err && typeof err === 'object' && (err as Record<string, unknown>).type === 'id-taken') {
        return; // Handled by retry loop
      }
      bus.emit('network:error', err);
    } else if (appRole === 'guest') {
      // Surface peer-level errors for guests too (e.g. network-offline, server-error)
      log.warn('[Transport] Guest peer error surfaced:', err);
      endFailedGuestJoin();
      bus.emit('network:error', err);
    }
  });

  peer.on('disconnected', () => {
    if (getPeer() !== peer) return;
    if (stopExpiredSignalingRecovery(peer)) return;
    log.warn(
      '[Transport] Signaling unavailable; recovering admission separately from existing RTC channels',
      {
        role: getRoomContext().role,
        openDataChannels:
          getState('network.connectedPeers').filter((entry) => entry.conn?.open).length +
          Number(!!getState('network.hostConn')?.open),
      },
    );

    // Auto-reconnect: the active transport may not reconnect to its signaling server on
    // its own. Without this, a brief network blip permanently breaks
    // "new peer can join" until the user reloads. We retry with backoff;
    // existing data channels keep working throughout.
    _reconnectAttempts = 0; // fresh budget per disconnect event
    _signalingReconnectRefused = false;
    attemptPeerReconnect();

    // The transport 'disconnected' event fires when the WebSocket to the signaling server
    // drops. CRITICAL: existing peer-to-peer data channels are direct WebRTC
    // and survive this — only NEW peer connections are blocked. So a
    // signaling drop alone does NOT mean the session is dead.
    //
    // Do not assume other peers tear down their data connections on a
    // signaling drop; that assumption produces a
    // false-positive dialog: signaling blip → 5s grace → dialog appears
    // even though host/guest data channels are still alive and audio is
    // playing fine.
    //
    // Refined trigger:
    //   1. appRole must be set (post-bootstrap).
    //   2. After 5s grace, peer.disconnected must STILL be true.
    //   3. AND there must be no functional data connection (host: no live
    //      ConnectedPeer.conn; guest: hostConn closed). A standard host room
    //      with a valid code remains recoverable even before its first guest
    //      and before Start, so it stays in place and exposes the Connect-tab
    //      recovery action, or on the invite screen the same dialog.
    const appRole = getState('network.appRole');
    if (appRole !== 'host' && appRole !== 'guest') return;

    schedulePeerDisconnectGrace(peer);
  });

  // System Audio: handle incoming media calls (WebRTC audio stream)
  peer.on('call', (mediaConn: unknown) => {
    if (getPeer() !== peer) {
      closeIncomingMediaCall(mediaConn as IncomingMediaConnection);
      return;
    }
    const mc = mediaConn as IncomingMediaConnection;
    const type = mc.metadata?.type;
    if (isSystemAudioCallType(type)) {
      if (!isTrustedSystemAudioMediaCall(mc)) {
        log.warn('[Transport] Rejected system-audio media call from non-host peer');
        closeIncomingMediaCall(mc);
        return;
      }

      bus.emit('system-audio:incoming-call', mediaConn);
      return;
    }

    closeIncomingMediaCall(mc);
  });

  peer.on('connection', (conn: DataConnection) => {
    if (getPeer() !== peer) {
      try {
        conn.close();
      } catch {
        /* noop */
      }
      return;
    }
    const appRole = getState('network.appRole');
    if (appRole !== 'host') {
      try {
        conn.close();
      } catch {
        /* noop */
      }
      return;
    }
    handleHostIncomingConnection(conn);
  });
}

// ─── Leave / Cleanup ────────────────────────────────────────────────

const PENDING_SETUP_TIMER_KEYS = [
  'peer-open-timeout',
  'peer-signaling-reconnect',
  'peer-disconnect-grace',
  'join-timeout',
  'join-retry',
  'guest-ice-fallback',
] as const;

/**
 * Release a provisional host/guest identity when setup returns to onboarding.
 * This intentionally leaves playlist, media, and user preferences untouched:
 * setup cancellation is not an active-session hard reset.
 */
export function cancelPendingSessionSetup(): void {
  if (getState('setup.sessionStarted')) return;
  deactivateNoSleep();
  resetGuestSystemAudioShareRoute();
  if (getState('room.context').kind === 'pro' || isProRoomCode(getState('network.lastJoinCode'))) {
    requestProRoomLeave();
  }
  invalidateGuestJoinAttempt();
  invalidateNetworkInit();

  const hostConn = getState('network.hostConn');
  const connectedPeers = getState('network.connectedPeers');
  const peer = getPeer();
  const hadOpenResources = !!peer || !!hostConn || connectedPeers.length > 0;

  if (hadOpenResources) setState('network.isIntentionalDisconnect', true);
  for (const timerKey of PENDING_SETUP_TIMER_KEYS) clearManagedTimer(timerKey);
  _reconnectAttempts = 0;
  resetSignalingHealth();

  try {
    hostConn?.close('leave');
  } catch {
    /* noop */
  }
  for (const connectedPeer of connectedPeers) {
    try {
      (connectedPeer.conn as DataConnection | null)?.close('leave');
    } catch {
      /* noop */
    }
  }
  if (peer) setPeer(null);
  try {
    peer?.destroy();
  } catch {
    /* noop */
  }

  const first = createInitialState();
  batchSetState({
    'room.context': first.room.context,
    'network.myId': first.network.myId,
    'network.myJoinOrder': first.network.myJoinOrder,
    'network.myMemberId': first.network.myMemberId,
    'network.myMemberDisplayNumber': first.network.myMemberDisplayNumber,
    'network.myMemberAuthenticated': first.network.myMemberAuthenticated,
    'network.sessionCode': first.network.sessionCode,
    'network.lastJoinCode': first.network.lastJoinCode,
    'network.hostConn': first.network.hostConn,
    'network.connectedPeers': first.network.connectedPeers,
    'network.isConnecting': first.network.isConnecting,
    'network.connectionType': first.network.connectionType,
    'network.lastKnownDeviceList': first.network.lastKnownDeviceList,
    'network.peerLabels': first.network.peerLabels,
    'network.peerSlots': first.network.peerSlots,
    'network.peerSlotByPeerId': first.network.peerSlotByPeerId,
    'network.activeHostConnByPeerId': first.network.activeHostConnByPeerId,
    'network.standardRoomAdministrators': first.network.standardRoomAdministrators,
    'network.standardRoomCapabilities': first.network.standardRoomCapabilities,
    'network.signalingHealth': {
      status: 'healthy',
      attempt: 0,
      maxAttempts: MAX_RECONNECT_ATTEMPTS,
    },
  });

  if (hadOpenResources) {
    setManagedTimer(
      'setup-cancel-intent-reset',
      () => {
        if (getState('network.appRole') === 'idle' && !getState('setup.sessionStarted')) {
          setState('network.isIntentionalDisconnect', false);
        }
      },
      500,
    );
  } else {
    setState('network.isIntentionalDisconnect', false);
  }
}

/**
 * Leave the current session and clean up all network state.
 */
export function leaveSession(options: { preserveAccountLoginReturn?: boolean } = {}): void {
  deactivateNoSleep();
  // A user-confirmed leave must not let an abandoned OAuth route pull a later
  // PWA launch back into this room. Confirmed pagehide is different: it is the
  // boundary used by same-tab OAuth navigation and explicitly opts out below.
  // The room a reload returns to follows the same rule.
  if (!options.preserveAccountLoginReturn) {
    clearCurrentAccountLoginReturn();
    forgetJoinedRoom();
  }
  resetGuestSystemAudioShareRoute();
  if (getState('room.context').kind === 'pro' || isProRoomCode(getState('network.sessionCode'))) {
    requestProRoomLeave();
  }
  invalidateGuestJoinAttempt();
  invalidateNetworkInit();
  log.debug('[Network] Leaving session: full cleanup...');

  setState('network.isIntentionalDisconnect', true);

  // ── 0. Stop system audio sharing ──
  bus.emit('system-audio:force-stop');

  // ── 1. Stop all background timers ──
  // The guest starts the worker `'sync'` timer on session join;
  // without an explicit STOP, the worker keeps ticking after leave and the
  // tick handler runs every second as a guarded noop (hostConn=null). Tell
  // the worker to drop the timer so the noop traffic stops.
  stopWorkerTimer('sync');
  // Service-worker polling belongs to the page, not to a room. Registration
  // runs once at bootstrap, so cancelling it here would disable hourly update
  // checks for the rest of this tab's lifetime after its first room exit.
  // The effect input gate also belongs to the page's audio graph: an effect
  // switched off just before leaving still has to disconnect after its ramp.
  cancelConnectionTypeWaiters();
  clearAllManagedTimers({ except: ['sw-update-check', 'audio-input-gate'] });
  resetSignalingHealth();

  // ── 2. Stop media playback ──
  // Room teardown must invalidate every async load owner before state resets;
  // otherwise a native decode that settles later can republish old-room audio.
  bus.emit('player:stop-all-media', { cancelInFlight: true, clearBuffer: true });

  // ── 3. Close network connections ──
  const hostConn = getState('network.hostConn');
  if (hostConn) {
    try {
      hostConn.close('leave');
    } catch {
      /* noop */
    }
  }

  const connectedPeers = getState('network.connectedPeers');
  connectedPeers.forEach((p) => {
    try {
      const conn = p.conn as DataConnection | null;
      if (conn) conn.close('leave');
    } catch {
      /* noop */
    }
  });

  // Destroy peer AFTER all connections are closed
  const peer = getPeer();
  if (peer) {
    setPeer(null);
    try {
      peer.destroy();
    } catch {
      /* noop */
    }
  }

  // ── 4. Clear peer slots and maps ──
  setState('network.activeHostConnByPeerId', new Map());
  setState('network.peerSlotByPeerId', new Map());
  setState('network.peerSlots', Array(MAX_GUEST_SLOTS + 1).fill(null) as (string | null)[]);

  // ── 5. Clear transfer state ──
  // Note: file/preload reorder buffers are module-local in transfer-receive.ts/preload.ts
  // Clear the state-managed preload session state (correct key: preload.sessionState)
  setState('preload.sessionState', new Map());
  setState('preload.ackSent', new Map());

  // ── 6. Reset the state of the room ──
  // Not everything: the saved playlists, storage use, file sharing and the tour
  // are cleared by the code that owns them. Repeat, shuffle, volume, effects and
  // settings sync stay as they are.
  const first = createInitialState();
  batchSetState({
    // Setup
    'setup.sessionStarted': first.setup.sessionStarted,
    // Provider-neutral room authority
    'room.context': first.room.context,
    // Network
    'network.appRole': first.network.appRole,
    'network.myId': first.network.myId,
    'network.myDeviceLabel': first.network.myDeviceLabel,
    'network.myJoinOrder': first.network.myJoinOrder,
    'network.myMemberId': first.network.myMemberId,
    'network.myMemberDisplayNumber': first.network.myMemberDisplayNumber,
    'network.myMemberAuthenticated': first.network.myMemberAuthenticated,
    'network.hostConn': first.network.hostConn,
    'network.connectedPeers': first.network.connectedPeers,
    'network.standardRoomAdministrators': first.network.standardRoomAdministrators,
    'network.isOperator': first.network.isOperator,
    'network.standardRoomCapabilities': first.network.standardRoomCapabilities,
    'network.isConnecting': first.network.isConnecting,
    'network.connectionType': first.network.connectionType,
    'network.lastKnownDeviceList': first.network.lastKnownDeviceList,
    'network.peerLabels': first.network.peerLabels,
    // Note: isIntentionalDisconnect is NOT reset here — async close handlers
    // may read it after batchSetState. Reset via delayed timer below.
    'network.sessionCode': first.network.sessionCode,
    'network.lastJoinCode': first.network.lastJoinCode,
    'network.roomPasswordRequired': first.network.roomPasswordRequired,
    'network.peerSlots': first.network.peerSlots,
    'network.mutedPeers': first.network.mutedPeers,
    'network.chatMuted': first.network.chatMuted,
    'network.chatFrozen': first.network.chatFrozen,
    'network.slowmodeSeconds': first.network.slowmodeSeconds,
    'network.filterEnabled': first.network.filterEnabled,
    'network.hostTakesSettingsEdits': first.network.hostTakesSettingsEdits,
    'network.signalingHealth': {
      status: 'healthy',
      attempt: 0,
      maxAttempts: MAX_RECONNECT_ATTEMPTS,
    },
    // Playlist
    'playlist.items': first.playlist.items,
    'playlist.currentQueueItemId': first.playlist.currentQueueItemId,
    'playlist.revision': first.playlist.revision,
    // Transfer
    'transfer.meta': first.transfer.meta,
    'transfer.state': first.transfer.state,
    'transfer.receivedCount': first.transfer.receivedCount,
    'transfer.localSessionId': first.transfer.localSessionId,
    'transfer.currentSessionId': first.transfer.currentSessionId,
    'transfer.activeBroadcastSession': first.transfer.activeBroadcastSession,
    // Reset stale-chunk burst detection counters so a reconnect doesn't
    // carry over a mid-burst window from the prior session and trip the
    // early-recovery heuristic prematurely on its first post-reconnect chunk.
    'transfer.staleChunkBurstStart': first.transfer.staleChunkBurstStart,
    'transfer.staleChunkBurstCount': first.transfer.staleChunkBurstCount,
    // Recovery
    'recovery.pending': first.recovery.pending,
    'recovery.retryCount': first.recovery.retryCount,
    // Files
    'files.current': first.files.current,
    // Preload
    'preload.isPreloading': first.preload.isPreloading,
    'preload.sessionId': first.preload.sessionId,
    'preload.activeTarget': first.preload.activeTarget,
    'preload.ready': first.preload.ready,
    'preload.nextQueueItemId': first.preload.nextQueueItemId,
    // Playback lifecycle
    'playback.lifecycle': first.playback.lifecycle,
    'playback.loadSource': first.playback.loadSource,
    'playback.pendingPlayTime': first.playback.pendingPlayTime,
    'playback.pendingPlayTimeSetAt': first.playback.pendingPlayTimeSetAt,
    'playback.pendingPlayTimeMonotonicSetAt': first.playback.pendingPlayTimeMonotonicSetAt,
    'playback.pendingRecoveryTarget': first.playback.pendingRecoveryTarget,
    'playback.failedTrackKeys': first.playback.failedTrackKeys,
    'playback.retriedTrackKeys': first.playback.retriedTrackKeys,
    'playback.refusedFormatKeys': first.playback.refusedFormatKeys,
    // Sync
    'sync.localOffset': first.sync.localOffset,
    'sync.youtubeLocalOffset': first.sync.youtubeLocalOffset,
    'sync.youtubeCoordinatorAppliedOffset': first.sync.youtubeCoordinatorAppliedOffset,
    'sync.lastLatencyMs': first.sync.lastLatencyMs,
    'sync.latencyHistory': first.sync.latencyHistory,
    // Player
    'player.startedAt': first.player.startedAt,
    'player.currentTrackMeta': first.player.currentTrackMeta,
    'player.pausedAt': first.player.pausedAt,
    'player.isSeeking': first.player.isSeeking,
    'player.isFirstTrackLoad': first.player.isFirstTrackLoad,
    'player.hasPlayed': first.player.hasPlayed,
    'player.decodeFailureCount': first.player.decodeFailureCount,
    'player.decodeFailureQueueItemId': first.player.decodeFailureQueueItemId,
    // YouTube
    'youtube.currentSubIndex': first.youtube.currentSubIndex,
    'youtube.subItemsMap': first.youtube.subItemsMap,
    // System audio
    'systemAudio.isReceiving': first.systemAudio.isReceiving,
    'systemAudio.isLocallyPaused': first.systemAudio.isLocallyPaused,
  });

  // ── 7. Reset UI ──
  setPlaybackIdle();

  // Delayed reset: allow async close handlers to read the flag first
  setManagedTimer(
    'intentional-disconnect-reset',
    () => setState('network.isIntentionalDisconnect', false),
    200,
  );

  log.debug('[Network] Session left: full cleanup complete.');
}

// ─── Bus Event Handlers ─────────────────────────────────────────

bus.on('network:broadcast', (data) => {
  if (data) broadcast(data as AnyProtocolMsg);
});

bus.on('network:broadcast-except', (peerId, data) => {
  if (data) broadcastExcept(peerId, data as AnyProtocolMsg);
});

// ─── Init Peer Protocol Handlers ──────────────────────────────────

export function initPeerHandlers(): void {
  initGuestProtocolHandlers();
  log.info('[Peer] Protocol handlers registered');
}
