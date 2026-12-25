/**
 * Background-return Sync.
 *
 * Owner decision 2026-10-20: every return from the background inside an
 * active room performs the same room alignment as pressing the Sync button,
 * whatever the room kind, media, role, or play/pause state. The button's
 * nudge panel, toasts, and pending label are interaction feedback and are not
 * part of this step.
 *
 * It runs once per return, as the last stage of the background-resume
 * recovery (after peer, wake-lock, and audio-output recovery), and chooses
 * the button's branch for the current room:
 *
 *   PRO, file or YouTube, any role ...... full playback reconciliation
 *                                          (the button's youtubeOnly:false
 *                                          rendezvous), merged with the PRO
 *                                          runtime's own foreground repair
 *   Standard host, YouTube .............. manual YouTube sync broadcast
 *   Standard guest, YouTube ............. guest rendezvous, retried while busy
 *                                          or still waiting for a live host
 *                                          snapshot; an explicit local pause
 *                                          during the wait ends the retries
 *                                          (on iPhone and iPad, outside the
 *                                          browser-stop grace after a return)
 *   Standard guest, file ................ forced file re-sync
 *   Standard host, file ................. nothing room-wide: the button only
 *                                          opens the nudge panel. Audio
 *                                          recovery still rebuilds this
 *                                          device's own output when it broke
 *   System audio, demo, no media ........ nothing (Sync does not apply)
 *
 * Threshold: the step runs for every return the background-resume guard
 * recognizes, i.e. every hidden period of at least
 * DEFAULT_RECOVER_THRESHOLD_MS (1 s), with no further minimum. Shorter
 * visibility bounces (tab previews, DevTools, browser chrome) are not returns
 * from the background, and a Sync on a Standard host makes every guest
 * re-rendezvous. Bursts are absorbed by the guard's single flight plus one
 * coalesced follow-up, the PRO reconciliation merge, the guest rendezvous
 * cooldown, and the single retry chain below, which a newer return replaces.
 *
 * Browser stop: WebKit on iPhone and iPad stops a Standard guest's hidden
 * iframe by itself. Chromium on Android does too, which the route reads only
 * for a guest with playback control. There the native-control route
 * takes that unowned PAUSE for the browser's, not the participant's, when it
 * processes it while hidden, or within BACKGROUND_STOP_RETURN_GRACE_MS after
 * the page shows again and before the participant touches the iframe. It puts
 * the local pause bit back down and hands the stop to runBackgroundStopSync
 * once the page is visible. Such a stop ends no chain. A bounce shorter than
 * the threshold runs no return Sync, so the stop starts the same guest
 * rendezvous chain for it (iOS report 2026-11-03: reopened at the moment of
 * the stop, the guest stayed paused until a tap). Whether the return runs its
 * own Sync is the guard's classification of it, never a second measurement.
 *
 * Local-file output that audio recovery already owns for this return is left
 * to it: a recovery dialog's gesture, a pending native AudioContext recovery,
 * or a published `playback:local-output-rejoin` each perform this same
 * participant-local alignment once the output is back, so a second Sync here
 * would only fight them.
 */

import { getLastObservedBackgroundReturn } from '../core/background-resume-guard.ts';
import { bus } from '../core/events.ts';
import { log } from '../core/log.ts';
import { getState } from '../core/state.ts';
import { clearManagedTimer, setManagedTimer } from '../core/timers.ts';
import type { TransportBackgroundRecoveryResult } from '../network/transport/types.ts';
import { getRoomContext, isActiveStandardRoomCoordinator } from '../rooms/authority.ts';
import { LOCAL_OUTPUT_REALIGN_RETRY_MS } from '../youtube/constants.ts';
import { broadcastYouTubeSync, guestRendezvousSync } from '../youtube/sync.ts';
import { isYouTubeStartSyncOwned } from '../youtube/start-ownership.ts';
import { getCurrentAudioBuffer } from './_state.ts';
import { isPlaybackModeFile, isPlaybackModeYouTube } from './ownership.ts';
import { getCurrentQueueItemId } from './queue-model.ts';
import { isFilePipelineBusyForPlay } from './transport.ts';

