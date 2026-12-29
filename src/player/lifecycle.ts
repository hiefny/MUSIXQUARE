/**
 * MUSIXQUARE — Playback Lifecycle State Machine
 *
 * Lifecycle of the file track on this device, on the host as on a participant.
 * The executable transition contract lives in this module and
 * `player/__tests__/lifecycle.test.ts`; current ownership invariants are
 * documented in `docs/design/playback-concurrency-invariants.md`.
 *
 * Contract:
 *   - All reads of `playback.lifecycle` are OK anywhere.
 *   - All WRITES to `playback.lifecycle` go through `transition()` in this
 *     module (which applies them via ownership.ts setPlaybackLifecycleState).
 *     The only other sanctioned writers are ownership.ts setPlaybackIdle and
 *     the session-leave full reset in network/peer.ts. Direct setState calls
 *     are forbidden — statically enforced by scripts/check-lifecycle-writes.mts
 *     (guard:lifecycle-writes), which also checks the sanctioned call sites
 *     for setPlaybackLifecycleState, setPlayPreloadedInProgress, and
 *     newLoadEpoch.
 *   - Rejected transitions (disallowed event/state combo) are logged at
 *     error level and leave the state unchanged. They do not throw.
 *
 * This module is PURE LOGIC:
 *   - It does not touch the DOM, audio engine, or network layer.
 *   - Side effects (setState, bus emits, timer management) live in the
 *     handlers that call transition() — this file only decides which state
 *     is next and applies pending-data field updates.
 *
 * Receive-side guards derive from this state machine via
 * `shouldSkipIncomingFile()` in transfer-receive.ts.
 */

import { log } from '../core/log.ts';
import { getState, setState } from '../core/state.ts';
import {
  PLAYBACK_STATE,
  LOAD_SOURCE,
  type PlaybackStateValue,
  type LoadSourceValue,
} from '../core/constants.ts';
import { isExternalOwner, setPlaybackLifecycleState } from './ownership.ts';
import type { QueueItemId } from '../types/index.ts';

// ─── Event Types ───────────────────────────────────────────────────
//
// Every external signal that can move playback state is modeled as a
// PlaybackEvent. Network messages are lifted into events at the handler
// boundary (e.g. handleFilePrepare builds a FilePrepareEvent and calls
// transition(event)).
//
// Some events carry "same file" / "diff file" distinctions that would be
// error-prone if computed separately in each handler. We compute them once
// at the boundary and pass the enum literal in `variant`.

export type PlaybackEvent =
  // ── File transfer (main pipeline) ──
  // Variants:
  //   fresh          — no preload match; start new download
  //   same-file      — exact resident already loaded; no transfer required
  //   preload-match  — preload blob is assembled; go straight to DECODING
  //   preload-waiting — preload session exists but blob not yet ready (transfer-receive race)
  //   resume         — FILE_PREPARE of a file whose receivedCount > 0 (recovery resume)
  | {
      type: 'FILE_PREPARE';
      variant: 'fresh' | 'same-file' | 'preload-match' | 'preload-waiting' | 'resume';
      queueItemId: QueueItemId | null;
      name: string;
    }
  | { type: 'FILE_START'; queueItemId: QueueItemId; sessionId: number }
  | { type: 'FILE_END'; queueItemId: QueueItemId }
  | { type: 'FILE_RESUME'; queueItemId: QueueItemId; startChunk: number }
  | { type: 'REMOTE_FILE_UNAVAILABLE' } // the awaited file cannot arrive
  // ── Preload pipeline ──
  | {
      type: 'PLAY_PRELOADED';
      variant: 'blob-ready' | 'blob-waiting' | 'no-session';
      queueItemId: QueueItemId;
      name: string;
    }
  | { type: 'PRELOAD_FILE_READY'; queueItemId: QueueItemId } // assembled blob available
  // ── Playback control ──
  | { type: 'PLAY'; time: number; queueItemId: QueueItemId | null; sameTrack: boolean }
  | { type: 'PLAY_STARTED' } // this device's source really started, whoever asked for it
  | { type: 'PAUSE'; time: number; queueItemId: QueueItemId | null; endOfPlaylist: boolean }
  | { type: 'TRACK_ENDED' } // natural end of current audio buffer
  // ── Decode outcomes ──
  | { type: 'DECODE_SUCCESS' }
  | { type: 'DECODE_ERROR' };

type Event = PlaybackEvent;

// ─── Transition Result ─────────────────────────────────────────────

type TransitionResult =
  | { next: PlaybackStateValue; loadSource?: LoadSourceValue | null }
  | { reject: string } // disallowed — log and stay
  | { stay: true }; // deliberate no-op (e.g. dedup, data-only update)

// ─── Resolver ──────────────────────────────────────────────────────
//
// Pure function. No side effects. Returns the next state OR an indication to
// stay/reject. The caller (transition() below) applies side effects.
//
// Keep the executable transition cases in player/__tests__/lifecycle.test.ts
// aligned with this resolver. docs/design/playback-concurrency-invariants.md
// records the current ownership rule; playback-state-machine.md is historical
// design context rather than transition authority.

