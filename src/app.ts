// MUSIXQUARE-authored file: AGPLv3 section 7 terms are in ADDITIONAL_TERMS.md; trademark use is addressed separately in TRADEMARKS.md.
/**
 * MUSIXQUARE — Application Bootstrap
 *
 * Module initialization order:
 * 1. core/   — constants, log, events, state, platform, session, timers
 * 2. audio/  — engine, effects, channel
 * 3. network/ — peer, protocol, sync
 * 4. storage/ — storage, transfer, preload, recovery
 * 5. player/ — playback, playlist, video, media-session
 * 6. youtube/ — player, sync, search
 * 7. ui/     — dom, toast, dialog, tabs, i18n, visualizer, chat, playlist-view,
 *              player-controls, settings, setup
 * 8. sw-register
 */

// ── Core ──
import { log } from './core/log.ts';
import { installConsoleCapture } from './core/log-capture.ts';
import {
  BootstrapReadinessLedger,
  formatBootstrapReadinessSummary,
  runBootstrapStepAsync,
  type BootstrapReadinessSnapshot,
} from './core/bootstrap-readiness.ts';
import { bus } from './core/events.ts';
import { initPlatform } from './core/platform.ts';
import { whenAppStylesheetsSettled } from './core/app-stylesheet.ts';
import { INSTANCE_ID } from './core/session.ts';
import { getState, setState, snapshot } from './core/state.ts';
import { delay, setManagedTimer } from './core/timers.ts';
import { claimUnloadExemption, initPageLifecycleHandlers } from './core/page-lifecycle.ts';
import { createBackButtonGuardController, isGuardedSession } from './core/back-button-guard.ts';
import { createBackButtonHistory } from './core/back-button-history.ts';
import { currentRoomPageUrl, navigateToAppHome } from './core/navigation.ts';
import { initBackgroundResumeGuard } from './core/background-resume-guard.ts';
import { runBackgroundResumeRecovery } from './core/background-resume-recovery.ts';
import { reacquireWakeLockIfActive } from './core/wake-lock.ts';
import {
  initPageNavigation,
  isSessionResetPending,
  onNavigationPendingChange,
  scheduleDocumentReload,
  scheduleSessionReset,
  setSessionResetWindowLayer,
} from './core/session-reset.ts';
import { createReloadRecoveryLatch } from './core/reload-recovery-latch.ts';
import { createLatchedFeatureLoader } from './core/lazy-feature-failure.ts';
import type { LazyFeatureName } from './types/index.ts';
import { UPDATE_COMPLETION_KEY } from './core/navigation-contract.ts';

// ── Audio ──
import { initAudio, isAudioReady } from './audio/engine.ts';
import { applySettings, applySettingsAsync, initEffectsHandlers } from './audio/effects.ts';
import { setChannelMode } from './audio/channel.ts';
import { isPlaybackPlayingFile, isPlaybackPlayingSystemAudio } from './player/ownership.ts';
import { inspectBackgroundFileOutput } from './audio/output-health.ts';
import { getExistingAudioContext } from './audio/context.ts';
import {
  beginAudioOutputGestureRecovery,
  claimPlayRequestAttemptForDialog,
  getPendingPlaybackScopeAttemptForHealth,
  isPlayRequestRestartOwned,
  recheckInterruptedFileOutput,
  retireAudioContextRecoveryAttempt,
  whenPlayRequestAttemptReprepared,
  type PlayRequestRestartPreparation,
} from './audio/context-recovery.ts';
import {
  DIALOG_REQUESTS_PLAY,
  DIALOG_REQUESTS_RETURN,
  countAudioRecovery,
  keepAudioRecoveryForNextPage,
  takeAudioRecoveryFromPreviousPage,
} from './audio/output-recovery-counters.ts';

// ── Network ──
import { initProtocol } from './network/protocol.ts';
import { initHostPresence } from './network/host-presence.ts';
import { initStandardQueueMutationAuthority } from './network/queue-mutation-authority.ts';
import { initPeerHandlers, leaveSession, recoverPeerAfterBackground } from './network/peer.ts';
import { initSync } from './network/sync.ts';
import { initOrchestrator } from './network/orchestrator.ts';
import {
  getRoomContext,
  isStandardRoomMember,
  hasGuestsInStandardRoomHere,
  isStandardRoomOpenHere,
  isStandardRoomRole,
  subscribeRoomAuthorityLifecycle,
} from './rooms/authority.ts';
// ── Storage ──
// RAM-only storage dispatches STORAGE_* commands in-process.
import { initTransfer } from './storage/transfer.ts';
import { initPreload } from './storage/preload.ts';
import { initRecovery } from './storage/recovery.ts';
import { initRemoteShare } from './share/remote-share.ts';
import {
  handleSyncWorkerFailure,
  setSyncWorker,
  setSyncWorkerFailureObserver,
} from './network/sync-worker.ts';

// ── Player ──
import { initPlayback } from './player/playback.ts';
import { initPlaylist } from './player/playlist.ts';
import { initDecodeHandlers } from './player/decode.ts';
import { isFilePipelineBusyForPlay, recoverStalePlayLock } from './player/transport.ts';
import { getPlayerNode, isLocalFilePaused } from './player/_state.ts';
import { syncRoomOnBackgroundReturn } from './player/background-return-sync-loader.ts';
import {
  captureLocalFileOutputIdentity,
  isLocalFileOutputIdentityCurrent,
  localFileOutputIdentitiesEqual,
  type LocalFileOutputIdentity,
} from './player/local-file-output-identity.ts';

// ── YouTube ──
import { initYouTube } from './youtube/player.ts';
import { initYouTubeSync } from './youtube/sync.ts';

// ── UI ──
import {
  fullscreenSurfaceHost,
  hasOpenWindow,
  initOverlayObservers,
  offerBackToTopWindow,
  onFullscreenSurfaceHostChange,
  onOverlayStackChange,
  syncOverlayStateAfterExternalLock,
  whenBackSurfaceSettled,
} from './ui/dom.ts';
import { initEmailCopyLinks } from './ui/copy-email.ts';
import { initToast } from './ui/toast.ts';
import { showDialog } from './ui/dialog.ts';
import { getFeatureRefreshMessage } from './ui/feature-refresh-message.ts';
import { confirmLeaveSession } from './ui/leave-session-confirmation.ts';
import { createLongBackgroundWarning } from './ui/long-background-warning.ts';
import { initTabs } from './ui/tabs.ts';
import { initI18n } from './i18n/index.ts';
import { t } from './i18n/index.ts';
import { restoreAccountLoginReturnPath } from './account/login-return.ts';
import { initAccount } from './ui/account.ts';
import { initAccountRoomIdentity } from './account/room-identity.ts';
import { initVisualizer } from './ui/visualizer.ts';
import { initChat } from './ui/chat.ts';
import { initPlaylistView } from './ui/playlist-view.ts';
import { initHoverPointer } from './ui/hover-pointer.ts';
import { initKeyboardShortcuts } from './ui/keyboard-shortcuts.ts';
import { initPlayerControls } from './ui/player-controls.ts';
import { initKeepOpenNotice } from './ui/keep-open-notice.ts';
import { initGlobalFileDrop } from './ui/file-drop.ts';
import { initClearableEditors } from './ui/clearable-editors.ts';
import { initAllCustomScrollbars } from './ui/custom-scrollbar.ts';
import { initSettings } from './ui/settings.ts';
import { installBrowserControls } from './ui/control-entry.ts';
import { initSetup } from './ui/setup.ts';
import { failOpenSetupBootGuard } from './ui/setup-boot-guard.ts';
import { initDemoModeLoader } from './demo/loader.ts';
import { initProRoomBranding } from './pro-room/branding.ts';
import { initClaimLinkInOpenPage } from './pro-room/claim-link-in-open-page.ts';
import { initUiSounds } from './audio/ui-sounds.ts';
import { initContrastPreference } from './core/contrast.ts';

