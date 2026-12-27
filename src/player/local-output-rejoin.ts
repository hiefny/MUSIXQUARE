/**
 * Participant-local playback recovery.
 *
 * This is deliberately a cross-domain event seam: callers report that the
 * physical output resumed, while this module chooses the room-specific local
 * alignment primitive. None of these branches publishes a room command.
 */

import { markClock, msSinceMark, type ClockMark } from '../core/clock-mark.ts';
import { MSG } from '../core/constants.ts';
import { bus, createBusScope, type BusScope } from '../core/events.ts';
import { log } from '../core/log.ts';
import { getState } from '../core/state.ts';
import { clearManagedTimer, setManagedTimer } from '../core/timers.ts';
import { getRoomContext, isActiveStandardRoomCoordinator } from '../rooms/authority.ts';
import { LOCAL_OUTPUT_REALIGN_RETRY_MS, MANUAL_RENDEZVOUS_RETRY_MS } from '../youtube/constants.ts';
import { guestRendezvousSync } from '../youtube/sync.ts';
import { isLocalYouTubePaused, setLocalYouTubePaused } from '../youtube/_state.ts';
import { getPlayerNode, isLocalFilePaused, setLocalFilePaused } from './_state.ts';
import {
  captureLocalFileOutputIdentity,
  isLocalFileOutputIdentityCurrent,
  localFileOutputIdentitiesEqual,
  type LocalFileOutputIdentity,
} from './local-file-output-identity.ts';

const SUCCESS_COOLDOWN_MS = 400;
const RETRY_TIMER = 'local-output-rejoin-retry';

interface RejoinRequestPayload {
  reason:
    | 'media-session-play'
    | 'audio-context-recovered'
    | 'audio-recovery-gesture'
    | 'background-resume'
    | 'output-behind-room';
  mode: 'file' | 'youtube';
  isCurrent?: () => boolean;
}

interface RejoinIdentity {
  generation: number;
  roomKind: 'standard' | 'pro';
  roomId: string | null;
  roomEpoch: number;
  queueItemId: string | null;
  demoOutput: LocalFileOutputIdentity | null;
}

interface RejoinRequest extends RejoinRequestPayload {
  identity: RejoinIdentity;
  retryAttempt: number;
  /** This PLAY waits with the local pause still set. */
  heldPause: boolean;
}

interface RejoinResult {
  rejoined: boolean;
  retryAfterMs?: number;
  /** Retry on the host's next heartbeat or state message instead of a timer. */
  retryOnHostSnapshot?: boolean;
  /** The local pause is back until that retry. */
  heldPause?: boolean;
}

let scope: BusScope | null = null;
let rejoinInFlight: Promise<boolean> | null = null;
let pendingRejoinRequest: RejoinRequest | null = null;
let scheduledRetryRequest: RejoinRequest | null = null;
let stopAwaitingHostSnapshot: (() => void) | null = null;
let lastSuccessfulRejoinAt: ClockMark | null = null;
let lastSuccessfulRejoinIdentity: (RejoinIdentity & { mode: 'file' | 'youtube' }) | null = null;
let rejoinGeneration = 0;

function matchesLastSuccessfulRejoin(request: RejoinRequest): boolean {
  const previous = lastSuccessfulRejoinIdentity;
  return Boolean(
    previous &&
    previous.mode === request.mode &&
    previous.generation === request.identity.generation &&
    previous.roomKind === request.identity.roomKind &&
    previous.roomId === request.identity.roomId &&
    previous.roomEpoch === request.identity.roomEpoch &&
    previous.queueItemId === request.identity.queueItemId &&
    (previous.demoOutput
      ? !!request.identity.demoOutput &&
        localFileOutputIdentitiesEqual(previous.demoOutput, request.identity.demoOutput)
      : request.identity.demoOutput === null),
  );
}

function captureRequest(payload: RejoinRequestPayload): RejoinRequest {
  const room = getRoomContext();
  return {
    ...payload,
    retryAttempt: 0,
    heldPause: false,
    identity: {
      generation: rejoinGeneration,
      roomKind: room.kind,
      roomId: room.roomId,
      roomEpoch: room.epoch,
      queueItemId: getState('playlist.currentQueueItemId'),
      demoOutput:
        payload.mode === 'file' && getState('demo.active')
          ? captureLocalFileOutputIdentity()
          : null,
    },
  };
}

