import { acquireServiceWorkerPromptLock } from './sw-prompt-lock.ts';
import { log } from './core/log.ts';
import {
  cancelResponseBody,
  readBoundedJsonResponse,
  withRequestDeadline,
} from './core/request-lifetime.ts';
import {
  APP_BUILD_FLOOR_CLIENT_PATH,
  parseAppBuild,
} from '../cloudflare/app-build-floor-contract.ts';

const UPDATE_DISMISSAL_KEY = 'mxqr-sw-update-dismissal-v1';
const UPDATE_PROMPT_LEASE_KEY = 'mxqr-sw-update-prompt-lease-v1';
const UPDATE_CHECK_LEASE_KEY = 'mxqr-sw-update-check-lease-v1';
const PRESENTATION_FAILURE_COOLDOWN_MS = 5 * 60 * 1000;
const UPDATE_PROMPT_LEASE_MS = 5 * 60 * 1000;
/** How often one app client checks for an update, across tabs (the check lease). */
export const UPDATE_CHECK_INTERVAL_MS = 60 * 60 * 1000;
/**
 * A minute shorter than the interval: a tick that runs a little less late than
 * the one before it still finds that check over and does not wait another hour.
 */
const UPDATE_CHECK_LEASE_MS = UPDATE_CHECK_INTERVAL_MS - 60 * 1000;
const WORKER_GENERATION_TIMEOUT_MS = 750;
/**
 * The start and resume floor check's read window (forced update, RO-22): per
 * page, at most two read starts and one spent read in each window.
 */
export const APP_BUILD_FLOOR_CHECK_MIN_INTERVAL_MS = 60_000;
/** The one deadline of each floor read of the start and resume check. */
export const APP_BUILD_FLOOR_READ_TIMEOUT_MS = 5_000;
const APP_BUILD_FLOOR_CHECK_MAX_STARTS = 2;
const APP_BUILD_FLOOR_READ_MAX_BYTES = 256;
const APP_BUILD_FLOOR_READ_DEADLINE = 'APP_BUILD_FLOOR_READ_DEADLINE';

// Page-side service-worker message types. browser/service-worker.ts and
// browser/classic-runtime/bootstrap.ts cannot import from src/, so
// src/core/__tests__/sw-message-contract.test.ts pins their copies.
// 'SKIP_WAITING' stays a literal at each send: the resource-ownership guard
// counts those sends (RO-22).
const SW_GENERATION_REQUEST = 'MXQR_SW_GENERATION_REQUEST';
const SW_GENERATION_RESPONSE = 'MXQR_SW_GENERATION_RESPONSE';
// The windows question (App 9.0.854): how many other windows of the origin a
// waiting worker sees, asked before the page lets it activate without the
// update dialog.
const SW_WINDOWS_REQUEST = 'MXQR_SW_WINDOWS_REQUEST';
const SW_WINDOWS_RESPONSE = 'MXQR_SW_WINDOWS_RESPONSE';
export const CACHE_STATUS_REQUEST = 'MXQR_CACHE_STATUS_REQUEST';
export const CACHE_CLIENT_STATUS = 'MXQR_CACHE_CLIENT_STATUS';
export const CACHE_STATUS_PROBE = 'MXQR_CACHE_STATUS_PROBE';

interface StoredDismissal {
  identity: string;
  expiresAt: number;
}

interface StoredLease {
  identity?: string;
  owner: string;
  updatedAt: number;
  expiresAt: number;
}

interface ServiceWorkerGeneration {
  cacheVersion: string | null;
  promptIdentity: string;
}

interface ServiceWorkerGenerationResolver {
  consumeMessage(data: unknown): boolean;
  resolve(worker: ServiceWorker): Promise<ServiceWorkerGeneration>;
  /**
   * How many window clients of this origin other than this page `worker` sees
   * (App 9.0.854), asked afresh each time; null when it cannot tell or gives
   * no answer within the generation question's deadline (a worker without the
   * question, or a busy one).
   */
  countOtherWindows(worker: ServiceWorker): Promise<number | null>;
}