// ── Service Worker ──
import { NAVIGATION_SOURCE_EVENT, registerServiceWorker } from './sw-register.ts';
import {
  isForcedAppUpdatePending,
  subscribeForcedAppUpdatePresentation,
} from './core/app-build.ts';
import { showToast } from './ui/toast.ts';

declare global {
  interface Window {
    __MXQR?: unknown;
  }
}

// Tee console output into a ring buffer so `/debug console` can surface it on
// iOS, where Safari Web Inspector needs a tethered Mac. Install before the rest
// of bootstrap so runtime logs (YouTube sync, errors, etc.) are captured.
installConsoleCapture();

// ── System Compatibility Check ──

function checkSystemCompatibility(): void {
  let allPassed = true;

  // HTTPS check
  if (!window.isSecureContext) {
    allPassed = false;
    showToast(t('error.https_required'));
    log.warn('[App] Not a secure context');
  }

  if (allPassed) {
    log.info('[App] System compatibility check passed');
  }
}

// ── Wake Lock & visibility recovery wiring ──
// The wake-lock state machine itself lives in core/wake-lock.ts (leaf
// module) so feature code (ui/setup-shared.ts) never back-imports the
// bootstrap module. app.ts only owns the visibilitychange listener
// installation. app.ts must stay import-terminal (zero exports) — enforced
// by scripts/check-import-graph.mts RULE A.

function initWakeLock(): void {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;

    // Re-acquire keep-awake primitives after a visibility bounce.
    reacquireWakeLockIfActive();
  });

  log.info('[App] Wake Lock initialized (native API)');
}

interface AudioRecoveryIdentity {
  readonly intent: 'restore-playing-output' | 'retry-failed-play';
  /** null: the system-audio share this device receives. */
  readonly playback: LocalFileOutputIdentity | null;
  readonly sourceIntentIsCurrent?: () => boolean;
  readonly playRequestAttemptToken?: object;
  readonly confirmPlayRequestAttempt?: (attemptToken: object) => boolean;
  readonly retry?: () => Promise<boolean>;
  /** Stands in for a request that went stale while its output stayed broken. */
  readonly restoresOutputOnly?: true;
}

interface AudioRecoveryRequest {
  readonly reason: 'context-not-running' | 'clock-stalled';
  readonly source: 'play' | 'background-resume';
  readonly identity: AudioRecoveryIdentity;
}

/** The recovery dialog on screen (or closing after its tap). */
interface ActiveAudioRecovery {
  readonly abortController: AbortController;
  /** What its tap serves: a newer request for the same output takes this place. */
  request: AudioRecoveryRequest;
  /** What its tap acts for, once it came. */
  tapped: AudioRecoveryIdentity | null;
}

let audioRecoveryPrompt: Promise<boolean> | null = null;
let activeAudioRecovery: ActiveAudioRecovery | null = null;
let pendingAudioRecoveryRequest: AudioRecoveryRequest | null = null;
const longBackgroundWarning = createLongBackgroundWarning({
  hasAudioRecoveryPrompt: () => audioRecoveryPrompt !== null,
  isForcedUpdatePending: isForcedAppUpdatePending,
});

function captureAudioRecoveryIdentity(
  intent: AudioRecoveryIdentity['intent'],
  expectedQueueItemId: string | null,
  sourceIntentIsCurrent?: () => boolean,
  playRequestAttemptToken?: object,
  confirmPlayRequestAttempt?: (attemptToken: object) => boolean,
  retry?: () => Promise<boolean>,
): AudioRecoveryIdentity | null {
  const playback = captureLocalFileOutputIdentity();
  if (
    !getState('setup.sessionStarted') ||
    getState('playback.mode') !== 'file' ||
    !playback ||
    playback.queueItemId !== expectedQueueItemId ||
    isFilePipelineBusyForPlay() ||
    isLocalFilePaused() ||
    sourceIntentIsCurrent?.() === false ||
    (intent === 'retry-failed-play' && !retry) ||
    (intent === 'restore-playing-output' && !isPlaybackPlayingFile())
  ) {
    return null;
  }
  return {
    intent,
    playback,
    sourceIntentIsCurrent,
    playRequestAttemptToken,
    confirmPlayRequestAttempt,
    retry,
  };
}

/** A share that plays here. One paused on this device alone has no output to restore. */
function isReceivingSystemAudioShare(): boolean {
  return (
    isPlaybackPlayingSystemAudio() &&
    getState('systemAudio.isReceiving') &&
    !getState('systemAudio.isLocallyPaused')
  );
}

function isSameAudioRecoveryOutput(
  left: AudioRecoveryIdentity,
  right: AudioRecoveryIdentity,
): boolean {
  return left.playback && right.playback
    ? localFileOutputIdentitiesEqual(left.playback, right.playback)
    : left.playback === right.playback;
}

function audioRecoveryOutputStillCurrent(identity: AudioRecoveryIdentity): boolean {
  if (!identity.playback) {
    return getState('setup.sessionStarted') && isReceivingSystemAudioShare();
  }
  return Boolean(
    getState('setup.sessionStarted') &&
    getState('playback.mode') === 'file' &&
    (identity.intent === 'retry-failed-play' || isPlaybackPlayingFile()) &&
    !isLocalFilePaused() &&
    !isFilePipelineBusyForPlay() &&
    isLocalFileOutputIdentityCurrent(identity.playback),
  );
}

function audioRecoveryPlaybackIdentityStillCurrent(identity: AudioRecoveryIdentity): boolean {
  return document.visibilityState === 'visible' && audioRecoveryOutputStillCurrent(identity);
}

function audioRecoveryIdentityStillCurrent(identity: AudioRecoveryIdentity): boolean {
  return (
    identity.sourceIntentIsCurrent?.() !== false &&
    audioRecoveryPlaybackIdentityStillCurrent(identity)
  );
}

/** No owner has given this device its sound back yet. */
function isAudioOutputStillBroken(): boolean {
  const context = getExistingAudioContext();
  return (
    !context ||
    String(context.state) !== 'running' ||
    isPlayRequestRestartOwned(context) ||
    getPendingPlaybackScopeAttemptForHealth() !== null
  );
}

/**
 * A Standard guest's failed start of a file that already plays only aligns
 * this device, and every ping reply supersedes it. A restore does the same
 * and outlives those replies, so the dialog's tap restores instead.
 */
function isGuestCatchUpStart(identity: AudioRecoveryIdentity): boolean {
  return (
    identity.intent === 'retry-failed-play' && isStandardRoomMember() && isPlaybackPlayingFile()
  );
}

/**
 * Whether the open dialog still has something to restore. A request that a
 * newer start superseded keeps it while the same file plays with no sound,
 * and a hidden page alone never closes it: the return shows it again.
 */
function isAudioRecoveryDialogStillNeeded(identity: AudioRecoveryIdentity): boolean {
  if (!audioRecoveryOutputStillCurrent(identity)) return false;
  if (
    identity.sourceIntentIsCurrent?.() !== false &&
    !identity.restoresOutputOnly &&
    !isGuestCatchUpStart(identity)
  ) {
    return true;
  }
  return (!identity.playback || isPlaybackPlayingFile()) && isAudioOutputStillBroken();
}

/**
 * What a tap on the dialog does now: its own request while that is current,
 * otherwise a plain restore of the same output, which resumes the audio and
 * starts nothing by itself. null: that output is gone.
 */
function resolveAudioRecoveryTap(served: AudioRecoveryIdentity): AudioRecoveryIdentity | null {
  if (audioRecoveryIdentityStillCurrent(served) && !isGuestCatchUpStart(served)) return served;
  if (!audioRecoveryPlaybackIdentityStillCurrent(served)) return null;
  const attemptToken = served.playRequestAttemptToken;
  return {
    intent:
      !served.playback || isPlaybackPlayingFile() ? 'restore-playing-output' : 'retry-failed-play',
    playback: served.playback,
    playRequestAttemptToken:
      attemptToken && claimPlayRequestAttemptForDialog(attemptToken) ? attemptToken : undefined,
    restoresOutputOnly: true,
  };
}

