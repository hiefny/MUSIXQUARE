import { log } from '../core/log.ts';
import { batchSetState, getState } from '../core/state.ts';
import { recordProStartObservation } from '../diagnostics/pro-start-observations.ts';
import { proSignalingWebSocketProtocols } from '../network/pro-signaling-websocket.ts';
import { getRuntimeTransportConfig } from '../network/transport/config.ts';
import type { ProRoomSignalingAccess } from './api.ts';
import type { ProRoomPlaybackPrepareEvent } from './api.ts';
import type { ProRoomSnapshot } from './contracts.ts';
import type { ProRoomTransportBridge } from './session-controller.ts';
import { bindProRoomRealtimeSender } from './realtime-sender.ts';
import { bindProRoomServerClock } from './server-deadline.ts';

const SOCKET_OPEN_TIMEOUT_MS = 15_000;
const MAX_SERVER_FRAME_BYTES = 256 * 1024;
const CLOCK_REFRESH_MS = 30_000;
// A socket can die without a close event (a router that reconnects). The server
// answers every clock request at once, so this many scheduled requests in a row
// with no frame from it since mean that the channel is gone.
const CLOCK_UNANSWERED_LIMIT = 2;
// A refresh this late ran on a page that was frozen or asleep. Answers to the
// requests before it may still wait to be read, so it judges none of them.
const CLOCK_REFRESH_LATE_MS = 5_000;
const CLOCK_BURST_DELAYS_MS = [0, 120, 300, 700, 1_500] as const;
const CLOCK_READY_BURST_DELAYS_MS = [0, 80, 180] as const;
const CLOCK_READY_MIN_RESPONSES = 2;
const CLOCK_READY_DECISION_WINDOW_MS = 220;
// How far a READY round's best delay may sit above the lowest delay among
// this connection's other samples of the last CLOCK_CANDIDATE_MAX_AGE_MS
// before a due decision waits for the round's own requests already out. A
// reply held on one side by d ms moves its offset by d / 2, so only a best
// within this margin carries at most 10 ms of such a hold beyond the
// reference's own. A round with nothing still out that could beat its best,
// with no reference, at a sole caller's budget, or at the last moment a
// caller's server deadline allows decides on its best whatever the excess.
const CLOCK_READY_EXCESS_DELAY_MS = 20;
// Room for the decision timer to fire late. A READY wait past a slow best
// ends this long before the server reaches, on the latest offset that best
// allows, the deadline of a caller that deciding at once would meet, so that
// caller still meets its deadline when the timer fires up to this much late.
const CLOCK_READY_DEADLINE_ALLOWANCE_MS = 20;
const CLOCK_READY_FRESHNESS_MS = 5_000;
/**
 * The longest any clock acquisition waits (each caller's budget is cut to it).
 * A playback restore that missed its own clock wait waits this long for the
 * first sample the connection already scheduled (playback-controller.ts).
 */
export const PRO_ROOM_CLOCK_WAIT_MAX_MS = 10_000;
const CLOCK_CANDIDATE_MAX_AGE_MS = 60_000;
const CLOCK_CANDIDATE_LIMIT = 16;
const CLOCK_LATE_RESPONSE_MAX_AGE_MS = 5_000;
/**
 * The margin for timer precision, in diagnostics and in the error bound of a
 * running file's drift (playback-controller.ts). It never changes clock
 * selection or lease validity.
 */
export const CLOCK_COMPARISON_TOLERANCE_MS = 5;
// How far the wall clock (Date.now) may move against the monotonic clock
// (performance.now) during one ping, or since a sample's send or receipt,
// before the ping is refused or the sample is dropped. It never revokes an
// issued lease, the READY decision included.
const CLOCK_CONTINUITY_TOLERANCE_MS = 50;
// The four-timestamp clock reply. Version 1 (up to 9.0.850) sent a midpoint.
const CLOCK_REPLY_VERSION = 2;

export interface ProRoomClockSnapshot {
  readonly generation: number;
  readonly sampleId: number;
  /** Server minus device wall time, RFC 5905: ((t1 - t0) + (t2 - t3)) / 2. */
  readonly offsetMs: number;
  /** RFC 5905 delay, the round trip without the server's hold: (t3 - t0) - (t2 - t1). */
  readonly rttMs: number;
  readonly sampledAtMs: number;
  readonly roundId: number | null;
  readonly source: 'connection' | 'refresh' | 'ready' | 'ready-late';
}

interface ProRoomClockAcquisitionOptions {
  timeoutMs: number;
  signal?: AbortSignal;
  fresh?: boolean;
  serverDeadlineAtMs?: number;
}

type JsonRecord = Record<string, unknown>;

export interface ProServerEventEnvelope {
  type: 'pro-server-event';
  version: 1;
  roomCode: string;
  /** Kept as a wire name while it acts solely as the room-incarnation fence. */
  coordinatorEpoch: number;
  event: JsonRecord & { type: string };
}

export interface ProRealtimeRelayEnvelope {
  type: 'pro-realtime';
  version: 1;
  roomCode: string;
  coordinatorEpoch: number;
  eventId: string;
  channel: string;
  payload: JsonRecord;
  sender: {
    participantId: string;
    presenceIncarnationId: string;
    memberId?: string;
    displayName?: string;
  };
}

type RealtimeListener = (frame: ProServerEventEnvelope | ProRealtimeRelayEnvelope) => void;
type ConnectionListener = (connected: boolean) => void;

interface ProRoomServerClockDiagnostics {
  connected: boolean;
  calibrated: boolean;
  bestOffsetMs: number;
  bestRttMs: number | null;
  readyCalibrationAgeMs: number | null;
}

interface ClockCalibrationWaiter {
  generation: number;
  roundId: number | null;
  serverDeadlineAtMs: number;
  timer: ReturnType<typeof setTimeout>;
  signal?: AbortSignal;
  onAbort?: () => void;
  resolve: (snapshot: ProRoomClockSnapshot | null) => void;
}

interface ClockPendingSample {
  sentAtMs: number;
  sentPerformanceMs: number;
  generation: number;
  roundId: number | null;
  source: ProRoomClockSnapshot['source'];
  expiresAtMs: number | null;
}

/** An accepted sample with its send and its receipt on both device clocks. */
interface ClockCandidate {
  readonly snapshot: ProRoomClockSnapshot;
  /** t0 on the wall clock; snapshot.sampledAtMs is t3. */
  readonly sentAtMs: number;
  /** performance.now() at t0. */
  readonly sentMonotonicMs: number;
  /** performance.now() at t3. */
  readonly receivedMonotonicMs: number;
}

/** One reading of both device clocks: Date.now() and performance.now(). */
interface ClockReading {
  readonly wallMs: number;
  readonly monotonicMs: number;
}

/** How far each device clock advanced since a sample's receipt or send. */
interface ClockMove {
  measuredFrom: 'receipt' | 'send';
  wallDeltaMs: number;
  monotonicDeltaMs: number;
  /** The wall clock's move against the monotonic clock: wallDeltaMs - monotonicDeltaMs. */
  clockJumpMs: number;
}

/**
 * How a READY round that waited past a slow best came to decide. 'deadline'
 * also marks a round that a caller's server deadline decided at its first due
 * decision, without waiting.
 */
type ClockRoundWaitEnd =
  'within-tolerance' | 'no-faster-reply' | 'no-reference' | 'budget' | 'deadline';

/** A READY round waiting past a slow best for its own requests already out. */
interface ClockRoundWait {
  /** performance.now() at the decision that first waited. */
  readonly sinceMonotonicMs: number;
  /**
   * This round's decision timer while it waits: at its horizon, or earlier at
   * the last moment a caller's server deadline allows.
   */
  horizonTimer: ReturnType<typeof setTimeout> | null;
}

interface ClockCalibrationRound {
  id: number;
  generation: number;
  started: boolean;
  decisionWindowElapsed: boolean;
  responseCount: number;
  bestRttMs: number;
  bestOffsetMs: number;
  bestSentAtMs: number;
  bestSentMonotonicMs: number;
  bestReceivedAtMs: number;
  bestReceivedMonotonicMs: number;
  bestSnapshot: ProRoomClockSnapshot | null;
  requestIds: Set<number>;
  timers: Set<ReturnType<typeof setTimeout>>;
  /** Set from a due decision's first wait past a slow best until the round closes. */
  wait: ClockRoundWait | null;
}

/**
 * Past its decision window, a round with no usable response and no request
 * left to answer: nothing can still arrive that would let it decide.
 */
function isDeadClockRound(round: ClockCalibrationRound): boolean {
  return round.decisionWindowElapsed && round.responseCount === 0 && round.requestIds.size === 0;
}

