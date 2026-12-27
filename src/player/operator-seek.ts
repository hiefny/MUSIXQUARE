/**
 * The newest file position that this administrator asked the host for and the
 * host has not applied yet. A seek has no reply of its own: the host answers
 * with the next start or pause, which moves `player.pausedAt` to the target.
 */
import { bus, createBusScope } from '../core/events.ts';
import { getState } from '../core/state.ts';
import { clearManagedTimer, setManagedTimer } from '../core/timers.ts';
import { HOST_SILENCE_MS } from '../network/host-presence.ts';
import { hasRoomCapability } from '../rooms/authority.ts';

const ANSWER_TIMER = 'operator-seek-answer';
/** A late start begins as much after the target as it is late. */
const LANDING_TOLERANCE_SECONDS = 1;

let pending: { readonly targetSeconds: number; readonly sentAt: number } | null = null;

export function getPendingOperatorSeek(): { readonly targetSeconds: number } | null {
  return pending;
}

export function expectOperatorSeek(targetSeconds: number): void {
  pending = { targetSeconds, sentAt: performance.now() };
  setManagedTimer(ANSWER_TIMER, forgetOperatorSeek, HOST_SILENCE_MS);
  bus.emit('player:operator-seek-changed', targetSeconds);
}

export function forgetOperatorSeek(): void {
  if (!pending) return;
  clearManagedTimer(ANSWER_TIMER);
  pending = null;
  bus.emit('player:operator-seek-changed', null);
}

function settleLandedSeek(): void {
  if (!pending) return;
  const past = getState('player.pausedAt') - pending.targetSeconds;
  const elapsed = (performance.now() - pending.sentAt) / 1000;
  if (past >= -LANDING_TOLERANCE_SECONDS && past <= elapsed + LANDING_TOLERANCE_SECONDS) {
    forgetOperatorSeek();
  }
}

function forgetWithoutPermission(): void {
  if (!hasRoomCapability('playback.control')) forgetOperatorSeek();
}

const busScope = createBusScope();

export function initOperatorSeek(): void {
  busScope.dispose();
  forgetOperatorSeek();
  busScope.on('state:player.pausedAt', settleLandedSeek);
  // A start from the very position of the last one changes only its anchor.
  busScope.on('state:player.startedAt', settleLandedSeek);
  busScope.on('host-presence:command-rejected', (command) => {
    if (command === 'request-seek') forgetOperatorSeek();
  });
  busScope.on('state:network.hostConn', forgetOperatorSeek);
  busScope.on('state:network.standardRoomCapabilities', forgetWithoutPermission);
  busScope.on('state:playlist.currentQueueItemId', forgetOperatorSeek);
  busScope.on('state:playback.mode', forgetOperatorSeek);
  busScope.on('ui:seek-reset', forgetOperatorSeek);
}