const RENDEZVOUS_RETRY_TIMER = 'background-return-sync-rendezvous-retry';

type BackgroundReturnSyncAction =
  | 'pro-reconcile'
  | 'host-youtube-broadcast'
  | 'guest-youtube-rendezvous'
  | 'guest-file-resync'
  | 'host-file-local'
  | 'none';

interface BackgroundReturnSyncContext {
  /** Foreground transport reconciliation for this return. */
  readonly peerRecovery: TransportBackgroundRecoveryResult | null;
  /** Audio recovery owns, or already published, this return's file alignment. */
  readonly fileOutputOwned: boolean;
}

interface RendezvousRetryIdentity {
  readonly hostConn: unknown;
  readonly roomKind: string;
  readonly roomId: string | null;
  readonly roomEpoch: number;
  readonly queueItemId: string | null;
}

// Each return replaces the previous return's retry chain.
let rendezvousChain = 0;
let stopRetiringOnLocalPause: (() => void) | null = null;

function captureRendezvousIdentity(): RendezvousRetryIdentity {
  const room = getRoomContext();
  return {
    hostConn: getState('network.hostConn'),
    roomKind: room.kind,
    roomId: room.roomId,
    roomEpoch: room.epoch,
    queueItemId: getCurrentQueueItemId(),
  };
}

function rendezvousIdentityStillCurrent(identity: RendezvousRetryIdentity): boolean {
  const room = getRoomContext();
  const hostConn = getState('network.hostConn');
  return (
    document.visibilityState === 'visible' &&
    getState('setup.sessionStarted') &&
    isPlaybackModeYouTube() &&
    hostConn === identity.hostConn &&
    hostConn?.open === true &&
    room.kind === identity.roomKind &&
    room.roomId === identity.roomId &&
    room.epoch === identity.roomEpoch &&
    getCurrentQueueItemId() === identity.queueItemId
  );
}

function attemptGuestRendezvous(
  chain: number,
  identity: RendezvousRetryIdentity,
  attempt: number,
): void {
  if (chain !== rendezvousChain || !rendezvousIdentityStillCurrent(identity)) return;
  // A guest-local alignment: it sends nothing to the host and acts only on a
  // fresh host snapshot. After a long absence every snapshot queued before
  // the suspension is too old, so it waits ('awaiting-snapshot') until the
  // live connection delivers a heartbeat. That also makes it safe while the
  // transport is still probing a possibly stale connection ('monitoring'): a
  // dead connection is closed instead and ends this chain.
  const result = guestRendezvousSync({
    silent: true,
    suppressProgressToast: true,
    deferMissingHostSnapshot: true,
  });
  if (
    result.status !== 'busy' &&
    result.status !== 'awaiting-snapshot' &&
    result.status !== 'no-data'
  ) {
    return;
  }
  const scheduledDelay = LOCAL_OUTPUT_REALIGN_RETRY_MS[attempt];
  if (scheduledDelay === undefined) {
    log.info('[BackgroundReturnSync] Guest rendezvous retries exhausted', {
      status: result.status,
    });
    return;
  }
  const delayMs =
    result.status === 'busy' ? (result.retryAfterMs ?? scheduledDelay) : scheduledDelay;
  // An explicit local PAUSE during the wait (lock screen, media key, the
  // iframe's own controls; on iPhone and iPad, an iframe PAUSE outside
  // BACKGROUND_STOP_RETURN_GRACE_MS after a return) wins over this automatic
  // alignment and ends the chain, the same intent that retires a pending
  // local-output rejoin. The local pause bit cannot stand in for it: a browser
  // stop of the hidden iframe sets it while hidden and publishes no intent, a
  // pause put back after a failed local PLAY also sets it, and the return
  // aligns whatever the play/pause state.
  stopRetiringOnLocalPause ??= bus.on('youtube:set-local-paused', (paused) => {
    if (paused) cancelGuestRendezvousRetry();
  });
  setManagedTimer(
    RENDEZVOUS_RETRY_TIMER,
    () => attemptGuestRendezvous(chain, identity, attempt + 1),
    Math.max(10, delayMs),
  );
}