/**
 * A track arrives, the current one or another. It takes over in every state in
 * the same way, except where a case below names a state.
 */
function switchTrack(
  from: PlaybackStateValue,
  ev: Extract<Event, { type: 'FILE_PREPARE' | 'PLAY_PRELOADED' }>,
): TransitionResult {
  switch (ev.variant) {
    case 'same-file':
      // The exact resident is here and PLAY owns its restart. A failed track is
      // loaded again.
      if (from !== PLAYBACK_STATE.FAILED) return { stay: true };
      break;
    case 'blob-ready':
      // A decode in progress is most likely the one of this same track.
      if (from === PLAYBACK_STATE.DECODING) return { stay: true };
      return { next: PLAYBACK_STATE.DECODING, loadSource: LOAD_SOURCE.PRELOAD_PROMOTED };
    case 'preload-match':
      return { next: PLAYBACK_STATE.DECODING, loadSource: LOAD_SOURCE.PRELOAD_PROMOTED };
    case 'preload-waiting':
    case 'blob-waiting':
      // Already awaiting the same preload.
      if (from === PLAYBACK_STATE.AWAITING_PRELOAD) return { stay: true };
      return { next: PLAYBACK_STATE.AWAITING_PRELOAD, loadSource: LOAD_SOURCE.PRELOAD_PROMOTED };
    case 'resume':
      if (from === PLAYBACK_STATE.IDLE)
        return { next: PLAYBACK_STATE.DOWNLOADING, loadSource: LOAD_SOURCE.RECOVERY_RESUME };
      break;
  }
  // Supersede. Host loads validate epoch/sessionId; guest finalization validates
  // its transfer-session snapshot and intentionally ignores load-epoch bumps.
  return { next: PLAYBACK_STATE.DOWNLOADING, loadSource: LOAD_SOURCE.FRESH };
}

