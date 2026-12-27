// Resource owner: RO-22 (waiting service worker activation).
/**
 * MUSIXQUARE — Service Worker Registration
 *
 * Registers the service worker and handles update checks.
 * Vite compiles the strict service-worker TypeScript source to the stable /service-worker.js URL.
 */

import { log } from './core/log.ts';
import { t, type I18nKey } from './i18n/index.ts';
import { getState } from './core/state.ts';
import { showDialog, type DialogResult } from './ui/dialog.ts';
import { setManagedTimer } from './core/timers.ts';
import {
  isSessionResetPending,
  onNavigationPendingChange,
  scheduleDocumentReload,
} from './core/session-reset.ts';
import { returnToRoomStart } from './core/navigation.ts';
import {
  getRoomContext,
  isStandardRoomRole,
  subscribeRoomAuthorityLifecycle,
} from './rooms/authority.ts';
import { getReloadRoomCost } from './rooms/reload-room-cost.ts';
import {
  APP_BUILD_FLOOR_CHECK_MIN_INTERVAL_MS,
  APP_BUILD_FLOOR_READ_TIMEOUT_MS,
  CACHE_CLIENT_STATUS,
  CACHE_STATUS_PROBE,
  CACHE_STATUS_REQUEST,
  UPDATE_CHECK_INTERVAL_MS,
  createAppBuildFloorCheckGate,
  createServiceWorkerGenerationResolver,
  createServiceWorkerUpdateLedger,
  readEffectiveAppBuildFloor,
} from './sw-update-coordination.ts';
import {
  FORCED_UPDATE_APPLY_KEY,
  SW_CONTROLLER_CONFIRMED_KEY,
  SW_UPDATE_KEY,
} from './core/navigation-contract.ts';
import { APP_BUILD, setForcedAppUpdateHandler } from './core/app-build.ts';
import { parseAppBuild } from '../cloudflare/app-build-floor-contract.ts';

// Avoid a second update prompt when controller activation and reload overlap.
const SW_COOLDOWN_MS = 30_000;
// Measured in Chromium (2026-10-17): SKIP_WAITING sent while the active worker
// still served the page's first loads took 43-66 s to activate, and sending it
// again did not shorten that; sent once those loads had settled, it took under
// 1.5 s. A waiting update found when the page opens is therefore offered once
// the page's own requests have been quiet for a moment, so Apply is prompt.
const STARTUP_PROMPT_QUIET_MS = 1_000;
const STARTUP_PROMPT_MAX_WAIT_MS = 6_000;
const STARTUP_PROMPT_POLL_MS = 250;
export const NAVIGATION_SOURCE_EVENT = 'mxqr:navigation-source';

type NavigationSource = 'network' | 'cache-fallback';

/** Where the update prompt stands: the machine's state while no update reload is scheduled. */
type PromptPhase = 'passive' | 'prompting' | 'awaiting-local-controller';

/**
 * The update reload the machine asked the navigation owner for. `reload` is
 * the identity that reload's one recovery callback carries: only that
 * recovery releases this state, so a stale recovery cannot release a
 * successor. A prompt still answering while the reload is pending (it lost its
 * lease, failed, or was answered) leaves its phase in `prompt`: that phase
 * decides whether a newly waiting worker is taken up, and the page returns to
 * it if the reload recovers, as before C6-9.
 */
interface ReloadScheduled {
  readonly phase: 'reload-scheduled';
  readonly reload: object;
  readonly prompt: PromptPhase | null;
  /**
   * An Apply's reload shows its screen while the worker it activated still
   * waits for the old one to finish (a font download on a slow network, 10 to
   * 30 s): the controller change calls this, and the reload then leaves.
   */
  readonly activated?: (() => void) | undefined;
}

/**
 * The update machine's one state (RO-22, Phase 3 C6-9): a prompt phase, or
 * the scheduled reload (the only object variant).
 */
type ActivationState = PromptPhase | ReloadScheduled;

/**
 * The forced update (train 9.0.14): what a refusal below the App build floor
 * latched in this document. `floor` is the highest floor learned; the latch
 * keeps the first room code named and whether any refused session was in a
 * room. `presentation` is what is on screen: the forced dialog (open or
 * queued), its update reload in flight, or nothing (not presented yet, a
 * navigation holds the page, or the dialog fell back to a toast).
 */
interface ForcedLatch {
  floor: number;
  returnCode: string | null;
  admitted: boolean;
  presentation: 'none' | 'dialog' | 'reload';
}

/**
 * The forced entry's steps that depend on the machine. Until the machine
 * registers (no service-worker support, an insecure context, before the
 * window load event, a failed registration) the early handler's: no reload of
 * its own to wait for, no update check, no dialogs with Later to withdraw.
 */
interface ForcedMachine {
  /** An update reload is on its way: `reload-scheduled` or `awaiting-local-controller`. */
  reloadInFlight(): boolean;
  /** The latched floor rose: check for the update, so Apply can find a waiting worker. */
  floorRaised(): void;
  /** Withdraw the machine's own update dialogs that offer Later. */
  withdrawLaterDialogs(): void;
  /** Put the forced dialog up, for the waiting worker or without one. */
  present(latch: ForcedLatch): void;
  /** Apply of the forced dialog without a worker. */
  apply(latch: ForcedLatch): void;
}

/**
 * The update machine's one SKIP_WAITING sink. The callers write the
 * next-document markers themselves, before it: an Apply and the logo's hard
 * reset record their request, the quiet promotions (cooldown, same
 * generation, and since App 9.0.854 the build this page already runs) record
 * nothing.
 */
function activateWaitingWorker(worker: ServiceWorker): void {
  worker.postMessage({ type: 'SKIP_WAITING' });
}

/**
 * The logo reset's port into the update machine (RO-22, Phase 3 C6-10): the
 * lazy core/sw-hard-reset.ts dispatches this event on the page's service-worker
 * container in the reset's prepare step, and the machine answers in
 * `detail.claim` before dispatchEvent returns; the hard reset then waits for
 * the activation. An event, not an import: importing this module statically
 * from the logo (player-controls.ts) or from the lazy chunk reorders the eager
 * bundle (measured on 2026-10-24: +0.7 KB eager gzip either way, against
 * +0.2 KB for the whole of C6-10 with the event after the R2 trims).
 * core/sw-hard-reset.ts keeps its own copy of the name; the tests pin both
 * (src/core/__tests__/__helpers__/hard-reset-port.ts).
 */
const HARD_RESET_CLAIM_EVENT = 'mxqr:hard-reset-claim';

/**
 * The machine's answer (owner decisions P3-8 A, P3-9 A and P3-12 A,
 * 2026-10-24): 'promoted' (it applied the waiting update without asking,
 * through its one sink, and withdrew a prompt shown or queued),
 * 'apply-in-flight' (an Apply already sent SKIP_WAITING: the hard reset waits
 * for that activation and sends nothing), 'none' (no waiting worker, or the
 * page's loads are not quiet yet: the logo goes home on time and the next page
 * offers the update) or 'unavailable' (no machine yet, the page is quiet: the
 * hard reset's own promotion runs).
 */
export type HardResetClaim = 'promoted' | 'apply-in-flight' | 'none' | 'unavailable';

/** The detail of HARD_RESET_CLAIM_EVENT. */
export interface HardResetClaimRequest {
  claim?: HardResetClaim;
  /**
   * No resource of the page finished within STARTUP_PROMPT_QUIET_MS, so a
   * SKIP_WAITING sent now activates at once (the Chromium rule above). The
   * hard reset measures it, leaving out its own chunk (the browser loaded it
   * for this tap), with its copy of that window: the check is the logo's
   * alone, so it lives in the lazy chunk (Phase 3 R2 eager budget). Absent
   * means not quiet.
   */
  quiet?: boolean;
}

function publishNavigationSource(navigationFallback: boolean): void {
  const source: NavigationSource = navigationFallback ? 'cache-fallback' : 'network';
  document.documentElement.dataset.mxqrNavigationSource = source;
  window.dispatchEvent(
    new CustomEvent<{ source: NavigationSource }>(NAVIGATION_SOURCE_EVENT, { detail: { source } }),
  );
}