const realtimeListeners = new Set<RealtimeListener>();
const connectionListeners = new Set<ConnectionListener>();

function isRecord(value: unknown): value is JsonRecord {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function hasExactKeys(value: JsonRecord, expected: readonly string[]): boolean {
  const actual = Object.keys(value).sort();
  const wanted = [...expected].sort();
  return actual.length === wanted.length && actual.every((key, index) => key === wanted[index]);
}

function isSafePositiveInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 1;
}

function isSafeIntegerBetween(value: unknown, minimum: number, maximum: number): value is number {
  return (
    typeof value === 'number' && Number.isSafeInteger(value) && value >= minimum && value <= maximum
  );
}

type ClockSampleRefusal =
  'wall-monotonic-mismatch' | 'server-stamps-reversed' | 'server-hold-exceeds-round-trip';

/** Why a matched four-timestamp exchange cannot be used, or null when it can. */
function clockSampleRefusal(
  wallElapsedMs: number,
  monotonicElapsedMs: number,
  serverHoldMs: number,
): ClockSampleRefusal | null {
  // A wall-clock step, or a pause only one clock counted, during the ping:
  // t0 and t3 are not on one clock.
  if (Math.abs(wallElapsedMs - monotonicElapsedMs) > CLOCK_CONTINUITY_TOLERANCE_MS) {
    return 'wall-monotonic-mismatch';
  }
  if (serverHoldMs < 0) return 'server-stamps-reversed';
  // The server cannot have held the request longer than the whole round trip.
  if (serverHoldMs > wallElapsedMs) return 'server-hold-exceeds-round-trip';
  return null;
}

function isProServerEventEnvelope(value: JsonRecord): value is JsonRecord & ProServerEventEnvelope {
  return (
    value.type === 'pro-server-event' &&
    value.version === 1 &&
    typeof value.roomCode === 'string' &&
    /^\d{6}$/.test(value.roomCode) &&
    isSafePositiveInteger(value.coordinatorEpoch) &&
    isRecord(value.event) &&
    typeof value.event.type === 'string'
  );
}

function isProRealtimeRelayEnvelope(
  value: JsonRecord,
): value is JsonRecord & ProRealtimeRelayEnvelope {
  if (
    value.type !== 'pro-realtime' ||
    value.version !== 1 ||
    typeof value.roomCode !== 'string' ||
    !/^\d{6}$/.test(value.roomCode) ||
    !isSafePositiveInteger(value.coordinatorEpoch) ||
    typeof value.eventId !== 'string' ||
    typeof value.channel !== 'string' ||
    !isRecord(value.payload) ||
    !isRecord(value.sender) ||
    typeof value.sender.participantId !== 'string' ||
    typeof value.sender.presenceIncarnationId !== 'string' ||
    (value.sender.memberId !== undefined &&
      (typeof value.sender.memberId !== 'string' ||
        !/^(?:member|owner)_[A-Za-z0-9_-]{16,128}$/.test(value.sender.memberId))) ||
    (value.sender.displayName !== undefined && typeof value.sender.displayName !== 'string')
  ) {
    return false;
  }
  return (
    value.channel !== 'chat-control-snapshot' ||
    (value.sender.participantId === 'server' &&
      value.sender.presenceIncarnationId === 'server-chat-state' &&
      hasExactKeys(value.payload, [
        'revision',
        'frozen',
        'filterEnabled',
        'slowmodeSeconds',
        'muted',
      ]) &&
      isSafeIntegerBetween(value.payload.revision, 0, Number.MAX_SAFE_INTEGER) &&
      typeof value.payload.frozen === 'boolean' &&
      typeof value.payload.filterEnabled === 'boolean' &&
      isSafeIntegerBetween(value.payload.slowmodeSeconds, 0, 60) &&
      typeof value.payload.muted === 'boolean')
  );
}

