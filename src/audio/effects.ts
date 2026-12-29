/**
 * MUSIXQUARE — Audio Effects (Native Web Audio API)
 *
 * Manages: Reverb (wet/dry + damping), 5-band EQ, Virtual Bass,
 * Stereo Width, Preamp gain compensation.
 */

import { log } from '../core/log.ts';
import { bus } from '../core/events.ts';
import { t } from '../i18n/index.ts';
import { getState, setState } from '../core/state.ts';
import { MSG } from '../core/constants.ts';
import { clearManagedTimer, setManagedTimer } from '../core/timers.ts';
import {
  createDefaultRoomEffectsState,
  parseRoomEffectsState,
  type RoomEffectsState,
} from '../core/room-effects.ts';
import { registerHandlers, verifyOperator } from '../network/protocol.ts';
import { broadcast } from '../network/peer.ts';
import { broadcastExcept } from '../network/peer-state.ts';
import { HOST_SILENCE_MS } from '../network/host-presence.ts';
import { rebaseRoomSettings } from '../pro-room/effects-reconciliation.ts';
import { RoomSettingsEdits, type ChosenRoomSettings } from './room-settings-edits.ts';
import type { DataConnection, AnyProtocolMsg, RoomSettingsSyncState } from '../types/index.ts';
import {
  applyMasterVolume,
  buildReverbImpulse,
  gateEffectInput,
  getMasterGain,
  getRvbPreDelay,
  getRvbLowCut,
  getRvbHighCut,
  getRvbCrossFade,
  getEqNodes,
  getPreamp,
  getWidener,
  getGlobalLowPass,
  getVbGain,
  getExciterGain,
  EXCITER_TAP,
  REVERB_TAP,
  VIRTUAL_BASS_TAP,
} from './engine.ts';
import { rampParam, setCrossFade, getFullRangeFrequency, clampFilterFrequency } from './helpers.ts';
import { showToast } from '../ui/toast.ts';
import { hasRoomCapability } from '../rooms/authority.ts';
import { showRoomCapabilityRequired } from '../rooms/permission-feedback.ts';
import {
  EQ_PRESETS,
  RAMP_TIME,
  SUB_FREQ_MIN,
  SUB_FREQ_MAX,
  REVERB_DEFAULT_DECAY,
  REVERB_DEFAULT_PREDELAY,
  REVERB_LOWCUT_BASE,
  REVERB_LOWCUT_FACTOR,
  REVERB_HIGHCUT_BASE,
  REVERB_HIGHCUT_FACTOR,
  REVERB_PRESETS,
  STEREO_NARROW_BASE,
  STEREO_NARROW_SCALE,
  STEREO_WIDE_FLOOR,
  STEREO_WIDE_MIDDLE_WIDTH,
  EXCITER_MIX_GAIN,
} from './constants.ts';

// ─── Apply All Settings ────────────────────────────────────────────

/** Preamp gain that levels a stereo width; the neutral width 1 needs none. */
function getStereoWidthCompensation(width: number): number {
  const slope = STEREO_NARROW_BASE + STEREO_NARROW_SCALE * width;
  if (width < 1) return slope;
  return width > 1 ? Math.max(STEREO_WIDE_FLOOR, 1 / slope) : 1;
}

/** Apply settings without exposing a rejected promise to synchronous callers. */
export function applySettingsAsync(deferReverbImpulse = false): void {
  applySettings(deferReverbImpulse).catch((e) => log.warn('[Effects] applySettings failed:', e));
}

export async function applySettings(deferReverbImpulse = false): Promise<void> {
  if (!getMasterGain()) return;

  const reverbMix = getState('audio.reverbMix');
  const reverbPreDelay = getState('audio.reverbPreDelay');
  const reverbLowCut = getState('audio.reverbLowCut');
  const reverbHighCut = getState('audio.reverbHighCut');
  const stereoWidth = getState('audio.stereoWidth');
  const virtualBass = getState('audio.virtualBass');
  const exciterOn = getState('audio.exciter');
  const eqValues = getState('audio.eqValues');
  const userPreampGain = getState('audio.userPreampGain');
  const channelMode = getState('audio.channelMode');
  const isSurroundMode = getState('audio.isSurroundMode');
  const surroundChannelIndex = getState('audio.surroundChannelIndex');
  const subFreq = getState('audio.subFreq');

  // Reverb pre-delay is a DelayNode, so a change applies instantly without
  // rebuilding the impulse.
  const preDelay = getRvbPreDelay();
  if (preDelay) rampParam(preDelay.delayTime, reverbPreDelay, 0);

  // Reverb damping filters
  const rlc = getRvbLowCut();
  if (rlc) {
    const lFreq =
      REVERB_LOWCUT_BASE *
      Math.pow(REVERB_LOWCUT_FACTOR, Math.max(0, Math.min(100, reverbLowCut)) / 100);
    rampParam(rlc.frequency, lFreq, RAMP_TIME);
  }
  const rhc = getRvbHighCut();
  if (rhc) {
    const hFreqRaw =
      REVERB_HIGHCUT_BASE *
      Math.pow(REVERB_HIGHCUT_FACTOR, Math.max(0, Math.min(100, reverbHighCut)) / 100);
    const hFreq =
      reverbHighCut <= 0
        ? getFullRangeFrequency(rhc.context.sampleRate)
        : clampFilterFrequency(hFreqRaw, rhc.context.sampleRate);
    rampParam(rhc.frequency, hFreq, RAMP_TIME);
  }

  // EQ Sync
  const nodes = getEqNodes();
  if (nodes && nodes.length > 0 && eqValues) {
    nodes.forEach((node, i) => {
      if (!node?.gain) return;
      const raw = eqValues[i] ?? 0;
      const clamped = Math.max(-12, Math.min(12, raw));
      // Its value may equal the target now while an earlier ramp still leads
      // elsewhere, so every apply schedules the band anew.
      rampParam(node.gain, clamped, RAMP_TIME);
    });
  }

  // Stereo Width & Gain Compensation
  let compensation = 1.0;
  const wid = getWidener();
  if (wid) {
    compensation = getStereoWidthCompensation(stereoWidth);
    // A mono track and the Bass role are middle only, so a very large width
    // must not take the middle away. The preamp lowers it too: divide by that.
    const wideMiddle =
      (1 - STEREO_WIDE_MIDDLE_WIDTH * 0.5) * getStereoWidthCompensation(STEREO_WIDE_MIDDLE_WIDTH);
    wid.setWidth(stereoWidth * 0.5, RAMP_TIME, wideMiddle / compensation);
  }

  // Preamp
  const pre = getPreamp();
  if (pre) rampParam(pre.gain, userPreampGain * compensation, RAMP_TIME);

  // Virtual Bass. A reconnected input starts while the gain is still 0; the
  // ramp waits a few ms so the filters' and compressors' onset stays masked.
  const isWooferRole = channelMode === 2 || (isSurroundMode && surroundChannelIndex === 3);
  const vbg = getVbGain();
  if (vbg) {
    const targetGain = isWooferRole ? 0 : virtualBass;
    const onsetDelay = gateEffectInput(VIRTUAL_BASS_TAP, targetGain);
    rampParam(vbg.gain, targetGain, RAMP_TIME, onsetDelay);
  }

  // Harmonic Exciter (toggle-only)
  // Suppress on the woofer role — the saturator's harmonics live above
  // 6 kHz, which the woofer's lowpass would chop out anyway. A zero gain
  // alone still renders the WaveShaper; the CPU saving for the device that
  // needs the most headroom for the sub-bass band comes from the input gate,
  // which disconnects the chain once that gain is silent.
  const exg = getExciterGain();
  if (exg) {
    const targetExGain = !isWooferRole && exciterOn ? EXCITER_MIX_GAIN : 0;
    const onsetDelay = gateEffectInput(EXCITER_TAP, targetExGain);
    rampParam(exg.gain, targetExGain, RAMP_TIME, onsetDelay);
  }

  // Global LowPass
  const lp = getGlobalLowPass();
  if (lp) {
    const fullRange = getFullRangeFrequency(lp.context.sampleRate);
    rampParam(lp.frequency, isWooferRole ? subFreq : fullRange, RAMP_TIME);
  }

  // Master Volume
  applyMasterVolume(RAMP_TIME);

  // Reverb Mix (CrossFade), last so an impulse failure cannot block the
  // settings above. An audible mix first builds the impulse for the current
  // decay, then reconnects the reverb input, and only then starts the
  // crossfade ramp, at once: the convolver's output starts from silence, so
  // it needs no onset delay. Mix 0 disconnects the input once the ramp is
  // silent.
  const crossFade = getRvbCrossFade();
  if (crossFade) {
    gateEffectInput(REVERB_TAP, reverbMix, refreshReverbImpulse);
    setCrossFade(crossFade, reverbMix, RAMP_TIME);
  }

  // Decay previews arrive at pointer-event cadence. Mix, damping, EQ, and
  // every other cheap AudioParam above still apply immediately, while the
  // expensive rebuild of an audible impulse is coalesced. The slider's final
  // `change` event calls the non-deferred path and commits the exact value.
  if (deferReverbImpulse) scheduleReverbImpulseRefresh();
  else {
    clearManagedTimer(REVERB_IR_REFRESH_TIMER);
    refreshReverbImpulse();
  }
}

