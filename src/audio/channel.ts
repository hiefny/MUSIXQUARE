/**
 * MUSIXQUARE — Channel Mode Routing
 *
 * Manages channel routing (stereo/left/right/subwoofer) for the per-device
 * speaker roles exposed as Center, Left, Right, and Subwoofer.
 */

import { log } from '../core/log.ts';
import { bus } from '../core/events.ts';
import { getState, setState } from '../core/state.ts';
import { getMasterGain, getRoleGains, initAudio } from './engine.ts';
import { applySettingsAsync } from './effects.ts';
import { rampParam } from './helpers.ts';
import { RAMP_TIME_FAST } from './constants.ts';

// ─── Channel Mode ──────────────────────────────────────────────────

/** Path gains in the order L→L, L→R, R→L, R→R. */
type RoleRoute = readonly [number, number, number, number];

const STEREO_ROUTE: RoleRoute = [1, 0, 0, 1];
const LEFT_ROUTE: RoleRoute = [1, 1, 0, 0];
const RIGHT_ROUTE: RoleRoute = [0, 0, 1, 1];
const SUB_ROUTE: RoleRoute = [0.5, 0.5, 0.5, 0.5];

/**
 * Crossfade to a route. A quick second change starts from the gains the first
 * one has reached, so no path stays open or low.
 */
function rampRoleRoute(route: RoleRoute): void {
  const gains = getRoleGains();
  if (!gains) return;
  rampParam(gains.leftToLeft.gain, route[0], RAMP_TIME_FAST);
  rampParam(gains.leftToRight.gain, route[1], RAMP_TIME_FAST);
  rampParam(gains.rightToLeft.gain, route[2], RAMP_TIME_FAST);
  rampParam(gains.rightToRight.gain, route[3], RAMP_TIME_FAST);
}

function getRoleRoute(mode: number): RoleRoute {
  if (mode === -1) return LEFT_ROUTE;
  if (mode === 1) return RIGHT_ROUTE;
  if (mode === 2) return SUB_ROUTE;
  return STEREO_ROUTE;
}

/**
 * Set the audio channel routing mode.
 * @param mode  0=Stereo, -1=Left, 1=Right, 2=Sub
 */
export function setChannelMode(mode: number): void {
  setState('audio.channelMode', mode);

  if (!getMasterGain()) return;

  rampRoleRoute(getRoleRoute(mode));
  // Also moves the low-pass, virtual bass and exciter to the role.
  applySettingsAsync();
}

/**
 * Set channel mode from UI.
 *
 * Persist the selected role before audio init so synchronous join/session
 * metadata reads see the user's choice even while the graph is still waking.
 * The audio:ready handler below routes it, also when this start fails and a
 * later one succeeds.
 */
async function setChannel(mode: number): Promise<void> {
  setChannelMode(mode);
  if (!getMasterGain()) await initAudio();
}

// ─── Bus Event Handlers ─────────────────────────────────────────

bus.on('audio:set-channel-mode', (mode: number) => {
  if (Number.isFinite(mode))
    setChannel(mode).catch((e) => log.warn('[Channel] setChannel failed:', e));
});

// A new graph starts in stereo. The state holds the role in use, which during a
// demo is the demo's own. The effects handler of the same event sets the role's
// low-pass.
bus.on('audio:ready', () => {
  rampRoleRoute(getRoleRoute(getState('audio.channelMode')));
});