function readSessionMarker(key: string): string | null {
  try {
    return globalThis.sessionStorage?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

function writeSessionMarker(key: string, value: string): void {
  try {
    globalThis.sessionStorage?.setItem(key, value);
  } catch {
    // Storage can be denied in private/embedded contexts; updates must proceed.
  }
}

/**
 * Where an update reload returns. Anyone in a room except a standard-room host
 * goes back to that room's Start screen (its /CODE invite page), so entering
 * again takes one tap; the reload cannot enter by itself, because the browser
 * needs that tap before it plays sound. A host reopens the room from the start
 * screen, and a page outside a room reloads in place (null). returnToRoomStart
 * checks the code and reloads in place for anything but a room code.
 */
function updateReturnCode(): unknown {
  if (isStandardRoomRole('host')) return null;
  if (!getState('setup.sessionStarted') && getRoomContext().roomId === null) return null;
  return getState('network.lastJoinCode');
}

/** This tab asked a waiting worker to activate (Apply, or the logo's hard reset). */
function markActivationRequested(): void {
  writeSessionMarker(SW_UPDATE_KEY, String(Date.now()));
  try {
    globalThis.sessionStorage.removeItem(SW_CONTROLLER_CONFIRMED_KEY);
  } catch {
    // Best-effort marker cleanup only (missing or denied storage throws here).
  }
}

/**
 * This tab saw the new controller. Both markers carry the same moment, so a
 * new document can tell this from a request whose document reloaded before
 * the activation landed (isUnconfirmedRecentUpdateReload).
 */
function markControllerConfirmed(): void {
  const confirmedAt = String(Date.now());
  writeSessionMarker(SW_UPDATE_KEY, confirmedAt);
  writeSessionMarker(SW_CONTROLLER_CONFIRMED_KEY, confirmedAt);
}

/**
 * The stored forced Apply of this tab ("<build>:<floor>"), or null when it is
 * absent or malformed.
 */
function readForcedApply(): { build: number; floor: number } | null {
  const parts = /^(\d+):(\d+)$/u.exec(readSessionMarker(FORCED_UPDATE_APPLY_KEY) ?? '');
  const build = parts ? parseAppBuild(parts[1]) : null;
  const floor = parts ? parseAppBuild(parts[2]) : null;
  return build === null || floor === null ? null : { build, floor };
}

/**
 * The loop guard: the last forced Apply in this tab left this same build at a
 * floor not below this one (a misconfigured floor, a cache-fallback load), so
 * forcing it again could loop. A newer build or a higher floor is let through
 * once more.
 */
function isForcedApplyGuarded(floor: number): boolean {
  const stored = readForcedApply();
  return stored !== null && stored.build === APP_BUILD && stored.floor >= floor;
}

/** Record a forced Apply before it activates or reloads; the stored floor never moves down. */
function recordForcedApply(floor: number): void {
  const stored = readForcedApply();
  const kept = stored?.build === APP_BUILD ? Math.max(floor, stored.floor) : floor;
  writeSessionMarker(FORCED_UPDATE_APPLY_KEY, `${APP_BUILD}:${kept}`);
}

/**
 * Ask the navigation owner for the update reload. `onRecovered` runs at most
 * once, if this document stays (the reload never committed, or another
 * navigation held the page). `confirmed`: the controller already changed, so
 * the markers record it. An Apply asks before any controller change; it
 * recorded its request instead. `returnCode`: the room a forced update
 * latched, else the room this page is in. `prepare`: what the reload waits for
 * under its screen, for the owner's prepare window at most.
 */
function reloadForServiceWorkerUpdate(
  onRecovered: () => void,
  options: {
    confirmed: boolean;
    returnCode: string | null;
    prepare?: ((signal: AbortSignal) => Promise<void>) | undefined;
  },
): void {
  if (options.confirmed) markControllerConfirmed();

  const message = t('dialog.refreshing_session');
  returnToRoomStart(options.returnCode ?? updateReturnCode(), {
    message,
    // setup's join error reads the room after the reload, as for a reconnect.
    reconnect: true,
    fallback: () => scheduleDocumentReload(message, onRecovered, options.prepare),
    prepare: options.prepare,
    onRecovered,
  });
}

/** When this tab last asked for an activation it has not seen land yet, or 0. */
function unconfirmedActivationRequest(): number {
  // Number(null) is 0: a missing marker reads as never.
  const updatedAt = Number(readSessionMarker(SW_UPDATE_KEY));
  return Number(readSessionMarker(SW_CONTROLLER_CONFIRMED_KEY)) < updatedAt ? updatedAt : 0;
}

/**
 * This document is a reload within the 30 s cooldown of an activation request
 * that an earlier document of this tab made and did not see land: an Apply
 * whose page the user reloaded before its controller change, or the forced
 * Apply without a waiting worker, which reloads before any controller change.
 * The logo's reset goes home by navigating, not reloading.
 */
function isUnconfirmedRecentUpdateReload(): boolean {
  try {
    const navigation = performance.getEntriesByType('navigation')[0] as
      PerformanceNavigationTiming | undefined;
    if (navigation?.type !== 'reload') return false;
  } catch {
    return false;
  }
  const updatedAt = unconfirmedActivationRequest();
  const age = Date.now() - updatedAt;
  return updatedAt > 0 && age >= 0 && age < SW_COOLDOWN_MS;
}

/**
 * Whether this tab is in a room (standard or PRO), including a provisional one
 * that setup is still creating or joining. `network.appRole` alone is not
 * enough: PRO presence re-entry (after a phone wakes from a lock longer than
 * the presence TTL, or an account detach) projects `idle` for two network
 * round trips while the room UI, `setup.sessionStarted`, and the PRO room
 * context stay up. A real leave clears all three together.
 */
function isRoomSessionActive(): boolean {
  if (getState('network.appRole') !== 'idle') return true;
  return getState('setup.sessionStarted') || getRoomContext().roomId !== null;
}

/** Whether the guided demo is running or loading. */
function isDemoStateActive(): boolean {
  return getState('demo.active') === true || getState('demo.loading') === true;
}

/** The demo surface stays up during its exit curtain, after the state clears. */
function isDemoSurfaceVisible(): boolean {
  try {
    return document.body?.classList.contains('mode-demo') === true;
  } catch {
    return false;
  }
}

/** Whether a reload would take this device out of a room or the demo. */
function isRoomOrDemoActive(): boolean {
  return isRoomSessionActive() || isDemoStateActive() || isDemoSurfaceVisible();
}

/** Resolve once no page resource has finished for a moment, or at the cap. */
function waitForQuietPageLoad(): Promise<void> {
  return new Promise((resolve) => {
    const startedAt = performance.now();
    const check = () => {
      const now = performance.now();
      let lastResponseEnd = startedAt;
      try {
        for (const entry of performance.getEntriesByType('resource')) {
          lastResponseEnd = Math.max(
            lastResponseEnd,
            (entry as PerformanceResourceTiming).responseEnd || 0,
          );
        }
      } catch {
        // Without resource timing the quiet period starts with the wait.
      }
      if (
        now - lastResponseEnd >= STARTUP_PROMPT_QUIET_MS ||
        now - startedAt >= STARTUP_PROMPT_MAX_WAIT_MS
      ) {
        resolve();
        return;
      }
      globalThis.setTimeout(check, STARTUP_PROMPT_POLL_MS);
    };
    check();
  });
}

/**
 * Owner decision (2026-10-17): every update is offered with the same dialog,
 * rooms and the demo included, and nothing promises that a browser reload
 * applies it. In a room the text says what applying costs
 * (rooms/reload-room-cost.ts).
 */
function updateDialogMessageKey(): I18nKey {
  const cost = getReloadRoomCost();
  if (cost === 'reopen') return 'dialog.sw_update_room_host_msg';
  if (cost === 'rejoin') return 'dialog.sw_update_room_guest_msg';
  return 'dialog.sw_update_apply_msg';
}

/**
 * The update dialog. Its message is re-read whenever the room lifecycle
 * changes: a join can finish while it is open, and 적용하기 then returns to
 * that room's Start screen, so the copy must already say so. The forced
 * variant (train 9.0.14) has no Later, and history Back keeps it open; a
 * refusal of an entry that was never admitted gets the apply message, since
 * no room of its closes.
 */
function showUpdateDialog(signal?: AbortSignal, forced?: ForcedLatch): Promise<DialogResult> {
  return showDialog({
    title: t('dialog.sw_update_title'),
    message: () =>
      t(forced && !forced.admitted ? 'dialog.sw_update_apply_msg' : updateDialogMessageKey()),
    buttonText: t('dialog.sw_update_apply'),
    ...(forced ? { closeOnBack: false } : { secondaryText: t('common.later') }),
    refreshOn: subscribeRoomAuthorityLifecycle,
    ...(signal ? { signal } : {}),
  });
}

export function registerServiceWorker(): void {
  // The forced update (train 9.0.14). A refusal below the App build floor
  // asks here through the port in core/app-build.ts, also on a page without
  // the machine, so the latch is this scope's. The machine takes the steps
  // that depend on it over once it registers (`forcedMachine`).
  let forced: ForcedLatch | null = null;
  // The forced dialog was put on screen in this document. From then on the
  // loop guard is not consulted here: it concerns the documents after a forced
  // Apply, not the one that made it.
  let presentedHere = false;
  let loopGuardLogged = false;
  let stopWaitingForRelease: (() => void) | null = null;

  /** A forced Apply: the loop guard's record first, then nothing is offered again until the reload settles. */
  const beginForcedApply = (latch: ForcedLatch): void => {
    recordForcedApply(latch.floor);
    latch.presentation = 'reload';
  };

  /** The forced dialog without a worker; its Apply is the machine's at the tap. */
  const showForcedWithoutWorker = (latch: ForcedLatch): void => {
    showUpdateDialog(undefined, latch).then(
      (result) => {
        if (result.action !== 'ok') {
          // No dialog DOM (its message became a toast): the next request presents again.
          latch.presentation = 'none';
          return;
        }
        beginForcedApply(latch);
        forcedMachine.apply(latch);
      },
      (error: unknown) => {
        log.warn('[SW] Forced update dialog failed', error);
        latch.presentation = 'none';
      },
    );
  };

  /** A forced update reload did not take the page away: offer the forced dialog again. */
  const afterForcedReloadRecovered = (): void => {
    if (forced?.presentation !== 'reload') return;
    forced.presentation = 'none';
    showForced();
  };

  let forcedMachine: ForcedMachine = {
    reloadInFlight: () => false,
    floorRaised: () => undefined,
    withdrawLaterDialogs: () => undefined,
    present: showForcedWithoutWorker,
    apply: (latch) => {
      markActivationRequested();
      reloadForServiceWorkerUpdate(afterForcedReloadRecovered, {
        confirmed: false,
        returnCode: latch.returnCode,
      });
    },
  };

  const forcedHandler: Parameters<typeof setForcedAppUpdateHandler>[0] = {
    request: (request) => {
      const floor = parseAppBuild(request.minAppBuild);
      if (floor === null || APP_BUILD >= floor) {
        log.warn('[SW] A refusal named a floor this build meets', {
          appBuild: APP_BUILD,
          minAppBuild: request.minAppBuild,
        });
        return false;
      }
      // Presented here, or latched under an update reload: answered as
      // pending (the floor still latches), even at a floor this document's
      // own Apply recorded.
      const answered = presentedHere || (forced !== null && forced.presentation !== 'none');
      if (!answered && isForcedApplyGuarded(floor)) {
        if (!loopGuardLogged) {
          loopGuardLogged = true;
          log.warn('[SW] A forced update already reloaded this build at this floor; not again', {
            appBuild: APP_BUILD,
            minAppBuild: floor,
          });
        }
        return false;
      }
      const raised = forced === null || floor > forced.floor;
      if (forced === null) {
        forced = {
          floor,
          returnCode: request.returnCode,
          admitted: request.admitted,
          presentation: 'none',
        };
      } else {
        forced.floor = Math.max(forced.floor, floor);
        forced.returnCode ??= request.returnCode;
        forced.admitted ||= request.admitted;
      }
      if (raised) forcedMachine.floorRaised();
      showForced();
      return true;
    },
    isPending: () => forced !== null && forced.presentation !== 'none',
  };
  const announceForcedPresentation = setForcedAppUpdateHandler(forcedHandler);

  /**
   * Put the forced dialog up, unless it is up, an update reload is on its way,
   * or a navigation holds the page (P3-8 A: no dialog under the reset screen;
   * it is presented once if that navigation releases the page here). Taking
   * the screen withdraws the machine's dialogs with Later and, through the
   * port's subscribers, the return-time dialogs below it (RO-51).
   */
  function showForced(): void {
    const latch = forced;
    if (!latch || latch.presentation !== 'none') return;
    if (forcedMachine.reloadInFlight()) {
      latch.presentation = 'reload';
      return;
    }
    if (isSessionResetPending()) {
      stopWaitingForRelease ??= onNavigationPendingChange(() => {
        if (isSessionResetPending()) return;
        stopWaitingForRelease?.();
        stopWaitingForRelease = null;
        showForced();
      });
      return;
    }
    latch.presentation = 'dialog';
    presentedHere = true;
    forcedMachine.withdrawLaterDialogs();
    announceForcedPresentation();
    forcedMachine.present(latch);
  }

  /** The window load moment: the machine registers then, and the floor check reads. */
  const atLoadMoment = (run: () => void): void => {
    if (document.readyState === 'complete') run();
    else window.addEventListener('load', run, { once: true });
  };

  // The start and resume floor check (forced update, owner decision
  // 2026-10-25 ~22:00): at the load moment and at each return to the
  // foreground, read the effective App build floor, and below it ask the
  // forced entry above, which decides everything else (loop guard, latch,
  // update check, navigation wait, dialog). Armed before the support checks,
  // so a page with no machine checks too. Its only state is the read gate,
  // the read in flight, the last floor read and the offers waiting for a
  // return: no timer, no retry; a failed read waits for a trigger. Since App
  // 9.0.852 the update offer is a trigger too (`floorForUpdateOffer`).
  const floorGate = createAppBuildFloorCheckGate(APP_BUILD_FLOOR_CHECK_MIN_INTERVAL_MS);
  let floorRead: AbortController | null = null;
  /** The floor the read in flight answers (null: none to act on). */
  let floorReadAnswer: Promise<number | null> | null = null;
  /** The floor the last read that gave one answered. */
  let lastReadFloor: number | null = null;
  /** The offers waiting for the next return trigger (`settledFloor`). */
  const offersAwaitingReturn = new Set<() => void>();
  const pageAway = (): boolean =>
    document.visibilityState === 'hidden' || navigator.onLine === false;
  const checkAppBuildFloor = (atStart: boolean): void => {
    if (
      APP_BUILD === 0 ||
      pageAway() ||
      (forced !== null && forced.presentation !== 'none') ||
      forcedMachine.reloadInFlight() ||
      // The document that follows checks at its own start.
      isSessionResetPending() ||
      !floorGate.claim(Date.now())
    ) {
      return;
    }
    const read = new AbortController();
    floorRead = read;
    const answer = readEffectiveAppBuildFloor(read.signal, APP_BUILD_FLOOR_READ_TIMEOUT_MS).then(
      ({ floor, spent }) => {
        if (floorRead === read) {
          floorRead = null;
          floorReadAnswer = null;
        }
        floorGate.settle(spent);
        // Kept before the start wait below, so an update offer in that window
        // goes by this floor instead of showing Later first (App 9.0.852).
        if (floor !== null) lastReadFloor = floor;
        return floor;
      },
    );
    floorReadAnswer = answer;
    answer
      .then(async (floor) => {
        if (floor === null || floor <= APP_BUILD) return;
        // At start, once the page's own loads are quiet, so Apply is prompt (P3-9 A).
        if (atStart) await waitForQuietPageLoad();
        forcedHandler.request({ minAppBuild: floor, admitted: true, returnCode: null });
      })
      .catch((error: unknown) => {
        log.warn('[SW] App build floor check failed', error);
      });
  };
  /** A return trigger: read first, then let the offers waiting for it go on. */
  const checkOnReturn = (): void => {
    checkAppBuildFloor(false);
    const waiting = [...offersAwaitingReturn];
    offersAwaitingReturn.clear();
    for (const resume of waiting) resume();
  };
  atLoadMoment(() => checkAppBuildFloor(true));
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      checkOnReturn();
    } else if (document.visibilityState === 'hidden') {
      // A hidden page's read can be suspended with it: abandon it, so it
      // cannot make the next return skip its read.
      floorRead?.abort();
    }
  });
  window.addEventListener('pageshow', (event) => {
    if (event.persisted) checkOnReturn();
  });
  window.addEventListener('online', checkOnReturn);

  /**
   * The floor an update offer goes by (App 9.0.852, owner decision
   * 2026-12-02: a page below the floor gets the forced dialog first, never
   * Later): the read in flight, else a read the check starts now under its
   * own conditions and gate, as a promise to wait for; else the last floor
   * read, or null. A hidden or offline page gets no floor yet (owner
   * decision 2026-12-02, second): its offer waits in `settledFloor` for the
   * next return and goes by what this gives then.
   */
  const floorForUpdateOffer = (): Promise<number | null> | number | null => {
    if (pageAway()) return Promise.resolve(null);
    if (!floorReadAnswer) checkAppBuildFloor(false);
    return floorReadAnswer ?? lastReadFloor;
  };

  /**
   * The floor of a read an offer waits for. While the page is away (hidden
   * or offline) when that read settles, whatever it answered (none for a
   * page away at the floor step, or a read abandoned on hide or lost
   * offline; a floor for a read that still answered after the page went
   * offline), the offer waits, with no dialog and no prompt lease, for the
   * next return trigger, and goes by what `floorForUpdateOffer` gives then
   * (the return's read, else the last floor, which a read that answered
   * while away has set). So an offer that reaches its floor step while the
   * page is away shows nothing until the return (App 9.0.852), and since App
   * 9.0.854 neither does one whose quiet promotion of this page's own build
   * declines while the page is away. No timer and no read of its own.
   */
  const settledFloor = async (read: Promise<number | null>): Promise<number | null> => {
    let floor = await read;
    while (pageAway()) {
      await new Promise<void>((resume) => offersAwaitingReturn.add(resume));
      const next = floorForUpdateOffer();
      floor = next instanceof Promise ? await next : next;
    }
    return floor;
  };

  if (!('serviceWorker' in navigator)) {
    log.info('[SW] Service Worker not supported');
    return;
  }

  if (!window.isSecureContext) {
    log.info('[SW] Not a secure context, skipping registration');
    return;
  }

  // The logo's hard reset asks here (HARD_RESET_CLAIM_EVENT). Until the
  // machine exists (the window load event, then registration) it may promote
  // on its own, once the page's loads are quiet (P3-12 A, P3-9 A).
  let claimForHardReset = (quiet?: boolean): HardResetClaim => (quiet ? 'unavailable' : 'none');
  navigator.serviceWorker.addEventListener(HARD_RESET_CLAIM_EVENT, (event) => {
    const request = (event as CustomEvent<HardResetClaimRequest>).detail;
    request.claim = claimForHardReset(request.quiet);
  });

  const doRegister = async () => {
    // Room invite pages live at /CODE. Keep one origin-wide registration
    // instead of resolving the worker and scope relative to that invite URL.
    const swUrl = '/service-worker.js';
    let hadController = Boolean(navigator.serviceWorker.controller);
    // Controller under which the JS currently executing in this tab loaded.
    // If the active controller changes without a reload, this page may still
    // import old Vite-hashed chunks and cannot approve old-cache retirement.
    let pageController = navigator.serviceWorker.controller;
    let cacheSafeForCurrentController = true;
    let updateFoundInThisDocument = false;
    let controllerChangedWhilePrompting = false;
    let handledWaitingWorker: ServiceWorker | null = null;
    let pageCacheVersion: string | null = null;
    let controllerChangeQueue = Promise.resolve();
    let pendingControllerAfterReload: ServiceWorker | null = null;
    let unknownControllerSequence = 0;
    const generationResolver = createServiceWorkerGenerationResolver();
    const updateLedger = createServiceWorkerUpdateLedger();
    const observedControllerObjects = new WeakSet<ServiceWorker>();
    const controllerChangesWithReservedAction = new WeakSet<ServiceWorker>();
    const unknownControllerIdentities = new WeakMap<ServiceWorker, string>();
    const handledControllerGenerations = new Set<string>();
    let handleControllerGeneration: (controller: ServiceWorker) => Promise<void> = async () =>
      undefined;
    let activationState: ActivationState = 'passive';
    const isReloadScheduled = (): boolean => typeof activationState === 'object';
    /** The prompt's phase: what it last left, also while a reload is scheduled. */
    const promptPhase = (): PromptPhase | ReloadScheduled['phase'] =>
      typeof activationState === 'object'
        ? activationState.prompt || activationState.phase
        : activationState;
    /**
     * The abort of the latest prompt: the logo and an absorbed activation
     * withdraw a prompt still shown or queued (aborting a finished one does
     * nothing).
     */
    let openPrompt: AbortController | null = null;
    /**
     * The abort of the open or queued activated-elsewhere offer. Its own slot:
     * the logo and an absorbed activation withdraw only `openPrompt`; the
     * forced update withdraws both (train 9.0.14).
     */
    let openActivatedOffer: AbortController | null = null;
    /**
     * Put a controller change's decision off while a navigation holds the
     * page: it runs if that navigation releases the page in this document,
     * and never if it commits (Phase 3 C6-10, owner decision P3-8 A). This tab
     * saw the new controller, which the markers record now, as the aligned
     * reload the decision may make would record it.
     */
    const deferWhileNavigating = (decide: () => void): boolean => {
      if (!isSessionResetPending()) return false;
      const stopWatching = onNavigationPendingChange(() => {
        if (isSessionResetPending()) return;
        stopWatching();
        decide();
      });
      markControllerConfirmed();
      return true;
    };
    /** The cache generation of this page's own code; null outside a production build. */
    const pageGeneration =
      typeof __MXQR_BUILD_CACHE_VERSION__ === 'string' ? __MXQR_BUILD_CACHE_VERSION__ : null;
    /**
     * The generation of this page's code while an earlier document of this
     * tab asked for an activation (Apply, or the logo's hard reset) and did
     * not see it land: that activation, arriving here, is absorbed (C6-10,
     * owner decision P3-10 A). Since App 9.0.854 it is also set right before
     * this document's own quiet promotion of a worker of its build. Null
     * outside a production build.
     */
    let absorbGeneration =
      pageGeneration !== null && unconfirmedActivationRequest() ? pageGeneration : null;
    /** The prompt moves on; while a reload is scheduled, that waits for the reload's recovery. */
    const setPromptPhase = (phase: PromptPhase): void => {
      activationState =
        typeof activationState === 'object' ? { ...activationState, prompt: phase } : phase;
    };
    // Generations put off with Later (or Back) in this document. The same
    // dialog returns the next time the app opens.
    const dismissedPromptIdentities = new Set<string>();
    // Generations another tab already applied, offered as a reload once.
    const offeredActivatedUpdates = new Set<string>();

    const probeCacheStatus = () => {
      navigator.serviceWorker.controller?.postMessage({ type: CACHE_STATUS_PROBE });
    };

    /**
     * The update reload. `confirmed` is false for an Apply, which asks before
     * any controller change; `apply` is then its wait for that change.
     */
    const scheduleControllerAlignedReload = (
      confirmed = true,
      apply?: { activated: () => void; prepare: (signal: AbortSignal) => Promise<void> },
    ) => {
      if (isReloadScheduled()) return;
      const reload = {};
      activationState = {
        phase: 'reload-scheduled',
        reload,
        prompt: null,
        activated: apply?.activated,
      };
      reloadForServiceWorkerUpdate(
        () => {
          // A late recovery from an abandoned predecessor must never release a
          // successor's reload.
          if (typeof activationState !== 'object' || activationState.reload !== reload) return;
          // The same document is still alive, so a failed/no-op/cancelled reset
          // may accept one later controllerchange. A committed pagehide never
          // resolves the reset handle and therefore remains first-wins.
          activationState = activationState.prompt || 'passive';
          const pendingController = pendingControllerAfterReload;
          pendingControllerAfterReload = null;
          if (pendingController && navigator.serviceWorker.controller === pendingController) {
            // A second controller may arrive while the first reload is still
            // waiting to commit. If that reload recovers/no-ops, reserve the
            // successor alignment immediately; an old successor worker may not
            // answer the generation protocol for another 750 ms.
            controllerChangesWithReservedAction.add(pendingController);
            scheduleControllerAlignedReload();
            controllerChangeQueue = controllerChangeQueue
              .then(() => handleControllerGeneration(pendingController))
              .catch((error) => {
                log.warn('[SW] Pending controller generation handling failed', error);
              });
          }
          afterForcedReloadRecovered();
        },
        {
          confirmed,
          returnCode: forced?.returnCode ?? null,
          prepare: apply?.prepare,
        },
      );
    };

    /**
     * Apply: activate the worker and show the reset screen at once. The reload
     * leaves when the worker takes control, or at the end of the owner's
     * prepare window: navigation is network-first, and the next document
     * absorbs the late activation (P3-10 A). While another navigation holds
     * the page, the reload waits for the controller change instead (P3-8 A).
     */
    const applyWaitingWorker = (worker: ServiceWorker): void => {
      markActivationRequested();
      activateWaitingWorker(worker);
      if (isSessionResetPending()) {
        setPromptPhase('awaiting-local-controller');
        return;
      }
      let left = false;
      let resolveActivation = (): void => undefined;
      const activation = new Promise<void>((resolve) => {
        resolveActivation = resolve;
      });
      scheduleControllerAlignedReload(false, {
        activated: () => {
          // After the reload left, the next document takes the activation.
          if (!left) markControllerConfirmed();
          resolveActivation();
        },
        prepare: (signal) => {
          signal.addEventListener('abort', () => {
            left = true;
          });
          return activation;
        },
      });
    };

    /**
     * Another tab applied an update while this one is in a room or the demo.
     * This page still runs the old code until it reloads, so ask with the
     * same dialog instead of reloading out of the room. Later keeps the room;
     * the next open loads the new version.
     */
    const offerActivatedUpdate = (promptIdentity: string): void => {
      // A latched forced update owns the dialog; its Apply reads the changed
      // controller. It is shown again only if nothing is on screen.
      if (forced) {
        showForced();
        return;
      }
      if (
        offeredActivatedUpdates.has(promptIdentity) ||
        dismissedPromptIdentities.has(promptIdentity)
      ) {
        return;
      }
      // A floor read in flight decides first, as for the waiting worker's
      // offer: below the floor the forced dialog is the only one (App 9.0.852
      // review). A page away shows nothing until its return, then goes by
      // the floor that return gives (owner decision 2026-12-02, second). No
      // read starts here.
      const reading = floorReadAnswer ?? (pageAway() ? Promise.resolve(null) : null);
      if (reading) {
        settledFloor(reading)
          .then((floor) => {
            if (
              floor !== null &&
              floor > APP_BUILD &&
              forcedHandler.request({ minAppBuild: floor, admitted: true, returnCode: null })
            ) {
              return;
            }
            offerActivatedUpdate(promptIdentity);
          })
          .catch((error: unknown) => {
            log.warn('[SW] Activated update floor wait failed', error);
          });
        return;
      }
      offeredActivatedUpdates.add(promptIdentity);
      const offerAbort = new AbortController();
      openActivatedOffer = offerAbort;
      showUpdateDialog(offerAbort.signal)
        .then((result) => {
          if (result.action === 'ok') scheduleControllerAlignedReload();
        })
        .catch((error) => {
          log.warn('[SW] Activated update dialog failed', error);
        })
        .finally(() => {
          if (openActivatedOffer === offerAbort) openActivatedOffer = null;
        });
    };

    const offerActivatedControllerUpdate = (): void => {
      const controller = navigator.serviceWorker.controller;
      if (!controller) return;
      // Keyed as the waiting prompt is (an unidentified worker by its script
      // URL), so a generation put off with 나중에 there is not offered again
      // here. The resolution is cached per worker.
      generationResolver.resolve(controller).then(
        (generation) => offerActivatedUpdate(generation.promptIdentity),
        (error) => log.warn('[SW] Activated update generation failed', error),
      );
    };

    const handlePassiveControllerChange = (notifyActiveRoom = true): boolean => {
      if (isReloadScheduled()) return false;

      // An update reload that left before its activation landed: an Apply
      // whose page the user reloaded before its controller change, or the
      // forced Apply without a waiting worker (train 9.0.14), which reloads in
      // place for a Standard host. A late activation of the generation this
      // page runs is absorbed before this point (P3-10 A). Any other
      // generation that takes control within the cooldown, without this
      // document having handled its waiting worker (another tab applied a
      // newer release, say), finishes that update with the aligned reload
      // instead of the activated-elsewhere dialog, which a host who took the
      // room again would otherwise see once more. Require a real reload
      // navigation and no controller-confirmed marker, so other tabs' updates
      // and sessionStorage cloned into newly opened tabs keep the cross-tab
      // notification behavior.
      if (!updateFoundInThisDocument && isUnconfirmedRecentUpdateReload()) {
        log.info('[SW] Finishing an update reload that left before its activation landed');
        scheduleControllerAlignedReload();
        return true;
      }

      // A navigation holds the page, such as the logo's hard reset after its
      // own activation: no update dialog under its reset screen and no second
      // reload request; the decision waits for the page (the markers record
      // the new controller now, as the aligned reload this replaces recorded
      // it when it queued).
      if (deferWhileNavigating(handlePassiveControllerChange)) return true;

      // controllerchange fires in EVERY controlled same-origin tab when any
      // one of them accepts the update (skipWaiting activation migrates all
      // clients). Do not auto-reload another tab that is hosting or joined
      // to a live room, or running the demo; the reload's unload-exemption
      // claim would also suppress its leave prompt. It asks with the update dialog instead,
      // once per generation.
      if (isRoomOrDemoActive()) {
        if (!notifyActiveRoom) return false;
        log.info('[SW] Update activated elsewhere. Asking before reloading (room or demo active)');
        offerActivatedControllerUpdate();
        return true;
      }

      scheduleControllerAlignedReload();
      return true;
    };

    navigator.serviceWorker.addEventListener('message', (event) => {
      if (generationResolver.consumeMessage(event.data)) return;
      const data = event.data as {
        type?: unknown;
        cacheVersion?: unknown;
        proactive?: unknown;
        navigationFallback?: unknown;
      } | null;
      if (!data || data.type !== CACHE_STATUS_REQUEST || typeof data.cacheVersion !== 'string') {
        return;
      }

      if (typeof data.navigationFallback === 'boolean') {
        publishNavigationSource(data.navigationFallback);
      }

      const controller = navigator.serviceWorker.controller;
      if (cacheSafeForCurrentController && controller === pageController) {
        pageCacheVersion = data.cacheVersion;
        handledControllerGenerations.add(data.cacheVersion);
      }
      controller?.postMessage({
        type: CACHE_CLIENT_STATUS,
        cacheVersion: data.cacheVersion,
        ready: cacheSafeForCurrentController && controller === pageController,
        pageCacheVersion,
        replyToRequest: data.proactive !== true,
      });
    });

    /** The page's code loaded under `controller`: record that worker's generation as the page's. */
    const adoptPageGeneration = (controller: ServiceWorker): void => {
      observedControllerObjects.add(controller);
      generationResolver
        .resolve(controller)
        .then((generation) => {
          if (pageController !== controller || !generation.cacheVersion) return;
          pageCacheVersion = generation.cacheVersion;
          handledControllerGenerations.add(generation.cacheVersion);
        })
        .catch(() => {
          /* the cache-status probe and message remain the fallback generation source */
        });
    };

    if (pageController) adoptPageGeneration(pageController);

    try {
      const reg = await navigator.serviceWorker.register(swUrl, { scope: '/' });
      log.info('[SW] Registered:', reg.scope);
      probeCacheStatus();

      // Listen for controller changes — reload only when an already-controlled
      // page switches to another controller. A first-time `clients.claim()`
      // should not bounce the setup screen back to the app entrance.
      handleControllerGeneration = async (controller: ServiceWorker): Promise<void> => {
        const generation = await generationResolver.resolve(controller);
        if (navigator.serviceWorker.controller !== controller) {
          // The lifecycle action for an idle/prompt hand-off was already
          // reserved synchronously. Preserve a late exact identity so a rapid
          // replacement using that same generation cannot schedule a second
          // action after a no-op reload recovers. Active-room continuations do
          // not reserve an action and must leave the winning controller free
          // to emit its one generation-scoped toast.
          if (generation.cacheVersion && controllerChangesWithReservedAction.has(controller)) {
            handledControllerGenerations.add(generation.cacheVersion);
          }
          return;
        }
        let actionIdentity = generation.cacheVersion;
        if (!actionIdentity) {
          actionIdentity = unknownControllerIdentities.get(controller) || null;
          if (!actionIdentity) {
            actionIdentity = `unknown-controller:${(unknownControllerSequence += 1).toString(36)}`;
            unknownControllerIdentities.set(controller, actionIdentity);
          }
        }
        if (handledControllerGenerations.has(actionIdentity)) {
          // A rapid successor can be recorded as the pending controller while
          // the current reload is still latched. Once its exact generation is
          // proven to be the generation whose lifecycle action already won,
          // suppress that redundant successor reload before recovery consumes
          // the pending slot. Unknown/mixed workers intentionally stay pending.
          if (pendingControllerAfterReload === controller) {
            pendingControllerAfterReload = null;
          }
          return;
        }

        // Idle reloads and prompt/approval hand-offs reserve their lifecycle
        // action synchronously in controllerchange. CACHE_VERSION is an
        // asynchronous protocol (and an old worker may need the full timeout),
        // so it must only finish cross-object generation bookkeeping here. In
        // particular, do not leave a 750 ms window in which pagehide can beat
        // installation of the reset coordinator's commit listener.
        if (controllerChangesWithReservedAction.has(controller)) {
          handledControllerGenerations.add(actionIdentity);
          return;
        }

        if (isReloadScheduled()) {
          pendingControllerAfterReload = controller;
          return;
        }
        handledControllerGenerations.add(actionIdentity);
        if (actionIdentity === absorbGeneration) {
          // The activation an earlier document of this tab asked for, or
          // (since App 9.0.854) this document's quiet promotion of its own
          // build, and this page already runs that generation's code: no
          // reload, no update dialog, no toast (owner decision P3-10 A). The
          // page is now aligned with its controller, as after the aligned
          // reload.
          absorbGeneration = null;
          pageController = controller;
          cacheSafeForCurrentController = true;
          // A request this tab recorded (an earlier document's, or the logo's
          // in this one) is confirmed. The quiet promotion of this page's own
          // build recorded none and writes none: the markers would start the
          // 30 s cooldown, which promotes the next worker without asking how
          // many windows are open (App 9.0.854).
          if (unconfirmedActivationRequest()) markControllerConfirmed();
          if (openPrompt) openPrompt.abort();
          probeCacheStatus();
          return;
        }
        if (activationState === 'prompting') {
          controllerChangedWhilePrompting = true;
          return;
        }
        if (activationState === 'awaiting-local-controller') {
          scheduleControllerAlignedReload();
          return;
        }
        handlePassiveControllerChange(true);
      };

      const handleControllerChange = () => {
        const controller = navigator.serviceWorker.controller;
        if (!hadController) {
          hadController = true;
          pageController = controller;
          cacheSafeForCurrentController = true;
          probeCacheStatus();
          if (controller) adoptPageGeneration(controller);
          log.debug('[SW] Controller claimed page for the first time. Skipping reload');
          return;
        }

        if (!controller || observedControllerObjects.has(controller)) return;
        observedControllerObjects.add(controller);
        cacheSafeForCurrentController = false;
        probeCacheStatus();

        // Reserve navigation-sensitive work before asking the worker for its
        // generation. New workers normally answer immediately, but mixed-version
        // upgrades legitimately time out. Active-room notifications remain
        // generation-gated so two wrapper objects for one controller generation
        // cannot produce duplicate update toasts.
        if (typeof activationState === 'object' && activationState.activated) {
          // The Apply's own activation, or another that overtook it: its
          // reload is on screen and leaves now.
          controllerChangesWithReservedAction.add(controller);
          activationState.activated();
          activationState = { ...activationState, activated: undefined };
        } else if (isReloadScheduled()) {
          // Record the newest exact controller synchronously. Recovery must
          // not depend on an old/mixed worker's generation timeout before it
          // can reserve the successor reload and pagehide boundary.
          pendingControllerAfterReload = controller;
        } else if (activationState === 'awaiting-local-controller') {
          controllerChangesWithReservedAction.add(controller);
          // While a navigation holds the page (the logo's hard reset waiting
          // for this Apply), the Apply's reload waits for it (P3-8 A); the
          // markers record the new controller now, as that reload would.
          if (!deferWhileNavigating(scheduleControllerAlignedReload)) {
            scheduleControllerAlignedReload();
          }
        } else if (absorbGeneration) {
          // Whether this is the activation an earlier document of this tab
          // asked for, or this document's quiet promotion of its own build
          // (App 9.0.854), needs the worker's generation (P3-10 A): decided
          // there.
        } else if (activationState === 'prompting') {
          controllerChangedWhilePrompting = true;
          controllerChangesWithReservedAction.add(controller);
        } else if (handlePassiveControllerChange(false)) {
          controllerChangesWithReservedAction.add(controller);
        }

        controllerChangeQueue = controllerChangeQueue
          .then(() => handleControllerGeneration(controller))
          .catch((error) => {
            log.warn('[SW] Controller generation handling failed', error);
          });
      };
      navigator.serviceWorker.addEventListener('controllerchange', handleControllerChange);
      // Another tab can activate a controller while register() is pending.
      // Reconcile the current identity after subscribing so that change is not lost.
      if (navigator.serviceWorker.controller !== pageController) handleControllerChange();

      /**
       * Offer a waiting worker with the update dialog, or promote it quietly.
       * Since App 9.0.854 a worker of the build this page already runs is
       * promoted quietly where the dialog would show, while it sees no other
       * window of the origin.
       * `forced` (train 9.0.14) is the forced entry's dialog for this worker:
       * it goes past the handled-worker and phase checks, the quiet
       * promotions, Later, the startup wait, the floor read and the cross-tab
       * prompt lease, and is not published as `openPrompt` (nothing
       * withdraws it).
       * `approved`: the forced Apply was already given, to the dialog without
       * a worker, before this worker installed; no dialog is shown.
       */
      const handleWaitingWorker = async (
        worker: ServiceWorker,
        options: { foundAtStartup?: boolean; forced?: ForcedLatch; approved?: boolean } = {},
      ): Promise<void> => {
        const forcedLatch = options.forced;
        if (!navigator.serviceWorker.controller) return;
        // From its latch on, the forced update owns the offer of any worker.
        if (!forcedLatch && (forced || handledWaitingWorker === worker)) return;
        if (!forcedLatch && promptPhase() !== 'passive') return;
        handledWaitingWorker = worker;
        updateFoundInThisDocument = true;
        const waitingWorkerIsCurrent = () =>
          handledWaitingWorker === worker && reg.waiting === worker && worker.state === 'installed';
        const continueWithReplacement = () => {
          const replacement = reg.waiting;
          if (!replacement || replacement === worker || promptPhase() !== 'passive') return;
          handleWaitingWorker(replacement).catch((error) => {
            log.warn('[SW] Replacement waiting worker handling failed', error);
          });
        };

        // The quiet promotions (cooldown, same generation, and since App
        // 9.0.854 the build this page already runs) send once the page's own
        // loads have settled (owner decision P3-9 A), if the worker is still
        // this one's to handle (the logo's hard reset takes it). `lastCheck`
        // runs after that wait, right before the send, and can still decline
        // it. Answers whether SKIP_WAITING went out.
        const activateWhenQuiet = async (lastCheck?: () => Promise<boolean>): Promise<boolean> => {
          await waitForQuietPageLoad();
          if (!waitingWorkerIsCurrent()) return false;
          if (lastCheck && !(await lastCheck())) return false;
          activateWaitingWorker(worker);
          return true;
        };

        // The ordinary offer. After each of its waits the forced entry may
        // have taken over: the offer then returns without touching the phase,
        // the dismissed sets or the ledger's presentation-failure record.
        let generation: Awaited<ReturnType<typeof generationResolver.resolve>> | null = null;
        let promptAbort: AbortController | null = null;
        if (!forcedLatch) {
          if (!waitingWorkerIsCurrent()) {
            continueWithReplacement();
            return;
          }

          const sinceLastUpdate = Date.now() - Number(readSessionMarker(SW_UPDATE_KEY) || '0');
          if (sinceLastUpdate >= 0 && sinceLastUpdate < SW_COOLDOWN_MS) {
            log.debug('[SW] Update found during cooldown. Silently activating');
            await activateWhenQuiet();
            return;
          }

          const resolved = await generationResolver.resolve(worker);
          if (forced || worker.state === 'activated' || worker.state === 'redundant') return;
          if (absorbGeneration !== null && resolved.cacheVersion === absorbGeneration) {
            // The generation an earlier document of this tab asked for, and
            // this page already runs, installed late (after the cooldown):
            // promote it quietly, and its controller change is absorbed
            // (P3-10 A extended from a late activation to a late install,
            // forced update train 9.0.14). No dialog, no second reload.
            log.debug('[SW] The requested generation installed late. Activating quietly');
            await activateWhenQuiet();
            return;
          }
          let activeController = navigator.serviceWorker.controller;
          let activeGeneration = activeController
            ? await generationResolver.resolve(activeController)
            : null;
          if (navigator.serviceWorker.controller !== activeController) {
            activeController = navigator.serviceWorker.controller;
            activeGeneration = activeController
              ? await generationResolver.resolve(activeController)
              : null;
          }
          if (forced || navigator.serviceWorker.controller !== activeController) return;
          if (!waitingWorkerIsCurrent()) {
            continueWithReplacement();
            return;
          }
          const activeCacheVersion =
            activeGeneration?.cacheVersion ||
            (activeController === pageController ? pageCacheVersion : null);
          if (resolved.cacheVersion && activeCacheVersion === resolved.cacheVersion) {
            log.warn('[SW] Waiting worker reused the active cache generation; activating silently');
            await activateWhenQuiet();
            return;
          }
          if (dismissedPromptIdentities.has(resolved.promptIdentity)) {
            log.debug('[SW] Update put off with Later in this page');
            return;
          }
          if (updateLedger.isDismissed(resolved)) {
            log.debug('[SW] Waiting worker prompt cooling down for this generation');
            return;
          }
          // A worker already waiting when this page opened is offered once the
          // page's own loads settle, so Apply is not held up behind them.
          if (options.foundAtStartup) {
            await waitForQuietPageLoad();
            if (forced || navigator.serviceWorker.controller !== activeController) return;
            if (!waitingWorkerIsCurrent()) {
              continueWithReplacement();
              return;
            }
            if (activationState !== 'passive') return;
          }
          // Below the App build floor the forced entry offers this worker
          // instead, and the dialog with Later never shows (App 9.0.852). A
          // read is waited for up to its deadline; a page away now, or away
          // when that read settles, waits for its return and goes by the
          // floor that gives, with no dialog and no prompt lease until then.
          // (A page that leaves after this step, during the prompt election
          // below, is not held back.) A failed read, a floor this build
          // meets or the loop guard leaves the offer as it was.
          let floor = floorForUpdateOffer();
          if (floor instanceof Promise) {
            floor = await settledFloor(floor);
            if (forced || navigator.serviceWorker.controller !== activeController) return;
            if (!waitingWorkerIsCurrent() || promptPhase() !== 'passive') {
              continueWithReplacement();
              return;
            }
          }
          if (
            floor !== null &&
            floor > APP_BUILD &&
            forcedHandler.request({ minAppBuild: floor, admitted: true, returnCode: null })
          ) {
            return;
          }
          // Owner decision 2026-12-03 (App 9.0.854): a worker of the build
          // this page already runs is taken without the dialog. Navigation is
          // network-first, so a page can run a newer build than the worker it
          // loaded under, and activating that build's worker changes nothing
          // here. Only while the worker sees no other window of the origin,
          // asked now and again right before the send once the page's loads
          // are quiet: another window could still run older code under the
          // controller and caches the activation replaces. Its controller
          // change is then absorbed. Another window, no answer, or anything
          // that changed meanwhile leaves the offer to the lease and the
          // dialog below, as before; a page that left (hidden or offline)
          // during the questions or the quiet wait first waits for its
          // return, as at the floor step.
          if (pageGeneration !== null && resolved.cacheVersion === pageGeneration) {
            const mayTakeQuietly = (): boolean =>
              !forced &&
              navigator.serviceWorker.controller === activeController &&
              activationState === 'passive' &&
              !isSessionResetPending() &&
              waitingWorkerIsCurrent();
            const aloneNow = async (): Promise<boolean> =>
              mayTakeQuietly() &&
              (await generationResolver.countOtherWindows(worker)) === 0 &&
              mayTakeQuietly();
            if (
              (await aloneNow()) &&
              (await activateWhenQuiet(async () => {
                if (!(await aloneNow())) return false;
                absorbGeneration = pageGeneration;
                return true;
              }))
            ) {
              log.debug('[SW] This page already runs the waiting build. Activating quietly');
              return;
            }
            if (forced || navigator.serviceWorker.controller !== activeController) return;
            if (!waitingWorkerIsCurrent() || promptPhase() !== 'passive') {
              continueWithReplacement();
              return;
            }
            // The questions and the quiet wait come after the floor step, so
            // the page can be away now. It is held back as there (9.0.852): no
            // prompt lease and no dialog while away. It waits in
            // `settledFloor` for the next return trigger, then goes by the
            // floor that return gives, after the same re-checks. It asks no
            // third question.
            if (pageAway()) {
              floor = await settledFloor(Promise.resolve(null));
              if (forced || navigator.serviceWorker.controller !== activeController) return;
              if (!waitingWorkerIsCurrent() || promptPhase() !== 'passive') {
                continueWithReplacement();
                return;
              }
              if (
                floor !== null &&
                floor > APP_BUILD &&
                forcedHandler.request({ minAppBuild: floor, admitted: true, returnCode: null })
              ) {
                return;
              }
            }
          }
          const abort = new AbortController();
          if (!(await updateLedger.acquirePrompt(resolved, () => abort.abort()))) {
            log.debug('[SW] Waiting worker prompt owned by another app client');
            return;
          }
          if (forced) {
            updateLedger.releasePrompt(resolved);
            return;
          }
          if (!waitingWorkerIsCurrent() || promptPhase() !== 'passive') {
            updateLedger.releasePrompt(resolved);
            continueWithReplacement();
            return;
          }
          generation = resolved;
          promptAbort = abort;
        }

        setPromptPhase('prompting');
        controllerChangedWhilePrompting = false;
        if (promptAbort) openPrompt = promptAbort;
        let result: Awaited<ReturnType<typeof showDialog>> | undefined;
        if (options.approved) {
          result = { action: 'ok' };
        } else {
          try {
            result = await showUpdateDialog(promptAbort?.signal, forcedLatch);
          } catch {
            result = undefined;
          }
        }
        if (generation) updateLedger.releasePrompt(generation);
        if (forcedLatch) {
          if (result?.action !== 'ok') {
            // No dialog DOM (its message became a toast): nothing is on
            // screen, and the next request presents again.
            forcedLatch.presentation = 'none';
            setPromptPhase('passive');
            return;
          }
          if (!options.approved) beginForcedApply(forcedLatch);
        } else if (forced) {
          // The forced entry withdrew this prompt and owns the phase now.
          return;
        }
        // History Back on the prompt is the same choice as Later.
        const dismissedByUser = result?.action === 'secondary' || result?.action === 'back';

        if (promptAbort?.signal.aborted) {
          // Losing a best-effort legacy election is not a user dismissal and
          // must not suppress the winning tab's prompt or a newer generation.
          setPromptPhase('passive');
          if (controllerChangedWhilePrompting) handlePassiveControllerChange();
          continueWithReplacement();
          return;
        }

        if (!waitingWorkerIsCurrent()) {
          const replacement =
            reg.waiting && reg.waiting !== worker && reg.waiting.state === 'installed'
              ? reg.waiting
              : null;
          const controllerAlreadyChanged =
            controllerChangedWhilePrompting ||
            navigator.serviceWorker.controller !== pageController;

          if (result?.action === 'ok' && replacement) {
            handledWaitingWorker = replacement;
            setPromptPhase('passive');
            applyWaitingWorker(replacement);
            return;
          }

          setPromptPhase('passive');
          if (controllerAlreadyChanged) {
            controllerChangedWhilePrompting = false;
            if (result?.action === 'ok') {
              scheduleControllerAlignedReload();
              return;
            }
            // Later already answered this generation; a room is not asked twice.
            if (dismissedByUser && generation) {
              dismissedPromptIdentities.add(generation.promptIdentity);
            }
            handlePassiveControllerChange();
            return;
          }

          if (forcedLatch) {
            // The forced worker went redundant with no successor: Apply as
            // the forced dialog without a worker does.
            forcedMachine.apply(forcedLatch);
            return;
          }

          if (replacement) {
            const replacementGeneration = await generationResolver.resolve(replacement);
            if (forced) return;
            if (reg.waiting === replacement && replacement.state === 'installed') {
              handledWaitingWorker = replacement;
              if (dismissedByUser) {
                dismissedPromptIdentities.add(replacementGeneration.promptIdentity);
              } else {
                updateLedger.rememberPresentationFailure(replacementGeneration);
              }
            }
          }
          return;
        }

        if (result?.action === 'ok') {
          if (isReloadScheduled()) return;
          if (
            controllerChangedWhilePrompting ||
            navigator.serviceWorker.controller !== pageController
          ) {
            scheduleControllerAlignedReload();
            return;
          }

          applyWaitingWorker(worker);
          return;
        }

        setPromptPhase('passive');
        // Later lasts for this page only: the next open asks again.
        if (generation) {
          if (dismissedByUser) {
            dismissedPromptIdentities.add(generation.promptIdentity);
          } else {
            updateLedger.rememberPresentationFailure(generation);
          }
        }
        log.debug('[SW] Update dialog dismissed. Skipping local activation');
        if (controllerChangedWhilePrompting) {
          controllerChangedWhilePrompting = false;
          handlePassiveControllerChange();
        }
      };

      reg.addEventListener('updatefound', () => {
        const newWorker = reg.installing;
        if (!newWorker) return;

        newWorker.addEventListener('statechange', () => {
          if (newWorker.state === 'installed' && navigator.serviceWorker.controller) {
            handleWaitingWorker(reg.waiting || newWorker).catch((error) => {
              log.warn('[SW] Waiting worker prompt failed', error);
            });
          }
        });
      });

      // updatefound only reports future installations. A worker can already
      // be waiting after a prior "Later" choice or a background-tab update.
      if (reg.waiting && navigator.serviceWorker.controller) {
        handleWaitingWorker(reg.waiting, { foundAtStartup: true }).catch((error) => {
          log.warn('[SW] Existing waiting worker prompt failed', error);
        });
      }

      // The machine answers the logo now. A worker it promotes is the hard
      // reset's: no prompt or quiet promotion of this document takes it up.
      // While a reload is scheduled the reset surface keeps the page inert, so
      // the logo cannot ask then; that check is defensive.
      claimForHardReset = (quiet) => {
        if (
          activationState === 'awaiting-local-controller' ||
          (typeof activationState === 'object' && activationState.activated)
        ) {
          return 'apply-in-flight';
        }
        const worker = reg.waiting;
        if (isReloadScheduled() || !worker || worker.state !== 'installed' || !quiet) {
          return 'none';
        }
        if (openPrompt) openPrompt.abort();
        handledWaitingWorker = null;
        markActivationRequested();
        activateWaitingWorker(worker);
        return 'promoted';
      };

      // The machine takes the forced update's steps over (train 9.0.14).
      // Its update check: when the latched floor rises, so Apply can find a
      // waiting worker. Not while a worker installs or waits, an update reload
      // is on its way, or another tab's newer worker already controls this
      // page (Apply aligns with it). The hourly check lease is neither
      // claimed nor written.
      const checkForForcedUpdate = (): void => {
        if (
          isReloadScheduled() ||
          activationState === 'awaiting-local-controller' ||
          reg.installing ||
          reg.waiting ||
          navigator.serviceWorker.controller !== pageController
        ) {
          return;
        }
        reg.update().catch(() => {
          /* ignore */
        });
      };
      forcedMachine = {
        reloadInFlight: () =>
          isReloadScheduled() || activationState === 'awaiting-local-controller',
        floorRaised: checkForForcedUpdate,
        withdrawLaterDialogs: () => {
          openPrompt?.abort();
          openActivatedOffer?.abort();
        },
        present: (latch) => {
          const worker = reg.waiting;
          if (navigator.serviceWorker.controller && worker?.state === 'installed') {
            handleWaitingWorker(worker, { forced: latch }).catch((error) => {
              log.warn('[SW] Forced update prompt failed', error);
            });
          } else {
            showForcedWithoutWorker(latch);
          }
        },
        apply: (latch) => {
          const worker = reg.waiting;
          if (navigator.serviceWorker.controller && worker?.state === 'installed') {
            // A worker installed while the dialog without one was up (often
            // the forced update check's): the Apply branch takes it, so the
            // next document loads from its precache.
            handleWaitingWorker(worker, { forced: latch, approved: true }).catch((error) => {
              log.warn('[SW] Forced update Apply failed', error);
            });
            return;
          }
          if (isReloadScheduled() || activationState === 'awaiting-local-controller') return;
          const controller = navigator.serviceWorker.controller;
          if (controller && controller !== pageController) {
            // Another tab activated a newer worker, which controls this page.
            scheduleControllerAlignedReload();
            return;
          }
          // No worker yet: navigation is network-first, so the reload loads
          // the newest App; this update and the reload's own install the
          // worker, whose late activation the next document absorbs.
          markActivationRequested();
          reg.update().catch(() => {
            /* ignore */
          });
          scheduleControllerAlignedReload(false);
        },
      };

      // Check for updates periodically (every 60 minutes, once for all tabs through the check lease).
      setManagedTimer(
        'sw-update-check',
        () => {
          if (
            document.visibilityState === 'hidden' ||
            navigator.onLine === false ||
            !updateLedger.claimUpdateCheck()
          ) {
            return;
          }
          reg.update().catch(() => {
            /* ignore */
          });
        },
        UPDATE_CHECK_INTERVAL_MS,
        { interval: true },
      );
      // Immediate update check (the forced update's own, if one latched before registration)
      if (forced) {
        checkForForcedUpdate();
      } else if (
        document.visibilityState !== 'hidden' &&
        navigator.onLine !== false &&
        updateLedger.claimUpdateCheck()
      ) {
        reg.update().catch(() => {
          /* ignore */
        });
      }
    } catch (err) {
      log.warn('[SW] Registration failed:', err);
    }
  };

  const startRegistration = (): void => {
    doRegister().catch((error) => {
      log.warn('[SW] Registration escaped its internal failure boundary', error);
    });
  };

  atLoadMoment(startRegistration);
}