function resolve(from: PlaybackStateValue, ev: Event): TransitionResult {
  // ── Global transitions (apply from ANY state) ──
  // PAUSE with endOfPlaylist flag wipes us back to IDLE regardless of where we were.
  if (ev.type === 'PAUSE' && ev.endOfPlaylist) {
    return { next: PLAYBACK_STATE.IDLE, loadSource: null };
  }

  // PLAY asks for a start and may wait for a file, so IDLE keeps it. A started
  // source is playing from any settled state: a replay after the track's end
  // starts from IDLE, and a guest that started on its own decode from READY. A
  // newer file already in the pipeline keeps its loading state.
  if (ev.type === 'PLAY_STARTED') {
    return from === PLAYBACK_STATE.PLAYING ||
      from === PLAYBACK_STATE.DOWNLOADING ||
      from === PLAYBACK_STATE.AWAITING_PRELOAD ||
      from === PLAYBACK_STATE.DECODING
      ? { stay: true }
      : { next: PLAYBACK_STATE.PLAYING };
  }

  if (ev.type === 'FILE_PREPARE' || ev.type === 'PLAY_PRELOADED') return switchTrack(from, ev);

  // ── From IDLE ──
  if (from === PLAYBACK_STATE.IDLE) {
    switch (ev.type) {
      case 'PLAY':
        return { stay: true }; // late-join bootstrap: store pendingPlayTime
      case 'PAUSE':
        return { stay: true }; // store pausedAt
      case 'PRELOAD_FILE_READY':
        return { stay: true }; // preload machinery can progress alongside IDLE lifecycle
      case 'FILE_END':
      case 'DECODE_SUCCESS':
      case 'TRACK_ENDED':
        // Stale messages buffered in dataChannel from a transfer the receiver
        // already disengaged from (e.g. host endOfPlaylist or rapid track-change
        // race). Harmless on idle state; the next FILE_PREPARE will re-engage
        // the pipeline cleanly. Suppressed so the reject log doesn't drown out
        // actionable signals during multi-peer debugging.
        return { stay: true };
      default:
        return { reject: `${ev.type} not expected in IDLE` };
    }
  }

  // ── From DOWNLOADING ──
  if (from === PLAYBACK_STATE.DOWNLOADING) {
    switch (ev.type) {
      case 'FILE_START':
      case 'FILE_RESUME':
        return { stay: true }; // intra-state progress
      case 'FILE_END':
        return { next: PLAYBACK_STATE.DECODING }; // loadSource carried from entry
      case 'PLAY':
        return { stay: true }; // defer
      case 'PAUSE':
        return { stay: true }; // defer
      case 'PRELOAD_FILE_READY':
        return { next: PLAYBACK_STATE.DECODING }; // Safety promotion if preload assembly finishes during P2P download
      case 'REMOTE_FILE_UNAVAILABLE':
        return { next: PLAYBACK_STATE.FAILED };
      default:
        return { reject: `${ev.type} not expected in DOWNLOADING` };
    }
  }

  // ── From AWAITING_PRELOAD ──
  if (from === PLAYBACK_STATE.AWAITING_PRELOAD) {
    switch (ev.type) {
      case 'PRELOAD_FILE_READY':
        return { next: PLAYBACK_STATE.DECODING }; // promote blob
      case 'PLAY':
        return { stay: true }; // store pendingPlayTime, no recovery
      case 'PAUSE':
        return { stay: true }; // store pausedAt
      case 'REMOTE_FILE_UNAVAILABLE':
        return { next: PLAYBACK_STATE.FAILED };
      default:
        return { reject: `${ev.type} not expected in AWAITING_PRELOAD` };
    }
  }

  // ── From DECODING ──
  if (from === PLAYBACK_STATE.DECODING) {
    switch (ev.type) {
      case 'DECODE_SUCCESS':
        return { next: PLAYBACK_STATE.READY };
      case 'DECODE_ERROR':
        return { next: PLAYBACK_STATE.FAILED };
      case 'PLAY':
        return { stay: true }; // defer
      case 'PAUSE':
        return { stay: true }; // defer
      case 'PRELOAD_FILE_READY':
        return { stay: true }; // preload for next track coexists
      default:
        return { reject: `${ev.type} not expected in DECODING` };
    }
  }

  // ── From READY ──
  if (from === PLAYBACK_STATE.READY) {
    switch (ev.type) {
      case 'PLAY':
        return { next: PLAYBACK_STATE.PLAYING };
      case 'PAUSE':
        return { next: PLAYBACK_STATE.PAUSED };
      case 'PRELOAD_FILE_READY':
        return { stay: true };
      default:
        return { reject: `${ev.type} not expected in READY` };
    }
  }

  // ── From PLAYING ──
  if (from === PLAYBACK_STATE.PLAYING) {
    switch (ev.type) {
      case 'PAUSE':
        return { next: PLAYBACK_STATE.PAUSED };
      case 'PLAY':
        if (ev.sameTrack) return { stay: true }; // seek / restart on same track
        return {
          reject: 'PLAY for different track must arrive via FILE_PREPARE/PLAY_PRELOADED first',
        };
      case 'TRACK_ENDED':
        return { next: PLAYBACK_STATE.IDLE, loadSource: null };
      case 'PRELOAD_FILE_READY':
        return { stay: true };
      default:
        return { reject: `${ev.type} not expected in PLAYING` };
    }
  }

  // ── From PAUSED ──
  if (from === PLAYBACK_STATE.PAUSED) {
    switch (ev.type) {
      case 'PLAY':
        return { next: PLAYBACK_STATE.PLAYING };
      case 'PAUSE':
        return { stay: true }; // update pausedAt
      case 'PRELOAD_FILE_READY':
        return { stay: true };
      default:
        return { reject: `${ev.type} not expected in PAUSED` };
    }
  }

  // ── From FAILED ──
  if (from === PLAYBACK_STATE.FAILED) {
    switch (ev.type) {
      case 'PAUSE':
        return { next: PLAYBACK_STATE.IDLE, loadSource: null };
      case 'PRELOAD_FILE_READY':
        return { stay: true };
      default:
        return { reject: `${ev.type} not expected in FAILED` };
    }
  }

  // Unreachable if PlaybackStateValue union is exhaustive
  return { reject: `unknown state ${from}` };
}

// ─── Public API ────────────────────────────────────────────────────

/**
 * Drive the playback lifecycle forward.
 *
 * Returns the state after the transition (or unchanged state for stay/reject).
 * Handlers can use the return value to decide their follow-up side effects
 * (e.g. cancel timers, start decode, emit bus events).
 *
 * This function is **idempotent with respect to stay-transitions**: calling
 * it with an event that resolves to `stay` has no state-tree effect.
 *
 * **Gate: external playback modes.** The lifecycle machine is for file
 * tracks only. When YouTube or system-audio owns playback, transition()
 * is a no-op. Those modes own their own state paths.
 */
export function transition(ev: PlaybackEvent): PlaybackStateValue {
  if (isExternalOwner()) {
    // Other playback modes own separate state paths, so file-lifecycle events
    // cannot change their state.
    return getState('playback.lifecycle');
  }

  const from = getState('playback.lifecycle');
  const result = resolve(from, ev);

  if ('reject' in result) {
    log.error(`[Lifecycle] Rejected transition from ${from} on event ${ev.type}: ${result.reject}`);
    return from;
  }

  if ('stay' in result) {
    // Deliberate no-op. Data fields (pendingPlayTime, pausedAt) are managed
    // by the handler that called transition(), not by this helper.
    return from;
  }

  // Actual transition.
  setPlaybackLifecycleState(result.next);
  if (result.loadSource !== undefined) {
    setState('playback.loadSource', result.loadSource);
  }
  log.debug(`[Lifecycle] ${from} -> ${result.next} (event: ${ev.type})`);
  return result.next;
}

/**
 * Test helper: exposed for unit tests only. NOT for production use.
 * Production code uses transition() which reads from state tree.
 */
export const __testing = { resolve };