function requestStillCurrent(request: RejoinRequest): boolean {
  if (request.isCurrent?.() === false) return false;
  if (!getState('setup.sessionStarted') || request.identity.generation !== rejoinGeneration) {
    return false;
  }
  if (getState('playback.mode') !== request.mode) return false;
  if (request.mode === 'file' && (getState('demo.active') || request.identity.demoOutput)) {
    if (
      !request.identity.demoOutput ||
      !isLocalFileOutputIdentityCurrent(request.identity.demoOutput)
    )
      return false;
  }
  const room = getRoomContext();
  return (
    room.kind === request.identity.roomKind &&
    room.roomId === request.identity.roomId &&
    room.epoch === request.identity.roomEpoch &&
    getState('playlist.currentQueueItemId') === request.identity.queueItemId
  );
}

function requestStillOwnsReleasedOutput(request: RejoinRequest): boolean {
  if (!requestStillCurrent(request)) return false;
  return request.mode === 'file' ? !isLocalFilePaused() : !isLocalYouTubePaused();
}

function hasLocalRejoinIntent(request: RejoinRequest): boolean {
  const { mode } = request;
  if (!requestStillCurrent(request)) return false;
  switch (request.reason) {
    case 'media-session-play':
      // A trusted OS PLAY is also the fallback when the browser lost our local
      // pause bit. It may query authority while the semantic room state is paused;
      // the local-only reconciliation path cannot manufacture a room PLAY.
      return true;
    case 'audio-recovery-gesture':
    case 'background-resume':
    case 'output-behind-room':
    case 'audio-context-recovered':
      return (
        getState('playback.activity') === 'playing' &&
        (mode === 'file' ? !isLocalFilePaused() : !isLocalYouTubePaused())
      );
    default: {
      // A new reason must choose its gate above; until then it never aligns.
      const unhandledReason: never = request.reason;
      void unhandledReason;
      return false;
    }
  }
}

function setLocalPause(mode: 'file' | 'youtube', paused: boolean): void {
  if (mode === 'file') setLocalFilePaused(paused);
  else setLocalYouTubePaused(paused);
}

async function performLocalOutputRejoin(request: RejoinRequest): Promise<RejoinResult> {
  const { mode } = request;
  if (!hasLocalRejoinIntent(request)) {
    return { rejoined: false };
  }

  const context = getRoomContext();
  const wasLocallyPaused = mode === 'file' ? isLocalFilePaused() : isLocalYouTubePaused();

  if (context.kind === 'pro') {
    if (!context.roomId) return { rejoined: false };
    // Reconciliation may need to start media, so release the local pause gate
    // first. Restore it when the authoritative endpoint was not available;
    // the next user play action can then retry instead of playing old time.
    setLocalPause(mode, false);
    try {
      // Keep the ordinary initial bundle and player dependency graph free of
      // the PRO runtime. This matches the existing manual-sync boundary.
      const { requestActiveProRoomPlaybackReconciliation } = await import('../pro-room/runtime.ts');
      if (!requestStillOwnsReleasedOutput(request)) return { rejoined: false };
      const reconciled = await requestActiveProRoomPlaybackReconciliation({
        showLoading: false,
        liveness: {
          identity: request.identity,
          isCurrent: () => requestStillOwnsReleasedOutput(request),
        },
      });
      if (!requestStillOwnsReleasedOutput(request)) return { rejoined: false };
      if (!reconciled && wasLocallyPaused) setLocalPause(mode, true);
      const restarted = getPlayerNode();
      if (
        reconciled &&
        mode === 'file' &&
        request.reason === 'audio-context-recovered' &&
        restarted
      ) {
        // The reconciliation loaded the file again, so no earlier source is
        // left for the picker check in app.ts to compare.
        bus.emit('player:recovered-output-replaced', null, restarted);
      }
      return {
        rejoined: reconciled,
        ...(!reconciled && request.retryAttempt < LOCAL_OUTPUT_REALIGN_RETRY_MS.length
          ? { retryAfterMs: LOCAL_OUTPUT_REALIGN_RETRY_MS[request.retryAttempt] }
          : {}),
      };
    } catch (error) {
      // A late failure owns neither a successor queue occurrence nor a newer
      // local PAUSE. Restore only while this exact request still owns the
      // pause gate it released above.
      if (!requestStillOwnsReleasedOutput(request)) return { rejoined: false };
      if (wasLocallyPaused) setLocalPause(mode, true);
      throw error;
    }
  }

  const hostConnection = getState('network.hostConn');
  if (!hostConnection?.open) {
    if (mode === 'file' && isActiveStandardRoomCoordinator()) {
      // A standard host is already the canonical authority. Rebuild only its
      // local AudioBufferSourceNode at the logical position; this event never
      // manufactures a room-wide PLAY or SEEK command.
      setLocalPause(mode, false);
      bus.emit('playback:refresh-current-position', request.reason);
      return { rejoined: true };
    }
    return { rejoined: false };
  }

  setLocalPause(mode, false);
  if (mode === 'file') {
    if (request.reason === 'audio-context-recovered') {
      bus.emit('sync:force-resync', { afterAudioRecovery: true });
    } else {
      bus.emit('sync:force-resync');
    }
    return { rejoined: true };
  }

  let result: ReturnType<typeof guestRendezvousSync>;
  try {
    result = guestRendezvousSync({
      silent: true,
      suppressProgressToast: true,
      // The router needs no completion signal; the empty callback keeps the
      // call shape its tests pin.
      onComplete: () => {},
    });
  } catch (error) {
    if (wasLocallyPaused) setLocalPause(mode, true);
    throw error;
  }
  if (result.status === 'started' || result.status === 'completed') {
    return { rejoined: true };
  }
  if (result.status === 'busy') {
    // Busy is not success: retain the desired local state and retry after the
    // rendezvous/cooldown owner releases it. A host that is BUFFERING/CUED or
    // on another occurrence can stay busy indefinitely; only its next snapshot
    // can change the answer, so wait for that instead of polling.
    return result.awaitHostSnapshot
      ? { rejoined: false, retryOnHostSnapshot: true }
      : { rejoined: false, retryAfterMs: result.retryAfterMs ?? MANUAL_RENDEZVOUS_RETRY_MS };
  }
  if (!wasLocallyPaused) return { rejoined: false };
  setLocalPause(mode, true);
  // A new start leaves this device without the host's position until the next
  // heartbeat. The PLAY waits for it, and a newer PAUSE still ends the wait.
  return result.status === 'no-data'
    ? { rejoined: false, retryOnHostSnapshot: true, heldPause: true }
    : { rejoined: false };
}