const REVERB_IR_REFRESH_TIMER = 'audio-reverb-ir-refresh';
const REVERB_IR_COALESCE_MS = 140;

// At mix 0 the reverb input is disconnected, so a decay change only leaves
// the impulse stale; the reverb rebuilds it before its input reconnects.
function refreshReverbImpulse(): void {
  if (getState('audio.reverbMix') > 0) buildReverbImpulse(getState('audio.reverbDecay'));
}

function scheduleReverbImpulseRefresh(): void {
  setManagedTimer(REVERB_IR_REFRESH_TIMER, refreshReverbImpulse, REVERB_IR_COALESCE_MS);
}

// ─── Reverb Controls ───────────────────────────────────────────────

function setReverbParam(
  param: string,
  val: number,
  skipApply = false,
  deferReverbImpulse = false,
): void {
  const v = Number(val);
  if (!Number.isFinite(v)) return;

  switch (param) {
    case 'mix':
      setState('audio.reverbMix', Math.max(0, Math.min(1, v / 100)));
      break;
    case 'decay':
      setState('audio.reverbDecay', Math.max(0.1, Math.min(10, v)));
      break;
    case 'predelay':
      setState('audio.reverbPreDelay', Math.max(0, Math.min(1, v)));
      break;
    case 'lowcut':
      setState('audio.reverbLowCut', Math.max(0, Math.min(100, v)));
      break;
    case 'highcut':
      setState('audio.reverbHighCut', Math.max(0, Math.min(100, v)));
      break;
  }

  if (!skipApply) applySettingsAsync(deferReverbImpulse);
}

function resetReverb(): void {
  setReverbParam('mix', 0, true);
  setReverbParam('decay', REVERB_DEFAULT_DECAY, true);
  setReverbParam('predelay', REVERB_DEFAULT_PREDELAY, true);
  setReverbParam('lowcut', 0, true);
  setReverbParam('highcut', 0, true);
  applySettingsAsync();
}

/** Apply a reverb preset chosen on this device. */
function applyReverbType(type: string): void {
  switch (type) {
    case 'off':
      resetReverb();
      bus.emit('ui:sync-reverb-preset', 'off');
      return;
    case 'studio': {
      const p = REVERB_PRESETS.studio;
      setState('audio.reverbMix', p.mix);
      setState('audio.reverbDecay', p.decay);
      setState('audio.reverbPreDelay', p.preDelay);
      setState('audio.reverbLowCut', p.lowCut);
      setState('audio.reverbHighCut', p.highCut);
      break;
    }
    case 'arena': {
      const p = REVERB_PRESETS.arena;
      setState('audio.reverbMix', p.mix);
      setState('audio.reverbDecay', p.decay);
      setState('audio.reverbPreDelay', p.preDelay);
      setState('audio.reverbLowCut', p.lowCut);
      setState('audio.reverbHighCut', p.highCut);
      break;
    }
    default:
      return;
  }
  applySettingsAsync();
  bus.emit('ui:sync-reverb-preset', type);
}

// ─── EQ Controls ───────────────────────────────────────────────────

function setEQ(idx: number, val: number): void {
  const bandIdx = Math.floor(Number(idx));
  const bandVal = Number(val);
  if (!Number.isFinite(bandIdx) || !Number.isFinite(bandVal)) return;

  const eqValues = getState('audio.eqValues');
  if (!eqValues || bandIdx < 0 || bandIdx >= eqValues.length) return;

  const clamped = Math.max(-12, Math.min(12, bandVal));
  const newValues = [...eqValues];
  newValues[bandIdx] = clamped;
  setState('audio.eqValues', newValues);

  const eqNodes = getEqNodes();
  if (eqNodes?.[bandIdx]) {
    rampParam(eqNodes[bandIdx].gain, clamped, RAMP_TIME);
  }

  bus.emit('ui:sync-eq-band', bandIdx, clamped);
}

/** Apply a complete user-selected preset as one state change and one publish. */
export function setEQPreset(bands: readonly number[]): boolean {
  if (bands.length !== 5 || bands.some((value) => !Number.isFinite(value))) return false;
  if (!canAdjustLocalRoomEffects()) {
    rejectSynchronizedRoomEffectsControl();
    return false;
  }
  const values = bands.map((value) => Math.max(-12, Math.min(12, value)));
  setState('audio.eqValues', values);
  const eqNodes = getEqNodes();
  values.forEach((value, band) => {
    if (eqNodes?.[band]) rampParam(eqNodes[band].gain, value, RAMP_TIME);
    bus.emit('ui:sync-eq-band', band, value);
  });
  publishRoomEffectsEdit(['equalizer']);
  return true;
}