/**
 * Hand a newer request for the same output to the dialog on screen, which
 * stays as it is until its tap. false: no such dialog waits.
 */
function serveWithOpenAudioRecoveryDialog(request: AudioRecoveryRequest): boolean {
  const active = activeAudioRecovery;
  if (
    !active ||
    active.tapped ||
    active.abortController.signal.aborted ||
    !isSameAudioRecoveryOutput(active.request.identity, request.identity)
  ) {
    return false;
  }
  const served = active.request.identity;
  if (
    request.identity.intent === 'restore-playing-output' &&
    served.intent === 'retry-failed-play' &&
    audioRecoveryIdentityStillCurrent(served) &&
    !isGuestCatchUpStart(served)
  ) {
    // A restore would lose the start this dialog still retries (a seek).
    return true;
  }
  const nextToken = request.identity.playRequestAttemptToken;
  // Its restart ended before this dialog could take it: nothing newer to serve.
  if (nextToken && !claimPlayRequestAttemptForDialog(nextToken)) return true;
  // A restart parked for this dialog's tap stays its to resume.
  const heldToken = served.playRequestAttemptToken;
  active.request =
    !nextToken && heldToken && claimPlayRequestAttemptForDialog(heldToken)
      ? { ...request, identity: { ...request.identity, playRequestAttemptToken: heldToken } }
      : request;
  return true;
}

function observeAudioRecoveryOperation(operation: Promise<unknown>, source: string): void {
  operation.catch((error) => {
    log.warn(`[Audio] ${source} failed outside the recovery boundary`, error);
  });
}

function primeIosAudioFromGesture(): void {
  const primer = document.getElementById('silent-trigger') as HTMLAudioElement | null;
  if (!primer) return;
  try {
    primer.currentTime = 0;
    void primer.play().catch((error) => log.debug('[Audio] Recovery primer failed', error));
  } catch (error) {
    log.debug('[Audio] Recovery primer unavailable', error);
  }
}

function isSameAudioRecoveryIdentity(
  left: AudioRecoveryIdentity,
  right: AudioRecoveryIdentity,
): boolean {
  return (
    left.intent === right.intent &&
    isSameAudioRecoveryOutput(left, right) &&
    left.sourceIntentIsCurrent === right.sourceIntentIsCurrent &&
    left.playRequestAttemptToken === right.playRequestAttemptToken &&
    left.confirmPlayRequestAttempt === right.confirmPlayRequestAttempt &&
    left.retry === right.retry
  );
}

function requestAudioOutputRecovery(
  reason: 'context-not-running' | 'clock-stalled',
  source: 'play' | 'background-resume',
  expectedQueueItemId: string | null,
  sourceIntentIsCurrent?: () => boolean,
  playRequestAttemptToken?: object,
  confirmPlayRequestAttempt?: (attemptToken: object) => boolean,
  retry?: () => Promise<boolean>,
): Promise<boolean> {
  const identity = captureAudioRecoveryIdentity(
    source === 'play' ? 'retry-failed-play' : 'restore-playing-output',
    expectedQueueItemId,
    sourceIntentIsCurrent,
    playRequestAttemptToken,
    confirmPlayRequestAttempt,
    retry,
  );
  if (!identity) return Promise.resolve(false);
  return runAudioRecoveryRequest({ reason, source, identity });
}