function preferRequest(current: RejoinRequest | null, incoming: RejoinRequest): RejoinRequest {
  if (!current) return incoming;
  if (!requestStillCurrent(current)) return incoming;
  if (!requestStillCurrent(incoming)) return current;
  if (current.mode !== incoming.mode) {
    const activeMode = getState('playback.mode');
    if (incoming.mode === activeMode) return incoming;
    if (current.mode === activeMode) return current;
  }
  if (incoming.reason === 'media-session-play') return incoming;
  return current;
}

function cancelScheduledRetry(): void {
  scheduledRetryRequest = null;
  clearManagedTimer(RETRY_TIMER);
  stopAwaitingHostSnapshot?.();
  stopAwaitingHostSnapshot = null;
}

function runScheduledRetry(): Promise<boolean> | undefined {
  const retry = scheduledRetryRequest;
  cancelScheduledRetry();
  if (!retry || !requestStillCurrent(retry)) return;
  // The room's own PLAY or a pressed Sync ended the pause meanwhile, and this
  // device plays along without another alignment.
  if (retry.heldPause && !isLocalYouTubePaused()) return;
  return requestLocalOutputRejoin({ ...retry, heldPause: false });
}

/** Retry after `delayMs`, or with none on the host's next heartbeat/state message. */
function scheduleRetry(request: RejoinRequest, delayMs?: number, heldPause = false): void {
  if (!requestStillCurrent(request)) return;
  const retryRequest = { ...request, retryAttempt: request.retryAttempt + 1, heldPause };
  const retry = preferRequest(scheduledRetryRequest, retryRequest);
  cancelScheduledRetry();
  scheduledRetryRequest = retry;
  if (delayMs !== undefined) {
    setManagedTimer(RETRY_TIMER, runScheduledRetry, Math.max(10, delayMs));
    return;
  }
  // Frames keep arriving while hidden, and lock-screen PLAY is the usual
  // source of these requests, so this wait has no visibility gate.
  stopAwaitingHostSnapshot = bus.on('network:data', (data, conn) => {
    const type = (data as { type?: unknown } | null)?.type;
    if (
      conn !== getState('network.hostConn') ||
      (type !== MSG.YOUTUBE_SYNC && type !== MSG.YOUTUBE_STATE)
    ) {
      return;
    }
    stopAwaitingHostSnapshot?.();
    stopAwaitingHostSnapshot = null;
    // Run after this frame's handler has recorded the new snapshot.
    setManagedTimer(RETRY_TIMER, runScheduledRetry, 10);
  });
}