export function resetEQ(): void {
  const eqNodes = getEqNodes();
  const count = eqNodes?.length ? eqNodes.length : 5;
  setState('audio.eqValues', Array(count).fill(0));
  setState('audio.userPreampGain', 1.0);
  eqNodes?.forEach((node) => rampParam(node.gain, 0, RAMP_TIME));
  applySettingsAsync();
}

// ─── Stereo Width ──────────────────────────────────────────────────

function setStereoWidth(val: number): void {
  const v = Number(val);
  if (!Number.isFinite(v)) return;
  setState('audio.stereoWidth', Math.max(0, Math.min(2, v / 100)));
  applySettingsAsync();
}

export function resetStereoWidth(): void {
  setStereoWidth(100);
}

// ─── Virtual Bass ──────────────────────────────────────────────────

function setVirtualBass(val: number): void {
  const v = Number(val);
  if (!Number.isFinite(v)) return;
  setState('audio.virtualBass', Math.max(0, Math.min(1, v / 100)));
  applySettingsAsync();
}

export function resetVirtualBass(): void {
  setVirtualBass(0);
}

/** The preset whose values these are: 'off', a named one, or 'advanced'. */
export function detectRoomReverbPreset(state: RoomEffectsState['reverb']): string {
  if (state.mixPercent === 0 && state.lowCutPercent === 0 && state.highCutPercent === 0) {
    return 'off';
  }
  // Slider values and percentages can carry a rounding drift.
  const near = (left: number, right: number) => Math.abs(left - right) < 0.01;
  for (const [name, preset] of Object.entries(REVERB_PRESETS)) {
    if (
      near(state.mixPercent, preset.mix * 100) &&
      near(state.decaySeconds, preset.decay) &&
      near(state.preDelaySeconds, preset.preDelay) &&
      near(state.lowCutPercent, preset.lowCut) &&
      near(state.highCutPercent, preset.highCut)
    ) {
      return name;
    }
  }
  return 'advanced';
}

/** The preset whose band gains these are: 'off', a named one, or 'advanced'. */
export function detectRoomEqPreset(bands: readonly number[]): string {
  if (bands.every((band) => band === 0)) return 'off';
  for (const [name, preset] of Object.entries(EQ_PRESETS)) {
    if (preset.every((band, index) => band === bands[index])) return name;
  }
  return 'advanced';
}

/** Capture only room-wide DSP values. Device-local routing and sync stay out. */
export function captureRoomEffectsState(): RoomEffectsState {
  const candidate = {
    reverb: {
      mixPercent: getState('audio.reverbMix') * 100,
      decaySeconds: getState('audio.reverbDecay'),
      preDelaySeconds: getState('audio.reverbPreDelay'),
      lowCutPercent: getState('audio.reverbLowCut'),
      highCutPercent: getState('audio.reverbHighCut'),
    },
    equalizer: { bandsDb: [...getState('audio.eqValues')] },
    virtualBass: { strengthPercent: getState('audio.virtualBass') * 100 },
    virtualSurround: { widthPercent: getState('audio.stereoWidth') * 100 },
    virtualTreble: { enabled: getState('audio.exciter') },
  };
  return parseRoomEffectsState(candidate) ?? createDefaultRoomEffectsState();
}

const SETTINGS_SYNC_STORAGE_KEY = 'musixquare-settings-sync';

interface SettingsAuthorityCache {
  roomKey: string;
  epoch: number;
  sequence: number;
  settings: RoomSettingsSyncState;
}

let settingsAuthorityCache: SettingsAuthorityCache | null = null;

// Cached authority can arrive while synchronization is OFF. Keep the applied
// authority separate so a local rollback is superseded only by room settings
// that actually took ownership of this device's effects.
type AppliedRoomEffectsAuthority = Readonly<{
  roomKey: string;
  effects: RoomEffectsState;
}>;
let appliedRoomEffectsAuthority: AppliedRoomEffectsAuthority | null = null;

/** Stable identity until a canonical settings application/commit supersedes it. */
export function getAppliedRoomEffectsAuthority(): AppliedRoomEffectsAuthority | null {
  return appliedRoomEffectsAuthority?.roomKey === currentSettingsRoomKey()
    ? appliedRoomEffectsAuthority
    : null;
}

function rememberAppliedRoomEffectsAuthority(effects: RoomEffectsState): void {
  appliedRoomEffectsAuthority = { roomKey: currentSettingsRoomKey(), effects };
}

interface PendingStandardSettingsPublish {
  roomKey: string;
  settings: RoomSettingsSyncState;
}

const settingsEdits = new RoomSettingsEdits();
const SETTINGS_EDIT_ANSWER_TIMER = 'settings-edit-answer';

/** Send an administrator's change to the host of this Standard room. */
function sendSettingsEdit(
  hostConn: DataConnection,
  settings: RoomSettingsSyncState,
  chosen: ChosenRoomSettings,
): void {
  const frame = { type: MSG.PUBLISH_SETTINGS_SYNC_SNAPSHOT, version: 1 as const, settings };
  if (!getState('network.hostTakesSettingsEdits')) {
    hostConn.send(frame);
    settingsEdits.follow(settings);
    return;
  }
  const edit = settingsEdits.send(settings, chosen);
  // A change the host dropped is never answered: show what the room has.
  setManagedTimer(
    SETTINGS_EDIT_ANSWER_TIMER,
    () => {
      settingsEdits.forgetUnanswered();
      applySettingsSyncState(ensureSettingsAuthorityCache().settings, { keepOwnEdits: true });
    },
    HOST_SILENCE_MS,
  );
  hostConn.send({ ...frame, ...edit });
}

/** The next settings of the room replace every change of this device. */
function forgetSettingsEdits(): void {
  clearManagedTimer(SETTINGS_EDIT_ANSWER_TIMER);
  settingsEdits.follow(captureRoomSettingsSyncState());
}

let pendingStandardSettingsPublish: PendingStandardSettingsPublish | null = null;
let pendingStandardSettingsRequestRoomKey: string | null = null;
let standardSettingsNotificationReady = false;

/** @internal Focused protocol tests only. */
export function resetSettingsSyncAuthorityForTests(): void {
  resetSettingsChangeFeedback();
  settingsAuthorityCache = null;
  appliedRoomEffectsAuthority = null;
  pendingStandardSettingsPublish = null;
  pendingStandardSettingsRequestRoomKey = null;
  settingsEdits.follow(captureRoomSettingsSyncState());
}

function currentSettingsRoomKey(): string {
  const context = getState('room.context');
  const roomId =
    context.roomId || getState('network.sessionCode') || getState('network.lastJoinCode') || 'idle';
  return `${context.kind}:${roomId}`;
}

function currentSettingsEpoch(): number {
  const epoch = getState('room.context').epoch;
  return Number.isSafeInteger(epoch) && epoch >= 0 ? epoch : 0;
}

/** Cancel feedback when a session, connection or settings-sync baseline ends. */
export function cancelSettingsChangeNotification(): void {
  clearManagedTimer('settings-change-toast');
}

