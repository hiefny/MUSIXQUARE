/**
 * MUSIXQUARE — Settings Panel (UI)
 *
 * Manages: Theme, channel mode selection, EQ/reverb/stereo/vbass sliders.
 */

import { log } from '../core/log.ts';
import { bus, createBusScope } from '../core/events.ts';
import { getState } from '../core/state.ts';
import { clearManagedTimer, setManagedTimer } from '../core/timers.ts';
import {
  REVERB_DEFAULT_DECAY,
  REVERB_DEFAULT_PREDELAY,
  REVERB_HIGHCUT_BASE,
  REVERB_HIGHCUT_FACTOR,
  REVERB_LOWCUT_BASE,
  REVERB_LOWCUT_FACTOR,
  REVERB_PRESETS as AUDIO_REVERB_PRESETS,
} from '../audio/constants.ts';
import { isPlaybackModeSystemAudio } from '../player/ownership.ts';
import {
  getLanguageMode,
  getSelectedLanguage,
  getSupportedSystemLanguage,
  LANGUAGE_OPTIONS,
  setLanguageMode,
  t,
  translateEntryPath,
  type I18nKey,
} from '../i18n/index.ts';
import { getStandardRolePreset } from './player-controls.ts';
import { cancelRangeDrag, syncRangeProgress } from './range-drag.ts';
import { showToast } from './toast.ts';
import {
  roomCapabilityFeedbackDescription,
  roomCapabilityFeedbackTip,
  showRoomCapabilityRequired,
} from '../rooms/permission-feedback.ts';
import { setControlUnavailable } from './control-hint.ts';
import { syncAppThemeChrome } from './theme-chrome.ts';
import { initCustomScrollbar } from './custom-scrollbar.ts';
import { trackScrollEdges, updateScrollEdges } from './scroll-edges.ts';
import {
  animateTransition,
  finishOverlayExit,
  getUiElement,
  onWindowBack,
  startOverlayExit,
  syncOverlayState,
  trackOverlayExit,
} from './dom.ts';
import { getRoomContext, hasRoomCapability } from '../rooms/authority.ts';
import { isUiSoundsEnabled, playUiTouchSound, setUiSoundsEnabled } from '../audio/ui-sounds.ts';
import { createSelectionCheckSvg } from './selection-mark.ts';
import { languageDirection } from '../i18n/locales.ts';
import { isSettingsSyncEnabled, setEQPreset, setSettingsSyncEnabled } from '../audio/effects.ts';
import { setPressedState, syncExclusivePressedState } from '../core/aria-state.ts';
import { isSystemAudioCaptureActive } from '../audio/system-audio-policy.ts';

// ─── Host-Ctrl Lock (Guest cannot change host-controlled settings) ──

const HOST_CTRL_LOCK_IDS = [
  'grid-reverb',
  'reverb-sliders-area',
  'grid-eq',
  'eq-sliders-area',
  'grid-virtual-effects',
] as const;
/** The locked groups that are named groups (role=group) with a description. */
const HOST_CTRL_DESCRIBED_GROUPS: ReadonlySet<string> = new Set([
  'grid-reverb',
  'grid-eq',
  'grid-virtual-effects',
]);
/** The choices above each locked slider area, which stay reachable. */
const SLIDER_AREA_CHOICES: Readonly<Record<string, string>> = {
  'reverb-sliders-area': 'grid-reverb',
  'eq-sliders-area': 'grid-eq',
};

type VirtualEffect = 'bass' | 'treble' | 'surround';

interface VirtualEffectsToggleState {
  bass: boolean;
  treble: boolean;
  surround: boolean;
  /** Narrower than normal. No button does that, but a connected service can. */
  narrowed: boolean;
}

const VIRTUAL_EFFECT_TOAST_KEYS: Record<
  VirtualEffect,
  { readonly on: I18nKey; readonly off: I18nKey }
> = {
  bass: { on: 'toast.virtual_bass_on', off: 'toast.virtual_bass_off' },
  treble: { on: 'toast.virtual_treble_on', off: 'toast.virtual_treble_off' },
  surround: { on: 'toast.virtual_surround_on', off: 'toast.virtual_surround_off' },
};

function _isGuestLocked(): boolean {
  if (!isSettingsSyncEnabled()) return false;
  if (getRoomContext().kind === 'pro') return !hasRoomCapability('effects.control');
  const hostConn = getState('network.hostConn');
  return !!hostConn && !hasRoomCapability('effects.control');
}