function runAudioRecoveryRequest(request: AudioRecoveryRequest): Promise<boolean> {
  // The forced update dialog owns the screen (RO-51): its Apply leaves the
  // page, so no recovery dialog opens behind it, follow-ups included.
  if (isForcedAppUpdatePending()) return Promise.resolve(false);
  const { source, identity } = request;
  if (!audioRecoveryIdentityStillCurrent(identity)) return Promise.resolve(false);
  if (audioRecoveryPrompt) {
    if (serveWithOpenAudioRecoveryDialog(request)) return audioRecoveryPrompt;
    pendingAudioRecoveryRequest = request;
    const served = activeAudioRecovery?.request.identity;
    if (
      !served ||
      !(
        isSameAudioRecoveryIdentity(served, identity) ||
        // The tap being served realigns this guest: its next start only waits.
        (isGuestCatchUpStart(identity) && isSameAudioRecoveryOutput(served, identity))
      )
    ) {
      activeAudioRecovery?.abortController.abort();
    }
    return audioRecoveryPrompt;
  }
  // This dialog takes the play-request attempt it serves: only such an
  // attempt is parked again after an outside resume and holds the context
  // for its tap (Phase 7 7B-2 and 7B-3). A notice declined or dropped before
  // this point leaves its attempt to the next PLAY's clock check. One that
  // ended while its request waited behind another dialog has no tap to serve.
  if (
    identity.playRequestAttemptToken &&
    !claimPlayRequestAttemptForDialog(identity.playRequestAttemptToken)
  ) {
    return Promise.resolve(false);
  }

  const abortController = new AbortController();
  const active: ActiveAudioRecovery = { abortController, request, tapped: null };
  activeAudioRecovery = active;

  let operationCommitted = false;
  let operationHealthClaimed = false;
  const operationStillCurrent = (): boolean =>
    !abortController.signal.aborted &&
    active.tapped !== null &&
    (activeAudioRecovery === active || operationCommitted) &&
    (operationHealthClaimed && active.tapped.intent === 'restore-playing-output'
      ? audioRecoveryPlaybackIdentityStillCurrent(active.tapped)
      : audioRecoveryIdentityStillCurrent(active.tapped));
  const enqueuePreparedPlayRequestRestart = (
    preparation: PlayRequestRestartPreparation,
    acting: AudioRecoveryIdentity,
  ): void => {
    const enqueue = (): void => {
      if (
        abortController.signal.aborted ||
        !preparation.isCurrent() ||
        !audioRecoveryIdentityStillCurrent(acting)
      ) {
        return;
      }
      const next: AudioRecoveryRequest = {
        reason: 'clock-stalled',
        source,
        identity: {
          ...acting,
          playRequestAttemptToken: preparation.attemptToken,
        },
      };
      if (activeAudioRecovery === active) {
        pendingAudioRecoveryRequest = next;
        return;
      }
      observeAudioRecoveryOperation(runAudioRecoveryRequest(next), 'queued recovery');
    };

    if (preparation.status === 'prepared') {
      enqueue();
      return;
    }
    observeAudioRecoveryOperation(
      preparation.whenPrepared.then((prepared) => {
        if (prepared) enqueue();
      }),
      'foreground restart preparation',
    );
  };
  let gesture: ReturnType<typeof beginAudioOutputGestureRecovery> = null;
  // A tap that met the owner parking this same attempt again (an outside
  // resume undid its suspension, and its preparation reads not current until
  // it is parked): the owner keeps the attempt for it, so the close does not
  // retire it, and the same request shows again once it is parked (Phase 7
  // 7B-2). Transport's one notice and its closures stay as they are.
  let reprepared: Promise<boolean> | null = null;
  const noteReprepared = (): void => {
    const attemptToken = active.request.identity.playRequestAttemptToken;
    if (!reprepared && attemptToken) reprepared = whenPlayRequestAttemptReprepared(attemptToken);
  };
  const showAgainWhenReprepared = (parked: Promise<boolean>, attemptToken: object): void => {
    observeAudioRecoveryOperation(
      parked.then((ready) => {
        if (!ready) return;
        // Another dialog owns the screen now, or the request is no longer
        // current: let the attempt go, as the close would have.
        const again = resolveAudioRecoveryTap(active.request.identity);
        if (audioRecoveryPrompt || isForcedAppUpdatePending() || !again) {
          retireAudioContextRecoveryAttempt(attemptToken);
          return;
        }
        observeAudioRecoveryOperation(
          runAudioRecoveryRequest({ ...active.request, identity: again }),
          'reprepared recovery',
        );
      }),
      'recovery re-park',
    );
  };
  // Whatever asked for it, this dialog explains the return from the
  // background itself, so the generic warning steps aside for this return.
  longBackgroundWarning.yieldToAudioRecovery();
  const operation = showDialog({
    title: t('dialog.audio_recovery_title'),
    message: t('dialog.audio_recovery_message'),
    buttonText: t('dialog.audio_recovery_action'),
    // Only this tap can restart the audio; Back and Escape keep the dialog.
    closeOnBack: false,
    defaultFocus: 'primary',
    signal: abortController.signal,
    onPrimaryActivation: () => {
      noteReprepared();
      if (reprepared || abortController.signal.aborted) return;
      const acting = resolveAudioRecoveryTap(active.request.identity);
      if (!acting) return;
      active.tapped = acting;
      primeIosAudioFromGesture();
      // The owner picks the branch and resumes inside this activation; after
      // the dialog closes it waits, checks the clock and commits or prepares
      // a restart, reading this dialog's currency (RO-01, Phase 7 7C-2).
      gesture = beginAudioOutputGestureRecovery(
        {
          playRequestAttemptToken: acting.playRequestAttemptToken,
          intent: acting.intent,
        },
        {
          isCurrent: operationStillCurrent,
          signal: abortController.signal,
          confirm: acting.confirmPlayRequestAttempt,
          unhealthy: (health) => {
            log.warn('[Audio] Output remains unhealthy after gesture recovery', {
              reason: active.request.reason,
              health: health.reason,
              state: health.state,
            });
          },
        },
      );
    },
  })
    .then(async (result) => {
      const acting = active.tapped;
      if (result.action !== 'ok' || !gesture || !acting || !operationStillCurrent()) {
        if (result.action === 'ok') noteReprepared();
        return false;
      }
      const recovery = await gesture.finish();
      if (recovery.kind === 'escalated') {
        // A synchronous preparation event races with this still-open
        // dialog and is intentionally deduplicated. Preserve the exact
        // incident for the next actionable activation.
        pendingAudioRecoveryRequest = {
          reason: 'clock-stalled',
          source: active.request.source,
          identity: acting,
        };
        return false;
      }
      if (recovery.kind === 'not-running') {
        // The browser refused this tap's resume, or gave no answer in time:
        // the sound is still off, so the dialog waits for another tap.
        pendingAudioRecoveryRequest ??= {
          reason: 'context-not-running',
          source: active.request.source,
          identity: acting,
        };
        return false;
      }
      if (recovery.kind === 'clock-stalled') {
        enqueuePreparedPlayRequestRestart(recovery.preparation, acting);
        return false;
      }
      if (recovery.kind !== 'recovered') return false;
      operationHealthClaimed = true;
      if (acting.intent === 'retry-failed-play') {
        const started = await acting.retry?.();
        if (
          !started ||
          !operationStillCurrent() ||
          !audioRecoveryPlaybackIdentityStillCurrent(acting)
        ) {
          // A foreground restart the owner confirmed empties its slot: there
          // is no restart left to retire or re-arm.
          log.warn('[Audio] Exact failed PLAY retry was superseded or did not start');
          return false;
        }
      }
      await applySettingsAsync();
      if (!operationStillCurrent()) return false;
      operationCommitted = true;
      if (
        acting.playback &&
        acting.intent === 'restore-playing-output' &&
        !recovery.rejoinEmitted
      ) {
        bus.emit('playback:local-output-rejoin', {
          reason: 'audio-recovery-gesture',
          mode: 'file',
          isCurrent: operationStillCurrent,
        });
      }
      log.info('[Audio] Local output recovered from foreground interruption', {
        reason: active.request.reason,
      });
      return true;
    })
    .catch((error) => {
      log.warn('[Audio] Recovery dialog failed', error);
      return false;
    })
    .finally(() => {
      if (audioRecoveryPrompt !== operation) return;
      const attemptToken = active.request.identity.playRequestAttemptToken;
      if (attemptToken && !reprepared) retireAudioContextRecoveryAttempt(attemptToken);
      audioRecoveryPrompt = null;
      activeAudioRecovery = null;
      const next = pendingAudioRecoveryRequest;
      pendingAudioRecoveryRequest = null;
      // A tap that brought the sound back has realigned a guest already.
      if (next && !(operationHealthClaimed && isGuestCatchUpStart(next.identity))) {
        queueMicrotask(() => {
          observeAudioRecoveryOperation(runAudioRecoveryRequest(next), 'follow-up recovery');
        });
      }
      if (attemptToken && reprepared) showAgainWhenReprepared(reprepared, attemptToken);
    });
  audioRecoveryPrompt = operation;
  return operation;
}

/**
 * Restore this device's local-file output after a background return, native picker or explicit iOS Play.
 * Resolves true when audio recovery owns, or has already published, the
 * participant-local file alignment for this return, so the background-return
 * Sync must not start a competing one.
 */
async function resumeAudioForBackgroundRecovery(request?: LocalOutputCheck): Promise<boolean> {
  if (!isPlaybackPlayingFile() && !isReceivingSystemAudioShare()) return false;

  // The app guard is registered before the lazily-created AudioContext
  // binding. Yield one task so every visibility listener can publish its
  // exact incident before the inspector captures one-shot recovery tokens.
  await delay(0);
  if (isReceivingSystemAudioShare() && getPendingPlaybackScopeAttemptForHealth()) {
    // The owner resumes a received share and asks for its dialog by itself.
    longBackgroundWarning.yieldToAudioRecovery();
  }
  if (!isPlaybackPlayingFile()) return false;
  if (request) {
    if (pendingOutputCheck !== request) return false;
    pendingOutputCheck = null;
    if (
      document.visibilityState !== 'visible' ||
      !isLocalFileOutputIdentityCurrent(request.playback) ||
      request.source !== getPlayerNode() ||
      isLocalFilePaused() ||
      isForcedAppUpdatePending()
    )
      return false;
    if (recheckInterruptedFileOutput() || audioRecoveryPrompt) return true;
  }

  const output = await inspectBackgroundFileOutput();
  if (output.status === 'stale') {
    // A native state-interruption attempt is the sole owner of its async
    // proof and any recovery prompt. Suppress the generic long-background
    // dialog while that owner is pending so the two dialogs cannot race.
    if (getPendingPlaybackScopeAttemptForHealth()) {
      longBackgroundWarning.yieldToAudioRecovery();
    }
    // A superseded sample belongs to that owner, a parked foreground restart,
    // or a newer playback identity. Only an early, inconclusive clock sample
    // leaves a running output whose alignment is still unowned.
    return output.reason !== 'inconclusive';
  }
  if (output.status === 'needs-gesture') {
    const reason = output.reason === 'clock-stalled' ? 'clock-stalled' : 'context-not-running';
    longBackgroundWarning.yieldToAudioRecovery();
    const queueItemId = captureLocalFileOutputIdentity()?.queueItemId ?? null;
    const attempt = getPendingPlaybackScopeAttemptForHealth();
    const isCurrent = attempt
      ? () => getPendingPlaybackScopeAttemptForHealth() === attempt
      : undefined;
    bus.emit('audio:output-recovery-needed', {
      reason,
      source: 'background-resume',
      queueItemId,
      isCurrent,
    });
    // The dialog's gesture publishes the rejoin that aligns this output.
    await requestAudioOutputRecovery(reason, 'background-resume', queueItemId, isCurrent);
    return true;
  }
  if (output.status === 'not-applicable') return false;
  // A healthy local check has no settings, play-lock or room work to do.
  if (request && !output.rejoinRequired) return false;

  // applySettingsAsync is intentionally synchronous; do not insert a
  // microtask gap between the inspector's exact source claim and rejoin.
  if (isAudioReady()) applySettingsAsync();
  if (output.isCurrent?.() !== true) return true;
  const lockRecovery = request
    ? null
    : recoverStalePlayLock('background-resume', Date.now(), {
        preservePlaybackState: true,
      });
  if (lockRecovery?.recovered) {
    log.warn('[Audio] Foreground recovery discarded a stalled play owner', lockRecovery.snapshot);
  }
  if (output.rejoinEmitted) return true;
  if (!output.rejoinRequired && !lockRecovery?.recovered) return false;
  const rejoinIdentityCurrent = lockRecovery?.recovered
    ? output.isPlaybackCurrent?.() === true
    : output.isCurrent?.() === true;
  if (!rejoinIdentityCurrent) return true;
  // The rejoin router performs the room's file alignment (PRO
  // reconciliation, guest re-sync, or a host's local rebuild).
  bus.emit('playback:local-output-rejoin', {
    reason: 'background-resume',
    mode: 'file',
    isCurrent: () =>
      output.isPlaybackCurrent?.() === true && isPlaybackPlayingFile() && !isLocalFilePaused(),
  });
  return true;
}