function resetSettingsChangeFeedback(): void {
  standardSettingsNotificationReady = false;
  cancelSettingsChangeNotification();
}

function notifyRemoteSettingsChange(): void {
  if (!getState('setup.sessionStarted') || !isSettingsSyncEnabled()) return;
  const roomKey = currentSettingsRoomKey();
  setManagedTimer(
    'settings-change-toast',
    () => {
      if (
        getState('setup.sessionStarted') &&
        isSettingsSyncEnabled() &&
        currentSettingsRoomKey() === roomKey
      ) {
        showToast(t('toast.host_changed_setting'));
      }
    },
    300,
  );
}

function hasRetainedStandardSettingsAuthority(): boolean {
  if (
    getState('room.context').kind !== 'standard' ||
    getState('network.appRole') !== 'guest' ||
    !getState('network.isOperator')
  ) {
    return false;
  }
  return getState('network.standardRoomCapabilities')?.includes('effects.control') === true;
}

function hasPendingStandardSettingsIntent(): boolean {
  return (
    pendingStandardSettingsPublish?.roomKey === currentSettingsRoomKey() &&
    hasRetainedStandardSettingsAuthority()
  );
}

function rememberPendingStandardSettingsPublish(settings: RoomSettingsSyncState): void {
  pendingStandardSettingsPublish = {
    roomKey: currentSettingsRoomKey(),
    settings: parseSettingsSyncState(settings)!,
  };
}

function clearPendingStandardSettingsPublish(): void {
  pendingStandardSettingsPublish = null;
}

function rememberPendingStandardSettingsRequest(): void {
  pendingStandardSettingsRequestRoomKey = currentSettingsRoomKey();
}

function clearPendingStandardSettingsRequest(): void {
  pendingStandardSettingsRequestRoomKey = null;
}

function flushPendingStandardSettingsRequest(): boolean {
  if (!pendingStandardSettingsRequestRoomKey) return false;
  if (
    !isSettingsSyncEnabled() ||
    !getState('setup.sessionStarted') ||
    getState('room.context').kind !== 'standard' ||
    pendingStandardSettingsRequestRoomKey !== currentSettingsRoomKey()
  ) {
    clearPendingStandardSettingsRequest();
    return false;
  }
  const hostConn = getState('network.hostConn');
  if (!hostConn?.open || getState('network.isConnecting')) return false;
  try {
    hostConn.send({ type: MSG.REQUEST_SETTINGS_SYNC_SNAPSHOT, version: 1 });
    clearPendingStandardSettingsRequest();
    return true;
  } catch {
    return false;
  }
}

function flushPendingStandardSettingsPublish(): boolean {
  const pending = pendingStandardSettingsPublish;
  if (!pending) return false;
  if (
    !isSettingsSyncEnabled() ||
    !getState('setup.sessionStarted') ||
    getState('room.context').kind !== 'standard' ||
    pending.roomKey !== currentSettingsRoomKey()
  ) {
    clearPendingStandardSettingsPublish();
    return false;
  }
  const hostConn = getState('network.hostConn');
  if (
    !hostConn?.open ||
    getState('network.isConnecting') ||
    !getState('network.isOperator') ||
    getState('network.standardRoomCapabilities')?.includes('effects.control') !== true
  ) {
    return false;
  }
  try {
    sendSettingsEdit(hostConn, pending.settings, 'all');
    clearPendingStandardSettingsPublish();
    return true;
  } catch {
    return false;
  }
}

function usesStandardSettingsSyncTransport(): boolean {
  return getState('room.context').kind === 'standard';
}

function parseSettingsSyncState(value: unknown): RoomSettingsSyncState | null {
  if (!value || typeof value !== 'object') return null;
  const candidate = value as Partial<RoomSettingsSyncState>;
  const masterVolume = Number(candidate.masterVolume);
  const effects = parseRoomEffectsState(candidate.effects);
  if (!Number.isFinite(masterVolume) || masterVolume < 0 || masterVolume > 1 || !effects)
    return null;
  return { masterVolume, effects };
}

/** Capture the complete room-followed surface as one atomic payload. */
export function captureRoomSettingsSyncState(): RoomSettingsSyncState {
  return {
    masterVolume: Math.max(0, Math.min(1, getState('audio.masterVolume'))),
    effects: captureRoomEffectsState(),
  };
}

function ensureSettingsAuthorityCache(): SettingsAuthorityCache {
  const roomKey = currentSettingsRoomKey();
  const epoch = currentSettingsEpoch();
  if (!settingsAuthorityCache || settingsAuthorityCache.roomKey !== roomKey) {
    settingsAuthorityCache = {
      roomKey,
      epoch,
      // A follower has not accepted authority yet. The -1 sentinel lets the
      // coordinator's valid sequence 0 bootstrap outrank divergent local defaults.
      sequence: getState('network.hostConn') ? -1 : 0,
      settings: isSettingsSyncEnabled()
        ? captureRoomSettingsSyncState()
        : { masterVolume: 1, effects: createDefaultRoomEffectsState() },
    };
  } else if (settingsAuthorityCache.epoch !== epoch && !getState('network.hostConn')) {
    // A new coordinator epoch keeps the last accepted authority values but
    // starts a fresh sequence domain. This prevents stale previous-coordinator
    // packets from outranking the new relay.
    settingsAuthorityCache = {
      ...settingsAuthorityCache,
      epoch,
      sequence: 0,
    };
  }
  return settingsAuthorityCache;
}

function seedSettingsAuthorityForSession(): void {
  const isFollower = !!getState('network.hostConn');
  settingsAuthorityCache = {
    roomKey: currentSettingsRoomKey(),
    epoch: currentSettingsEpoch(),
    sequence: isFollower ? -1 : 0,
    settings: isSettingsSyncEnabled()
      ? captureRoomSettingsSyncState()
      : { masterVolume: 1, effects: createDefaultRoomEffectsState() },
  };
}

export function isSettingsSyncEnabled(): boolean {
  return getState('audio.settingsSyncEnabled');
}

/** Host in standard rooms; explicit effects controllers in PRO rooms. */
export function canPublishSynchronizedSettings(): boolean {
  if (!getState('setup.sessionStarted')) return false;
  const context = getState('room.context');
  if (context.kind === 'standard' && getState('network.appRole') === 'host') return true;
  return hasRoomCapability('effects.control');
}

/**
 * Followers with synchronization enabled cannot manufacture a competing
 * local volume. Controllers remain editable because their commit becomes the
 * newest canonical room snapshot.
 */
export function isSynchronizedVolumeLocked(): boolean {
  return (
    isSettingsSyncEnabled() && getState('setup.sessionStarted') && !canPublishSynchronizedSettings()
  );
}