function requestLocalOutputRejoin(request: RejoinRequest): Promise<boolean> {
  if (!requestStillCurrent(request)) return Promise.resolve(false);
  if (rejoinInFlight) {
    pendingRejoinRequest = preferRequest(pendingRejoinRequest, request);
    return rejoinInFlight;
  }
  if (scheduledRetryRequest) {
    if (request.reason !== 'media-session-play') {
      scheduledRetryRequest = preferRequest(scheduledRetryRequest, request);
      return Promise.resolve(false);
    }
    request = preferRequest(scheduledRetryRequest, request);
    cancelScheduledRetry();
  }
  if (
    request.reason !== 'media-session-play' &&
    matchesLastSuccessfulRejoin(request) &&
    lastSuccessfulRejoinAt !== null &&
    msSinceMark(lastSuccessfulRejoinAt) < SUCCESS_COOLDOWN_MS
  ) {
    return Promise.resolve(false);
  }

  const operation = performLocalOutputRejoin(request)
    .then((result) => {
      if (!requestStillCurrent(request)) return false;
      if (result.rejoined) {
        lastSuccessfulRejoinAt = markClock();
        lastSuccessfulRejoinIdentity = { ...request.identity, mode: request.mode };
      } else if (result.retryAfterMs !== undefined || result.retryOnHostSnapshot) {
        scheduleRetry(request, result.retryAfterMs, result.heldPause);
      }
      return result.rejoined;
    })
    .catch((error) => {
      log.warn('[Playback] Local output rejoin failed', error);
      if (
        requestStillCurrent(request) &&
        request.identity.roomKind === 'pro' &&
        request.retryAttempt < LOCAL_OUTPUT_REALIGN_RETRY_MS.length
      ) {
        scheduleRetry(request, LOCAL_OUTPUT_REALIGN_RETRY_MS[request.retryAttempt]!);
      }
      return false;
    })
    .finally(() => {
      if (rejoinInFlight !== operation) return;
      rejoinInFlight = null;
      const pending = pendingRejoinRequest;
      pendingRejoinRequest = null;
      if (!pending || !requestStillCurrent(pending)) return;
      if (scheduledRetryRequest && pending.reason !== 'media-session-play') {
        scheduledRetryRequest = preferRequest(scheduledRetryRequest, pending);
        return;
      }
      queueMicrotask(() => {
        requestLocalOutputRejoin(pending).catch((error) => {
          log.warn('[Playback] Queued local output rejoin failed', error);
        });
      });
    });
  rejoinInFlight = operation;
  return operation;
}

function resetLocalOutputRejoinState(): void {
  rejoinGeneration += 1;
  rejoinInFlight = null;
  pendingRejoinRequest = null;
  cancelScheduledRetry();
  lastSuccessfulRejoinAt = null;
  lastSuccessfulRejoinIdentity = null;
}

export function initLocalOutputRejoin(): void {
  scope?.dispose();
  scope = createBusScope();
  resetLocalOutputRejoinState();

  const releaseDemoIdentity = (): void => {
    if (getState('demo.active') || lastSuccessfulRejoinIdentity?.demoOutput) {
      // The short cooldown must not keep a previous demo's PCM resident.
      resetLocalOutputRejoinState();
    }
  };
  scope.on('player:buffer-changed', releaseDemoIdentity);
  scope.on('state:demo.active', releaseDemoIdentity);
  scope.on('state:demo.currentTrackIndex', releaseDemoIdentity);

  scope.on('playback:local-output-rejoin', (request) => {
    // A received share is live audio: once it sounds, it is where the room is.
    const { mode } = request;
    if (mode === 'system-audio') return;
    return requestLocalOutputRejoin(captureRequest({ ...request, mode }));
  });
  const retireYouTubeRejoin = (): void => {
    if (getState('playback.mode') !== 'youtube') return;
    // An explicit PAUSE also retires a PLAY whose busy/failed attempt has
    // already returned and left a timer behind. A later PLAY captures anew.
    rejoinGeneration += 1;
    pendingRejoinRequest = null;
    cancelScheduledRetry();
  };
  scope.on('youtube:set-local-paused', (paused) => {
    if (paused) retireYouTubeRejoin();
  });
  // A PRO listener's visible iframe PAUSE is explicit too. A hidden stop is
  // not: WebKit stops a locked iframe by itself, and a lock-screen PLAY retry
  // must outlive it.
  scope.on('youtube:pro-listener-visible-pause', retireYouTubeRejoin);
  scope.on('state:setup.sessionStarted', (started) => {
    if (!started) resetLocalOutputRejoinState();
  });
}