async function recoverLongBackgroundResume(hiddenMs: number): Promise<void> {
  // This return already inspects local output, including a picker dismissal
  // delivered just before visibilitychange. Never start a second sampler.
  reloadingPickerCheck = null;
  pendingOutputCheck = null;
  log.warn(`[App] Background resume (${Math.round(hiddenMs / 1000)}s): attempting recovery`);

  longBackgroundWarning.beginIncident();
  await runBackgroundResumeRecovery(hiddenMs, {
    // Reconcile suspended RTC state before awaiting audio recovery. Mobile
    // WebKit can dispatch the queued connection-state event immediately after
    // visibilitychange, so this explicit hook owns the elapsed hidden time.
    recoverPeer: recoverPeerAfterBackground,
    reacquireWakeLock: reacquireWakeLockIfActive,
    recoverAudio: resumeAudioForBackgroundRecovery,
    onAudioRecoveryError: (error) => {
      log.warn('[App] Background audio recovery failed', error);
    },
    // Every return then performs the Sync button's room alignment. A recovery
    // dialog that is still open (for example from an earlier failed PLAY)
    // owns the file output as much as one this return opened.
    syncRoom: ({ peer, audio }) =>
      syncRoomOnBackgroundReturn(() => ({
        peerRecovery: peer,
        fileOutputOwned: audio === true || audioRecoveryPrompt !== null,
      })),
  });
}

interface LocalOutputCheck {
  readonly playback: LocalFileOutputIdentity;
  source: ReturnType<typeof getPlayerNode>;
  phase: 'picker' | 'play' | 'picker-ready' | 'play-ready';
}

let pendingOutputCheck: LocalOutputCheck | null = null;

/**
 * A picker check whose PRO recovery loads the file again. The load retires the
 * old buffer and source, so only the track is kept until the new source starts.
 */
let reloadingPickerCheck: {
  readonly queueItemId: string;
  readonly roomEpoch: number;
  closed: boolean;
} | null = null;

function initAudioOutputRecovery(): void {
  // The forced update dialog takes a return's one dialog slot (RO-51): it
  // withdraws the warning and the audio recovery dialog, open or queued.
  subscribeForcedAppUpdatePresentation(() => {
    longBackgroundWarning.yieldToForcedUpdate();
    pendingAudioRecoveryRequest = null;
    activeAudioRecovery?.abortController.abort();
  });
  const withdrawSettledDialog = (): void => {
    const active = activeAudioRecovery;
    if (!active) return;
    const needed = active.tapped
      ? audioRecoveryIdentityStillCurrent(active.tapped)
      : isAudioRecoveryDialogStillNeeded(active.request.identity);
    if (!needed) active.abortController.abort();
  };
  const abortSupersededRecovery = (): void => {
    if (
      pendingOutputCheck &&
      (!getState('setup.sessionStarted') ||
        (pendingOutputCheck.phase !== 'play' && !isPlaybackPlayingFile()) ||
        !isLocalFileOutputIdentityCurrent(pendingOutputCheck.playback))
    ) {
      pendingOutputCheck = null;
    }
    withdrawSettledDialog();
  };
  bus.on('state:playback.activity', abortSupersededRecovery);
  bus.on('state:playback.mode', abortSupersededRecovery);
  bus.on('state:systemAudio.isReceiving', abortSupersededRecovery);
  bus.on('state:systemAudio.isLocallyPaused', () => {
    abortSupersededRecovery();
    // The output can have broken during the pause, when nobody asked for a tap.
    if (!isReceivingSystemAudioShare() || !isAudioOutputStillBroken()) return;
    observeAudioRecoveryOperation(
      runAudioRecoveryRequest({
        reason: 'context-not-running',
        source: 'background-resume',
        identity: {
          intent: 'restore-playing-output',
          playback: null,
          restoresOutputOnly: true,
        },
      }),
      'share played again here',
    );
  });
  bus.on('state:playlist.currentQueueItemId', abortSupersededRecovery);
  bus.on('state:files.current', abortSupersededRecovery);
  bus.on('state:demo.active', abortSupersededRecovery);
  bus.on('state:demo.currentTrackIndex', abortSupersededRecovery);
  bus.on('player:buffer-changed', abortSupersededRecovery);
  bus.on('state:room.context', abortSupersededRecovery);
  bus.on('state:setup.sessionStarted', abortSupersededRecovery);
  bus.on('playback:local-output-rejoin', ({ reason }) => {
    if (reason !== 'audio-context-recovered') return;
    const check = pendingOutputCheck;
    const room = getRoomContext();
    if (
      room.kind === 'pro' &&
      check?.playback.kind === 'queue-file' &&
      check.source === getPlayerNode() &&
      (check.phase === 'picker' || check.phase === 'picker-ready')
    ) {
      reloadingPickerCheck = {
        queueItemId: check.playback.queueItemId,
        roomEpoch: room.epoch,
        closed: check.phase === 'picker-ready',
      };
    }
    // WebKit can grant the original resume after the deadline, before the
    // user taps. Withdraw only a prompt the verified attempt no longer owns.
    if (!activeAudioRecovery?.tapped) withdrawSettledDialog();
  });
  // A newer start that played (a guest's next ping reply) ends the wait too.
  bus.on('ui:loop-start', () => {
    if (!activeAudioRecovery?.tapped) withdrawSettledDialog();
  });
  bus.on('player:recovered-output-replaced', (previous, current) => {
    // Quick Look can interrupt, briefly recover and then freeze the new source
    // before the picker closes. Follow only this committed replacement, never
    // an intervening seek, Play or change of track.
    if (!previous) {
      const reloading = reloadingPickerCheck;
      reloadingPickerCheck = null;
      const playback = captureLocalFileOutputIdentity();
      if (
        reloading &&
        playback?.kind === 'queue-file' &&
        playback.queueItemId === reloading.queueItemId &&
        playback.roomEpoch === reloading.roomEpoch &&
        getPlayerNode() === current &&
        isPlaybackPlayingFile() &&
        !isLocalFilePaused()
      ) {
        pendingOutputCheck = {
          playback,
          source: current,
          phase: reloading.closed ? 'picker-ready' : 'picker',
        };
        inspectReadyOutput();
      }
      return;
    }
    const check = pendingOutputCheck;
    if (
      (check?.phase === 'picker' || check?.phase === 'picker-ready') &&
      check.source === previous &&
      getPlayerNode() === current &&
      isLocalFileOutputIdentityCurrent(check.playback) &&
      isPlaybackPlayingFile() &&
      !isLocalFilePaused()
    ) {
      check.source = current;
    }
  });
  const inspectReadyOutput = (): void => {
    if (
      (pendingOutputCheck?.phase === 'picker-ready' ||
        pendingOutputCheck?.phase === 'play-ready') &&
      document.visibilityState === 'visible'
    ) {
      observeAudioRecoveryOperation(
        resumeAudioForBackgroundRecovery(pendingOutputCheck),
        'local file output check',
      );
    }
  };
  document.addEventListener('visibilitychange', inspectReadyOutput);
  bus.on('audio:file-play-gesture', () => {
    const playback = captureLocalFileOutputIdentity();
    if (
      playback?.kind !== 'queue-file' ||
      document.visibilityState !== 'visible' ||
      audioRecoveryPrompt ||
      isForcedAppUpdatePending()
    )
      return;
    // The existing PLAY already resumes the context and replaces the source.
    // Unlock iOS synchronously, then verify only after PLAY actually starts.
    primeIosAudioFromGesture();
    reloadingPickerCheck = null;
    pendingOutputCheck = { playback, source: null, phase: 'play' };
  });
  bus.on('ui:loop-start', () => {
    if (pendingOutputCheck?.phase !== 'play') return;
    pendingOutputCheck = {
      playback: pendingOutputCheck.playback,
      source: getPlayerNode(),
      phase: 'play-ready',
    };
    inspectReadyOutput();
  });
  bus.on('app:file-picker', (phase) => {
    if (phase === 'open') {
      reloadingPickerCheck = null;
      const playback = captureLocalFileOutputIdentity();
      const source = getPlayerNode();
      pendingOutputCheck =
        playback?.kind === 'queue-file' && source && isPlaybackPlayingFile() && !isLocalFilePaused()
          ? { playback, source, phase: 'picker' }
          : null;
    } else {
      if (reloadingPickerCheck) reloadingPickerCheck.closed = true;
      if (pendingOutputCheck?.phase === 'picker') {
        pendingOutputCheck.phase = 'picker-ready';
        inspectReadyOutput();
      }
    }
  });
  bus.on('audio:output-recovery-needed', (event) => {
    countAudioRecovery(event.source === 'play' ? DIALOG_REQUESTS_PLAY : DIALOG_REQUESTS_RETURN);
    if (event.source === 'background-resume') {
      longBackgroundWarning.yieldToAudioRecovery();
    }
    observeAudioRecoveryOperation(
      event.mode === 'system-audio'
        ? runAudioRecoveryRequest({
            reason: event.reason,
            source: event.source,
            identity: {
              intent: 'restore-playing-output',
              playback: null,
              sourceIntentIsCurrent: event.isCurrent,
            },
          })
        : requestAudioOutputRecovery(
            event.reason,
            event.source,
            event.queueItemId,
            event.isCurrent,
            event.playRequestAttemptToken,
            event.confirmPlayRequestAttempt,
            event.retry,
          ),
      'event-triggered recovery',
    );
  });
}