function applySettingsSyncState(
  value: RoomSettingsSyncState,
  options: { notifyRemoteChange?: boolean; keepOwnEdits?: boolean } = {},
): boolean {
  const { notifyRemoteChange = false } = options;
  const roomSettings = parseSettingsSyncState(value);
  if (!roomSettings) return false;
  let settings = roomSettings;
  if (options.keepOwnEdits && canPublishSynchronizedSettings()) {
    settings = settingsEdits.rebase(captureRoomSettingsSyncState(), roomSettings);
  } else settingsEdits.follow(roomSettings);
  const before = notifyRemoteChange ? JSON.stringify(captureRoomSettingsSyncState()) : null;
  bus.emit('audio:set-volume', settings.masterVolume);
  // The audio engine normally commits this state in its event handler. Keep
  // the authority projection deterministic during early bootstrap/tests where
  // the engine listener is not mounted yet.
  if (getState('audio.masterVolume') !== settings.masterVolume) {
    setState('audio.masterVolume', settings.masterVolume);
  }
  const applied = applyRoomEffectsState(settings.effects);
  if (applied) rememberAppliedRoomEffectsAuthority(roomSettings.effects);
  if (applied && notifyRemoteChange && before !== JSON.stringify(captureRoomSettingsSyncState())) {
    notifyRemoteSettingsChange();
  }
  return applied;
}

/**
 * Merge the PRO service's canonical DSP state into the local authority cache.
 * OFF devices retain it for a future opt-in without changing their audio.
 */
export function acceptCanonicalRoomSettings(
  effectsValue: RoomEffectsState,
  masterVolumeValue?: number,
  options: { notifyRemoteChange?: boolean } = {},
): boolean {
  const effects = parseRoomEffectsState(effectsValue);
  const masterVolume = masterVolumeValue === undefined ? undefined : Number(masterVolumeValue);
  if (
    !effects ||
    (masterVolume !== undefined &&
      (!Number.isFinite(masterVolume) || masterVolume < 0 || masterVolume > 1))
  ) {
    return false;
  }
  const cached = ensureSettingsAuthorityCache();
  const settings = {
    effects,
    masterVolume: masterVolume ?? cached.settings.masterVolume,
  };
  settingsAuthorityCache = {
    ...cached,
    settings,
  };
  return !isSettingsSyncEnabled() || applySettingsSyncState(settings, options);
}

function sendAuthoritySnapshot(conn: DataConnection, bootstrap = false): void {
  if (!conn?.open) return;
  const cached = ensureSettingsAuthorityCache();
  conn.send({
    type: MSG.SETTINGS_SYNC_SNAPSHOT,
    version: 1,
    epoch: cached.epoch,
    sequence: cached.sequence,
    settings: cached.settings,
    ...(bootstrap ? { _bootstrap: true as const } : {}),
  });
}

function commitCoordinatorSettingsAuthority(
  settingsValue: RoomSettingsSyncState,
  applyLocally: boolean,
  sourceConnection?: DataConnection,
  editId?: number,
): boolean {
  const settings = parseSettingsSyncState(settingsValue);
  if (!settings) return false;
  const cached = ensureSettingsAuthorityCache();
  const epoch = currentSettingsEpoch();
  const sequence = cached.epoch === epoch ? cached.sequence + 1 : 1;
  if (!Number.isSafeInteger(sequence)) return false;
  settingsAuthorityCache = {
    roomKey: currentSettingsRoomKey(),
    epoch,
    sequence,
    settings,
  };
  if (
    applyLocally &&
    !applySettingsSyncState(settings, {
      notifyRemoteChange: !!sourceConnection,
      keepOwnEdits: true,
    })
  ) {
    return false;
  }
  // The coordinator's own publish already applied the local edit before
  // committing authority. It owns rollback just like an accepted remote edit.
  if (!applyLocally && isSettingsSyncEnabled()) {
    rememberAppliedRoomEffectsAuthority(settings.effects);
    settingsEdits.follow(settings);
  }
  const snapshot: AnyProtocolMsg = {
    type: MSG.SETTINGS_SYNC_SNAPSHOT,
    version: 1,
    epoch,
    sequence,
    settings,
  };
  if (sourceConnection) {
    broadcastExcept(sourceConnection.peer, snapshot);
    // The controller still needs its sequenced acknowledgement. Reuse the
    // existing silent-frame flag so even an older local edit echoed after a
    // newer edit cannot be mistaken for someone else's change. Its edit id
    // keeps that older answer off the newer edit.
    try {
      if (sourceConnection.open) {
        sourceConnection.send({
          ...snapshot,
          _bootstrap: true,
          ...(editId === undefined ? {} : { editId }),
        });
      }
    } catch (error) {
      log.warn('[Effects] Settings acknowledgement send failed:', error);
    }
  } else broadcast(snapshot);
  return true;
}

/**
 * Publish this controller's settings. The host's own local state is complete;
 * an administrator's frame also names the fields that it changed or chose, so
 * the host keeps what somebody else changed meanwhile. An opt-in takes over
 * them all.
 */
function publishLocalSettingsAuthority(chosen: ChosenRoomSettings = []): boolean {
  if (!isSettingsSyncEnabled()) return false;
  // PRO rooms use the Durable Object settings-sync resource exclusively.
  // The runtime observes this same local mutation and performs the CAS PUT.
  if (!usesStandardSettingsSyncTransport()) return canPublishSynchronizedSettings();
  // An explicit local publish always supersedes a snapshot retained while the
  // host connection was closed. RTC can become open before peer-connected and
  // the definitive authority projection arrive; flushing first in that window
  // would send the older takeover and silently lose this newest UI edit.
  if (pendingStandardSettingsPublish && hasRetainedStandardSettingsAuthority()) {
    rememberPendingStandardSettingsPublish(captureRoomSettingsSyncState());
  }
  if (getState('network.hostConn') && getState('network.isConnecting')) {
    if (hasRetainedStandardSettingsAuthority()) {
      rememberPendingStandardSettingsPublish(captureRoomSettingsSyncState());
    }
    return false;
  }
  if (flushPendingStandardSettingsPublish()) return true;
  if (!canPublishSynchronizedSettings()) {
    if (hasRetainedStandardSettingsAuthority()) {
      rememberPendingStandardSettingsPublish(captureRoomSettingsSyncState());
    }
    return false;
  }
  const settings = captureRoomSettingsSyncState();
  const hostConn = getState('network.hostConn');
  if (hostConn) {
    if (!hostConn.open) {
      rememberPendingStandardSettingsPublish(settings);
      return false;
    }
    try {
      sendSettingsEdit(hostConn, settings, chosen);
      clearPendingStandardSettingsPublish();
      return true;
    } catch {
      // `open` can remain true while the data channel is already closing.
      // Preserve the exact latest takeover for the replacement connection.
      rememberPendingStandardSettingsPublish(settings);
      return false;
    }
  }
  return commitCoordinatorSettingsAuthority(settings, false);
}