function syncSettingsSyncControls(enabled = isSettingsSyncEnabled()): void {
  document
    .querySelectorAll<HTMLElement>('#grid-settings-sync [data-settings-sync]')
    .forEach((button) => {
      const active = (button.dataset.settingsSync === 'on') === enabled;
      button.classList.toggle('active', active);
      button.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
  document.querySelectorAll<HTMLElement>('[data-settings-sync-indicator]').forEach((indicator) => {
    indicator.hidden = !enabled;
  });
}

function readVirtualEffectsToggleState(): VirtualEffectsToggleState {
  return {
    bass: getState('audio.virtualBass') > 0.001,
    treble: !!getState('audio.exciter'),
    surround: getState('audio.stereoWidth') > 1.001,
    narrowed: getState('audio.stereoWidth') < 0.999,
  };
}

function syncVirtualEffectsControls(state = readVirtualEffectsToggleState()): void {
  document
    .querySelectorAll<HTMLElement>('#grid-virtual-effects [data-virtual-effect]')
    .forEach((button) => {
      const effect = button.dataset.virtualEffect;
      const active =
        effect === 'off'
          ? !state.bass && !state.treble && !state.surround && !state.narrowed
          : effect === 'bass' || effect === 'treble' || effect === 'surround'
            ? state[effect]
            : false;
      button.classList.toggle('active', active);
      button.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
}

function _showHostCtrlLockedToast(): void {
  showRoomCapabilityRequired('effects.control');
}

function _guardHostCtrl(): boolean {
  if (_isGuestLocked()) {
    _showHostCtrlLockedToast();
    return true;
  }
  return false;
}

function _handleHostCtrlLockedAttempt(event: Event): void {
  if (!_isGuestLocked()) return;
  event.preventDefault();
  event.stopImmediatePropagation();
  _showHostCtrlLockedToast();
}

function _bindHostCtrlLockedAttemptToasts(): void {
  HOST_CTRL_LOCK_IDS.forEach((id) => {
    const el = getUiElement(id);
    if (!el || el.dataset.hostCtrlToastBound === '1') return;
    el.dataset.hostCtrlToastBound = '1';
    el.addEventListener('click', _handleHostCtrlLockedAttempt, { capture: true });
  });
}

function _updateHostCtrlLockUI(): void {
  const locked = _isGuestLocked();
  // Taps on a locked group explain the lock with a toast; the group's hint
  // gives the same reason on hover. The choice groups keep their section
  // description, which outranks a title, so the reason is also a description
  // they list first. A screen reader joins it to the section description
  // with a single space, so there it is a sentence, not the hint's phrase.
  const reason = locked ? roomCapabilityFeedbackTip('effects.control') : null;
  // Passed locked or not, so an unlock also empties the reason node.
  const description = roomCapabilityFeedbackDescription('effects.control');
  HOST_CTRL_LOCK_IDS.forEach((id) => {
    const el = getUiElement(id);
    if (el) {
      el.classList.toggle('host-ctrl-locked', locked);
      setControlUnavailable(el, reason, {
        describe: HOST_CTRL_DESCRIBED_GROUPS.has(id) ? description : false,
      });
      // A slider about to be disabled hands the focus to the choice it belongs
      // to, where a press explains the lock.
      const active = document.activeElement;
      if (locked && active instanceof HTMLInputElement && el.contains(active)) {
        const choices = getUiElement(SLIDER_AREA_CHOICES[id] ?? '');
        const choice = choices?.querySelector<HTMLElement>('[aria-pressed="true"]');
        choice?.focus({ preventScroll: true });
      }
      // Disable range inputs to prevent visual desync (slider moves but audio unchanged)
      el.querySelectorAll<HTMLInputElement>('input[type="range"]').forEach((input) => {
        if (locked) cancelRangeDrag(input);
        input.disabled = locked;
      });
    }
  });
  // A locked device follows the room, so nothing holds its Advanced panels open.
  if (!locked) return;
  if (_reverbAdvancedOpened) {
    _reverbAdvancedOpened = false;
    syncReverbPresetFromCurrentSliders();
  }
  if (_eqAdvancedOpened) {
    _eqAdvancedOpened = false;
    syncEqPresetFromCurrentSliders();
  }
}

/** Each band slider is named by the equalizer and its frequency (data-eq-freq). */
function syncEqBandLabels(): void {
  document.querySelectorAll<HTMLInputElement>('.eq-slider[data-eq-freq]').forEach((slider) => {
    slider.setAttribute(
      'aria-label',
      t('settings.eq_band_aria', { freq: slider.dataset.eqFreq ?? '' }),
    );
  });
}

function syncUiSoundsControls(enabled = isUiSoundsEnabled()): void {
  document.querySelectorAll<HTMLElement>('#grid-ui-sounds [data-ui-sounds]').forEach((button) => {
    const active = (button.dataset.uiSounds === 'on') === enabled;
    button.classList.toggle('active', active);
    button.setAttribute('aria-pressed', active ? 'true' : 'false');
  });
}

// ─── Theme ───────────────────────────────────────────────────────

/**
 * Held on <html> while setTheme() swaps the palette. style.css turns every
 * transition off under it, so a surface with a colour transition (the header,
 * the settings chips, the play actions) cannot ease from the previous theme's
 * colours after the rest of the page has switched. A chip press runs
 * setTheme() inside the update of its cross-fade (chooseTheme), so the hold
 * also keeps the new image final from its first frame.
 */
const THEME_SWITCHING_CLASS = 'theme-switching';

const DEVICE_THEME_QUERY = '(prefers-color-scheme: dark)';
const DEVICE_CONTRAST_QUERY = '(prefers-contrast: more)';

/** The mode last applied, before 'system' was resolved to the device's theme. */
let _themeMode: string | null = null;

/** The theme a stored or pressed mode applies: 'system' follows the device. */
function resolveThemeMode(mode: string): string {
  // Migrate legacy 'system' to the device's current theme. Any other stored
  // value passes through unchanged.
  if (mode !== 'system') return mode;
  return window.matchMedia(DEVICE_THEME_QUERY).matches ? 'dark' : 'light';
}

/** A device that changes theme while the app is open takes the app along, unless a theme was chosen. */
function followDeviceTheme(): void {
  if (_themeMode === 'system') setTheme('system', false);
}

function watchDevicePreference(query: string, onChange: () => void): void {
  const media = window.matchMedia?.(query);
  if (!media) return;
  // Older WebKit exposes only the legacy MediaQueryList listener API.
  if (typeof media.addEventListener === 'function') {
    media.addEventListener('change', onChange);
  } else {
    media.addListener(onChange);
  }
}

/**
 * Applies a theme at once, with the hold. The start-up call uses it directly;
 * a chip press that changes the palette runs it inside the update of the
 * cross-fade (chooseTheme).
 */
export function setTheme(mode: string, save = true): void {
  const originalMode = mode;
  mode = resolveThemeMode(mode);
  _themeMode = originalMode;

  const root = document.documentElement;
  // Only a real palette swap is held. Pressing the active chip again, and the
  // initial call that repeats the theme the head preflight already set, leave
  // the class alone and force no layout read.
  const holdTransitions =
    root.getAttribute('data-theme') !== mode && !root.classList.contains(THEME_SWITCHING_CLASS);
  if (holdTransitions) root.classList.add(THEME_SWITCHING_CLASS);
  try {
    syncExclusivePressedState(
      document.querySelectorAll<HTMLElement>('#grid-theme .ch-opt[data-theme]'),
      (element) => element.dataset.theme === mode,
    );

    root.setAttribute('data-theme', mode);

    if (save) {
      try {
        localStorage.setItem('musixquare-theme', originalMode);
      } catch {
        /* ignore */
      }
    }

    // Update meta tags for PWA/browser integration.
    syncAppThemeChrome(mode);

    // One forced style flush takes every write above, the inline color-scheme
    // included, while the class is on. That flush is the style change that
    // swaps the palette, so no transition starts from the previous colours.
    // The next style change, after the class goes, compares the new colours
    // with themselves, so the class can go at once: no frame, no timer.
    if (holdTransitions) void root.offsetWidth;
  } finally {
    if (holdTransitions) root.classList.remove(THEME_SWITCHING_CLASS);
  }
}

/**
 * A theme chip press. A press that changes the palette cross-fades the whole
 * screen: the swap runs in the update of the app's view transition, with the
 * tab change's timing, and the header fades with the page. A press that
 * changes nothing, and any press under reduced motion, applies at once.
 * animateTransition() itself applies at once without the API.
 */
function chooseTheme(mode: string): void {
  const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches === true;
  if (
    reducedMotion ||
    document.documentElement.getAttribute('data-theme') === resolveThemeMode(mode)
  ) {
    setTheme(mode);
    return;
  }
  animateTransition(() => setTheme(mode));
}

// ─── Channel Mode (Standard) ─────────────────────────────────────

function syncRoleDiagrams(mode: number): void {
  document
    .querySelectorAll<HTMLElement>('[data-role-diagram] .graphic-speaker[data-role-mode]')
    .forEach((el) => {
      el.classList.toggle('active', Number(el.dataset.roleMode) === mode);
    });
}

let selectedStandardRoleMode = 0;

function standardRoleDescriptionKey(mode: number): I18nKey {
  switch (mode) {
    case -1:
      return 'settings.role_left_desc';
    case 1:
      return 'settings.role_right_desc';
    case 2:
      return 'settings.role_subwoofer_desc';
    default:
      return 'settings.role_center_desc';
  }
}

function syncStandardRoleDescription(mode = selectedStandardRoleMode): void {
  selectedStandardRoleMode = [-1, 0, 1, 2].includes(mode) ? mode : 0;
  const description = getUiElement('settings-role-description');
  if (!description) return;

  const key = standardRoleDescriptionKey(selectedStandardRoleMode);
  description.dataset.i18n = key;
  description.textContent = t(key);
}

export function selectStandardChannelButton(mode: number): void {
  syncExclusivePressedState(
    document.querySelectorAll<HTMLElement>('#grid-standard .ch-opt[data-ch]'),
    (element) => Number(element.dataset.ch) === mode,
  );
  syncRoleDiagrams(mode);
  syncStandardRoleDescription(mode);

  const wooferCtrl = getUiElement('woofer-cutoff-control');
  if (wooferCtrl) {
    if (mode === 2) {
      wooferCtrl.classList.remove('collapsed');
    } else {
      wooferCtrl.classList.add('collapsed');
    }
  }
}

function syncStandardChannelFromAudio(): void {
  // Capture temporarily presents Center while retaining the device's saved
  // channel mode for restoration when sharing ends.
  selectStandardChannelButton(isSystemAudioCaptureActive() ? 0 : getState('audio.channelMode'));
}

/** `fromSettings`: the press came from the role controls beside the description. */
export function setChannel(mode: number, fromSettings = false): void {
  selectStandardChannelButton(mode);
  bus.emit('audio:set-channel-mode', mode);

  const preset = getStandardRolePreset(mode);
  // The description there is a live region that ends with this same sentence. A
  // browser command can come from any tab, where only the toast is read.
  showToast(t(preset.placementToastKey), { silent: fromSettings });
}

function blockLocalSystemAudioRoleChange(): boolean {
  if (!isSystemAudioCaptureActive()) return false;
  showToast(t('system_audio.host_channel_locked'));
  return true;
}

// ─── Value Display Helpers ────────────────────────────────────────

const REVERB_SLIDER_IDS: Readonly<Record<string, string>> = {
  mix: 'reverb-slider',
  decay: 'reverb-decay-slider',
  predelay: 'reverb-predelay-slider',
  lowcut: 'reverb-lowcut-slider',
  highcut: 'reverb-highcut-slider',
};

/**
 * Writes the value beside a slider, and the same text as the slider's spoken
 * value: its own number has no unit, and for the two reverb filters it is a
 * position from 0 to 100, not the frequency.
 */
function _setDisp(id: string, text: string, sliderId: string): void {
  const el = getUiElement(id);
  if (el) el.innerText = text;
  getUiElement(sliderId)?.setAttribute('aria-valuetext', text);
}

function showEqValue(band: number, value: number): void {
  _setDisp(`eq-val-${band}`, value > 0 ? `+${value}` : String(value), `eq-slider-${band}`);
}

function setRangeValue(slider: HTMLInputElement, value: number | string): void {
  slider.value = String(value);
  syncRangeProgress(slider);
}

/** Returns whether the slider now shows another value; its step rounds what it takes. */
function setRangeValueById(id: string, value: number | string): boolean {
  const slider = getUiElement(id) as HTMLInputElement | null;
  if (!slider) return false;
  const shown = slider.value;
  setRangeValue(slider, value);
  return slider.value !== shown;
}

/**
 * Write a value the way the default beside the slider is written: that text
 * carries the language's decimal mark, unit, spacing and percent sign side.
 */
function formatLikeDefault(key: I18nKey, value: string): string {
  const hint = t(key);
  const number = /\d+(?:([.,])\d+)?/.exec(hint);
  if (!number) return value;
  const sign = hint[number.index - 1] === '%' ? '%' : '';
  const unit = hint.slice(number.index + number[0].length);
  return sign + value.replace('.', number[1] ?? '.') + unit;
}

function formatFrequency(hz: number): string {
  return hz >= 1000
    ? formatLikeDefault('settings.default_20khz', (hz / 1000).toFixed(1))
    : formatLikeDefault('settings.default_20hz', String(Math.round(hz)));
}

function showCutoff(hz: number): void {
  _setDisp('val-cutoff', formatFrequency(hz), 'cutoff-slider');
}

function formatReverbValDisp(param: string, v: number): void {
  const sliderId = REVERB_SLIDER_IDS[param];
  if (!sliderId) return;
  switch (param) {
    case 'mix':
      // The room keeps the mix as a fraction, so it comes back as 28.000000000000004.
      _setDisp(
        'val-reverb',
        formatLikeDefault('settings.default_0pct', String(Math.round(v))),
        sliderId,
      );
      break;
    case 'decay':
      _setDisp('val-rvb-decay', formatLikeDefault('settings.default_5s', v.toFixed(1)), sliderId);
      break;
    case 'predelay':
      _setDisp(
        'val-rvb-predelay',
        formatLikeDefault('settings.default_01s', String(parseFloat(v.toFixed(2)))),
        sliderId,
      );
      break;
    case 'lowcut': {
      const lFreq = REVERB_LOWCUT_BASE * Math.pow(REVERB_LOWCUT_FACTOR, v / 100);
      _setDisp('val-rvb-lowcut', formatFrequency(lFreq), sliderId);
      break;
    }
    case 'highcut': {
      const hFreq = REVERB_HIGHCUT_BASE * Math.pow(REVERB_HIGHCUT_FACTOR, v / 100);
      _setDisp('val-rvb-highcut', formatFrequency(hFreq), sliderId);
      break;
    }
  }
}

/** Rewrite the values with units after a language change. */
function refreshValueDisplays(): void {
  for (const [param, id] of Object.entries(REVERB_SLIDER_IDS)) {
    const slider = getUiElement(id) as HTMLInputElement | null;
    if (slider) formatReverbValDisp(param, Number(slider.value));
  }
  const cutoff = getUiElement('cutoff-slider') as HTMLInputElement | null;
  if (cutoff) showCutoff(Number(cutoff.value));
}

// ─── Audio Effects Helpers ────────────────────────────────────────

/**
 * During system-audio sharing the host's effect chain is only heard by the
 * guests (the host still hears raw system audio), and it reaches them through
 * settings sync alone: with sync off, nothing here is said to apply to them.
 * Nudge the host with a toast the first time they commit a continuous-control
 * change after a short cooldown.
 */
const _GUEST_ONLY_TOAST_COOLDOWN_MS = 5000;
let _guestOnlyToastLastAt = 0;
function _appliesToGuestsOnly(): boolean {
  return isPlaybackModeSystemAudio() && isSystemAudioCaptureActive() && isSettingsSyncEnabled();
}

function _notifyGuestOnlyEffects(): void {
  if (!_appliesToGuestsOnly()) return;
  const now = Date.now();
  if (now - _guestOnlyToastLastAt > _GUEST_ONLY_TOAST_COOLDOWN_MS) {
    _guestOnlyToastLastAt = now;
    showToast(t('system_audio.effects_guest_only'));
  }
}

/**
 * Virtual-effect chips are discrete actions, so the sharing host always gets
 * the routing result instead of a misleading local "effect enabled"
 * confirmation.
 * Guests and every non-system-audio context retain their action confirmation.
 */
function showVirtualEffectActionToast(actionMessage: string): void {
  if (_appliesToGuestsOnly()) {
    _guestOnlyToastLastAt = Date.now();
    showToast(t('system_audio.effects_guest_only'));
    return;
  }
  showToast(actionMessage);
}

function updateAudioEffect(type: string, param: string, value: number, isPreview = false): void {
  if (type === 'reverb') formatReverbValDisp(param, value);
  else if (type === 'cutoff') showCutoff(value);

  bus.emit('audio:update-effect', type, param, value, isPreview);
  if (!isPreview && type !== 'cutoff') _notifyGuestOnlyEffects();
}

function setEQ(band: number, value: number, isPreview = false): void {
  showEqValue(band, value);
  bus.emit('audio:set-eq', band, value, isPreview);
  if (!isPreview) _notifyGuestOnlyEffects();
}

// ─── Reverb Preset Chips ───────────────────────────────────────

interface ReverbUiPreset {
  mix: number;
  decay: number;
  predelay: number;
  lowcut: number;
  highcut: number;
}

/** The cutoff slider's default, written beside it (settings.default_120hz). */
const SUB_CUTOFF_DEFAULT_HZ = 120;

const REVERB_DEFAULTS: ReverbUiPreset = {
  mix: 0,
  decay: REVERB_DEFAULT_DECAY,
  predelay: REVERB_DEFAULT_PREDELAY,
  lowcut: 0,
  highcut: 0,
};

const REVERB_PRESETS = Object.fromEntries(
  Object.entries(AUDIO_REVERB_PRESETS).map(([name, preset]) => [
    name,
    {
      mix: preset.mix * 100,
      decay: preset.decay,
      predelay: preset.preDelay,
      lowcut: preset.lowCut,
      highcut: preset.highCut,
    },
  ]),
) as Record<string, ReverbUiPreset>;

function selectReverbChip(type: string | null): void {
  syncExclusivePressedState(
    document.querySelectorAll<HTMLElement>('#grid-reverb .ch-opt[data-rvb-type]'),
    (element) => element.dataset.rvbType === type,
  );
}

function clearReverbChipActive(): void {
  selectReverbChip(null);
}

/**
 * Read current slider values and detect which preset (if any) matches.
 * Returns 'off', 'studio', 'arena', or 'advanced'.
 */
function detectReverbPreset(): string {
  const mix = Number(
    (getUiElement('reverb-slider') as HTMLInputElement | null)?.value ?? REVERB_DEFAULTS.mix,
  );
  const decay = Number(
    (getUiElement('reverb-decay-slider') as HTMLInputElement | null)?.value ??
      REVERB_DEFAULTS.decay,
  );
  const predelay = Number(
    (getUiElement('reverb-predelay-slider') as HTMLInputElement | null)?.value ??
      REVERB_DEFAULTS.predelay,
  );
  const lowcut = Number(
    (getUiElement('reverb-lowcut-slider') as HTMLInputElement | null)?.value ??
      REVERB_DEFAULTS.lowcut,
  );
  const highcut = Number(
    (getUiElement('reverb-highcut-slider') as HTMLInputElement | null)?.value ??
      REVERB_DEFAULTS.highcut,
  );

  // Off: mix is 0 and no cut filters active
  if (mix === 0 && lowcut === 0 && highcut === 0) return 'off';

  // Check named presets against UI values derived from audio constants.
  // Use epsilon comparison for floats — slider values may have rounding drift.
  const nearEq = (a: number, b: number) => Math.abs(a - b) < 0.01;
  for (const [name, p] of Object.entries(REVERB_PRESETS)) {
    if (
      nearEq(mix, p.mix) &&
      nearEq(decay, p.decay) &&
      nearEq(predelay, p.predelay) &&
      nearEq(lowcut, p.lowcut) &&
      nearEq(highcut, p.highcut)
    ) {
      return name;
    }
  }

  return 'advanced';
}

// Advanced has no value of its own: all its sliders may read Off or a preset.
// Once someone here opens it or moves a slider in it, it stays open until they
// press another choice, or until the room brings other values.
let _reverbAdvancedOpened = false;
let _eqAdvancedOpened = false;

/** Values from the room end a panel opened here, unless a finger is still on it. */
function yieldsToRoom(areaId: string): boolean {
  return !getUiElement(areaId)?.querySelector('input.is-dragging');
}

function setReverbSlidersVisible(visible: boolean): void {
  const area = getUiElement('reverb-sliders-area');
  if (!area) return;
  if (visible) {
    area.classList.remove('collapsed');
  } else {
    area.classList.add('collapsed');
  }
}

function syncReverbSlidersToPreset(type: string): void {
  clearReverbChipActive();

  if (type === 'advanced') {
    selectReverbChip('advanced');
    setReverbSlidersVisible(true);
    return;
  }

  const preset = type === 'off' ? REVERB_DEFAULTS : REVERB_PRESETS[type];
  if (!preset) return;

  syncReverbSliderValues(preset);
  selectReverbChip(type);
  setReverbSlidersVisible(false);
}

/** Returns whether any slider now shows another value. */
function syncReverbSliderValues(preset: ReverbUiPreset): boolean {
  const changed = [
    setRangeValueById('reverb-slider', preset.mix),
    setRangeValueById('reverb-decay-slider', preset.decay),
    setRangeValueById('reverb-predelay-slider', preset.predelay),
    setRangeValueById('reverb-lowcut-slider', preset.lowcut),
    setRangeValueById('reverb-highcut-slider', preset.highcut),
  ].includes(true);

  formatReverbValDisp('mix', preset.mix);
  formatReverbValDisp('decay', preset.decay);
  formatReverbValDisp('predelay', preset.predelay);
  formatReverbValDisp('lowcut', preset.lowcut);
  formatReverbValDisp('highcut', preset.highcut);
  return changed;
}

function syncReverbPresetFromCurrentSliders(type?: string): void {
  const selected = _reverbAdvancedOpened ? 'advanced' : (type ?? detectReverbPreset());
  selectReverbChip(selected);
  setReverbSlidersVisible(selected === 'advanced');
}

function syncReverbControlsFromAudio(type?: string): void {
  // A canonical Off state can retain custom decay and predelay. Projection
  // must preserve those values; only an explicit Off action resets them.
  const changed = syncReverbSliderValues({
    mix: getState('audio.reverbMix') * 100,
    decay: getState('audio.reverbDecay'),
    predelay: getState('audio.reverbPreDelay'),
    lowcut: getState('audio.reverbLowCut'),
    highcut: getState('audio.reverbHighCut'),
  });
  if (changed && yieldsToRoom('reverb-sliders-area')) _reverbAdvancedOpened = false;
  syncReverbPresetFromCurrentSliders(type);
}

function resetEQ(): void {
  bus.emit('audio:reset-eq');
  for (let i = 0; i < 5; i++) {
    setRangeValueById(`eq-slider-${i}`, 0);
    showEqValue(i, 0);
  }
  clearEqChipActive();
  selectEqChip('off');
  setEqSlidersVisible(false);
}

// ─── EQ Preset Chips ───────────────────────────────────────────

export const EQ_PRESETS: Record<string, number[]> = {
  bright: [0, -2, 0, 4, 6],
  warm: [5, 3, 0, -2, -3],
};

function selectEqChip(type: string | null): void {
  syncExclusivePressedState(
    document.querySelectorAll<HTMLElement>('#grid-eq .ch-opt[data-eq-type]'),
    (element) => element.dataset.eqType === type,
  );
}

function clearEqChipActive(): void {
  selectEqChip(null);
}

function setEqSlidersVisible(visible: boolean): void {
  const area = getUiElement('eq-sliders-area');
  if (!area) return;
  if (visible) {
    area.classList.remove('collapsed');
  } else {
    area.classList.add('collapsed');
  }
}

function syncEqSlidersToPreset(type: string): void {
  clearEqChipActive();

  if (type === 'off') {
    selectEqChip('off');
    for (let i = 0; i < 5; i++) {
      setRangeValueById(`eq-slider-${i}`, 0);
      showEqValue(i, 0);
    }
    setEqSlidersVisible(false);
    return;
  }

  if (type === 'advanced') {
    selectEqChip('advanced');
    setEqSlidersVisible(true);
    return;
  }

  const preset = EQ_PRESETS[type];
  if (!preset) return;

  for (let i = 0; i < 5; i++) {
    setRangeValueById(`eq-slider-${i}`, preset[i]);
    showEqValue(i, preset[i]);
  }

  selectEqChip(type);
  setEqSlidersVisible(false);
}

function readEqSliderValues(): number[] | null {
  const values: number[] = [];
  for (let i = 0; i < 5; i++) {
    const slider = getUiElement(`eq-slider-${i}`) as HTMLInputElement | null;
    if (!slider) return null;
    const value = Number(slider.value);
    values.push(Number.isFinite(value) ? value : 0);
  }
  return values;
}

function detectEqPreset(): string {
  const values = readEqSliderValues();
  if (!values) return 'advanced';
  if (values.every((value) => value === 0)) return 'off';

  for (const [name, preset] of Object.entries(EQ_PRESETS)) {
    if (preset.every((value, index) => values[index] === value)) return name;
  }

  return 'advanced';
}

function syncEqPresetFromCurrentSliders(): void {
  const detected = _eqAdvancedOpened ? 'advanced' : detectEqPreset();
  clearEqChipActive();
  selectEqChip(detected);
  setEqSlidersVisible(detected === 'advanced');
}

function emitVirtualEffectChange(effect: VirtualEffect, on: boolean): void {
  if (effect === 'surround') {
    bus.emit('audio:update-effect', 'stereo', 'mix', on ? 120 : 100, false);
  } else if (effect === 'bass') {
    bus.emit('audio:update-effect', 'vbass', 'mix', on ? 60 : 0, false);
  } else {
    // Toggle-only: 0 (off) or 1 (on).
    bus.emit('audio:update-effect', 'exciter', 'mix', on ? 1 : 0, false);
  }
}

function toggleVirtualEffect(effect: VirtualEffect): void {
  const current = readVirtualEffectsToggleState();
  const on = !current[effect];
  const next = { ...current, [effect]: on };
  syncVirtualEffectsControls(next);
  emitVirtualEffectChange(effect, on);

  const actionMessage = t(VIRTUAL_EFFECT_TOAST_KEYS[effect][on ? 'on' : 'off']);
  showVirtualEffectActionToast(actionMessage);
}

function disableAllVirtualEffects(): void {
  const offState = { bass: false, treble: false, surround: false };
  syncVirtualEffectsControls({ ...offState, narrowed: false });
  bus.emit('audio:set-virtual-effects', offState);
  showVirtualEffectActionToast(t('toast.virtual_effects_off'));
}

// ─── Lifecycle ──────────────────────────────────────────────────────

const _busScope = createBusScope();

function refreshLanguageControls(): void {
  const mode = getLanguageMode();
  const selected = getSelectedLanguage();

  const activeModeId = mode === 'system' ? 'btn-language-system' : 'btn-language-select';
  syncExclusivePressedState(
    document.querySelectorAll<HTMLElement>('#grid-lang .ch-opt[data-lang-action]'),
    (element) => element.id === activeModeId,
  );

  document.querySelectorAll<HTMLElement>('.language-option[data-lang]').forEach((option) => {
    const active = option.dataset.lang === selected;
    setPressedState(option, active);
  });

  // Translators start on the language they see here.
  document
    .querySelector<HTMLAnchorElement>('#language-dialog-overlay .language-translate-link a')
    ?.setAttribute('href', translateEntryPath());
}

function renderLanguageOptions(): void {
  const list = getUiElement('language-list');
  if (!list || list.dataset.rendered === 'true') return;

  const systemLanguage = getSupportedSystemLanguage();
  const systemOption = systemLanguage
    ? LANGUAGE_OPTIONS.find((language) => language.code === systemLanguage)
    : undefined;
  const languageOptions = systemOption
    ? [systemOption, ...LANGUAGE_OPTIONS.filter((language) => language.code !== systemLanguage)]
    : LANGUAGE_OPTIONS;

  const fragment = document.createDocumentFragment();
  for (const lang of languageOptions) {
    const option = document.createElement('button');
    option.type = 'button';
    option.className = 'language-option';
    option.dataset.lang = lang.code;
    option.setAttribute('aria-pressed', 'false');

    const label = document.createElement('span');
    label.className = 'language-option-label';

    const nativeName = document.createElement('span');
    nativeName.className = 'language-option-native';
    nativeName.lang = lang.htmlLang;
    nativeName.dir = languageDirection(lang.code);
    nativeName.textContent = lang.nativeName;
    label.appendChild(nativeName);

    if (String(lang.englishName) !== String(lang.nativeName)) {
      const englishName = document.createElement('span');
      englishName.className = 'language-option-english';
      englishName.lang = 'en';
      englishName.dir = 'ltr';
      englishName.textContent = lang.englishName;
      label.appendChild(englishName);
    }

    const check = document.createElement('span');
    check.className = 'language-option-check';
    check.setAttribute('aria-hidden', 'true');
    check.appendChild(createSelectionCheckSvg());

    option.appendChild(label);
    option.appendChild(check);
    option.addEventListener('click', () => {
      setLanguageMode(lang.code);
      refreshLanguageControls();
      bus.emit('ui:scrollbar-relayout');
    });

    fragment.appendChild(option);
  }

  list.appendChild(fragment);
  list.dataset.rendered = 'true';
  initCustomScrollbar(list);
  bindLanguageScrollMask();
  updateLanguageScrollMask();
  refreshLanguageControls();
}

function updateLanguageScrollMask(): void {
  const list = getUiElement('language-list');
  if (list) updateScrollEdges(list);
}

function bindLanguageScrollMask(): void {
  const list = getUiElement('language-list');
  if (!list || list.dataset.scrollMaskBound === '1') return;

  list.dataset.scrollMaskBound = '1';
  trackScrollEdges(list);
}

let _languagePickerFontsReady = false;
let _languagePickerPreparationGeneration = 0;
let _languagePickerPreparationRequest = 0;

function prepareLanguagePickerFonts(): void {
  if (_languagePickerFontsReady) return;

  const generation = _languagePickerPreparationGeneration;
  const request = ++_languagePickerPreparationRequest;

  import('../i18n/locale-fonts.ts')
    .then(({ default: localeFonts }) =>
      // Each native name in the face that draws its script.
      Promise.all(
        LANGUAGE_OPTIONS.map(({ code, nativeName }) =>
          localeFonts.preloadNativeNameGlyphs(code, nativeName),
        ),
      ),
    )
    .then((results) => results.every(Boolean))
    .catch(() => false)
    .then((ready) => {
      if (
        generation !== _languagePickerPreparationGeneration ||
        request !== _languagePickerPreparationRequest
      ) {
        return;
      }
      if (ready) _languagePickerFontsReady = true;
      // Font metrics may have changed while the dialog was visible. Only the
      // latest intent performs the shared scrollbar/mask relayout.
      bus.emit('ui:scrollbar-relayout');
      updateLanguageScrollMask();
    })
    .catch((error) => {
      log.warn('[Settings] Language picker font preparation failed', error);
    });
}

let _languageDialogPreviousFocus: HTMLElement | null = null;

/**
 * Opens the language list with focus on the active language. Whether that row
 * shows a ring is the input owner's answer (src/ui/hover-pointer.ts): none
 * after a click or a tap on the trigger, a ring for a person navigating by
 * keyboard.
 */
export function openLanguageDialog(): void {
  prepareLanguagePickerFonts();
  renderLanguageOptions();
  refreshLanguageControls();

  const overlay = getUiElement('language-dialog-overlay');
  if (!overlay) return;
  // A close still playing its exit ends first; the entrance starts over.
  finishOverlayExit(overlay);
  _languageDialogPreviousFocus =
    document.activeElement instanceof HTMLElement
      ? document.activeElement
      : getUiElement('btn-language-select');
  overlay.classList.add('show');
  overlay.setAttribute('aria-hidden', 'false');
  syncOverlayState('language-dialog-overlay');

  setManagedTimer(
    'language-dialog-focus',
    () => {
      const active =
        document.querySelector<HTMLElement>(
          `.language-option[data-lang="${getSelectedLanguage()}"]`,
        ) || document.querySelector<HTMLElement>('.language-option');
      active?.focus();
      bus.emit('ui:scrollbar-relayout');
      updateLanguageScrollMask();
    },
    0,
  );
}

function closeLanguageDialog(): void {
  const overlay = getUiElement('language-dialog-overlay');
  if (!overlay) return;
  clearManagedTimer('language-dialog-focus');
  // A shown list plays its exit; nothing in it changes meanwhile.
  const wasShown = startOverlayExit(overlay);
  overlay.setAttribute('aria-hidden', 'true');
  syncOverlayState();
  if (wasShown) trackOverlayExit(overlay);

  const previousFocus = _languageDialogPreviousFocus;
  _languageDialogPreviousFocus = null;
  if (!wasShown) return;

  const fallback = getUiElement('btn-language-select');
  const target = previousFocus?.isConnected ? previousFocus : fallback;
  target?.focus();
}

export function initSettings(): void {
  _busScope.dispose();
  const $on = (id: string, evt: string, fn: EventListener) => {
    const el = getUiElement(id);
    if (el) el.addEventListener(evt, fn);
  };

  _reverbAdvancedOpened = false;
  _eqAdvancedOpened = false;
  _bindHostCtrlLockedAttemptToasts();
  syncEqBandLabels();

  document
    .querySelectorAll<HTMLElement>('#grid-settings-sync [data-settings-sync]')
    .forEach((button) => {
      button.addEventListener('click', () => {
        setSettingsSyncEnabled(button.dataset.settingsSync === 'on');
      });
    });
  document.querySelectorAll<HTMLElement>('[data-settings-sync-indicator]').forEach((button) => {
    button.addEventListener('click', () => showToast(t('toast.settings_sync_enabled')));
  });
  _busScope.on('settings-sync:changed', (enabled) => {
    syncSettingsSyncControls(enabled);
    _updateHostCtrlLockUI();
  });
  syncSettingsSyncControls();

  // UI sounds are a local-only preference and default to off. The buttons
  // opt out of the global click sound so enabling produces exactly one preview.
  document.querySelectorAll<HTMLElement>('#grid-ui-sounds [data-ui-sounds]').forEach((button) => {
    button.addEventListener('click', () => {
      const enabled = button.dataset.uiSounds === 'on';
      setUiSoundsEnabled(enabled);
      if (enabled) playUiTouchSound({ force: true });
    });
  });
  _busScope.on('ui:ui-sounds-changed', syncUiSoundsControls);
  syncUiSoundsControls();

  // Theme grid
  document.querySelectorAll<HTMLElement>('#grid-theme .ch-opt[data-theme]').forEach((opt) => {
    opt.addEventListener('click', () => chooseTheme(opt.dataset.theme!));
  });

  // Language controls
  _languagePickerPreparationGeneration += 1;
  _languagePickerPreparationRequest = 0;
  _languagePickerFontsReady = false;
  renderLanguageOptions();
  const languageSelectButton = getUiElement('btn-language-select');
  languageSelectButton?.addEventListener('pointerdown', prepareLanguagePickerFonts);
  languageSelectButton?.addEventListener('focus', prepareLanguagePickerFonts);
  $on('btn-language-select', 'click', () => openLanguageDialog());
  $on('btn-language-system', 'click', () => setLanguageMode('system'));
  $on('btn-language-dialog-done', 'click', () => closeLanguageDialog());
  const languageOverlay = getUiElement('language-dialog-overlay');
  // Back and Escape close the list, as Done does.
  if (languageOverlay) {
    onWindowBack(languageOverlay, () => {
      if (!languageOverlay.classList.contains('show')) return false;
      closeLanguageDialog();
      return true;
    });
  }
  refreshLanguageControls();

  // Channel grid (standard)
  syncStandardChannelFromAudio();
  _busScope.on('state:audio.channelMode', () => syncStandardChannelFromAudio());
  _busScope.on('system-audio:capture-changed', () => syncStandardChannelFromAudio());
  document.querySelectorAll<HTMLElement>('#grid-standard .ch-opt[data-ch]').forEach((el) => {
    el.addEventListener('click', () => {
      if (blockLocalSystemAudioRoleChange()) return;
      setChannel(parseInt(el.dataset.ch!, 10), true);
    });
  });

  document
    .querySelectorAll<HTMLElement>(
      '[data-role-diagram="settings"] .graphic-speaker[data-role-mode]',
    )
    .forEach((el) => {
      el.addEventListener('click', () => {
        if (blockLocalSystemAudioRoleChange()) return;
        const mode = Number(el.dataset.roleMode);
        if (Number.isFinite(mode)) setChannel(mode, true);
      });
    });

  // Subwoofer cutoff
  $on('cutoff-slider', 'input', function (this: HTMLInputElement) {
    updateAudioEffect('cutoff', 'value', Number(this.value), true);
  });
  $on('cutoff-slider', 'change', function (this: HTMLInputElement) {
    updateAudioEffect('cutoff', 'value', Number(this.value));
  });
  $on('cutoff-default-btn', 'click', () => {
    setRangeValueById('cutoff-slider', SUB_CUTOFF_DEFAULT_HZ);
    updateAudioEffect('cutoff', 'value', SUB_CUTOFF_DEFAULT_HZ);
  });
  _busScope.on('state:audio.subFreq', () => {
    const hz = getState('audio.subFreq');
    setRangeValueById('cutoff-slider', hz);
    showCutoff(hz);
  });

  // Reverb preset grid
  document.querySelectorAll<HTMLElement>('#grid-reverb .ch-opt[data-rvb-type]').forEach((opt) => {
    opt.addEventListener('click', () => {
      if (_guardHostCtrl()) return;
      const type = opt.dataset.rvbType!;
      _reverbAdvancedOpened = type === 'advanced';
      syncReverbSlidersToPreset(type);
      // Off resets reverb; Hall/Space apply preset; Advanced is UI-only
      if (type === 'off') {
        bus.emit('audio:reverb-type-change', 'off');
        _notifyGuestOnlyEffects();
      } else if (type !== 'advanced') {
        bus.emit('audio:reverb-type-change', type);
        _notifyGuestOnlyEffects();
      }
    });
  });

  for (const [param, id] of Object.entries(REVERB_SLIDER_IDS)) {
    $on(id, 'input', function (this: HTMLInputElement) {
      if (_isGuestLocked()) return;
      _reverbAdvancedOpened = true;
      updateAudioEffect('reverb', param, Number(this.value), true);
    });
    $on(id, 'change', function (this: HTMLInputElement) {
      if (_isGuestLocked()) return;
      updateAudioEffect('reverb', param, Number(this.value));
    });
    // The default written beside the slider puts it back, for mouse, touch and
    // keyboard alike.
    $on(`${id.replace('-slider', '')}-default-btn`, 'click', () => {
      if (_guardHostCtrl()) return;
      const value = REVERB_DEFAULTS[param as keyof ReverbUiPreset];
      _reverbAdvancedOpened = true;
      setRangeValueById(id, value);
      updateAudioEffect('reverb', param, value);
    });
  }

  // Guest UI sync: when host changes reverb preset
  _busScope.on('ui:sync-reverb-preset', (type: string) => {
    syncReverbControlsFromAudio(type);
  });
  syncReverbControlsFromAudio();
  refreshValueDisplays();

  // EQ preset grid
  document.querySelectorAll<HTMLElement>('#grid-eq .ch-opt[data-eq-type]').forEach((opt) => {
    opt.addEventListener('click', () => {
      if (_guardHostCtrl()) return;
      const type = opt.dataset.eqType!;
      _eqAdvancedOpened = type === 'advanced';
      if (type === 'off') {
        resetEQ(); // resetEQ triggers ui:sync-eq-preset('off') which calls syncEqSlidersToPreset
        _notifyGuestOnlyEffects();
        return;
      }
      syncEqSlidersToPreset(type);
      if (type !== 'advanced') {
        const preset = EQ_PRESETS[type];
        if (preset && setEQPreset(preset)) _notifyGuestOnlyEffects();
      }
    });
  });

  // Guest UI sync: when host changes EQ preset
  _busScope.on('ui:sync-eq-preset', (type: string) => {
    // The bands came first: a panel still held open here has nothing to follow.
    if (_eqAdvancedOpened && detectEqPreset() === type) return;
    _eqAdvancedOpened = false;
    syncEqSlidersToPreset(type);
  });

  // EQ sliders
  for (let i = 0; i < 5; i++) {
    $on(`eq-slider-${i}`, 'input', function (this: HTMLInputElement) {
      if (_isGuestLocked()) return;
      _eqAdvancedOpened = true;
      setEQ(i, Number(this.value), true);
    });
    $on(`eq-slider-${i}`, 'change', function (this: HTMLInputElement) {
      if (_isGuestLocked()) return;
      setEQ(i, Number(this.value));
    });
    $on(`eq-slider-${i}`, 'dblclick', () => {
      if (_guardHostCtrl()) return;
      _eqAdvancedOpened = true;
      setRangeValueById(`eq-slider-${i}`, 0);
      setEQ(i, 0);
    });
  }

  // Virtual effects share one compact card while retaining independent state.
  document
    .querySelectorAll<HTMLElement>('#grid-virtual-effects [data-virtual-effect]')
    .forEach((opt) => {
      opt.addEventListener('click', () => {
        if (_guardHostCtrl()) return;
        const effect = opt.dataset.virtualEffect;
        if (effect === 'off') disableAllVirtualEffects();
        else if (effect === 'bass' || effect === 'treble' || effect === 'surround') {
          toggleVirtualEffect(effect);
        }
      });
    });
  syncVirtualEffectsControls();
  // Demo controls and snapshot restoration can change the audio state without
  // a separate UI sync event. Reflect that same state without issuing commands.
  _busScope.on('state:audio.virtualBass', () => syncVirtualEffectsControls());
  _busScope.on('state:audio.exciter', () => syncVirtualEffectsControls());
  _busScope.on('state:audio.stereoWidth', () => syncVirtualEffectsControls());

  // Manual sync popup
  $on('btn-nudge-minus10', 'click', () => bus.emit('sync:nudge', -10));
  $on('btn-nudge-minus1', 'click', () => bus.emit('sync:nudge', -1));
  $on('btn-nudge-plus1', 'click', () => bus.emit('sync:nudge', 1));
  $on('btn-nudge-plus10', 'click', () => bus.emit('sync:nudge', 10));
  $on('btn-auto-sync', 'click', () => bus.emit('sync:auto-sync'));
  $on('btn-sync-done', 'click', () => bus.emit('sync:close-manual'));

  // ─── Guest UI Sync: host broadcasts setting changes ──────────

  // Reverb individual slider sync (from host broadcast)
  _busScope.on('ui:sync-reverb-param', (param: string, value: number) => {
    const sliderId = REVERB_SLIDER_IDS[param];
    if (sliderId && setRangeValueById(sliderId, value) && yieldsToRoom('reverb-sliders-area')) {
      _reverbAdvancedOpened = false;
    }
    formatReverbValDisp(param, value);

    // Sync preset chip: detect if current values match a named preset
    syncReverbPresetFromCurrentSliders();
  });

  // Surround toggle sync (from host broadcast)
  _busScope.on('ui:sync-surround', (on: boolean) => {
    syncVirtualEffectsControls({ ...readVirtualEffectsToggleState(), surround: on });
  });

  // Virtual Bass toggle sync (from host broadcast)
  _busScope.on('ui:sync-vbass', (on: boolean) => {
    syncVirtualEffectsControls({ ...readVirtualEffectsToggleState(), bass: on });
  });

  // Exciter toggle sync (from host broadcast)
  _busScope.on('ui:sync-exciter', (on: boolean) => {
    syncVirtualEffectsControls({ ...readVirtualEffectsToggleState(), treble: on });
  });

  // EQ band slider/label sync (from audio module via bus, avoids audio→DOM coupling)
  _busScope.on('ui:sync-eq-band', (bandIdx: number, value: number) => {
    showEqValue(bandIdx, value);
    if (setRangeValueById(`eq-slider-${bandIdx}`, value) && yieldsToRoom('eq-sliders-area')) {
      _eqAdvancedOpened = false;
    }
    syncEqPresetFromCurrentSliders();
  });

  // ─── Host-Ctrl Lock UI update on role change ──────────────────

  // Update lock state when connection/role changes (fires on connect, OP grant/revoke, session start)
  _busScope.on('network:role-badge-update', () => _updateHostCtrlLockUI());
  _busScope.on('state:network.hostConn', () => _updateHostCtrlLockUI());
  _busScope.on('state:network.appRole', () => _updateHostCtrlLockUI());
  _busScope.on('state:network.standardRoomCapabilities', () => _updateHostCtrlLockUI());
  _busScope.on('state:room.context', () => _updateHostCtrlLockUI());
  _updateHostCtrlLockUI();

  // Language switch → refresh what this panel composes with t() at runtime
  // (lock reasons, band names, role description) and the language picker.
  _busScope.on('i18n:changed', () => {
    _updateHostCtrlLockUI();
    syncEqBandLabels();
    refreshValueDisplays();
    refreshLanguageControls();
    updateLanguageScrollMask();
    syncStandardRoleDescription();
  });

  // Initial theme: restore from localStorage (defaults to system; 'system'
  // auto-resolves). It applies at once and never cross-fades.
  try {
    const savedTheme = localStorage.getItem('musixquare-theme');
    setTheme(savedTheme || 'system', false);
  } catch {
    setTheme('system', false);
  }
  watchDevicePreference(DEVICE_THEME_QUERY, followDeviceTheme);
  // The palette itself follows the device in CSS; the browser's bar does not.
  watchDevicePreference(DEVICE_CONTRAST_QUERY, () => syncAppThemeChrome());

  // ─── Desktop Settings Sub-Tab Navigation ──────────────────────
  initSettingsSubtabs();
  _busScope.on('ui:show-settings-subtab', switchSettingsSubtab);

  log.info('[Settings] Initialized');
}

// ─── Settings Sub-Tab Switching (Desktop) ─────────────────────────

function initSettingsSubtabs(): void {
  document.querySelectorAll<HTMLElement>('.subtab-pill').forEach((btn) => {
    btn.addEventListener('click', () => {
      const subtab = btn.dataset.subtab;
      if (!subtab) return;
      switchSettingsSubtab(subtab);
      bus.emit('ui:settings-subtab-chosen', subtab);
    });
  });
}

function switchSettingsSubtab(id: string): void {
  const settingsPanel = getUiElement('tab-settings');
  // Every subtab scrolls in the one body, so a newly opened one starts at its top.
  const body = settingsPanel?.querySelector<HTMLElement>('.tab-body');
  const opened = document.querySelector<HTMLElement>('.subtab-pill.active')?.dataset.subtab;
  syncExclusivePressedState(
    document.querySelectorAll<HTMLElement>('.subtab-pill[data-subtab]'),
    (element) => element.dataset.subtab === id,
  );
  document
    .querySelectorAll<HTMLElement>('.settings-subtab-panel')
    .forEach((p) => p.classList.toggle('active', p.dataset.panel === id));
  if (body && opened !== id) body.scrollTop = 0;
  if (settingsPanel) bus.emit('ui:scrollbar-reveal', settingsPanel);
}