/** A room that Back, or closing the page, must not leave without asking. */
function isRoomGuarded(): boolean {
  return isGuardedSession({
    sessionStarted: getState('setup.sessionStarted'),
    role: getState('network.appRole'),
    roomId: getRoomContext().roomId,
    hostsGuests: hasGuestsInStandardRoomHere(),
  });
}

function hasActiveBackgroundResumeSession(): boolean {
  return (
    getState('setup.sessionStarted') &&
    getState('network.appRole') !== 'idle' &&
    getState('network.sessionCode').trim().length > 0
  );
}

// Global error handlers
// addEventListener (not `window.onerror = ...`) so we don't clobber any
// host-injected handler the embedding wrapper (e.g. a WebView bridge)
// might have installed before our bootstrap ran.
window.addEventListener('error', (e) => {
  log.error(`[Global] ${e.message} at ${e.filename}:${e.lineno}:${e.colno}`, e.error);
});
window.addEventListener('unhandledrejection', (e) => {
  log.error('[Global] Unhandled rejection:', e.reason);
});

// Page-lifecycle (beforeunload / pagehide) handling lives in
// `core/page-lifecycle.ts`, and the back-forward cache return in the
// navigation owner (`core/session-reset.ts`, `initPageNavigation`). Both are
// dependency-injected so the branching can be unit-tested without dragging in
// the full bootstrap graph. See those files for the rationale behind each
// branch and the app-wide rule about `claimUnloadExemption()`.

// ── Back-Button Guard ──
//
// `beforeunload` above can't actually catch the back button cleanly — by the
// time the dialog shows, the browser has already begun tearing down the
// page (the data channel / RTCPeerConnection gets pulled out from under
// us, and even if the user picks "stay", the session is unrecoverable).
//
// History API trick: while a session runs or a window is open, keep one
// guard entry on the stack. When the user presses back the browser pops that
// entry and fires `popstate` — NOT a real page unload — so the page stays
// intact. Back then closes the topmost window, like a native app. With no
// window open, a session shows a custom leave dialog instead: on confirm we
// call leaveSession() explicitly. After each UI change the common R policy
// waits for its closing surface and two frames before restoring one guard.
// Outside a room, a Back with no window continues to the previous page.
//
// Arming is event-driven (a session start or a window opening) rather than
// seeded at bootstrap: a guard on the bare landing view would only add a
// history entry for Back to pass through.
//
// Complements (does not replace) `beforeunload`: tab close, refresh, and
// direct URL changes still route through the beforeunload confirmation.
function initBackButtonGuard(): void {
  const backHistory = createBackButtonHistory({
    navigateHome: () => navigateToAppHome(),
    getCurrentUrl: () => currentRoomPageUrl(getRoomContext(), getState('setup.sessionStarted')),
    onNavigationError: (error) => log.warn('[App] Back navigation failed:', error),
  });
  const controller = createBackButtonGuardController({
    isSessionActive: isRoomGuarded,
    hasOpenWindow,
    closeTopWindow: offerBackToTopWindow,
    whenSurfaceSettled: whenBackSurfaceSettled,
    isSurfaceReady: () =>
      !getState('setup.sessionStarted') ||
      !document.getElementById('setup-overlay')?.classList.contains('active'),
    isDocumentVisible: () => document.visibilityState === 'visible',
    isNavigationPending: isSessionResetPending,
    currentHistoryPosition: backHistory.current,
    pushGuard: backHistory.pushGuard,
    navigateBack: () => history.back(),
    requestFrame: (callback) => window.requestAnimationFrame(callback),
    cancelFrame: (id) => window.cancelAnimationFrame(id),
    // Browser history may lead to the landing page, another site, or a blank
    // tab, so the copy describes the action without naming a destination.
    requestLeaveConfirmation: () => confirmLeaveSession('history'),
    onLeaveConfirmed: () => {
      const reset = scheduleSessionReset(t('dialog.leaving_session'), () => {
        try {
          leaveSession();
        } catch (e) {
          log.warn('[App] leaveSession failed:', e);
        }

        // Rearming is deferred, so a guard may or may not exist at confirm.
        // Traverse only entries owned by this document, then leave once.
        backHistory.leave();
      });
      reset?.onRecovered(() => {
        backHistory.cancelLeave();
        controller.recoverNavigation();
      });
    },
    onSeedError: (error) => log.warn('[App] Back-button guard seed failed:', error),
    onConfirmationError: (error) => log.warn('[App] Back-button dialog failed:', error),
  });

  // Arm only after setup actually succeeds. Provisional host/guest roles are
  // soft-cancellable and must not leave a duplicate landing history entry. The
  // exception is a host's code screen that another device has joined.
  bus.on('state:network.appRole', controller.handleStateChange);
  bus.on('state:setup.sessionStarted', controller.handleStateChange);
  bus.on('state:room.context', controller.handleStateChange);
  bus.on('state:network.connectedPeers', controller.handleStateChange);
  bus.on('setup:app-entrance', controller.handleStateChange);
  onOverlayStackChange(controller.handleStateChange);
  // A Back absorbed while a navigation held the page re-arms once it settles
  // in this document (owner decision 5, 2026-10-23).
  onNavigationPendingChange(controller.handleStateChange);
  // An exit that leaves the room asks through the same confirmation as an
  // unused Back: the demo tour of a guest who cannot end it, on its visible
  // exit, Escape and Back alike (owner decision 2026-10-28).
  bus.on('ui:request-leave-session', controller.requestLeave);
  window.addEventListener('popstate', controller.handlePopState);
  window.addEventListener('pagehide', controller.suspend);
  window.addEventListener('pageshow', controller.resume);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') controller.suspend();
    else controller.resume();
  });
  // A window may already be open before this guard starts.
  controller.handleStateChange();
}