function cancelGuestRendezvousRetry(): number {
  clearManagedTimer(RENDEZVOUS_RETRY_TIMER);
  stopRetiringOnLocalPause?.();
  stopRetiringOnLocalPause = null;
  return ++rendezvousChain;
}

function requestProReconciliation(): void {
  // Keep the ordinary initial bundle free of the PRO runtime, matching the
  // Sync button's own boundary.
  void import('../pro-room/runtime.ts')
    .then(({ requestProRoomBackgroundReturnSync }) => {
      requestProRoomBackgroundReturnSync();
    })
    .catch((error: unknown) => {
      log.warn('[BackgroundReturnSync] PRO reconciliation failed to start', error);
    });
}

function resolveAction(context: BackgroundReturnSyncContext): BackgroundReturnSyncAction {
  if (document.visibilityState !== 'visible') return 'none';
  if (!getState('setup.sessionStarted') || getState('demo.active')) return 'none';
  const isFile = isPlaybackModeFile();
  const isYouTube = isPlaybackModeYouTube();
  // System audio has no Sync; with no media there is nothing to align.
  if (!isFile && !isYouTube) return 'none';
  if (isYouTube && isYouTubeStartSyncOwned()) return 'none';
  if (isFile && context.fileOutputOwned) return 'none';

  if (getRoomContext().kind === 'pro') return 'pro-reconcile';

  const hostConn = getState('network.hostConn');
  if (!hostConn) {
    if (!isActiveStandardRoomCoordinator()) return 'none';
    return isYouTube ? 'host-youtube-broadcast' : 'host-file-local';
  }
  // A probe that already closed a stale guest connection hands the room to
  // the HOST_DISCONNECTED reconnect path, which re-syncs on rejoin.
  if (!hostConn.open || context.peerRecovery?.status === 'stale-connection-closed') {
    return 'none';
  }
  if (isYouTube) return 'guest-youtube-rendezvous';
  if (isFilePipelineBusyForPlay() || !getCurrentAudioBuffer()) return 'none';
  return 'guest-file-resync';
}

/** Perform this return's Sync-button-equivalent action; returns which one ran. */
export function runBackgroundReturnSync(
  context: BackgroundReturnSyncContext,
): BackgroundReturnSyncAction {
  const chain = cancelGuestRendezvousRetry();
  const action = resolveAction(context);
  if (action !== 'none') log.info(`[BackgroundReturnSync] ${action}`);
  switch (action) {
    case 'pro-reconcile':
      requestProReconciliation();
      break;
    case 'host-youtube-broadcast':
      broadcastYouTubeSync(true);
      break;
    case 'guest-youtube-rendezvous':
      attemptGuestRendezvous(chain, captureRendezvousIdentity(), 0);
      break;
    case 'guest-file-resync':
      bus.emit('sync:force-resync');
      break;
    case 'host-file-local':
    case 'none':
      break;
  }
  return action;
}

/**
 * The browser stopped this Standard guest's iframe around the page's latest
 * return (see the header). A return the background resume guard recovers runs
 * its own Sync above, which the stop no longer ends. A shorter bounce runs
 * none, so the stop replaces the previous chain with this return's guest
 * rendezvous chain, as such a return would. Without a return the guard
 * observed, nothing runs: the bit is down, so the heartbeat corrects play.
 */
export function runBackgroundStopSync(): void {
  const observed = getLastObservedBackgroundReturn();
  if (observed === null || observed.recovers) return;
  if (
    resolveAction({ peerRecovery: null, fileOutputOwned: false }) !== 'guest-youtube-rendezvous'
  ) {
    return;
  }
  log.info('[BackgroundReturnSync] guest-youtube-rendezvous after a browser stop');
  attemptGuestRendezvous(cancelGuestRendezvousRetry(), captureRendezvousIdentity(), 0);
}