function requestCanonicalSettingsAuthority(): void {
  // PRO followers refresh through the server invalidation/runtime path.
  if (!usesStandardSettingsSyncTransport()) return;
  const hostConn = getState('network.hostConn');
  if (hostConn) {
    rememberPendingStandardSettingsRequest();
    if (flushPendingStandardSettingsRequest()) return;
    // Re-apply the last accepted baseline while the replacement channel is
    // pending so an OFF follower's divergent local values do not remain live.
    applySettingsSyncState(ensureSettingsAuthorityCache().settings);
    return;
  }
  // A non-controller coordinator has no upstream relay. Rejoin the last
  // canonical values it retained while OFF without publishing local state.
  clearPendingStandardSettingsRequest();
  const cached = ensureSettingsAuthorityCache();
  applySettingsSyncState(cached.settings);
}

/** Persist and activate the per-device opt-in. Default is ON. */
export function setSettingsSyncEnabled(enabled: boolean): void {
  const normalized = !!enabled;
  const changed = getState('audio.settingsSyncEnabled') !== normalized;
  // Freeze the last canonical value before OFF-local edits can diverge. This
  // also covers a host that disables sync before the first peer arrives.
  if (!normalized && changed && getState('setup.sessionStarted')) {
    ensureSettingsAuthorityCache();
  }
  setState('audio.settingsSyncEnabled', normalized);
  try {
    localStorage.setItem(SETTINGS_SYNC_STORAGE_KEY, normalized ? 'on' : 'off');
  } catch {
    // Private browsing can make localStorage unavailable; state still works.
  }
  // Re-selecting the active chip is not an opt-in transition. PRO treats an
  // actual OFF-to-ON transition as intent to publish the complete local state.
  if (changed) bus.emit('settings-sync:changed', normalized);
  if (!normalized) {
    resetSettingsChangeFeedback();
    clearPendingStandardSettingsPublish();
    clearPendingStandardSettingsRequest();
    forgetSettingsEdits();
    return;
  }
  if (!changed) return;
  if (canPublishSynchronizedSettings()) bus.emit('settings-sync:publish-local', true);
  else if (hasRetainedStandardSettingsAuthority()) {
    rememberPendingStandardSettingsPublish(captureRoomSettingsSyncState());
  } else requestCanonicalSettingsAuthority();
}

function handleSettingsSyncPublishLocal(complete = false): void {
  publishLocalSettingsAuthority(complete ? 'all' : []);
}

function handleSetVirtualEffects(state: {
  bass: boolean;
  treble: boolean;
  surround: boolean;
}): void {
  if (
    !state ||
    typeof state.bass !== 'boolean' ||
    typeof state.treble !== 'boolean' ||
    typeof state.surround !== 'boolean'
  ) {
    return;
  }
  if (!canAdjustLocalRoomEffects()) {
    rejectSynchronizedRoomEffectsControl();
    return;
  }

  const nextWidth = state.surround ? 1.2 : 1;
  const nextBass = state.bass ? 0.6 : 0;
  const changed =
    getState('audio.stereoWidth') !== nextWidth ||
    getState('audio.virtualBass') !== nextBass ||
    getState('audio.exciter') !== state.treble;

  if (changed) {
    setState('audio.stereoWidth', nextWidth);
    setState('audio.virtualBass', nextBass);
    setState('audio.exciter', state.treble);
    applySettingsAsync();
  }

  bus.emit('ui:sync-surround', state.surround);
  bus.emit('ui:sync-vbass', state.bass);
  bus.emit('ui:sync-exciter', state.treble);
  if (changed && isSettingsSyncEnabled()) publishLocalSettingsAuthority();
}

function handleSettingsSyncSessionStarted(started: unknown): void {
  // The host can deliver its bootstrap before the setup success projection.
  // Never overwrite an already-accepted authority snapshot in that ordering.
  if (!started) {
    resetSettingsChangeFeedback();
    settingsAuthorityCache = null;
    appliedRoomEffectsAuthority = null;
    clearPendingStandardSettingsPublish();
    clearPendingStandardSettingsRequest();
    forgetSettingsEdits();
    return;
  }
  if (!settingsAuthorityCache) seedSettingsAuthorityForSession();
  settingsEdits.follow(captureRoomSettingsSyncState());
}

function handleSettingsSyncRoomContextChanged(): void {
  if (settingsAuthorityCache?.roomKey !== currentSettingsRoomKey()) resetSettingsChangeFeedback();
  if (
    pendingStandardSettingsPublish &&
    pendingStandardSettingsPublish.roomKey !== currentSettingsRoomKey()
  ) {
    clearPendingStandardSettingsPublish();
  }
  if (
    pendingStandardSettingsRequestRoomKey &&
    pendingStandardSettingsRequestRoomKey !== currentSettingsRoomKey()
  ) {
    clearPendingStandardSettingsRequest();
  }
  if (
    getState('setup.sessionStarted') &&
    settingsAuthorityCache?.roomKey !== currentSettingsRoomKey()
  ) {
    seedSettingsAuthorityForSession();
    settingsEdits.follow(captureRoomSettingsSyncState());
  }
}

/** Project accepted audio state into controls without audio or authority mutations. */
export function syncRoomEffectsUI(state: RoomEffectsState = captureRoomEffectsState()): void {
  bus.emit('ui:sync-reverb-param', 'mix', state.reverb.mixPercent);
  bus.emit('ui:sync-reverb-param', 'decay', state.reverb.decaySeconds);
  bus.emit('ui:sync-reverb-param', 'predelay', state.reverb.preDelaySeconds);
  bus.emit('ui:sync-reverb-param', 'lowcut', state.reverb.lowCutPercent);
  bus.emit('ui:sync-reverb-param', 'highcut', state.reverb.highCutPercent);
  bus.emit('ui:sync-reverb-preset', detectRoomReverbPreset(state.reverb));
  state.equalizer.bandsDb.forEach((band, index) => bus.emit('ui:sync-eq-band', index, band));
  bus.emit('ui:sync-eq-preset', detectRoomEqPreset(state.equalizer.bandsDb));
  bus.emit('ui:sync-surround', state.virtualSurround.widthPercent > 100);
  bus.emit('ui:sync-vbass', state.virtualBass.strengthPercent > 0);
  bus.emit('ui:sync-exciter', state.virtualTreble.enabled);
}

/** Validate every field before changing any slider, then publish once. */
export function commitRoomEffectsPatch(patch: Record<string, unknown>): boolean {
  if (!canAdjustLocalRoomEffects() || !Object.keys(patch).length) return false;
  const current = captureRoomEffectsState();
  const update: Record<string, unknown> = { ...current, ...patch };
  if ('reverb' in patch) {
    if (
      !patch.reverb ||
      typeof patch.reverb !== 'object' ||
      Array.isArray(patch.reverb) ||
      !Object.keys(patch.reverb).length
    )
      return false;
    update.reverb = { ...current.reverb, ...patch.reverb };
  }
  const state = parseRoomEffectsState(update);
  if (!state || !applyRoomEffectsState(state)) return false;
  // Reverb is the only effect that a patch can name in part.
  publishRoomEffectsEdit(
    Object.keys(patch).flatMap((effect) =>
      effect === 'reverb'
        ? Object.keys(patch.reverb as object).map((param) => `reverb.${param}`)
        : [effect],
    ),
  );
  return true;
}