// ── Bootstrap ──

const bootstrapReadiness = new BootstrapReadinessLedger();
let bootstrapReadinessPublished = false;

type PublishedBootstrapState = BootstrapReadinessSnapshot['state'] | 'bootstrapping' | 'aborted';

function publishBootstrapDataset(
  state: PublishedBootstrapState,
  snapshot?: BootstrapReadinessSnapshot,
): void {
  try {
    const root = document.documentElement;
    root.dataset.bootstrapState = state;

    if (!snapshot) {
      root.dataset.bootstrapStepCount = '0';
      root.dataset.bootstrapFailureCount = '0';
      root.dataset.bootstrapFallbackCount = '0';
      delete root.dataset.bootstrapFailures;
      delete root.dataset.bootstrapFallbacks;
      return;
    }

    root.dataset.bootstrapStepCount = String(snapshot.total);
    root.dataset.bootstrapFailureCount = String(snapshot.failures.length);
    root.dataset.bootstrapFallbackCount = String(snapshot.fallbacks.length);
    root.dataset.bootstrapFailures = snapshot.failures.map(({ name }) => name).join(',');
    root.dataset.bootstrapFallbacks = snapshot.fallbacks.map(({ name }) => name).join(',');
  } catch (e) {
    // Observability must never become a new bootstrap dependency.
    log.warn('[App] Bootstrap state publication failed:', e);
  }
}

function publishBootstrapReadiness(): void {
  const snapshot = bootstrapReadiness.snapshot();
  publishBootstrapDataset(snapshot.state, snapshot);

  const summary = formatBootstrapReadinessSummary(snapshot);
  if (snapshot.state === 'ready') {
    log.info(summary);
  } else {
    // Production defaults to WARN, so a degraded completion remains visible.
    log.warn(summary);
  }

  bootstrapReadinessPublished = true;
}

function recordSyncWorkerFallback(): void {
  const changed = bootstrapReadiness.recordFallback('SyncWorker', 'worker');
  if (changed && bootstrapReadinessPublished) publishBootstrapReadiness();
}

function recordCachedNavigationFallback(): void {
  if (
    bootstrapReadiness.recordFallback('CachedNavigation', 'orchestration') &&
    bootstrapReadinessPublished
  ) {
    publishBootstrapReadiness();
  }
}

type LazyFeatureFailure = {
  feature: LazyFeatureName;
  error: unknown;
};

const runLazyFeatureRecovery = createReloadRecoveryLatch<LazyFeatureFailure>({
  async present({ error }) {
    // Its own copy, not the waiting-worker update dialog's: this dialog can
    // open in a room and says the app was updated and needs a refresh to keep
    // working. Owner decision 2026-10-11. Close on the left (owner decision
    // 2026-10-28, reversing decision 7) declines like Back: only the feature
    // that failed stays unopened, and the room stays as it is. The body names
    // the network for a feature that failed offline, and in a room it says
    // what the refresh costs, which can change while the dialog is open.
    const result = await showDialog({
      title: t('dialog.feature_refresh_title'),
      message: () => getFeatureRefreshMessage(error),
      refreshOn: subscribeRoomAuthorityLifecycle,
      buttonText: t('common.refresh'),
      secondaryText: t('common.close'),
      defaultFocus: 'primary',
    });
    return result.action === 'ok' ? 'accept' : 'decline';
  },
  reload(_failure, onRecovered) {
    scheduleDocumentReload(t('dialog.refreshing_session'), onRecovered);
  },
  onDeclined({ feature }) {
    // Close, Back and Escape are a choice, so no error toast follows them
    // (owner decision 2026-10-28). A dialog that could not open already
    // showed its message as a toast (showDialog's fallback).
    log.info(`[App] ${feature} reload recovery declined; the feature stays unopened`);
  },
  onRecovered({ feature, error }) {
    // A WebKit reload can be cancelled or become a no-op while the old
    // document remains alive. Reopening the same modal from the recovery
    // callback creates a recovery-dialog loop without changing the cached
    // module graph. End this attempt; a later explicit feature action can
    // offer recovery again.
    log.warn(`[App] ${feature} reload recovery returned to the stale document`, error);
    showToast(t('error.network_generic'));
  },
  onPresentationFailure(_failure, dialogError) {
    log.error('[App] Lazy feature recovery dialog failed:', dialogError);
    showToast(t('error.network_generic'));
  },
});

function reportLazyFeatureLoadFailure(feature: LazyFeatureName, error: unknown): void {
  log.error(`[App] ${feature} feature load failed; reload required:`, error);
  runLazyFeatureRecovery({ feature, error });
}

// bootstrap.js probes before the module graph, while sw-register repeats the
// probe after load. Consume both boundaries so a cache-served shell is never
// published as fully online-ready even when the first worker reply races the
// app module download.
if (document.documentElement.dataset.mxqrNavigationSource === 'cache-fallback') {
  recordCachedNavigationFallback();
}
window.addEventListener(NAVIGATION_SOURCE_EVENT, (event) => {
  if ((event as CustomEvent<{ source?: unknown }>).detail?.source === 'cache-fallback') {
    recordCachedNavigationFallback();
  }
});

