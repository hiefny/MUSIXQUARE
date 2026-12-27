import { markClock, msSinceMark, type ClockMark } from '../../core/clock-mark.ts';
import { clearManagedTimer, setManagedTimer } from '../../core/timers.ts';

const SIGNALING_LIVENESS_PING = '{"type":"signaling-liveness-ping","version":1}';
const SIGNALING_LIVENESS_PONG = '{"type":"signaling-liveness-pong","version":1}';
const SIGNALING_LIVENESS_INTERVAL_MS = 10_000;
const SIGNALING_LIVENESS_TIMEOUT_MS = 8_000;
const SIGNALING_LIVENESS_SUSPENSION_GAP_MS = 30_000;

interface SignalingProbe {
  readonly idleTimerKey: string;
  readonly timeoutTimerKey: string;
  lastServerActivityAt: ClockMark;
  awaitingSince: ClockMark | null;
  /** The unanswered probe before this one ran out in a throttled or suspended page. */
  previousTimedOutLate: boolean;
}

let nextMonitorId = 0;

/**
 * Host-only application liveness for one exact signaling WebSocket generation.
 *
 * The transport starts this monitor for every admitted Standard-room host
 * WebSocket without reading a peer-open marker: every signaling Worker answers
 * the fixed ping (old-version removal train 2). The HTTP bridge and PRO rooms
 * never run it. A hidden page probes too: a room whose host looks at another tab
 * still needs its signaling. Normal server traffic postpones the probe. A missing pong
 * retires only the signaling socket; existing WebRTC data channels and media
 * continue while peer.ts reconnects.
 */
export class SignalingSocketLivenessMonitor {
  private readonly monitorId = ++nextMonitorId;
  private nextSocketId = 0;
  private readonly probes = new Map<WebSocket, SignalingProbe>();

  constructor(private readonly onUnresponsive: (socket: WebSocket) => void) {}

  start(socket: WebSocket): void {
    this.stop(socket);
    const socketId = ++this.nextSocketId;
    const probe: SignalingProbe = {
      idleTimerKey: `signaling-liveness-idle-${this.monitorId}-${socketId}`,
      timeoutTimerKey: `signaling-liveness-timeout-${this.monitorId}-${socketId}`,
      lastServerActivityAt: markClock(),
      awaitingSince: null,
      previousTimedOutLate: false,
    };
    this.probes.set(socket, probe);
    this.armIdleProbe(socket, probe, SIGNALING_LIVENESS_INTERVAL_MS);
  }

  /** Returns true only for the transport-owned pong frame. */
  noteMessage(socket: WebSocket, raw: unknown): boolean {
    const isPong = raw === SIGNALING_LIVENESS_PONG;
    const probe = this.probes.get(socket);
    if (!probe) return isPong;

    probe.lastServerActivityAt = markClock();
    probe.awaitingSince = null;
    probe.previousTimedOutLate = false;
    clearManagedTimer(probe.timeoutTimerKey);
    this.armIdleProbe(socket, probe, SIGNALING_LIVENESS_INTERVAL_MS);
    return isPong;
  }

  stop(socket: WebSocket): void {
    const probe = this.probes.get(socket);
    if (!probe) return;
    clearManagedTimer(probe.idleTimerKey);
    clearManagedTimer(probe.timeoutTimerKey);
    this.probes.delete(socket);
  }

  stopAll(): void {
    for (const socket of Array.from(this.probes.keys())) this.stop(socket);
  }

  private armIdleProbe(socket: WebSocket, probe: SignalingProbe, delayMs: number): void {
    if (this.probes.get(socket) !== probe) return;
    setManagedTimer(probe.idleTimerKey, () => this.sendProbe(socket, probe), delayMs);
  }

  private fail(socket: WebSocket, probe: SignalingProbe): void {
    if (this.probes.get(socket) !== probe) return;
    this.stop(socket);
    this.onUnresponsive(socket);
  }

  private sendProbe(socket: WebSocket, probe: SignalingProbe): void {
    if (this.probes.get(socket) !== probe) return;

    if (socket.readyState !== WebSocket.OPEN) {
      this.fail(socket, probe);
      return;
    }

    const idleFor = msSinceMark(probe.lastServerActivityAt);
    if (idleFor < SIGNALING_LIVENESS_INTERVAL_MS) {
      this.armIdleProbe(socket, probe, SIGNALING_LIVENESS_INTERVAL_MS - idleFor);
      return;
    }

    try {
      socket.send(SIGNALING_LIVENESS_PING);
      probe.awaitingSince = markClock();
      setManagedTimer(
        probe.timeoutTimerKey,
        () => this.handleProbeTimeout(socket, probe),
        SIGNALING_LIVENESS_TIMEOUT_MS,
      );
    } catch {
      this.fail(socket, probe);
    }
  }

  private handleProbeTimeout(socket: WebSocket, probe: SignalingProbe): void {
    if (this.probes.get(socket) !== probe || probe.awaitingSince === null) return;
    const elapsed = msSinceMark(probe.awaitingSince);

    // A background-throttled callback can arrive long after its deadline. That
    // delay is not evidence that the server was unreachable at the deadline, so
    // ask once more. A second probe without an answer is, even when a page that
    // runs its timers once a minute is late for that one too.
    if (
      !probe.previousTimedOutLate &&
      elapsed > SIGNALING_LIVENESS_TIMEOUT_MS + SIGNALING_LIVENESS_SUSPENSION_GAP_MS
    ) {
      probe.awaitingSince = null;
      probe.previousTimedOutLate = true;
      this.sendProbe(socket, probe);
      return;
    }

    this.fail(socket, probe);
  }
}
