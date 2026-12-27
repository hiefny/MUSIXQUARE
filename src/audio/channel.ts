/**
 * MUSIXQUARE — Channel Mode Routing
 *
 * Manages channel routing (stereo/left/right/subwoofer) for the per-device
 * speaker roles exposed as Center, Left, Right, and Subwoofer.
 *
 * It also owns the dormant multichannel role and low-pass policy described in
 * the "7.1 Surround Mode" section below. FilePlaybackRoute alone owns the
 * stable input, splitter, and surround-gain connections.
 */

import { log } from '../core/log.ts';
import { bus } from '../core/events.ts';
import { getState, setState } from '../core/state.ts';
import { getMasterGain, getRoleGains, getGlobalLowPass, initAudio } from './engine.ts';
import { applySettingsAsync } from './effects.ts';
import { getFullRangeFrequency, rampParam } from './helpers.ts';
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

  const lowPass = getGlobalLowPass();
  const subFreq = getState('audio.subFreq');

  // Reset LowPass: skip full-range ramp when switching TO Sub (mode=2),
  // because Sub immediately sets its own target frequency and avoids a
  // transient burst of unfiltered bass during the full-range -> subFreq ramp.
  if (lowPass && mode !== 2) {
    rampParam(lowPass.frequency, getFullRangeFrequency(lowPass.context.sampleRate), RAMP_TIME_FAST);
  }

  rampRoleRoute(getRoleRoute(mode));
  if (lowPass && mode === 2) rampParam(lowPass.frequency, subFreq, RAMP_TIME_FAST);

  applySettingsAsync();
}

// ─── 7.1 Surround Mode (dormant; no production UI) ────────────────
// Each device may select one source channel from FL/FR/C/LFE/SL/SR/BL/BR.
// FilePlaybackRoute implements 5.1 rear folding while this module retains the
// selected-role and LFE low-pass policy. The feature remains hidden because
// stereo sources leave most channels silent and the product has no placement
// or calibration flow. Exposing it requires an explicit product decision and
// UI for enabling the mode and assigning channels.

/**
 * Toggle 7.1 surround mode on/off.
 *
 * @internal Not called from the production UI.
 */
export function toggleSurroundMode(enabled: boolean): void {
  setState('audio.isSurroundMode', enabled);

  if (enabled) {
    const idx = getState('audio.surroundChannelIndex');
    if (idx === -1)
      setSurroundChannel(2); // Default to Center
    else setSurroundChannel(idx);
  } else {
    // FilePlaybackRoute owns the input, splitter, and surround gain. Publishing
    // the mode above switches that route back to the stereo widener; this
    // module only restores the per-device output-role/effect policy.
    setChannelMode(getState('audio.channelMode'));
  }
}

/**
 * Set 7.1 surround channel index (0-7).
 *
 * 5.1 Layout: L(0), R(1), C(2), LFE(3), SL(4), SR(5)
 * 7.1 Layout: L(0), R(1), C(2), LFE(3), SL(4), SR(5), BL(6), BR(7)
 *
 * @internal Not called from the production UI.
 */
export function setSurroundChannel(idx: number): void {
  // Validate channel index (0-7 for 7.1 surround)
  if (!Number.isFinite(idx) || idx < 0 || idx > 7) {
    log.warn(`[Surround] Invalid channel index: ${idx}`);
    return;
  }
  idx = Math.floor(idx);
  setState('audio.surroundChannelIndex', idx);

  const isSurround = getState('audio.isSurroundMode');
  if (!isSurround) return;

  if (!getMasterGain()) return;

  const lowPass = getGlobalLowPass();
  const subFreq = getState('audio.subFreq');

  try {
    // LowPass for LFE channel; ramping avoids clicks on the active signal path.
    if (lowPass) {
      const fullRange = getFullRangeFrequency(lowPass.context.sampleRate);
      rampParam(lowPass.frequency, idx === 3 ? subFreq : fullRange, RAMP_TIME_FAST);
    }

    // Force output to Dual Mono
    rampRoleRoute(STEREO_ROUTE);

    const names = [
      'Front Left (L)',
      'Front Right (R)',
      'Center (Dialog)',
      'LFE (Sub)',
      'Side Left',
      'Side Right',
      'Rear Left (Back)',
      'Rear Right (Back)',
    ];
    log.info(`[Surround] Channel set: ${names[idx]}`);

    // Sync VirtualBass / LowPass / Preamp compensation to surround routing
    applySettingsAsync();
  } catch (e) {
    log.warn('[Surround] setSurroundChannel error:', e);
  }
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
// demo is the demo's own; surround mode keeps the stereo output route. The
// effects handler of the same event sets the role's low-pass.
bus.on('audio:ready', () => {
  if (!getState('audio.isSurroundMode')) {
    rampRoleRoute(getRoleRoute(getState('audio.channelMode')));
  }
});