async function bootstrap(): Promise<void> {
  log.info(`[App] MUSIXQUARE bootstrap (instance: ${INSTANCE_ID})`);

  // WebKit runs this module before the app stylesheet the parser placed ahead
  // of it has loaded (Chromium waits, as the HTML standard asks). Unstyled,
  // setup's boot-failure check reads the failure surface as shown.
  await whenAppStylesheetsSettled();

  /** Wrap an init call so a single failure doesn't crash the entire bootstrap. */
  function safeInit(name: string, fn: () => void): void {
    const result = bootstrapReadiness.runSync(name, fn);
    if (!result.ok) log.error(`[App] ${name} init failed:`, result.error);
  }

  // 1. Platform detection & viewport height
  safeInit('Platform', initPlatform);
  safeInit('ContrastPreference', initContrastPreference);
  // The one owner of whether the user can hover; every hover rule and check
  // reads it, so it starts before any UI module and fails on its own.
  safeInit('HoverPointer', initHoverPointer);

  // 2. Core UI init (must run before other UI modules)
  safeInit('OverlayObservers', initOverlayObservers);
  safeInit('Toast', initToast);
  safeInit('EmailCopy', initEmailCopyLinks);
  safeInit('Tabs', initTabs);
  // A standalone PWA may relaunch at `/` with a durable PRO-room return.
  // Restore that room route before initializing its language and account state.
  safeInit('Account login return path', restoreAccountLoginReturnPath);
  await runBootstrapStepAsync(bootstrapReadiness, 'I18n', initI18n, (e) =>
    log.error('[App] I18n init failed:', e),
  );
  safeInit('Account', initAccount);
  safeInit('Account room identity', initAccountRoomIdentity);

  // 3. Player & Media
  safeInit('Playback', initPlayback);
  safeInit('Playlist', initPlaylist);
  safeInit('DecodeHandlers', initDecodeHandlers);

  // 4. Audio engine (deferred init — Web Audio API context on user interaction)
  // Engine, effects, channel register bus listeners at import time
  safeInit('EffectsHandlers', initEffectsHandlers);

  // 5. Network (registers listeners; transport startup is deferred to the
  // host/guest flow in setup.ts).
  safeInit('Protocol', initProtocol);
  safeInit('StandardQueueMutationAuthority', initStandardQueueMutationAuthority);
  safeInit('PeerHandlers', initPeerHandlers);
  safeInit('HostPresence', initHostPresence);
  safeInit('Sync', initSync);
  safeInit('Orchestrator', initOrchestrator);
  // 6. Workers & Storage
  setSyncWorkerFailureObserver(recordSyncWorkerFallback);
  try {
    const syncW = new Worker(new URL('./workers/sync.worker.ts', import.meta.url), {
      type: 'module',
    });
    syncW.onerror = (ev) => {
      log.error('[App] SyncWorker error:', ev.message || ev);
      handleSyncWorkerFailure(ev);
    };
    setSyncWorker(syncW);
    syncW.postMessage({ command: 'INIT_INSTANCE', instanceId: INSTANCE_ID });
    bootstrapReadiness.recordSuccess('SyncWorker', 'worker');
    log.info('[App] SyncWorker started');
  } catch (e) {
    log.warn('[App] SyncWorker failed:', e);
    handleSyncWorkerFailure(e);
  }

  // RAM-only STORAGE_* commands are dispatched in-process by
  // storage/storage.ts → ramstore.ts.
  // Transfer / Preload / Recovery initialize unconditionally because storage
  // dispatch is already available in-process.
  safeInit('Transfer', initTransfer);
  safeInit('Preload', initPreload);
  safeInit('Recovery', initRecovery);
  safeInit('RemoteShare', initRemoteShare);

  // 7. YouTube
  safeInit('YouTube', initYouTube);
  safeInit('YouTubeSync', initYouTubeSync);

  // 8. UI modules (binds DOM events)
  safeInit('UiSounds', initUiSounds);
  safeInit('Visualizer', initVisualizer);
  safeInit('Chat', initChat);
  safeInit('PlaylistView', initPlaylistView);
  safeInit('PlayerControls', initPlayerControls);
  safeInit('KeepOpenNotice', initKeepOpenNotice);
  safeInit('GlobalFileDrop', initGlobalFileDrop);
  safeInit('ClearableEditors', initClearableEditors);
  safeInit('Settings', initSettings);
  safeInit('Connect', () => {
    bus.on('app:lazy-feature-load-failed', reportLazyFeatureLoadFailure);
    const load = createLatchedFeatureLoader('connect', async () => {
      const { connectSessionRuntimeReady } = await import('./ui/connect-session-runtime.ts');
      await connectSessionRuntimeReady;
    });
    bus.on('state:network.appRole', (role) => {
      if (role === 'host' || role === 'guest') load();
    });
    bus.on('ui:connect-tab-opened', () => load(true));
    const role = getState('network.appRole');
    if (role === 'host' || role === 'guest') load();
  });
  safeInit('CustomScrollbars', initAllCustomScrollbars);
  safeInit('Setup', () => {
    try {
      initSetup();
    } catch (error) {
      // The parser-time setup guard must not turn a recoverable feature-init
      // failure into a permanently blank shell. A successful setup releases
      // it only after the overlay owns the visible frame.
      failOpenSetupBootGuard();
      throw error;
    }
  });
  safeInit('DemoMode', initDemoModeLoader);
  safeInit('AnnouncementPolling', () => {
    const load = createLatchedFeatureLoader('announcement', async () => {
      const { initAnnouncementPolling } = await import('./ui/announcement.ts');
      initAnnouncementPolling();
    });
    const loadIfActive = (): void => {
      // Standard rooms keep their role in the legacy transport projection;
      // room.context.role only becomes active for PRO rooms.
      if (
        getRoomContext().role !== 'idle' ||
        isStandardRoomRole('host') ||
        isStandardRoomRole('guest')
      ) {
        load();
      }
    };
    subscribeRoomAuthorityLifecycle(loadIfActive);
    loadIfActive();
  });
  safeInit('ProRoomBranding', initProRoomBranding);

  // 9. Service Worker
  safeInit('ServiceWorker', registerServiceWorker);

  // 10. Keyboard shortcuts, Wake Lock & Cleanup
  safeInit('KeyboardShortcuts', initKeyboardShortcuts);
  safeInit('WakeLock', initWakeLock);
  safeInit('AudioOutputRecovery', initAudioOutputRecovery);
  safeInit('BackgroundResumeGuard', () =>
    initBackgroundResumeGuard({
      recover: ({ hiddenMs }) => recoverLongBackgroundResume(hiddenMs),
      warn: () => longBackgroundWarning.warn(),
      shouldHandle: () => hasActiveBackgroundResumeSession(),
      log,
    }),
  );
  safeInit('PageLifecycle', () => {
    // Windows that opened or closed under an abandoned reset re-derive once
    // it releases its locks; the reset surface follows the fullscreen top
    // layer so no fullscreen player covers it.
    setSessionResetWindowLayer({
      release: syncOverlayStateAfterExternalLock,
      surfaceHost: fullscreenSurfaceHost,
      onSurfaceHostChange: onFullscreenSurfaceHostChange,
    });
    const lifecycle = {
      getRole: () => getState('network.appRole'),
      // The host's code works from the code screen on, also before anyone
      // joins: a reload there would make an invite already sent useless.
      isRoomOpen: () => isRoomGuarded() || isStandardRoomOpenHere(),
      // A confirmed pagehide may be the installed-PWA OAuth navigation. Keep
      // its short-lived route hint; direct/user-confirmed leaveSession calls
      // clear the hint at their explicit session-exit boundary.
      leaveSession: () => leaveSession({ preserveAccountLoginReturn: true }),
    };
    initPageLifecycleHandlers(lifecycle);
    // The previous page's audio recovery counts in this tab, read and removed
    // once; this page keeps its own at each pagehide (owner decision Q4).
    takeAudioRecoveryFromPreviousPage();
    // The navigation owner's one page-transition dispatch (capture phase, so
    // it runs before the Back guard's resume) and its bounded bfcache reload.
    initPageNavigation({
      getRole: lifecycle.getRole,
      bfcacheReloadMessage: () => t('dialog.refreshing_session'),
      onPageHide: keepAudioRecoveryForNextPage,
      log,
    });
  });
  safeInit('BackButtonGuard', initBackButtonGuard);
  safeInit('ClaimLinkInOpenPage', () =>
    initClaimLinkInOpenPage({
      isInRoom: isRoomGuarded,
      confirmLeave: () => confirmLeaveSession('history'),
    }),
  );

  // 12. System compatibility check (deferred to not block bootstrap)
  setManagedTimer('sys-compat-check', checkSystemCompatibility, 100);

  // 13. Expose debug helpers on window (dev only)
  if (import.meta.env?.DEV) {
    const debugObj = {
      state: snapshot,
      setState,
      bus,
      initAudio,
      isAudioReady,
      applySettings,
      setChannelMode,
      // Page-lifecycle binding — exposed so devtools (and preview sanity
      // probes) touch the same module instance as the bootstrap.
      claimUnloadExemption,
    };
    window.__MXQR = debugObj;
  }

  installBrowserControls();
  publishBootstrapReadiness();
  let updateCompletion: string | null = null;
  try {
    updateCompletion = sessionStorage.getItem(UPDATE_COMPLETION_KEY);
    sessionStorage.removeItem(UPDATE_COMPLETION_KEY);
  } catch {
    // Storage denial only suppresses this one informational toast.
  }
  if (updateCompletion) showToast(updateCompletion);
}

// Run bootstrap

function runBootstrap(): void {
  publishBootstrapDataset('bootstrapping');
  void bootstrap().catch((e) => {
    failOpenSetupBootGuard();
    bootstrapReadiness.recordFailure('BootstrapOrchestrator', 'orchestration');
    const snapshot = bootstrapReadiness.snapshot();
    publishBootstrapDataset('aborted', snapshot);
    const failures = snapshot.failures.map(({ name, phase }) => `${name}[${phase}]`).join(', ');
    log.error(
      `[App] Bootstrap wiring aborted after ${snapshot.total} observed steps; failed: ${failures}:`,
      e,
    );
  });
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', runBootstrap, { once: true });
} else {
  runBootstrap();
}
