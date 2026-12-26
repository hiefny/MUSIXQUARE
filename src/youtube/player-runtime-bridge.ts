import { isStandardHostYouTubeLocalStartPending } from './local-offset.ts';
import { isYouTubeStartTimelineHeld } from './start-ownership.ts';

export interface PendingAutoSyncOptions {
  isTrackTransition?: boolean;
  /** Fresh 0-second shared start; eligible for the zero-start barrier. */
  zeroStart?: boolean;
  targetTime?: number;
  subIndex?: number;
  videoId?: string;
  skipSeek?: boolean;
  rendezvousDelayMs?: number;
  state?: 1 | 2;
}

interface YouTubePlayerRuntimeHooks {
  cancelPendingAutoSync(): void;
  consumePendingAutoSyncOnReady(): PendingAutoSyncOptions | null;
  getPendingAutoSyncState(): 1 | 2 | null;
  isYouTubeAutoSyncPending(): boolean;
  isYouTubeStartAwaitingCommit(): boolean;
  isStandardHostYouTubePausing(): boolean;
  isYouTubePlaybackIntended(): boolean;
  joinLateNamedLive(): void;
}

const unavailableHooks: YouTubePlayerRuntimeHooks = {
  cancelPendingAutoSync: () => undefined,
  consumePendingAutoSyncOnReady: () => null,
  getPendingAutoSyncState: () => null,
  isYouTubeAutoSyncPending: () => false,
  isYouTubeStartAwaitingCommit: () => false,
  isStandardHostYouTubePausing: () => false,
  isYouTubePlaybackIntended: () => true,
  joinLateNamedLive: () => undefined,
};

let runtimeHooks = unavailableHooks;

/**
 * Bind player-owned rendezvous state without making iframe.ts import the
 * player coordinator that already imports iframe.ts.
 */
export function configureYouTubePlayerRuntimeHooks(next: YouTubePlayerRuntimeHooks): void {
  runtimeHooks = next;
}

/**
 * A trusted newer host command owns any still-pending participant-local start.
 * player.ts answers with cancelYtAutoSync, which also retires the Standard
 * host's local start wait and the legacy rendezvous's Stage 2.
 */
export function cancelPendingYouTubeStartFromSync(): void {
  runtimeHooks.cancelPendingAutoSync();
}

export function consumePendingAutoSyncOnReadyFromIframe(): PendingAutoSyncOptions | null {
  return runtimeHooks.consumePendingAutoSyncOnReady();
}

/**
 * The legacy rendezvous owns its stage-2 wait ('yt-auto-sync', set by
 * player.ts's scheduleYtAutoSync). Other modules ask its owner rather than
 * reading the timer by name.
 */
export function isYouTubeAutoSyncPending(): boolean {
  return runtimeHooks.isYouTubeAutoSyncPending();
}

/** Whether this Standard host's room was paused, but still shows playing until its video says so. */
export function isStandardHostYouTubePausing(): boolean {
  return runtimeHooks.isStandardHostYouTubePausing();
}

/** The playing iframe names a live only now, after its start from the top. */
export function joinLateNamedYouTubeLive(): void {
  runtimeHooks.joinLateNamedLive();
}

/** Whether the current video's load still owes the state stored for it. */
export function isYouTubeLoadStatePending(): boolean {
  return runtimeHooks.getPendingAutoSyncState() !== null;
}

/** Whether that state is a Pause: the last thing asked for while the video loads. */
export function isYouTubeLoadPaused(): boolean {
  return runtimeHooks.getPendingAutoSyncState() === 2;
}

/**
 * Whether a Standard shared start is under way while this iframe is still
 * silent: its video loads, the devices prepare together, its own prepare failed
 * and the room's start is still to come, or this speaker waits for its own
 * offset. A press then means Pause, whatever the iframe reports.
 */
export function isYouTubeStartUnderWay(): boolean {
  if (runtimeHooks.getPendingAutoSyncState() === 1) return true;
  if (isStandardHostYouTubeLocalStartPending()) return true;
  if (runtimeHooks.isYouTubeStartAwaitingCommit()) return true;
  return isYouTubeStartTimelineHeld();
}

/** Whether the host's selected video plays or waits for its start; player.ts answers. */
export function isYouTubePlaybackIntendedFromIframe(): boolean {
  return runtimeHooks.isYouTubePlaybackIntended();
}
