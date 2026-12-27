import { ProRoomApiError } from './api.ts';

// There is deliberately no attempt cap: giving up would strand an effects or
// a repeat and shuffle edit on this device. Back off to a minute instead; the
// runtime also retries a waiting save at once on reconnect and when the page
// is shown again.
const SETTINGS_SYNC_RETRY_DELAYS_MS = [1_000, 3_000, 10_000, 30_000, 60_000] as const;
const SETTINGS_SYNC_RETRY_MAX_DELAY_MS = 5 * 60_000;

export interface SettingsSyncCheckpointToken {
  generation: number;
  revision: number;
  fullPublishIntent: number;
}

/** The wait before the next save attempt, after `failedAttempts` failed retries. */
export function settingsSyncRetryDelayMs(failedAttempts: number, minimumDelayMs = 0): number {
  const index = Math.min(failedAttempts, SETTINGS_SYNC_RETRY_DELAYS_MS.length - 1);
  const backoff = SETTINGS_SYNC_RETRY_DELAYS_MS[index] ?? 60_000;
  return Math.min(SETTINGS_SYNC_RETRY_MAX_DELAY_MS, Math.max(backoff, minimumDelayMs));
}

/** Retry only failures that may succeed without changing room authority. */
export function isTransientSettingsSyncFailure(error: unknown): boolean {
  if (!(error instanceof ProRoomApiError)) return false;
  if (error.code === 'NETWORK_ERROR') return true;
  if (error.code === 'INVALID_RESPONSE' && error.status >= 200 && error.status < 300) return true;
  return error.status === 408 || error.status === 429 || error.status >= 500;
}

/**
 * Tracks local intent independently from transport attempts. A response-loss
 * retry cannot consume either ordinary dirty state or an explicit full-state
 * takeover until a matching request is reconciled as successful.
 */
export class SettingsSyncCheckpointState {
  #dirty = false;
  #generation = 0;
  #revision = 0;
  #retryAttempt = 0;
  #fullPublishIntentSequence = 0;
  #pendingFullPublishIntent = 0;

  get dirty(): boolean {
    return this.#dirty;
  }

  get revision(): number {
    return this.#revision;
  }

  get pendingFullPublishIntent(): number {
    return this.#pendingFullPublishIntent;
  }

  markDirty(): void {
    this.#dirty = true;
    this.#revision += 1;
    this.#retryAttempt = 0;
  }

  beginFullPublishIntent(): number {
    this.#fullPublishIntentSequence += 1;
    this.#pendingFullPublishIntent = this.#fullPublishIntentSequence;
    return this.#pendingFullPublishIntent;
  }

  begin(): SettingsSyncCheckpointToken | null {
    if (!this.#dirty) return null;
    return {
      generation: this.#generation,
      revision: this.#revision,
      fullPublishIntent: this.#pendingFullPublishIntent,
    };
  }

  /** Later edits retain the attempt; explicit opt-out/authority loss retires it. */
  isLive(token: SettingsSyncCheckpointToken): boolean {
    return token.generation === this.#generation;
  }

  nextRetryDelay(token: SettingsSyncCheckpointToken, minimumDelayMs = 0): number | null {
    if (!this.#dirty || token.revision !== this.#revision) return null;
    const delayMs = settingsSyncRetryDelayMs(this.#retryAttempt, minimumDelayMs);
    this.#retryAttempt = Math.min(this.#retryAttempt + 1, SETTINGS_SYNC_RETRY_DELAYS_MS.length);
    return delayMs;
  }

  succeed(token: SettingsSyncCheckpointToken): void {
    if (!this.isLive(token)) return;
    if (
      token.fullPublishIntent !== 0 &&
      this.#pendingFullPublishIntent === token.fullPublishIntent
    ) {
      this.#pendingFullPublishIntent = 0;
    }
    this.#retryAttempt = 0;
    if (token.revision === this.#revision) this.#dirty = false;
  }

  clearFullPublishIntent(token: SettingsSyncCheckpointToken): void {
    if (
      token.fullPublishIntent !== 0 &&
      this.#pendingFullPublishIntent === token.fullPublishIntent
    ) {
      this.#pendingFullPublishIntent = 0;
    }
  }

  cancel(): void {
    this.#dirty = false;
    this.#generation += 1;
    this.#revision += 1;
    this.#retryAttempt = 0;
    this.#pendingFullPublishIntent = 0;
  }
}