/**
 * Re-baseline the room-wide DSP graph and settings UI without a change toast.
 * Persisted PRO state and Developer API commands both use this exact path.
 */
function applyRoomEffectsState(value: RoomEffectsState): boolean {
  const state = parseRoomEffectsState(value);
  if (!state) return false;

  setState('audio.reverbMix', state.reverb.mixPercent / 100);
  setState('audio.reverbDecay', state.reverb.decaySeconds);
  setState('audio.reverbPreDelay', state.reverb.preDelaySeconds);
  setState('audio.reverbLowCut', state.reverb.lowCutPercent);
  setState('audio.reverbHighCut', state.reverb.highCutPercent);
  setState('audio.eqValues', [...state.equalizer.bandsDb]);
  setState('audio.stereoWidth', state.virtualSurround.widthPercent / 100);
  setState('audio.virtualBass', state.virtualBass.strengthPercent / 100);
  setState('audio.exciter', state.virtualTreble.enabled);
  applySettingsAsync();
  syncRoomEffectsUI(state);
  return true;
}

// ─── Harmonic Exciter ──────────────────────────────────────────────

function setExciter(on: boolean): void {
  setState('audio.exciter', !!on);
  applySettingsAsync();
}

// ─── Subwoofer Cutoff ──────────────────────────────────────────────

function updateSubFreq(val: number): void {
  const freq = Math.max(SUB_FREQ_MIN, Math.min(SUB_FREQ_MAX, Number(val)));
  if (!Number.isFinite(freq)) return;
  setState('audio.subFreq', freq);
  applySettingsAsync();
}

// ─── Network Broadcast Helpers ───────────────────────────────────

function canControlRoomEffects(): boolean {
  return (
    getState('demo.active') ||
    !getState('setup.sessionStarted') ||
    hasRoomCapability('effects.control')
  );
}

function canAdjustLocalRoomEffects(): boolean {
  return !isSettingsSyncEnabled() || canControlRoomEffects();
}

/** @internal Device-output controls never enter room settings authority. */
function isDeviceLocalEffectType(type: string): boolean {
  return type === 'cutoff';
}

/** Explain the sync-specific authority rule without implying owner-only access. */
function rejectSynchronizedRoomEffectsControl(): void {
  showRoomCapabilityRequired('effects.control');
}

/** Commit a finished room-effect edit as one complete settings snapshot. */
function publishRoomEffectsEdit(chosen?: ChosenRoomSettings): void {
  if (!isSettingsSyncEnabled()) return;
  if (!publishLocalSettingsAuthority(chosen) && canControlRoomEffects()) {
    const hostConn = getState('network.hostConn');
    if (hostConn && !hostConn.open) showToast(t('toast.connection_closing'));
  }
}

const ROOM_REVERB_PARAMS: ReadonlySet<string> = new Set([
  'mix',
  'decay',
  'predelay',
  'lowcut',
  'highcut',
]);

// ─── Bus Event Handlers ─────────────────────────────────────────

bus.on('audio:update-effect', (type, param, value, isPreview) => {
  if (!Number.isFinite(value)) return;
  // Subwoofer cutoff belongs to the per-device output role. It never enters
  // the synchronized room DSP snapshot and must remain locally adjustable.
  if (!isDeviceLocalEffectType(type) && !canAdjustLocalRoomEffects()) {
    if (!isPreview) rejectSynchronizedRoomEffectsControl();
    return;
  }

  switch (type) {
    case 'reverb': {
      const deferImpulse = !!isPreview && param === 'decay';
      setReverbParam(param, value, false, deferImpulse);
      if (!isPreview && ROOM_REVERB_PARAMS.has(param)) publishRoomEffectsEdit();
      break;
    }
    case 'stereo':
      if (param === 'mix') {
        setStereoWidth(value);
        if (!isPreview) publishRoomEffectsEdit();
      }
      break;
    case 'vbass':
      if (param === 'mix') {
        setVirtualBass(value);
        if (!isPreview) publishRoomEffectsEdit();
      }
      break;
    case 'exciter':
      // value: 0 (off) | 1 (on). Toggle-only, no mid-range like vbass.
      if (param === 'mix') {
        const on = value > 0;
        setExciter(on);
        if (!isPreview) publishRoomEffectsEdit();
      }
      break;
    case 'cutoff':
      if (param === 'value') updateSubFreq(value);
      break;
    default:
      log.warn('[Effects] Unknown effect type:', type);
  }
});

bus.on('audio:set-eq', (band, value, isPreview) => {
  if (!Number.isFinite(band) || !Number.isFinite(value)) return;
  if (!canAdjustLocalRoomEffects()) {
    if (!isPreview) rejectSynchronizedRoomEffectsControl();
    return;
  }
  setEQ(band, value);
  if (!isPreview) publishRoomEffectsEdit();
});

bus.on('audio:reverb-type-change', (type: string) => {
  if (!canAdjustLocalRoomEffects()) {
    rejectSynchronizedRoomEffectsControl();
    return;
  }
  applyReverbType(type);
  publishRoomEffectsEdit(['reverb']);
});

bus.on('audio:reset-eq', () => {
  if (!canAdjustLocalRoomEffects()) {
    rejectSynchronizedRoomEffectsControl();
    return;
  }
  resetEQ();
  if (isSettingsSyncEnabled()) publishLocalSettingsAuthority(['equalizer']);
});

bus.on('audio:ready', () => {
  log.info('[Effects] Audio ready: applying default settings');
  applySettingsAsync();
});

/**
 * Send the complete settings snapshot (volume and every room DSP value) to one
 * peer. `_bootstrap: true` suppresses the receiver's "settings were changed"
 * toast: a snapshot is a re-baseline, not a change.
 */
function sendEffectsSnapshot(conn: DataConnection): void {
  try {
    sendAuthoritySnapshot(conn, true);
    log.debug('[Effects] Sent synchronized settings snapshot to peer');
  } catch (e) {
    log.warn('[Effects] Snapshot send failed:', e);
  }
}

function handleSettingsSyncPeerConnected(conn: DataConnection): void {
  if (!usesStandardSettingsSyncTransport()) return;
  if (flushPendingStandardSettingsPublish()) return;
  if (flushPendingStandardSettingsRequest()) return;
  if (!conn?.open) return;
  const hostConn = getState('network.hostConn');
  if (hostConn) return;
  sendEffectsSnapshot(conn);
}

function handleSettingsSyncAuthorityProjectionChanged(): void {
  if (pendingStandardSettingsPublish) {
    const capabilities = getState('network.standardRoomCapabilities');
    if (
      getState('network.hostConn')?.open &&
      getState('network.isOperator') &&
      capabilities !== null &&
      !capabilities.includes('effects.control')
    ) {
      clearPendingStandardSettingsPublish();
    } else {
      flushPendingStandardSettingsPublish();
    }
  }
  flushPendingStandardSettingsRequest();
}

function handleSettingsSyncAuthorityRevoked(): void {
  clearPendingStandardSettingsPublish();
  forgetSettingsEdits();
}