interface ServiceWorkerUpdateLedger {
  isDismissed(generation: ServiceWorkerGeneration, now?: number): boolean;
  claimPrompt(generation: ServiceWorkerGeneration, now?: number): boolean;
  acquirePrompt(generation: ServiceWorkerGeneration, onOwnershipLost: () => void): Promise<boolean>;
  releasePrompt(generation: ServiceWorkerGeneration): void;
  rememberPresentationFailure(generation: ServiceWorkerGeneration, now?: number): void;
  claimUpdateCheck(now?: number): boolean;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isCacheVersion(value: unknown): value is string {
  return typeof value === 'string' && /^v[1-9]\d*$/.test(value);
}

function readStorage(): Storage | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

function readStoredRecord<T>(storage: Storage, key: string): T | null {
  try {
    const value: unknown = JSON.parse(storage.getItem(key) || 'null');
    return isRecord(value) ? (value as T) : null;
  } catch {
    return null;
  }
}

function writeStoredRecord(storage: Storage, key: string, value: object): boolean {
  try {
    storage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

function removeStoredRecord(storage: Storage, key: string): void {
  try {
    storage.removeItem(key);
  } catch {
    // Storage cleanup is advisory; update activation must keep working.
  }
}

/** Not one that ends later than any lease can: the clock was set back after it was written. */
function isRunningPromptLease(lease: StoredLease, now: number): boolean {
  return lease.expiresAt > now && lease.expiresAt - now <= UPDATE_PROMPT_LEASE_MS;
}

function ownerId(): string {
  try {
    return `client:${crypto.randomUUID()}`;
  } catch {
    return `client:${Date.now()}:${Math.random().toString(36).slice(2)}`;
  }
}

function unknownWorkerIdentity(worker: ServiceWorker): string {
  try {
    const url = new URL(worker.scriptURL, globalThis.location?.href);
    url.hash = '';
    return `unknown:${url.href}`;
  } catch {
    return 'unknown:/service-worker.js';
  }
}

export function createServiceWorkerGenerationResolver(): ServiceWorkerGenerationResolver {
  let requestSequence = 0;
  const requestOwner = ownerId();
  /** The questions still waiting for their answer, by request id. */
  const pending = new Map<
    string,
    { answerType: string; finish: (answer: Record<string, unknown> | null) => void }
  >();
  const cached = new WeakMap<ServiceWorker, Promise<ServiceWorkerGeneration>>();

  /** One question to `worker`: its answer, or null with none within the deadline. */
  const ask = (
    worker: ServiceWorker,
    type: string,
    answerType: string,
  ): Promise<Record<string, unknown> | null> =>
    new Promise((complete) => {
      const requestId = `${requestOwner}:${Date.now().toString(36)}:${(requestSequence += 1).toString(
        36,
      )}`;
      let settled = false;
      const finish = (answer: Record<string, unknown> | null) => {
        if (settled) return;
        settled = true;
        globalThis.clearTimeout(timeout);
        pending.delete(requestId);
        complete(answer);
      };
      const timeout = globalThis.setTimeout(() => finish(null), WORKER_GENERATION_TIMEOUT_MS);
      pending.set(requestId, { answerType, finish });
      try {
        worker.postMessage({ type, requestId });
      } catch {
        finish(null);
      }
    });

  const resolve = (worker: ServiceWorker): Promise<ServiceWorkerGeneration> => {
    const existing = cached.get(worker);
    if (existing) return existing;

    const resolution = ask(worker, SW_GENERATION_REQUEST, SW_GENERATION_RESPONSE).then(
      (answer): ServiceWorkerGeneration => {
        const answered = answer?.cacheVersion;
        const cacheVersion = isCacheVersion(answered) ? answered : null;
        return {
          cacheVersion,
          promptIdentity: cacheVersion || unknownWorkerIdentity(worker),
        };
      },
    );

    cached.set(worker, resolution);
    return resolution;
  };

  return {
    consumeMessage(data) {
      if (
        !isRecord(data) ||
        (data.type !== SW_GENERATION_RESPONSE && data.type !== SW_WINDOWS_RESPONSE)
      ) {
        return false;
      }
      if (typeof data.requestId !== 'string') return true;
      const request = pending.get(data.requestId);
      if (request?.answerType === data.type) request.finish(data);
      return true;
    },
    resolve,
    async countOtherWindows(worker) {
      const answer = await ask(worker, SW_WINDOWS_REQUEST, SW_WINDOWS_RESPONSE);
      const count = answer?.otherWindows;
      return typeof count === 'number' && Number.isSafeInteger(count) && count >= 0 ? count : null;
    },
  };
}

export function createServiceWorkerUpdateLedger(): ServiceWorkerUpdateLedger {
  const storage = readStorage();
  const owner = ownerId();
  const promptCleanups = new Map<string, () => void>();

  const isDismissed = (generation: ServiceWorkerGeneration, now = Date.now()): boolean => {
    if (!storage) return false;
    const dismissal = readStoredRecord<StoredDismissal>(storage, UPDATE_DISMISSAL_KEY);
    if (
      !dismissal ||
      typeof dismissal.identity !== 'string' ||
      typeof dismissal.expiresAt !== 'number'
    ) {
      return false;
    }
    // Only the short presentation-failure cooldown is stored now. A record
    // that ends further away than that cooldown is dropped: the clock jumped
    // back after it was written, or it is a 24-hour Later stored before
    // 8.11.11 (Later lasts for one page, owner decision 2026-10-17).
    if (
      dismissal.expiresAt <= now ||
      dismissal.expiresAt - now > PRESENTATION_FAILURE_COOLDOWN_MS
    ) {
      removeStoredRecord(storage, UPDATE_DISMISSAL_KEY);
      return false;
    }
    return dismissal.identity === generation.promptIdentity;
  };

  const storeDismissal = (
    generation: ServiceWorkerGeneration,
    duration: number,
    now: number,
  ): void => {
    if (!storage) return;
    writeStoredRecord(storage, UPDATE_DISMISSAL_KEY, {
      identity: generation.promptIdentity,
      expiresAt: now + duration,
    });
  };

  const ledger: ServiceWorkerUpdateLedger = {
    isDismissed,
    claimPrompt(generation, now = Date.now()) {
      if (!storage) return true;
      const current = readStoredRecord<StoredLease>(storage, UPDATE_PROMPT_LEASE_KEY);
      if (
        current &&
        current.identity === generation.promptIdentity &&
        current.owner !== owner &&
        isRunningPromptLease(current, now)
      ) {
        return false;
      }
      const claimed = writeStoredRecord(storage, UPDATE_PROMPT_LEASE_KEY, {
        identity: generation.promptIdentity,
        owner,
        updatedAt: now,
        expiresAt: now + UPDATE_PROMPT_LEASE_MS,
      });
      if (!claimed) return true;
      return readStoredRecord<StoredLease>(storage, UPDATE_PROMPT_LEASE_KEY)?.owner === owner;
    },
    async acquirePrompt(generation, onOwnershipLost) {
      const unlock = await acquireServiceWorkerPromptLock(generation.promptIdentity);
      if (unlock === false) return false;
      // The native lock ends with the page that held it, so a record still
      // stored now is left over from a page that closed with its dialog open.
      if (unlock && storage) removeStoredRecord(storage, UPDATE_PROMPT_LEASE_KEY);
      if (isDismissed(generation) || !ledger.claimPrompt(generation)) {
        unlock?.();
        return false;
      }
      const ownsLease = () => {
        if (!storage) return true;
        const current = readStoredRecord<StoredLease>(storage, UPDATE_PROMPT_LEASE_KEY);
        // Missing/denied storage remains fail-open. A real competing same-generation
        // owner is different: retract our queued/open prompt after native convergence.
        return (
          !current ||
          current.identity !== generation.promptIdentity ||
          current.owner === owner ||
          typeof current.owner !== 'string' ||
          typeof current.expiresAt !== 'number' ||
          !isRunningPromptLease(current, Date.now())
        );
      };
      const onStorage = (event: StorageEvent) => {
        if (event.key === UPDATE_PROMPT_LEASE_KEY && !ownsLease()) onOwnershipLost();
      };
      globalThis.addEventListener('storage', onStorage);
      promptCleanups.set(generation.promptIdentity, () => {
        globalThis.removeEventListener('storage', onStorage);
        unlock?.();
      });
      if (unlock === null) {
        // Legacy storage is not atomic. Let the original racing writes settle
        // before presenting; the listener still covers a delayed losing write.
        await new Promise<void>((resolve) => globalThis.setTimeout(resolve, 50));
      }
      if (isDismissed(generation) || !ownsLease()) {
        ledger.releasePrompt(generation);
        return false;
      }
      return true;
    },
    releasePrompt(generation) {
      promptCleanups.get(generation.promptIdentity)?.();
      promptCleanups.delete(generation.promptIdentity);
      if (!storage) return;
      const current = readStoredRecord<StoredLease>(storage, UPDATE_PROMPT_LEASE_KEY);
      if (current?.owner === owner && current.identity === generation.promptIdentity) {
        removeStoredRecord(storage, UPDATE_PROMPT_LEASE_KEY);
      }
    },
    rememberPresentationFailure(generation, now = Date.now()) {
      storeDismissal(generation, PRESENTATION_FAILURE_COOLDOWN_MS, now);
    },
    claimUpdateCheck(now = Date.now()) {
      if (!storage) return true;
      const current = readStoredRecord<StoredLease>(storage, UPDATE_CHECK_LEASE_KEY);
      // A time that has not come yet is no check: the clock was set back.
      const age = current ? now - current.updatedAt : Number.NaN;
      if (age >= 0 && age < UPDATE_CHECK_LEASE_MS) return false;
      const claimed = writeStoredRecord(storage, UPDATE_CHECK_LEASE_KEY, {
        owner,
        updatedAt: now,
        expiresAt: now + UPDATE_CHECK_LEASE_MS,
      });
      if (!claimed) return true;
      return readStoredRecord<StoredLease>(storage, UPDATE_CHECK_LEASE_KEY)?.owner === owner;
    },
  };
  return ledger;
}

interface AppBuildFloorCheckGate {
  /** Whether a read may start now; a true claim counts a start and marks a read in flight. */
  claim(nowMs: number): boolean;
  /** The read ended: a spent read closes the window, a released one leaves its start used. */
  settle(spent: boolean): void;
}

/**
 * The start and resume floor check's rate limit (forced update, RO-22). A
 * window of `windowMs` opens at the first claim after the previous one ends
 * (or after the clock stepped back). In it, a claim is refused while a read
 * is in flight, after a spent read (a server answered, or the read's deadline
 * passed), and after two starts, so a resume storm costs at most two requests
 * a window, and one when the Worker answers.
 */
export function createAppBuildFloorCheckGate(windowMs: number): AppBuildFloorCheckGate {
  let windowStart = Number.NaN;
  let starts = 0;
  let spent = false;
  let inFlight = false;
  return {
    claim(nowMs) {
      if (inFlight) return false;
      // NaN (no window yet) fails both comparisons.
      if (!(nowMs >= windowStart && nowMs - windowStart < windowMs)) {
        windowStart = nowMs;
        starts = 0;
        spent = false;
      }
      if (spent || starts >= APP_BUILD_FLOOR_CHECK_MAX_STARTS) return false;
      starts += 1;
      inFlight = true;
      return true;
    },
    settle(wasSpent) {
      inFlight = false;
      spent ||= wasSpent;
    },
  };
}

interface AppBuildFloorRead {
  /** The effective floor the App Worker answered, or null when there is none to act on. */
  readonly floor: number | null;
  /** A server answered or the deadline passed (the window is used up), as opposed to abandoned or unanswered. */
  readonly spent: boolean;
}

/**
 * Read the effective App build floor from the App Worker
 * (APP_BUILD_FLOOR_CLIENT_PATH) for the start and resume check. Never throws:
 * every failure is a null floor and nothing is retried here. The catch
 * branches in the registry's order: abort (the read's own deadline, spent),
 * cancel (the page abandoned it on hide, released), known (an answer that is
 * not a floor, spent), unknown (no response at all, released).
 */
export async function readEffectiveAppBuildFloor(
  signal: AbortSignal,
  timeoutMs: number,
): Promise<AppBuildFloorRead> {
  let answered = false;
  try {
    const floor = await withRequestDeadline(
      async (requestSignal) => {
        const response = await fetch(APP_BUILD_FLOOR_CLIENT_PATH, {
          cache: 'no-store',
          credentials: 'omit',
          headers: { Accept: 'application/json' },
          signal: requestSignal,
        });
        answered = true;
        if (!response.ok) {
          await cancelResponseBody(response);
          log.debug('[SW] App build floor read answered', response.status);
          return null;
        }
        const body = await readBoundedJsonResponse(
          response,
          APP_BUILD_FLOOR_READ_MAX_BYTES,
          requestSignal,
        );
        // A JSON number only: header text is the PRO request form, not this body's.
        const value = isRecord(body) ? body.effectiveMinAppBuild : null;
        return typeof value === 'number' ? parseAppBuild(value) : null;
      },
      { signal, timeoutMs, timeoutReason: APP_BUILD_FLOOR_READ_DEADLINE },
    );
    return { floor, spent: true };
  } catch (error) {
    if (error instanceof Error && error.message === APP_BUILD_FLOOR_READ_DEADLINE) {
      log.debug('[SW] App build floor read timed out');
      return { floor: null, spent: true };
    }
    if (signal.aborted) {
      log.debug('[SW] App build floor read abandoned');
      return { floor: null, spent: false };
    }
    if (answered) {
      log.debug('[SW] App build floor read gave no floor', error);
      return { floor: null, spent: true };
    }
    log.debug('[SW] App build floor read got no response', error);
    return { floor: null, spent: false };
  }
}