function randomEventId(): string {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  const bytes = new Uint8Array(16);
  globalThis.crypto?.getRandomValues?.(bytes);
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function signalingSocketUrl(roomCode: string): string {
  const configured = getRuntimeTransportConfig().signalingUrl;
  if (!configured) throw new Error('PRO_SIGNALING_URL_MISSING');
  const url = new URL(configured);
  if (url.protocol === 'http:') url.protocol = 'ws:';
  else if (url.protocol === 'https:') url.protocol = 'wss:';
  const standardBase = url.pathname.replace(/\/+$/, '');
  const proBase = standardBase.endsWith('/api/rooms')
    ? `${standardBase.slice(0, -'/api/rooms'.length)}/api/pro-rooms`
    : standardBase.endsWith('/api/pro-rooms')
      ? standardBase
      : `${standardBase}/api/pro-rooms`;
  url.pathname = `${proBase}/${encodeURIComponent(roomCode)}/ws`;
  url.search = '';
  return url.toString();
}

function parseServerFrame(
  value: unknown,
): ProServerEventEnvelope | ProRealtimeRelayEnvelope | null {
  if (!isRecord(value)) return null;
  if (isProServerEventEnvelope(value)) return value;
  if (isProRealtimeRelayEnvelope(value)) return value;
  return null;
}

export function onProRoomRealtimeEvent(listener: RealtimeListener): () => void {
  realtimeListeners.add(listener);
  return () => realtimeListeners.delete(listener);
}

export function onProRoomRealtimeConnection(listener: ConnectionListener): () => void {
  connectionListeners.add(listener);
  return () => connectionListeners.delete(listener);
}

/**
 * Equal-participant PRO control channel.
 *
 * It intentionally exposes no DataConnection and opens no RTCPeerConnection:
 * every browser talks only to the hibernatable room WebSocket, while the PRO
 * Durable Object remains the sole state manager.
 */
export class ServerProRoomNetworkBridge implements ProRoomTransportBridge {
  #socket: WebSocket | null = null;
  #access: ProRoomSignalingAccess | null = null;
  #snapshot: ProRoomSnapshot | null = null;
  #generation = 0;
  #latestChatControlSnapshotRevision = -1;
  #intentionalClose = false;
  #clockRequestSequence = 0;
  #clockPending = new Map<number, ClockPendingSample>();
  #clockCalibrationRoundSequence = 0;
  #clockCalibrationRound: ClockCalibrationRound | null = null;
  // Accepted samples in arrival order, each with its send and receipt on both clocks.
  #clockCandidates: ClockCandidate[] = [];
  #clockConfirmed: ProRoomClockSnapshot | null = null;
  #clockSnapshotTokens = new WeakSet<ProRoomClockSnapshot>();
  #lastClockSelectionId: number | null = null;
  #lastClockCandidateId: number | null = null;
  #clockReadyCalibratedAtMs = 0;
  // Scheduled requests since the server's last frame. The connect burst counts as one.
  #clockUnansweredRequests = 0;
  #clockWaiters = new Set<ClockCalibrationWaiter>();
  #pendingPlaybackTransition: ProRoomPlaybackPrepareEvent | null = null;
  #timers = new Set<ReturnType<typeof setTimeout>>();

  get connected(): boolean {
    return this.#socket?.readyState === WebSocket.OPEN;
  }

  get serverNowMs(): number {
    // Without calibration this is only local wall time. Playback must acquire a
    // clock lease or check clockCalibrated before treating it as server time.
    return Date.now() + (this.captureClockSnapshot()?.offsetMs ?? 0);
  }

  get clockCalibrated(): boolean {
    return this.captureClockSnapshot() !== null;
  }

  get clockDiagnostics(): ProRoomServerClockDiagnostics {
    const selected = this.captureClockSnapshot();
    return {
      connected: this.connected,
      calibrated: selected !== null,
      bestOffsetMs: selected?.offsetMs ?? 0,
      bestRttMs: selected?.rttMs ?? null,
      readyCalibrationAgeMs:
        this.#clockReadyCalibratedAtMs > 0
          ? Math.max(0, Date.now() - this.#clockReadyCalibratedAtMs)
          : null,
    };
  }

  /** Selection freshness limits new acquisitions, never a transition's existing lease. */
  captureClockSnapshot(): ProRoomClockSnapshot | null {
    if (!this.connected) return null;
    const candidate = this.#bestClockCandidate();
    const confirmed = this.#hasFreshClockCalibration() ? this.#clockConfirmed : null;
    const selected = confirmed ?? candidate;
    if (
      (selected?.sampleId ?? null) !== this.#lastClockSelectionId ||
      (candidate?.sampleId ?? null) !== this.#lastClockCandidateId
    ) {
      this.#lastClockSelectionId = selected?.sampleId ?? null;
      this.#lastClockCandidateId = candidate?.sampleId ?? null;
      recordProStartObservation('clock-selection', {
        generation: this.#generation,
        reason: confirmed ? 'confirmed' : 'candidate',
        selectedSampleId: selected?.sampleId ?? null,
        selectedOffsetMs: selected?.offsetMs ?? null,
        selectedRttMs: selected?.rttMs ?? null,
        bestCandidateSampleId: candidate?.sampleId ?? null,
        bestCandidateRttMs: candidate?.rttMs ?? null,
        bestCandidateOffsetMs: candidate?.offsetMs ?? null,
        uncertaintyMs: candidate ? candidate.rttMs / 2 : null,
        excessDistanceMs:
          selected && candidate
            ? Math.max(0, Math.abs(selected.offsetMs - candidate.offsetMs) - candidate.rttMs / 2)
            : null,
        comparisonToleranceMs: CLOCK_COMPARISON_TOLERANCE_MS,
        disjointIntervals:
          selected && candidate
            ? Math.abs(selected.offsetMs - candidate.offsetMs) >
              (selected.rttMs + candidate.rttMs) / 2 + CLOCK_COMPARISON_TOLERANCE_MS
            : null,
        confirmed: confirmed !== null,
        candidateCount: this.#clockCandidates.length,
      });
    }
    return selected;
  }

  isClockSnapshotCurrent(snapshot: ProRoomClockSnapshot): boolean {
    // Unexpected close preserves clocks already leased to admitted work.
    // Explicit disconnect and socket replacement revoke them via generation.
    return snapshot.generation === this.#generation && this.#clockSnapshotTokens.has(snapshot);
  }

  acquireClock(options: ProRoomClockAcquisitionOptions): Promise<ProRoomClockSnapshot | null> {
    const { signal } = options;
    const serverDeadlineAtMs = options.serverDeadlineAtMs ?? Number.MAX_SAFE_INTEGER;
    if (
      !this.connected ||
      signal?.aborted ||
      !Number.isFinite(serverDeadlineAtMs) ||
      !Number.isFinite(options.timeoutMs)
    ) {
      return Promise.resolve(null);
    }
    const selected = options.fresh
      ? this.#hasFreshClockCalibration()
        ? this.#clockConfirmed
        : null
      : this.captureClockSnapshot();
    if (selected) {
      return Promise.resolve(
        Date.now() + selected.offsetMs <= serverDeadlineAtMs ? selected : null,
      );
    }
    const timeoutMs = Math.max(0, Math.min(PRO_ROOM_CLOCK_WAIT_MAX_MS, options.timeoutMs));
    if (timeoutMs === 0) return Promise.resolve(null);
    const generation = this.#generation;
    return new Promise<ProRoomClockSnapshot | null>((resolve) => {
      const round = options.fresh ? this.#getOrCreateClockCalibrationRound(generation) : null;
      const timer = globalThis.setTimeout(() => this.#settleClockWaiterAtBudget(waiter), timeoutMs);
      const waiter: ClockCalibrationWaiter = {
        generation,
        roundId: round?.id ?? null,
        serverDeadlineAtMs,
        timer,
        signal,
        resolve,
      };
      waiter.onAbort = () => this.#settleClockWaiter(waiter, null, 'aborted');
      this.#clockWaiters.add(waiter);
      this.#timers.add(timer);
      signal?.addEventListener('abort', waiter.onAbort, { once: true });
      // Passive acquisition only observes the connection's already scheduled requests.
      // Install ownership before a fresh round can receive a synchronous reply.
      if (round && !round.started) {
        this.#startClockCalibrationRound(round);
      } else if (round?.wait) {
        // A caller that joins a round waiting past a slow best is checked as
        // it joins: the round's due decision runs at once on a fresh reading,
        // so this caller's server deadline caps the wait or ends it now.
        this.#finalizeClockCalibrationRound(round);
      }
    });
  }

  /** Compatibility API for callers that only need the READY decision. */
  async waitForFreshClockCalibration(options: {
    serverDeadlineAtMs: number;
    fallbackTimeoutMs: number;
    signal?: AbortSignal;
  }): Promise<boolean> {
    return (
      (await this.acquireClock({
        timeoutMs: options.fallbackTimeoutMs,
        signal: options.signal,
        fresh: true,
        serverDeadlineAtMs: options.serverDeadlineAtMs,
      })) !== null
    );
  }

  consumePendingPlaybackTransition(): ProRoomPlaybackPrepareEvent | null {
    const pending = this.#pendingPlaybackTransition;
    this.#pendingPlaybackTransition = null;
    return pending;
  }

  async connect(
    snapshot: ProRoomSnapshot,
    access: ProRoomSignalingAccess,
    signal?: AbortSignal,
  ): Promise<void> {
    await this.#open(snapshot, access, signal);
  }

  async reconfigure(
    snapshot: ProRoomSnapshot,
    access: ProRoomSignalingAccess,
    signal?: AbortSignal,
  ): Promise<void> {
    await this.#open(snapshot, access, signal);
  }

  refreshCredentials(snapshot: ProRoomSnapshot, access: ProRoomSignalingAccess): boolean {
    const activeDisplayName = this.#snapshot?.viewer?.displayName;
    if (
      !this.connected ||
      !this.#matchesActiveIdentity(snapshot, access) ||
      snapshot.viewer?.displayName !== activeDisplayName ||
      (this.#access !== null && access.ticketSequence <= this.#access.ticketSequence)
    ) {
      return false;
    }
    this.#snapshot = snapshot;
    this.#access = access;
    this.#pendingPlaybackTransition = access.pendingPlaybackTransition;
    return this.connected;
  }

  disconnect(): void {
    ++this.#generation;
    this.#intentionalClose = true;
    this.#latestChatControlSnapshotRevision = -1;
    this.#clearTimers();
    this.#settleClockWaiters(null);
    this.#clockPending.clear();
    this.#clockCalibrationRound = null;
    const socket = this.#socket;
    this.#socket = null;
    this.#access = null;
    this.#snapshot = null;
    this.#pendingPlaybackTransition = null;
    try {
      socket?.close(1000, 'PRO_SESSION_LEFT');
    } catch {
      /* best effort */
    }
    // An explicit leave already tears down the lifecycle synchronously. Do not
    // report it as a transport failure: the runtime's recovery listener would
    // otherwise race a heartbeat against the departing presence.
    batchSetState({
      'network.appRole': 'idle',
      'network.myId': null,
      'network.hostConn': null,
      'network.connectedPeers': [],
      'network.isOperator': false,
      'network.isConnecting': false,
      'network.connectionType': 'unknown',
    });
  }

  send(
    channel: 'chat' | 'presence' | 'control-ready' | 'system-audio-signal',
    payload: JsonRecord,
  ): boolean {
    const socket = this.#socket;
    if (!socket || socket.readyState !== WebSocket.OPEN) return false;
    try {
      socket.send(
        JSON.stringify({
          type: 'pro-realtime',
          version: 1,
          eventId: randomEventId(),
          channel,
          payload,
        }),
      );
      return true;
    } catch (error) {
      log.warn('[PRO] Realtime frame send failed', error);
      return false;
    }
  }

  #matchesActiveIdentity(snapshot: ProRoomSnapshot, access: ProRoomSignalingAccess): boolean {
    const viewer = snapshot.viewer;
    const activeViewer = this.#snapshot?.viewer;
    return !!(
      viewer &&
      activeViewer &&
      snapshot.roomCode === this.#snapshot?.roomCode &&
      viewer.participantId === activeViewer.participantId &&
      viewer.presenceIncarnationId === activeViewer.presenceIncarnationId &&
      snapshot.presence.coordinatorEpoch === this.#snapshot.presence.coordinatorEpoch &&
      access.presenceIncarnationId === viewer.presenceIncarnationId &&
      access.coordinatorEpoch === snapshot.presence.coordinatorEpoch
    );
  }

  #ownsSocket(socket: WebSocket, generation: number): boolean {
    return generation === this.#generation && this.#socket === socket;
  }

  /**
   * Keep an accepted room's local state while no socket opens: a kept in-room
   * re-entry whose ticket failed waits for the runtime's channel rebuild with
   * the state an attempt that failed at its socket leaves (RO-29).
   */
  holdRoomWithoutChannel(snapshot: ProRoomSnapshot): void {
    const viewer = snapshot.viewer;
    if (!viewer || this.#socket) return;
    this.#projectRoom(snapshot, viewer, false);
  }

  #projectRoom(
    snapshot: ProRoomSnapshot,
    viewer: NonNullable<ProRoomSnapshot['viewer']>,
    connecting: boolean,
  ): void {
    const currentLabel = (getState('network.myDeviceLabel') || '').trim();
    batchSetState({
      // This is a local media-engine compatibility mode, never room authority.
      // No host socket, peer facade, or participant hierarchy is created.
      'network.appRole': 'host',
      'network.myId': viewer.participantId,
      'network.myDeviceLabel': viewer.displayName || currentLabel || 'Peer',
      'network.sessionCode': snapshot.roomCode,
      'network.lastJoinCode': snapshot.roomCode,
      'network.hostConn': null,
      'network.connectedPeers': [],
      'network.isOperator': true,
      'network.isConnecting': connecting,
      'network.isIntentionalDisconnect': false,
      'network.connectionType': 'remote',
    });
  }

  async #open(
    snapshot: ProRoomSnapshot,
    access: ProRoomSignalingAccess,
    signal?: AbortSignal,
  ): Promise<void> {
    const viewer = snapshot.viewer;
    if (
      !viewer ||
      access.presenceIncarnationId !== viewer.presenceIncarnationId ||
      access.coordinatorEpoch !== snapshot.presence.coordinatorEpoch
    ) {
      throw new Error('PRO_ROOM_SIGNALING_TICKET_MISMATCH');
    }

    // Ticket responses may complete out of order across heartbeat/account and
    // reconnect lanes. Reject a superseded ticket before closing the socket
    // that already installed its successor. An equal ticket may retry only
    // after a failed/disconnected attempt; the server still owns single use.
    if (
      this.#snapshot?.roomCode === snapshot.roomCode &&
      access.coordinatorEpoch < this.#snapshot.presence.coordinatorEpoch
    ) {
      throw new Error('PRO_ROOM_SIGNALING_TICKET_SUPERSEDED');
    }
    const currentSequence = this.#access?.ticketSequence;
    if (
      currentSequence !== undefined &&
      this.#matchesActiveIdentity(snapshot, access) &&
      (access.ticketSequence < currentSequence ||
        (access.ticketSequence === currentSequence &&
          (this.#socket?.readyState === WebSocket.OPEN ||
            this.#socket?.readyState === WebSocket.CONNECTING)))
    ) {
      throw new Error('PRO_ROOM_SIGNALING_TICKET_SUPERSEDED');
    }

    const generation = ++this.#generation;
    this.#intentionalClose = true;
    this.#latestChatControlSnapshotRevision = -1;
    this.#clearTimers();
    this.#settleClockWaiters(null);
    try {
      this.#socket?.close(1000, 'PRO_SOCKET_REPLACED');
    } catch {
      /* best effort */
    }
    this.#socket = null;
    this.#intentionalClose = false;
    this.#snapshot = snapshot;
    this.#access = access;
    this.#pendingPlaybackTransition = access.pendingPlaybackTransition;
    this.#clockPending.clear();
    this.#clockCalibrationRound = null;
    this.#clockCandidates = [];
    this.#clockConfirmed = null;
    this.#lastClockSelectionId = null;
    this.#lastClockCandidateId = null;
    this.#clockReadyCalibratedAtMs = 0;

    const url = signalingSocketUrl(snapshot.roomCode);
    const socket = new WebSocket(url, proSignalingWebSocketProtocols(access.ticket));
    this.#socket = socket;

    this.#projectRoom(snapshot, viewer, true);

    try {
      await new Promise<void>((resolve, reject) => {
        let settled = false;
        const closeLateOpen = () => {
          try {
            socket.close(1000, 'PRO_CONNECT_FAILED');
          } catch {
            /* best effort */
          }
        };
        const finish = (error?: unknown) => {
          if (settled) return;
          settled = true;
          clearTimeout(timeout);
          signal?.removeEventListener('abort', onAbort);
          socket.removeEventListener('error', onError);
          socket.removeEventListener('close', onClose);
          if (error) {
            // Keep the open listener as a final fence. Although close() while
            // CONNECTING normally prevents OPEN, a delayed platform event must
            // not resurrect a socket after this attempt has already failed.
            reject(error);
          } else {
            socket.removeEventListener('open', onOpen);
            resolve();
          }
        };
        const onOpen = () => {
          if (settled) {
            closeLateOpen();
            return;
          }
          finish();
        };
        const onError = () => finish(new Error('PRO_SIGNALING_START_FAILED'));
        const onClose = (event: CloseEvent) => {
          if (
            event.reason === 'PRO_SOCKET_REPLACED' ||
            event.reason === 'PRO_CONNECT_ABORTED' ||
            event.reason === 'PRO_CONNECT_FAILED'
          ) {
            // The local lifecycle that issued close owns settlement. In
            // particular, a replacement must not turn its predecessor into an
            // unrelated signaling-start failure.
            return;
          }
          finish(new Error('PRO_SIGNALING_START_FAILED'));
        };
        const onAbort = () => {
          try {
            socket.close(1000, 'PRO_CONNECT_ABORTED');
          } catch {
            /* best effort */
          }
          finish(new DOMException('Aborted', 'AbortError'));
        };
        const timeout = globalThis.setTimeout(
          () => finish(new Error('PRO_ROOM_CONNECT_TIMEOUT')),
          SOCKET_OPEN_TIMEOUT_MS,
        );
        socket.addEventListener('open', onOpen, { once: true });
        socket.addEventListener('error', onError, { once: true });
        socket.addEventListener('close', onClose, { once: true });
        if (signal?.aborted) onAbort();
        else signal?.addEventListener('abort', onAbort, { once: true });
      });
    } catch (error) {
      // Only the attempt that still owns the bridge may publish disconnected
      // state. A superseded failure must never tear down a newer generation.
      if (generation === this.#generation && this.#socket === socket) {
        this.#socket = null;
        this.#clockPending.clear();
        this.#clockCalibrationRound = null;
        this.#clockCandidates = [];
        this.#clockConfirmed = null;
        this.#clockReadyCalibratedAtMs = 0;
        batchSetState({ 'network.isConnecting': false });
        this.#publishConnected(false);
      }
      try {
        socket.close(1000, 'PRO_CONNECT_FAILED');
      } catch {
        /* best effort; retained open listener closes a delayed OPEN */
      }
      throw error;
    }

    if (!this.#ownsSocket(socket, generation)) {
      try {
        socket.close(1000, 'PRO_CONNECT_SUPERSEDED');
      } catch {
        /* best effort */
      }
      throw new Error('PRO_ROOM_SESSION_SUPERSEDED');
    }

    socket.addEventListener('message', (event) => {
      if (!this.#ownsSocket(socket, generation)) return;
      this.#handleMessage(event.data);
    });
    socket.addEventListener('close', () => {
      if (!this.#ownsSocket(socket, generation)) return;
      this.#loseChannel();
      if (!this.#intentionalClose) {
        log.warn('[PRO] Server control channel disconnected; recovery requested');
      }
    });
    socket.addEventListener('error', () => {
      if (this.#ownsSocket(socket, generation)) {
        log.warn('[PRO] Server control channel reported a socket error');
      }
    });

    batchSetState({
      'network.isConnecting': false,
      'network.connectionType': 'remote',
    });
    this.#publishConnected(true);
    this.#scheduleClockBurst(generation);
  }

  /** The open channel is gone: tell the runtime, whose recovery opens the next one (RO-29). */
  #loseChannel(): void {
    this.#socket = null;
    this.#latestChatControlSnapshotRevision = -1;
    this.#clearTimers();
    this.#settleClockWaiters(null);
    this.#clockPending.clear();
    this.#clockCalibrationRound = null;
    this.#publishConnected(false);
  }

  /** Give up an open socket that stopped answering: its close event may never come. */
  #dropUnansweredChannel(): void {
    const socket = this.#socket;
    if (!socket) return;
    log.warn('[PRO] Server control channel stopped answering; recovery requested');
    this.#loseChannel();
    try {
      socket.close(1000, 'PRO_CHANNEL_UNANSWERED');
    } catch {
      /* best effort */
    }
  }

  #handleMessage(raw: unknown): void {
    this.#clockUnansweredRequests = 0;
    if (typeof raw !== 'string' || raw.length > MAX_SERVER_FRAME_BYTES) return;
    let value: unknown;
    try {
      value = JSON.parse(raw);
    } catch {
      return;
    }

    if (isRecord(value) && value.type === 'pro-clock') {
      this.#acceptClockReply(value);
      return;
    }

    const frame = parseServerFrame(value);
    if (!frame) return;
    const snapshot = this.#snapshot;
    if (
      !snapshot ||
      frame.roomCode !== snapshot.roomCode ||
      frame.coordinatorEpoch !== snapshot.presence.coordinatorEpoch
    ) {
      return;
    }
    if (frame.type === 'pro-realtime' && frame.channel === 'chat-control-snapshot') {
      const revision = frame.payload.revision as number;
      if (revision <= this.#latestChatControlSnapshotRevision) return;
      this.#latestChatControlSnapshotRevision = revision;
    }
    for (const listener of realtimeListeners) {
      try {
        listener(frame);
      } catch (error) {
        log.warn('[PRO] Realtime listener failed', error);
      }
    }
  }

  /**
   * RFC 5905 four-timestamp exchange: t0 and t3 are this device's wall time
   * at the request's send and the reply's receipt, t1 and t2 the server's
   * integer wall time at the request's arrival and the reply's send. A reply
   * of another version or shape is ignored and leaves its request pending.
   */
  #acceptClockReply(value: JsonRecord): void {
    const requestId = value.requestId;
    const clientSentAtMs = value.clientSentAtMs;
    const t1 = value.serverReceivedAtMs;
    const t2 = value.serverSentAtMs;
    if (
      value.version !== CLOCK_REPLY_VERSION ||
      !Number.isSafeInteger(requestId) ||
      typeof clientSentAtMs !== 'number' ||
      !isSafeIntegerBetween(t1, 0, Number.MAX_SAFE_INTEGER) ||
      !isSafeIntegerBetween(t2, 0, Number.MAX_SAFE_INTEGER)
    ) {
      return;
    }
    const pending = this.#clockPending.get(requestId as number);
    if (
      !pending ||
      pending.sentAtMs !== clientSentAtMs ||
      pending.generation !== this.#generation
    ) {
      return;
    }
    this.#clockPending.delete(requestId as number);
    const t0 = pending.sentAtMs;
    const t3 = Date.now();
    const receivedPerformanceMs = performance.now();
    // Whatever becomes of this reply, its receipt is a new reading of both
    // device clocks. Compare the pool with it first, so a step that only a
    // refused reply shows still drops the samples from before it.
    this.#dropClockSamplesAcrossStep(t3, receivedPerformanceMs, requestId as number);
    const openRound = this.#clockCalibrationRound;
    const round =
      pending.roundId !== null &&
      openRound?.id === pending.roundId &&
      openRound.generation === pending.generation
        ? openRound
        : null;
    // Answered, so it leaves its READY round, though only a usable sample is
    // one of the round's responses.
    round?.requestIds.delete(requestId as number);
    if (pending.expiresAtMs !== null && t3 > pending.expiresAtMs) {
      recordProStartObservation('clock-sample', {
        requestId: requestId as number,
        generation: pending.generation,
        roundId: pending.roundId,
        accepted: false,
        reason: 'expired',
      });
      this.#reconsiderClockRound(round, { wallMs: t3, monotonicMs: receivedPerformanceMs });
      return;
    }
    const wallElapsedMs = t3 - t0;
    const monotonicElapsedMs = receivedPerformanceMs - pending.sentPerformanceMs;
    const serverHoldMs = t2 - t1;
    const exchange = {
      requestId: requestId as number,
      generation: pending.generation,
      roundId: pending.roundId,
      source: pending.source,
      sentAtMs: t0,
      receivedAtMs: t3,
      serverReceivedAtMs: t1,
      serverSentAtMs: t2,
      sentPerformanceMs: pending.sentPerformanceMs,
      receivedPerformanceMs,
      wallElapsedMs,
      monotonicElapsedMs,
      continuityToleranceMs: CLOCK_CONTINUITY_TOLERANCE_MS,
    };
    const refusal = clockSampleRefusal(wallElapsedMs, monotonicElapsedMs, serverHoldMs);
    if (refusal) {
      recordProStartObservation('clock-sample', { ...exchange, accepted: false, reason: refusal });
      // Not a response, but it has left the round: past its window or while
      // it waits, the round decides again on this receipt.
      this.#reconsiderClockRound(round, { wallMs: t3, monotonicMs: receivedPerformanceMs });
      return;
    }
    // RFC 5905, nearby stamps first: each server stamp minus the device stamp
    // next to it, the offset as their mean, and the delay as the round trip
    // without the server's hold.
    const towardServerMs = t1 - t0;
    const backFromServerMs = t2 - t3;
    const offsetMs = (towardServerMs + backFromServerMs) / 2;
    const delayMs = wallElapsedMs - serverHoldMs;
    const sample: ProRoomClockSnapshot = Object.freeze({
      generation: pending.generation,
      sampleId: requestId as number,
      offsetMs,
      rttMs: delayMs,
      sampledAtMs: t3,
      roundId: pending.roundId,
      source: pending.source,
    });
    this.#clockSnapshotTokens.add(sample);
    this.#storeClockCandidate({
      snapshot: sample,
      sentAtMs: t0,
      sentMonotonicMs: pending.sentPerformanceMs,
      receivedMonotonicMs: receivedPerformanceMs,
    });
    recordProStartObservation('clock-sample', {
      ...exchange,
      sampleId: sample.sampleId,
      accepted: true,
      rttMs: delayMs,
      offsetMs,
      uncertaintyMs: delayMs / 2,
    });

    if (round) {
      round.responseCount += 1;
      if (delayMs <= round.bestRttMs) {
        round.bestRttMs = delayMs;
        round.bestOffsetMs = offsetMs;
        round.bestSentAtMs = t0;
        round.bestSentMonotonicMs = pending.sentPerformanceMs;
        round.bestReceivedAtMs = t3;
        round.bestReceivedMonotonicMs = receivedPerformanceMs;
        round.bestSnapshot = sample;
      }
      if (round.responseCount >= CLOCK_READY_MIN_RESPONSES || round.decisionWindowElapsed) {
        // Decide on this receipt's reading, which every sample was just compared with.
        this.#finalizeClockCalibrationRound(round, {
          wallMs: t3,
          monotonicMs: receivedPerformanceMs,
        });
      }
    }
    const selected = this.captureClockSnapshot();
    if (selected) {
      for (const waiter of [...this.#clockWaiters]) {
        if (waiter.roundId !== null || waiter.generation !== this.#generation) continue;
        this.#settleClockWaiter(
          waiter,
          Date.now() + selected.offsetMs <= waiter.serverDeadlineAtMs ? selected : null,
        );
      }
    }
  }

  /**
   * Compare a new reading of both device clocks (a matched reply's receipt,
   * or the moment a READY decision uses its best) with each candidate's own
   * receipt and send, and with an open READY round's best. A sample whose
   * wall time moved more than CLOCK_CONTINUITY_TOLERANCE_MS against its
   * monotonic time since its receipt (a step, or a pause only one clock
   * counted), or since its send, holds an offset to a wall clock that is
   * gone: drop it, and start the round's tally again when its best is one of
   * them. The move since the send adds the move inside the sample's own
   * ping, which the per-ping check let through with half of it in the
   * offset. Measured from both readings, moves within the tolerance, inside
   * the ping or after it, cannot add up unnoticed: they leave a kept sample's
   * offset off by at most the tolerance (half the move inside its ping plus
   * the move since its receipt), beyond its delay's own uncertainty. Each
   * detection is recorded once, against the newest sample dropped, with its
   * move from its receipt or, when only the move from its send is past the
   * tolerance, from its send (measuredFrom). An issued lease, the READY
   * decision included, stays as it is.
   *
   * A step that only a refused reply shows can leave the pool empty until the
   * next accepted sample (a scheduled connection or 30 s refresh request, or
   * a fresh READY round). While a READY decision is within its five seconds
   * on the wall clock, captureClockSnapshot and every acquisition, passive or
   * fresh, still return it. Otherwise passive acquisitions, which only
   * observe requests already scheduled, fail closed instead of playing off by
   * the step. The check runs at such a reading only, never when a candidate is read
   * (captureClockSnapshot, passive acquireClock): after a device sleep that
   * paused performance.now(), it would drop valid candidates at every read.
   */
  #dropClockSamplesAcrossStep(wallMs: number, monotonicMs: number, requestId: number | null): void {
    const moveFrom = (
      measuredFrom: ClockMove['measuredFrom'],
      fromWallMs: number,
      fromMonotonicMs: number,
    ): ClockMove | null => {
      const wallDeltaMs = wallMs - fromWallMs;
      const monotonicDeltaMs = monotonicMs - fromMonotonicMs;
      const clockJumpMs = wallDeltaMs - monotonicDeltaMs;
      return Math.abs(clockJumpMs) > CLOCK_CONTINUITY_TOLERANCE_MS
        ? { measuredFrom, wallDeltaMs, monotonicDeltaMs, clockJumpMs }
        : null;
    };
    // The receipt first; the send adds the sample's own ping.
    const moveAcross = (
      sentAtMs: number,
      sentMonotonicMs: number,
      receivedAtMs: number,
      receivedMonotonicMs: number,
    ): ClockMove | null =>
      moveFrom('receipt', receivedAtMs, receivedMonotonicMs) ??
      moveFrom('send', sentAtMs, sentMonotonicMs);
    let newest: { sampleId: number; move: ClockMove } | null = null;
    const kept: ClockCandidate[] = [];
    for (const candidate of this.#clockCandidates) {
      const move = moveAcross(
        candidate.sentAtMs,
        candidate.sentMonotonicMs,
        candidate.snapshot.sampledAtMs,
        candidate.receivedMonotonicMs,
      );
      // In arrival order, so the last one dropped is the newest.
      if (move) newest = { sampleId: candidate.snapshot.sampleId, move };
      else kept.push(candidate);
    }
    const clearedCandidateCount = this.#clockCandidates.length - kept.length;
    this.#clockCandidates = kept;
    const round = this.#clockCalibrationRound;
    let resetRoundId: number | null = null;
    if (round?.bestSnapshot && round.generation === this.#generation) {
      const move = moveAcross(
        round.bestSentAtMs,
        round.bestSentMonotonicMs,
        round.bestReceivedAtMs,
        round.bestReceivedMonotonicMs,
      );
      if (move) {
        // The best is normally one of the candidates just dropped.
        newest ??= { sampleId: round.bestSnapshot.sampleId, move };
        resetRoundId = round.id;
        round.responseCount = 0;
        round.bestRttMs = Number.POSITIVE_INFINITY;
        round.bestOffsetMs = 0;
        round.bestSentAtMs = 0;
        round.bestSentMonotonicMs = 0;
        round.bestReceivedAtMs = 0;
        round.bestReceivedMonotonicMs = 0;
        round.bestSnapshot = null;
      }
    }
    if (!newest) return;
    recordProStartObservation('clock-discontinuity', {
      generation: this.#generation,
      // The reply whose receipt showed the move, or null at a READY decision.
      requestId,
      sampleId: newest.sampleId,
      // The READY round whose tally started again, if any.
      roundId: resetRoundId,
      // The newest dropped sample's own reading the move is measured from.
      measuredFrom: newest.move.measuredFrom,
      wallDeltaMs: newest.move.wallDeltaMs,
      monotonicDeltaMs: newest.move.monotonicDeltaMs,
      clockJumpMs: newest.move.clockJumpMs,
      continuityToleranceMs: CLOCK_CONTINUITY_TOLERANCE_MS,
      clearedCandidateCount,
    });
  }

  /**
   * A READY decision compares the round's best with one reading of both
   * clocks before using it. A decision on a reply (the second usable
   * response, a usable one past the window or during a wait, or a refused or
   * expired reply that reaches a round past its window or waiting) passes
   * that reply's receipt, which the receipt check has just compared every
   * sample with, so a move between two readings microseconds apart cannot
   * undo a response it has just counted. The decision window, a wait's timer
   * (at its horizon, or at the last moment a caller's server deadline
   * allows), a caller joining a waiting round, a caller's budget and a shared
   * hand-off take a fresh reading: on a slow route no reply may have shown a
   * step yet.
   */
  #recheckClockRoundBest(round: ClockCalibrationRound, reading?: ClockReading): void {
    if (round === this.#clockCalibrationRound && round.bestSnapshot) {
      this.#dropClockSamplesAcrossStep(
        reading?.wallMs ?? Date.now(),
        reading?.monotonicMs ?? performance.now(),
        null,
      );
    }
  }

  /**
   * A refused or expired reply is not a response, but it has left its round.
   * Past the window, or while the round waits past a slow best, the round
   * decides again on that reply's receipt, the reading every sample was just
   * compared with: on its best once nothing still out can come back faster
   * (or at the last moment a server deadline of one of its callers allows),
   * waiting while something can. Past its window, a round with neither a
   * usable best nor a request left closes as cancelled at once, so its
   * callers fail closed now instead of at their budgets and the next fresh
   * caller starts its own burst. A round that began waiting before its
   * window and then loses everything (a step drops its best, and its last
   * request is refused or expires) closes at the window. Before its window a
   * round that is not waiting waits for it.
   */
  #reconsiderClockRound(round: ClockCalibrationRound | null, reading: ClockReading): void {
    if (round && (round.decisionWindowElapsed || round.wait !== null)) {
      this.#finalizeClockCalibrationRound(round, reading);
    }
  }

  #scheduleClockBurst(generation: number): void {
    for (const delay of CLOCK_BURST_DELAYS_MS) {
      this.#schedule(() => this.#requestClockSample(), delay, generation);
    }
    this.#clockUnansweredRequests = 1;
    this.#scheduleClockRefresh(generation);
  }

  #getOrCreateClockCalibrationRound(generation: number): ClockCalibrationRound {
    const active = this.#clockCalibrationRound;
    if (active && active.generation === generation) return active;
    const round: ClockCalibrationRound = {
      id: ++this.#clockCalibrationRoundSequence,
      generation,
      started: false,
      decisionWindowElapsed: false,
      responseCount: 0,
      bestRttMs: Number.POSITIVE_INFINITY,
      bestOffsetMs: 0,
      bestSentAtMs: 0,
      bestSentMonotonicMs: 0,
      bestReceivedAtMs: 0,
      bestReceivedMonotonicMs: 0,
      bestSnapshot: null,
      requestIds: new Set<number>(),
      timers: new Set<ReturnType<typeof setTimeout>>(),
      wait: null,
    };
    this.#clockCalibrationRound = round;
    return round;
  }

  #startClockCalibrationRound(round: ClockCalibrationRound): void {
    if (
      round.started ||
      round !== this.#clockCalibrationRound ||
      round.generation !== this.#generation
    ) {
      return;
    }
    round.started = true;
    // Selection belongs to this round; background candidates cannot replace its result.

    for (const delay of CLOCK_READY_BURST_DELAYS_MS) {
      if (delay === 0) {
        const requestId = this.#requestClockSample(round.id);
        if (requestId !== null) round.requestIds.add(requestId);
        continue;
      }
      const timer = this.#schedule(
        () => {
          const requestId = this.#requestClockSample(round.id);
          if (requestId !== null && this.#clockCalibrationRound === round) {
            round.requestIds.add(requestId);
          }
        },
        delay,
        round.generation,
      );
      round.timers.add(timer);
    }

    const decisionTimer = this.#schedule(
      () => {
        // This is a sample-selection window, not the caller's timeout. On a
        // slower route, keep the requests alive until a response arrives or
        // each waiter exhausts its own budget (or is aborted/disconnected).
        // Finalizing decides on a usable sample (or waits past a best clearly
        // slower than this connection's recent lowest delay while a request
        // already sent could still beat it and its callers' server deadlines
        // allow), keeps waiting while a request is still out, or closes a
        // round with neither as cancelled.
        round.decisionWindowElapsed = true;
        this.#finalizeClockCalibrationRound(round);
      },
      CLOCK_READY_DECISION_WINDOW_MS,
      round.generation,
    );
    round.timers.add(decisionTimer);
  }

  #bestClockCandidate(): ProRoomClockSnapshot | null {
    const now = Date.now();
    this.#clockCandidates = this.#clockCandidates.filter(({ snapshot }) => {
      const age = now - snapshot.sampledAtMs;
      return (
        snapshot.generation === this.#generation && age >= 0 && age <= CLOCK_CANDIDATE_MAX_AGE_MS
      );
    });
    let best: ProRoomClockSnapshot | null = null;
    for (const { snapshot } of this.#clockCandidates) {
      if (!best || snapshot.rttMs <= best.rttMs) best = snapshot;
    }
    return best;
  }

  /**
   * The lowest-delay sample among this connection's others of the last
   * CLOCK_CANDIDATE_MAX_AGE_MS (this socket generation, outside the round):
   * a reference for the delay the route allows, never a result.
   */
  #clockDelayReference(
    round: ClockCalibrationRound,
    nowWallMs: number,
  ): ProRoomClockSnapshot | null {
    let reference: ProRoomClockSnapshot | null = null;
    for (const { snapshot } of this.#clockCandidates) {
      const ageMs = nowWallMs - snapshot.sampledAtMs;
      if (
        snapshot.generation !== round.generation ||
        snapshot.roundId === round.id ||
        ageMs < 0 ||
        ageMs > CLOCK_CANDIDATE_MAX_AGE_MS
      ) {
        continue;
      }
      if (!reference || snapshot.rttMs <= reference.rttMs) reference = snapshot;
    }
    return reference;
  }

  /**
   * Whether a due READY decision waits. Selection belongs to this round; the
   * connection's other samples only say what delay the route has allowed
   * lately. A best more than CLOCK_READY_EXCESS_DELAY_MS above the lowest of
   * them may carry a one-sided hold (a busy main thread, a dozing radio, a
   * queue), half of which is in its offset. The decision then waits, sending
   * nothing, while a request this round has already sent is unanswered and
   * could still come back faster than that best: until the latest such send
   * plus the best's delay (the horizon, re-armed as the best improves), a
   * reply that brings the best within the margin, or a caller's budget. With
   * no other sample it decides as before.
   *
   * A wait never carries the decision past a server deadline that deciding
   * now meets for one of the round's callers, judged on the best's own
   * offset, which the decision uses. Such a caller's last meetable moment is
   * CLOCK_READY_DEADLINE_ALLOWANCE_MS before the server reaches its deadline
   * on the latest offset the best allows: its offset plus half its delay's
   * excess over the reference, the most a hold on its receipt beyond the
   * reference's own can have lowered it. So a reply within the margin that
   * comes back before then still meets the deadline. The wait's timer is
   * armed at the earlier of the horizon and the earliest such moment, and a
   * due decision at or past one decides now ('deadline'), so the bound holds
   * while the timer fires no more than the allowance late. A caller already
   * past its deadline neither holds nor cuts the wait. Every due decision
   * computes these moments again on the best it has, and acquireClock checks
   * a caller that joins a waiting round as it joins. Uses the decision's one
   * reading, which also places each deadline on the monotonic clock.
   */
  #waitsPastSlowClockBest(
    round: ClockCalibrationRound,
    best: ProRoomClockSnapshot,
    at: ClockReading,
  ): 'wait' | Exclude<ClockRoundWaitEnd, 'budget'> {
    const reference = this.#clockDelayReference(round, at.wallMs);
    if (!reference) return 'no-reference';
    if (best.rttMs - reference.rttMs <= CLOCK_READY_EXCESS_DELAY_MS) return 'within-tolerance';
    let outstandingRequestCount = 0;
    let horizonMs = Number.NEGATIVE_INFINITY;
    for (const requestId of round.requestIds) {
      // Sent and unanswered: a request evicted from the pending map cannot hold the decision.
      const pending = this.#clockPending.get(requestId);
      if (!pending || pending.roundId !== round.id || pending.generation !== round.generation) {
        continue;
      }
      // Past its send plus the best's delay, its reply cannot come back faster.
      const latestMs = pending.sentPerformanceMs + best.rttMs;
      if (latestMs <= at.monotonicMs) continue;
      outstandingRequestCount += 1;
      horizonMs = Math.max(horizonMs, latestMs);
    }
    if (outstandingRequestCount === 0) return 'no-faster-reply';
    // The latest offset this best allows. A hold on its receipt lowers its
    // offset by half the hold, and the whole of its delay's excess over the
    // reference (more than CLOCK_READY_EXCESS_DELAY_MS here) may be such a
    // hold.
    const latestOffsetMs = best.offsetMs + Math.max(0, best.rttMs - reference.rttMs) / 2;
    // The wait's next due decision: the horizon, or earlier the last moment
    // a caller's server deadline allows.
    let decisionMs = horizonMs;
    for (const waiter of this.#clockWaiters) {
      if (waiter.generation !== round.generation || waiter.roundId !== round.id) continue;
      // A caller already past its deadline on this best's own offset, which a
      // decision now would use, neither holds nor cuts the wait.
      if (at.wallMs + best.offsetMs > waiter.serverDeadlineAtMs) continue;
      // When the server reaches this deadline on the latest offset this best
      // allows, placed on the monotonic clock through the decision's one
      // reading, less the allowance for a late timer.
      const lastMs =
        at.monotonicMs +
        (waiter.serverDeadlineAtMs - latestOffsetMs - at.wallMs) -
        CLOCK_READY_DEADLINE_ALLOWANCE_MS;
      if (lastMs <= at.monotonicMs) return 'deadline';
      decisionMs = Math.min(decisionMs, lastMs);
    }
    if (round.wait === null) {
      round.wait = { sinceMonotonicMs: at.monotonicMs, horizonTimer: null };
      recordProStartObservation('clock-round', {
        generation: round.generation,
        roundId: round.id,
        // The slow best the round waits past.
        sampleId: best.sampleId,
        reason: 'waiting',
        responseCount: round.responseCount,
        rttMs: best.rttMs,
        offsetMs: best.offsetMs,
        // The reference, which is also the pool's lowest-delay sample while the round waits.
        bestCandidateSampleId: reference.sampleId,
        bestCandidateRttMs: reference.rttMs,
        bestCandidateOffsetMs: reference.offsetMs,
        bestCandidateAgeMs: at.wallMs - reference.sampledAtMs,
        excessDelayToleranceMs: CLOCK_READY_EXCESS_DELAY_MS,
        outstandingRequestCount,
        // The horizon itself, even when a caller's deadline arms the timer earlier.
        horizonMs: horizonMs - at.monotonicMs,
      });
    }
    const previous = round.wait.horizonTimer;
    if (previous !== null) {
      clearTimeout(previous);
      this.#timers.delete(previous);
      round.timers.delete(previous);
    }
    const timer = this.#schedule(
      () => this.#finalizeClockCalibrationRound(round),
      Math.ceil(decisionMs - at.monotonicMs),
      round.generation,
    );
    round.timers.add(timer);
    round.wait.horizonTimer = timer;
    return 'wait';
  }

  #storeClockCandidate(candidate: ClockCandidate): void {
    this.#bestClockCandidate();
    this.#clockCandidates.push(candidate);
    if (this.#clockCandidates.length > CLOCK_CANDIDATE_LIMIT) this.#clockCandidates.shift();
  }

  /**
   * Decide a READY round on its best sample, once that best still agrees
   * with both device clocks on the decision's one reading (the deciding
   * reply's receipt, or a fresh reading). Unless a sole caller's budget
   * decides, a best clearly slower than this connection's recent lowest
   * delay waits instead for the round's own requests already out, never past
   * the last moment allowed by a server deadline that deciding now meets for
   * one of its callers (#waitsPastSlowClockBest). Without a usable best the
   * round keeps waiting while it can still get one, and closes as cancelled
   * once it cannot and its window has passed.
   */
  #finalizeClockCalibrationRound(
    round: ClockCalibrationRound,
    reading?: ClockReading,
    atBudget = false,
  ): void {
    if (round !== this.#clockCalibrationRound || round.generation !== this.#generation) {
      return;
    }
    // One reading of both clocks for the whole decision, a wait included.
    const at = reading ?? { wallMs: Date.now(), monotonicMs: performance.now() };
    this.#recheckClockRoundBest(round, at);
    const snapshot = round.bestSnapshot;
    if (!snapshot && !isDeadClockRound(round)) return;
    let waitEnd: ClockRoundWaitEnd = 'budget';
    if (snapshot && !atBudget) {
      const verdict = this.#waitsPastSlowClockBest(round, snapshot, at);
      if (verdict === 'wait') return;
      waitEnd = verdict;
    }
    if (snapshot) {
      // Fresh acquisitions share this exact immutable decision. Later replies are
      // candidates for future selection, never mutations of a READY lease.
      this.#clockConfirmed = snapshot;
      this.#clockReadyCalibratedAtMs = Date.now();
    }
    recordProStartObservation('clock-round', {
      generation: round.generation,
      roundId: round.id,
      sampleId: snapshot?.sampleId ?? null,
      reason: snapshot ? 'complete' : 'cancelled',
      responseCount: round.responseCount,
      // A round that waited past a slow best says how long. One that waited,
      // or that a server deadline decided without waiting, says how it came
      // to decide and on what.
      ...(round.wait ? { waitedMs: at.monotonicMs - round.wait.sinceMonotonicMs } : {}),
      ...(snapshot && (round.wait || waitEnd === 'deadline')
        ? { rttMs: snapshot.rttMs, offsetMs: snapshot.offsetMs, waitEnd }
        : {}),
    });
    this.#closeClockCalibrationRound(round, snapshot !== null);
    for (const waiter of [...this.#clockWaiters]) {
      if (waiter.generation !== round.generation || waiter.roundId !== round.id) continue;
      if (!snapshot) {
        this.#settleClockWaiter(waiter, null, 'cancelled');
        continue;
      }
      this.#settleClockWaiter(
        waiter,
        Date.now() + snapshot.offsetMs <= waiter.serverDeadlineAtMs ? snapshot : null,
      );
    }
  }

  #closeClockCalibrationRound(round: ClockCalibrationRound, retainLateCandidates = false): void {
    for (const timer of round.timers) {
      clearTimeout(timer);
      this.#timers.delete(timer);
    }
    for (const requestId of round.requestIds) {
      const pending = this.#clockPending.get(requestId);
      if (retainLateCandidates && pending?.generation === this.#generation) {
        pending.source = 'ready-late';
        pending.expiresAtMs = Date.now() + CLOCK_LATE_RESPONSE_MAX_AGE_MS;
      } else {
        this.#clockPending.delete(requestId);
      }
    }
    round.timers.clear();
    round.requestIds.clear();
    if (this.#clockCalibrationRound === round) this.#clockCalibrationRound = null;
  }

  #scheduleClockRefresh(generation: number): void {
    const dueAtMs = Date.now() + CLOCK_REFRESH_MS;
    this.#schedule(
      () => {
        if (Date.now() - dueAtMs > CLOCK_REFRESH_LATE_MS) this.#clockUnansweredRequests = 0;
        if (this.#clockUnansweredRequests >= CLOCK_UNANSWERED_LIMIT) {
          this.#dropUnansweredChannel();
          return;
        }
        this.#requestClockSample(null, 'refresh');
        this.#clockUnansweredRequests += 1;
        this.#scheduleClockRefresh(generation);
      },
      CLOCK_REFRESH_MS,
      generation,
    );
  }

  #requestClockSample(
    roundId: number | null = null,
    source: ProRoomClockSnapshot['source'] = 'connection',
  ): number | null {
    const socket = this.#socket;
    if (!socket || socket.readyState !== WebSocket.OPEN) return null;
    const requestId = ++this.#clockRequestSequence;
    const clientSentAtMs = Date.now();
    const sentPerformanceMs = performance.now();
    this.#clockPending.set(requestId, {
      sentAtMs: clientSentAtMs,
      sentPerformanceMs,
      generation: this.#generation,
      roundId,
      source: roundId === null ? source : 'ready',
      expiresAtMs: clientSentAtMs + CLOCK_CANDIDATE_MAX_AGE_MS,
    });
    for (const [id, sample] of this.#clockPending) {
      if (sample.expiresAtMs !== null && clientSentAtMs > sample.expiresAtMs) {
        this.#clockPending.delete(id);
      }
    }
    while (this.#clockPending.size > 16) {
      const oldest = this.#clockPending.keys().next().value as number | undefined;
      if (oldest === undefined) break;
      this.#clockPending.delete(oldest);
    }
    recordProStartObservation('clock-request', {
      requestId,
      generation: this.#generation,
      roundId,
      source: roundId === null ? source : 'ready',
      sentAtMs: clientSentAtMs,
      sentPerformanceMs,
    });
    try {
      socket.send(
        JSON.stringify({
          type: 'pro-realtime',
          version: 1,
          eventId: randomEventId(),
          channel: 'clock',
          payload: { requestId, clientSentAtMs },
        }),
      );
    } catch {
      this.#clockPending.delete(requestId);
      return null;
    }
    return requestId;
  }

  #schedule(
    callback: () => void,
    delay: number,
    generation: number,
  ): ReturnType<typeof setTimeout> {
    const timer = globalThis.setTimeout(() => {
      this.#timers.delete(timer);
      if (generation === this.#generation) callback();
    }, delay);
    this.#timers.add(timer);
    return timer;
  }

  #clearTimers(): void {
    for (const timer of this.#timers) clearTimeout(timer);
    this.#timers.clear();
  }

  #hasFreshClockCalibration(): boolean {
    const ageMs = Date.now() - this.#clockReadyCalibratedAtMs;
    return (
      this.#clockConfirmed !== null &&
      this.isClockSnapshotCurrent(this.#clockConfirmed) &&
      this.#clockReadyCalibratedAtMs > 0 &&
      ageMs >= 0 &&
      ageMs <= CLOCK_READY_FRESHNESS_MS
    );
  }

  #settleClockWaiterAtBudget(waiter: ClockCalibrationWaiter): void {
    if (!this.#clockWaiters.has(waiter)) return;
    const round = this.#clockCalibrationRound;
    if (waiter.roundId === null) {
      this.#settleClockWaiter(waiter, null, 'timeout');
      return;
    }
    if (
      waiter.generation !== this.#generation ||
      !round ||
      round.id !== waiter.roundId ||
      round.generation !== waiter.generation
    ) {
      this.#settleClockWaiter(waiter, null, 'timeout');
      return;
    }
    const otherRoundWaiters = [...this.#clockWaiters].some(
      (candidate) => candidate !== waiter && candidate.roundId === round.id,
    );
    if (!otherRoundWaiters) {
      // A short PREPARE remainder cannot wait out the normal 220ms decision
      // window. Finalize the best sample already available at its own bounded
      // budget instead of either missing the server deadline or discarding a
      // usable estimate, and never wait past this budget for a faster reply.
      // Finalizing checks that best against both clocks on its one reading;
      // when no usable best is left, this budget still ends.
      this.#finalizeClockCalibrationRound(round, undefined, true);
      if (this.#clockWaiters.has(waiter)) this.#settleClockWaiter(waiter, null, 'timeout');
      return;
    }
    // Handing the round's best to this caller is a READY decision too.
    this.#recheckClockRoundBest(round);
    if (!Number.isFinite(round.bestRttMs) || round.bestReceivedAtMs <= 0) {
      this.#settleClockWaiter(waiter, null, 'timeout');
      return;
    }
    this.#settleClockWaiter(
      waiter,
      Date.now() + round.bestOffsetMs <= waiter.serverDeadlineAtMs ? round.bestSnapshot : null,
    );
  }

  #settleClockWaiters(snapshot: ProRoomClockSnapshot | null): void {
    for (const waiter of [...this.#clockWaiters]) {
      this.#settleClockWaiter(waiter, snapshot, 'disconnected');
    }
  }

  #settleClockWaiter(
    waiter: ClockCalibrationWaiter,
    snapshot: ProRoomClockSnapshot | null,
    reason = snapshot ? 'complete' : 'deadline',
  ): void {
    if (!this.#clockWaiters.delete(waiter)) return;
    clearTimeout(waiter.timer);
    this.#timers.delete(waiter.timer);
    if (waiter.signal && waiter.onAbort) {
      waiter.signal.removeEventListener('abort', waiter.onAbort);
    }
    recordProStartObservation('clock-wait', {
      generation: waiter.generation,
      roundId: waiter.roundId,
      sampleId: snapshot?.sampleId ?? null,
      reason,
    });
    waiter.resolve(snapshot);

    const round = this.#clockCalibrationRound;
    if (
      round?.id === waiter.roundId &&
      ![...this.#clockWaiters].some((candidate) => candidate.roundId === round.id)
    ) {
      this.#closeClockCalibrationRound(round);
    }
  }

  #publishConnected(connected: boolean): void {
    for (const listener of connectionListeners) {
      try {
        listener(connected);
      } catch (error) {
        log.warn('[PRO] Realtime connection listener failed', error);
      }
    }
  }
}

export const proRoomServerBridge = new ServerProRoomNetworkBridge();
bindProRoomRealtimeSender((channel, payload) => proRoomServerBridge.send(channel, payload));
bindProRoomServerClock(() =>
  proRoomServerBridge.clockCalibrated ? proRoomServerBridge.serverNowMs : null,
);

export function getProRoomServerNow(): number {
  return proRoomServerBridge.serverNowMs;
}

export function isProRoomServerClockCalibrated(): boolean {
  return proRoomServerBridge.clockCalibrated;
}

export function getProRoomServerClockDiagnostics(): ProRoomServerClockDiagnostics {
  return proRoomServerBridge.clockDiagnostics;
}

/** An immutable estimate owned by the current connected socket generation. */
export function captureProRoomServerClockSnapshot(): ProRoomClockSnapshot | null {
  return proRoomServerBridge.captureClockSnapshot();
}

export function isProRoomClockSnapshotCurrent(snapshot: ProRoomClockSnapshot): boolean {
  return proRoomServerBridge.isClockSnapshotCurrent(snapshot);
}

export function acquireProRoomServerClock(
  options: ProRoomClockAcquisitionOptions,
): Promise<ProRoomClockSnapshot | null> {
  return proRoomServerBridge.acquireClock(options);
}