// Re-baseline a demoted operator after any optimistic local changes that the
// host rejected during revocation.
function handleSettingsSyncPeerResync(conn: DataConnection): void {
  if (!usesStandardSettingsSyncTransport()) return;
  if (getState('network.hostConn')) return; // host only
  if (!conn?.open) return;
  sendEffectsSnapshot(conn);
}

function registerSettingsSyncBusHandlers(): void {
  // EventBus stores stable callbacks in Sets, so this is safe both at module
  // load and from initEffectsHandlers after a test/application bus reset.
  bus.on('settings-sync:publish-local', handleSettingsSyncPublishLocal);
  bus.on('audio:set-virtual-effects', handleSetVirtualEffects);
  bus.on('state:setup.sessionStarted', handleSettingsSyncSessionStarted);
  bus.on('state:room.context', handleSettingsSyncRoomContextChanged);
  bus.on('network:peer-connected', handleSettingsSyncPeerConnected);
  bus.on('effects:resync-peer', handleSettingsSyncPeerResync);
  bus.on('state:network.hostConn', resetSettingsChangeFeedback);
  bus.on('state:network.hostConn', forgetSettingsEdits);
  bus.on('state:network.hostConn', handleSettingsSyncAuthorityProjectionChanged);
  bus.on('state:network.isConnecting', handleSettingsSyncConnecting);
  bus.on('state:network.standardRoomCapabilities', handleSettingsSyncAuthorityProjectionChanged);
  bus.on('state:network.isOperator', handleSettingsSyncAuthorityProjectionChanged);
  bus.on('settings-sync:authority-revoked', handleSettingsSyncAuthorityRevoked);
}

function handleSettingsSyncConnecting(connecting: unknown): void {
  if (connecting && usesStandardSettingsSyncTransport()) resetSettingsChangeFeedback();
}

registerSettingsSyncBusHandlers();

// ─── Network Protocol Handlers ──────────────────────────────────

/**
 * Reject broadcast frames not arriving via hostConn. Settings snapshots flow
 * host→guest only. A raw frame received by the host, or by a guest from any
 * connection other than `hostConn`, is not an authorized broadcast.
 */
function isHostBroadcast(conn: DataConnection | undefined): boolean {
  const hostConn = getState('network.hostConn');
  return !!hostConn && conn === hostConn;
}

function handleSettingsSyncSnapshot(data: Record<string, unknown>, conn?: DataConnection): void {
  if (!usesStandardSettingsSyncTransport()) return;
  if (!isHostBroadcast(conn)) return;
  const epoch = Number(data.epoch);
  const sequence = Number(data.sequence);
  const settings = parseSettingsSyncState(data.settings);
  if (
    !Number.isSafeInteger(epoch) ||
    epoch < 0 ||
    !Number.isSafeInteger(sequence) ||
    sequence < 0 ||
    !settings
  ) {
    return;
  }
  const cached = ensureSettingsAuthorityCache();
  if (epoch < cached.epoch || (epoch === cached.epoch && sequence < cached.sequence)) return;
  if (
    epoch === cached.epoch &&
    sequence === cached.sequence &&
    JSON.stringify(settings) !== JSON.stringify(cached.settings)
  ) {
    log.warn('[Effects] Rejected conflicting equal-sequence settings snapshot');
    return;
  }
  const notifyRemoteChange =
    standardSettingsNotificationReady &&
    epoch === cached.epoch &&
    sequence > cached.sequence &&
    !data._bootstrap &&
    !getState('network.isConnecting') &&
    pendingStandardSettingsRequestRoomKey !== currentSettingsRoomKey();
  standardSettingsNotificationReady = true;
  settingsAuthorityCache = {
    roomKey: currentSettingsRoomKey(),
    epoch,
    sequence,
    settings,
  };
  if (pendingStandardSettingsRequestRoomKey === currentSettingsRoomKey()) {
    clearPendingStandardSettingsRequest();
  }
  const { editId } = data;
  if (typeof editId === 'number' && settingsEdits.answer(editId)) {
    clearManagedTimer(SETTINGS_EDIT_ANSWER_TIMER);
  }
  // A disconnected administrator that explicitly opted back in owns a frozen
  // local takeover intent. Cache bootstrap authority for later, but do not
  // overwrite that local surface before it can be published on reconnect.
  if (hasPendingStandardSettingsIntent()) return;
  if (isSettingsSyncEnabled()) {
    applySettingsSyncState(settings, { notifyRemoteChange, keepOwnEdits: true });
  }
}

function handleRequestSettingsSyncSnapshot(
  _data: Record<string, unknown>,
  conn: DataConnection,
): void {
  if (!usesStandardSettingsSyncTransport()) return;
  if (getState('network.hostConn')) return;
  sendAuthoritySnapshot(conn, true);
}

function handlePublishSettingsSyncSnapshot(
  data: Record<string, unknown>,
  conn: DataConnection,
): void {
  if (!usesStandardSettingsSyncTransport()) return;
  if (getState('network.hostConn')) return;
  if (!verifyOperator(conn, data, 'effects.control')) {
    log.warn(`[Effects] Rejected settings authority publish from non-controller: ${conn?.peer}`);
    return;
  }
  const published = parseSettingsSyncState(data.settings);
  if (!published) return;
  const settings = Array.isArray(data.fields)
    ? rebaseRoomSettings(
        published,
        ensureSettingsAuthorityCache().settings,
        new Set<string>(data.fields),
      )
    : published;
  // A coordinator that opted out remains locally divergent while still
  // sequencing and relaying the newest authorized admin snapshot.
  commitCoordinatorSettingsAuthority(
    settings,
    isSettingsSyncEnabled(),
    conn,
    typeof data.editId === 'number' ? data.editId : undefined,
  );
}

// ─── Init Effects Protocol Handlers ──────────────────────────────

export function initEffectsHandlers(): void {
  registerSettingsSyncBusHandlers();
  registerHandlers({
    [MSG.SETTINGS_SYNC_SNAPSHOT]: handleSettingsSyncSnapshot,
    [MSG.REQUEST_SETTINGS_SYNC_SNAPSHOT]: handleRequestSettingsSyncSnapshot,
    [MSG.PUBLISH_SETTINGS_SYNC_SNAPSHOT]: handlePublishSettingsSyncSnapshot,
  });

  log.info('[Effects] Protocol handlers registered');
}

/** @internal Focused audio/settings synchronization tests only. */
export {
  applyRoomEffectsState as applyRoomEffectsStateForTests,
  canAdjustLocalRoomEffects as canAdjustLocalRoomEffectsForTests,
  isDeviceLocalEffectType as isDeviceLocalEffectTypeForTests,
  publishLocalSettingsAuthority as publishLocalSettingsAuthorityForTests,
  setEQ as setEQForTests,
  setExciter as setExciterForTests,
  setReverbParam as setReverbParamForTests,
  setStereoWidth as setStereoWidthForTests,
  setVirtualBass as setVirtualBassForTests,
};
