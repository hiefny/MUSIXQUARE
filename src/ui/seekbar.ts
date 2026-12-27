/**
 * MUSIXQUARE — Seekbar Module
 *
 * Manages: Seek slider, rAF interpolation loop, time display,
 * duration updates, YouTube time sync, ended-check polling.
 *
 * Keeps seek and time-display state isolated from the broader player controls.
 */

import { bus, createBusScope } from '../core/events.ts';
import { DESKTOP_LAYOUT_QUERY, isDesktopLayout } from '../core/layout-breakpoints.ts';
import { getState, setState } from '../core/state.ts';
import { setManagedTimer, clearManagedTimer } from '../core/timers.ts';
import {
  fmtTime,
  getCurrentTrackLength,
  getTrackPosition,
  isFilePipelineBusyForPlay,
  seekTo,
} from '../player/transport.ts';
import { getPlaybackModeActivitySnapshot, isPlaybackStandingFile } from '../player/ownership.ts';
import { getCurrentAudioBuffer } from '../player/_state.ts';
import { getPendingOperatorSeek } from '../player/operator-seek.ts';
import { getCurrentQueueItemId } from '../player/queue-model.ts';
import { getRoomContext, hasRoomCapability } from '../rooms/authority.ts';
import {
  roomCapabilityFeedbackMessage,
  roomCapabilityFeedbackTip,
  showRoomCapabilityRequired,
} from '../rooms/permission-feedback.ts';
import { t } from '../i18n/index.ts';
import { YOUTUBE_LIVE_HEAD_TOLERANCE_SEC } from '../youtube/constants.ts';
import { isYouTubeStartArmBusy } from '../youtube/start-ownership.ts';
import { isProPlaybackTrackSelectionPending } from '../pro-room/playback-authority-hooks.ts';
import type { ProPlaybackUiControlPendingEvent, QueueItemId } from '../types/index.ts';
import { setControlHint, setControlUnavailable } from './control-hint.ts';
import {
  awaitsDragDirection,
  cancelRangeDrag,
  getRangeKeyboardStep,
  moveRangeValue,
  syncRangeProgress,
} from './range-drag.ts';
import { setTextInPlace } from './text-in-place.ts';
import { showToast } from './toast.ts';

type SeekUnavailableReason = 'no-media' | 'not-ready' | 'permission' | 'system-audio';

export function getSeekUnavailableReason(): SeekUnavailableReason | null {
  if (isProPlaybackTrackSelectionPending() || _proPlaybackTransitionLoading) return 'not-ready';
  const playback = getPlaybackModeActivitySnapshot();
  if (playback.activity === 'idle') return 'no-media';
  if (playback.mode === 'system-audio') return 'system-audio';
  if (playback.mode === 'file' && isFilePipelineBusyForPlay()) return 'not-ready';
  if (playback.mode === 'youtube' && isYouTubeStartArmBusy()) return 'not-ready';

  // Idle/demo playback intentionally remains locally seekable. Once a room
  // role exists, however, project the same capability that transport.seekTo
  // uses before the thumb can move, so a denied drag never snaps back later.
  const roomAuthorityApplies =
    getRoomContext().kind === 'pro' || getState('network.appRole') !== 'idle';
  if (roomAuthorityApplies && !hasRoomCapability('playback.control')) return 'permission';
  return null;
}

function getSeekUnavailableMessage(reason: SeekUnavailableReason): string {
  if (reason === 'permission') return roomCapabilityFeedbackMessage('playback.control');
  if (reason === 'system-audio') return t('player.seek_unavailable_system_audio');
  if (reason === 'not-ready') return t('toast.sync_not_ready');
  return t('player.no_media');
}

/**
 * The bar is stricter than seekTo in two states, and a time link keeps working
 * there. While a start is being prepared, seekTo moves a YouTube start and a
 * PRO room replaces its own. An administrator's or a PRO member's request goes
 * to the room, which can be playing before this device has its media.
 */
function getTimeLinkUnavailableReason(): SeekUnavailableReason | null {
  const reason = getSeekUnavailableReason();
  const roomDecides = getRoomContext().kind === 'pro' || getState('network.hostConn') !== null;
  if (reason === 'no-media') return roomDecides && getCurrentQueueItemId() ? null : reason;
  if (reason === 'not-ready') return !roomDecides && isFilePipelineBusyForPlay() ? reason : null;
  // seekTo explains a missing permission itself.
  return reason === 'permission' ? null : reason;
}

/**
 * Follow a time written in chat. The link always looks the same, and a time
 * people agreed to meet at looks like one too, so say why nothing moved.
 */
export function seekFromTimeLink(seconds: number, label: string): void {
  const reason = getTimeLinkUnavailableReason();
  if (reason) {
    showToast(getSeekUnavailableMessage(reason));
    return;
  }
  // While a selection waits for the PRO server the length is still the old
  // track's, and seekTo says that the new one is not ready.
  const length = isProPlaybackTrackSelectionPending() ? 0 : getCurrentTrackLength();
  if (length > 0 && seconds > length && getSeekUnavailableReason() !== 'permission') {
    showToast(t('chat.seek_past_end', { time: label }));
    return;
  }
  seekTo(toPlayablePosition(seconds));
}

/**
 * The bar's hint, which also describes it, names the blocking state in one
 * phrase; a denied drag keeps the toast's sentence above. Sharing reads the
 * same as on the sync and media buttons: the hint sits on the bar itself, so it
 * need not say what is blocked.
 */
function getSeekUnavailableTip(reason: SeekUnavailableReason): string {
  if (reason === 'permission') return roomCapabilityFeedbackTip('playback.control');
  if (reason === 'system-audio') return t('system_audio.sharing');
  if (reason === 'not-ready') return t('player.not_ready_tip');
  return t('player.no_media');
}

const UNAVAILABLE_TIME_TEXT = '-:--';

// The row whose length the total shows, null while the total is unknown.
let _totalQueueItemId: QueueItemId | null = null;

function renderTotalLength(max: string, text: string): void {
  const slider = document.getElementById('seek-slider') as HTMLInputElement | null;
  const total = document.getElementById('time-dur');
  if (slider && slider.max !== max) setSeekSliderMax(slider, max);
  if (total) setTextInPlace(total, text);
}

/** While a file loads, do not show the length of the track before it. */
function dropForeignTotalLength(): void {
  const queueItemId = getCurrentQueueItemId();
  if (
    getPlaybackModeActivitySnapshot().mode !== 'file' ||
    queueItemId === null ||
    queueItemId === _totalQueueItemId
  ) {
    return;
  }
  const length =
    getState('files.current')?.queueItemId === queueItemId ? getCurrentTrackLength() : 0;
  if (length > 0) {
    _totalQueueItemId = queueItemId;
    renderTotalLength(String(length), fmtTime(length));
    return;
  }
  if (_totalQueueItemId === null) return;
  _totalQueueItemId = null;
  renderTotalLength('0', UNAVAILABLE_TIME_TEXT);
}

/**
 * What the running live on the bar can play now, or null for anything else. Its
 * bar runs from how far back it rewinds to the present, and the place of the
 * total time is the button that goes there.
 */
let _live: { readonly start: number; readonly head: number } | null = null;

/** A live has no place before how far back it rewinds, and none after the present. */
function toPlayablePosition(seconds: number): number {
  return _live ? Math.min(_live.head, Math.max(_live.start, seconds)) : seconds;
}

/**
 * What the right end of a live's bar asks for: the present, which moved on
 * during a drag. The host's iframe can know a later one than an
 * administrator's, and limits what is past its own.
 */
function getPresentToAskFor(): number {
  const margin = getState('network.hostConn') ? YOUTUBE_LIVE_HEAD_TOLERANCE_SEC : 0;
  return toPlayablePosition(Infinity) + margin;
}

function showLiveButton(shown: boolean): void {
  const total = document.getElementById('time-dur');
  const button = document.getElementById('time-live');
  if (total) total.hidden = shown;
  if (button) button.hidden = !shown;
}

/** The bar shows something else: it starts at 0 again, and its length is unknown. */
function leaveLiveTimeline(): void {
  if (!_live) return;
  _live = null;
  _totalQueueItemId = null;
  showLiveButton(false);
  const slider = document.getElementById('seek-slider') as HTMLInputElement | null;
  const total = document.getElementById('time-dur');
  if (slider) {
    slider.min = '0';
    setSeekSliderMax(slider, '0');
    setSeekSliderValue(slider, '0');
  }
  if (total) setTextInPlace(total, UNAVAILABLE_TIME_TEXT);
}

function renderLiveTimeline(
  slider: HTMLInputElement | null,
  live: NonNullable<typeof _live>,
): void {
  if (!_live) showLiveButton(true);
  _live = live;
  // A drag, or keys still moving the bar, keep the ends they began with.
  if (!slider || getState('player.isSeeking')) return;
  // The range counts its steps from its left end, so a whole second there keeps
  // every value at the tenths that snapSeekValue writes. A live that does not
  // rewind still needs a left end before the present, or its full bar is empty.
  const head = Math.floor(live.head * 10) / 10;
  const min = String(Math.min(Math.ceil(live.start), Math.ceil(head) - 1));
  const max = String(head);
  if (slider.min === min && slider.max === max) return;
  slider.min = min;
  setSeekSliderMax(slider, max);
}

function getTimelineUnavailableReason(): 'no-media' | 'system-audio' | null {
  const mode = getPlaybackModeActivitySnapshot().mode;
  if (mode === 'system-audio') return 'system-audio';
  if (mode === null) return 'no-media';
  return null;
}

function renderUnavailableTimeline(
  reason: 'no-media' | 'system-audio' = getTimelineUnavailableReason() ?? 'no-media',
): void {
  leaveLiveTimeline();
  const slider = document.getElementById('seek-slider') as HTMLInputElement | null;
  const current = document.getElementById('time-curr');
  const total = document.getElementById('time-dur');
  if (slider) {
    setSeekSliderValue(slider, '0');
    setSeekSliderMax(slider, '0');
    // The control-hint helper owns availability; the seek gate's reason, when
    // there is one, names the blocking state more precisely than the timeline.
    renderSeekAvailability(slider, getSeekUnavailableReason() ?? reason);
    // The description says why. The same words as the value would be read twice.
    slider.setAttribute('aria-valuetext', '0:00');
  }
  if (current) setTextInPlace(current, UNAVAILABLE_TIME_TEXT);
  if (total) setTextInPlace(total, UNAVAILABLE_TIME_TEXT);
  _totalQueueItemId = null;
}

function isSystemAudioMode(): boolean {
  return getPlaybackModeActivitySnapshot().mode === 'system-audio';
}

function shouldStopSeekLoop(): boolean {
  const playback = getPlaybackModeActivitySnapshot();
  return playback.activity === 'idle' || playback.activity === 'paused';
}

function isFileActivelyPlaying(): boolean {
  const playback = getPlaybackModeActivitySnapshot();
  return playback.mode === 'file' && playback.activity === 'playing';
}

function setSeekSliderValue(slider: HTMLInputElement, value: string): void {
  slider.value = value;
  _lastSeekValue = Number(slider.value);
  syncRangeProgress(slider);
}

function setSeekSliderMax(slider: HTMLInputElement, value: string): void {
  slider.max = value;
  _lastSeekValue = Number(slider.value);
  syncRangeProgress(slider);
}

// index.html gives the seek range step="0.1". The browser rounds every value
// to that step, one step lower past a max between steps, so this string is
// exactly what slider.value reads back.
function snapSeekValue(seconds: number, max: number, min = 0): string {
  return String(Math.max(min, Math.min(Math.round(seconds * 10), Math.floor(max * 10)) / 10));
}

const SEEK_DRAFT_RELEASE_TIMER = 'seekbar-draft-release';
const SEEK_DRAFT_RELEASE_FALLBACK_MS = 350;
// Keys and a screen reader's adjustments move the draft at once, and seek once,
// after the last of them: every seek restarts the sound in the whole room.
// While the room is paused there is no sound to restart, and Play may follow.
const SEEK_KEY_COMMIT_TIMER = 'seekbar-key-commit';
const SEEK_KEY_COMMIT_DELAY_MS = 350;
/** Where the keys have moved the draft and nothing has seeked yet. */
let _seekKeyTarget: number | null = null;
let _seekKeyGesture = false;
let _seekKeyHeld = false;
/** The value the range showed before the next input event. */
let _lastSeekValue = 0;
let _seekDraftActive = false;
let _seekDenialFeedbackActive = false;
let _proPlaybackTransitionLoading = false;
let _seekGestureStarted = false;
let _seekGestureCancelled = false;
let _seekGestureRoom = getRoomContext();

function beginSeekGesture(): void {
  _seekGestureStarted = true;
  _seekGestureCancelled = false;
  _seekGestureRoom = getRoomContext();
}

function cancelSeekGesture(): void {
  // Keep this tombstone after pointerup and the visual draft timeout: iOS can
  // deliver change later, and a remote revoke/regrant must not revive it.
  // Keys that are up have delivered every change already.
  if (_seekKeyGesture && !_seekKeyHeld) endSeekGesture();
  else if (_seekGestureStarted) _seekGestureCancelled = true;
  finishSeekDraft();
}

function anchorSeekDraft(slider: HTMLInputElement): void {
  const value = Number.parseFloat(slider.value);
  if (!Number.isFinite(value) || value < 0) return;
  _rafAnchorTime = value;
  _rafAnchorTs = performance.now();
}

function beginSeekDraft(slider: HTMLInputElement): void {
  clearManagedTimer(SEEK_DRAFT_RELEASE_TIMER);
  anchorSeekDraft(slider);
  if (_seekDraftActive && getState('player.isSeeking')) return;
  _seekDraftActive = true;
  setState('player.isSeeking', true);
}

function renderCanonicalSeekPosition(slider: HTMLInputElement): void {
  const projection = getPendingSeekProjection();
  const livePosition = getTrackPosition();
  const canonicalPosition =
    projection?.targetSeconds ??
    (Number.isFinite(livePosition) && livePosition >= 0 ? livePosition : 0);
  renderSeekPosition(canonicalPosition);
  syncRangeProgress(slider);
}

function renderCurrentTimeline(slider: HTMLInputElement): void {
  const timelineReason = getTimelineUnavailableReason();
  if (timelineReason) renderUnavailableTimeline(timelineReason);
  else renderCanonicalSeekPosition(slider);
}

function showSeekUnavailableFeedback(reason: SeekUnavailableReason): void {
  if (_seekDenialFeedbackActive) return;
  _seekDenialFeedbackActive = true;
  if (reason === 'permission') {
    showRoomCapabilityRequired('playback.control');
  } else {
    showToast(getSeekUnavailableMessage(reason));
  }
}

function rejectSeekInteraction(slider: HTMLInputElement, announce = true): boolean {
  const reason = getSeekUnavailableReason();
  if (!reason && !_seekGestureCancelled) return false;
  cancelSeekGesture();
  renderCurrentTimeline(slider);
  syncSeekAvailability(slider);
  if (announce && reason) showSeekUnavailableFeedback(reason);
  return true;
}

function syncSeekAvailability(
  slider = document.getElementById('seek-slider') as HTMLInputElement | null,
): void {
  if (!slider) return;
  renderSeekAvailability(slider, getSeekUnavailableReason());
}

/** The live button is the bar's right end, so it is unavailable with the bar. */
function renderSeekAvailability(
  slider: HTMLInputElement,
  reason: SeekUnavailableReason | null,
): void {
  const tip = reason ? getSeekUnavailableTip(reason) : null;
  setControlUnavailable(slider, tip, { describe: true });
  const liveButton = document.getElementById('time-live');
  if (!liveButton) return;
  setControlHint(liveButton, t('player.go_live'));
  setControlUnavailable(liveButton, tip, { describe: true });
}

function finishSeekDraft(slider?: HTMLInputElement): void {
  clearManagedTimer(SEEK_DRAFT_RELEASE_TIMER);
  dropSeekKeyTarget();
  if (slider) anchorSeekDraft(slider);
  _seekDraftActive = false;
  setState('player.isSeeking', false);
}

function scheduleSeekDraftRelease(slider: HTMLInputElement): void {
  if (!_seekDraftActive && !getState('player.isSeeking')) return;
  anchorSeekDraft(slider);
  // iOS may deliver pointerup before the range input's change event. Hold the
  // draft across that render opportunity so the old physical position cannot
  // repaint between release and command admission.
  setManagedTimer(
    SEEK_DRAFT_RELEASE_TIMER,
    () => finishSeekDraft(slider),
    SEEK_DRAFT_RELEASE_FALLBACK_MS,
  );
}

function commitSeek(slider: HTMLInputElement, seekTime: number): void {
  try {
    if (rejectSeekInteraction(slider)) return;
    beginSeekDraft(slider);
    // PRO command admission emits its pending token synchronously. Release
    // the input draft only after that longer-lived projection can take over.
    const atHead = _live !== null && seekTime >= Number(slider.max);
    const asked = seekTo(atHead ? getPresentToAskFor() : toPlayablePosition(seekTime));
    if (!asked) renderCurrentTimeline(slider);
  } finally {
    finishSeekDraft(slider);
    endSeekGesture();
  }
}

/** Finish a drag at the right end of a live, wherever the bar is. */
function seekToLiveHead(slider: HTMLInputElement): void {
  dropSeekKeyTarget();
  beginSeekGesture();
  _seekKeyGesture = false;
  _seekDenialFeedbackActive = false;
  const head = Number(slider.max);
  if (!getSeekUnavailableReason()) {
    // Playing there already: a seek would only make every device load it again.
    if (Number(slider.value) >= head && getPlaybackModeActivitySnapshot().activity === 'playing') {
      endSeekGesture();
      return;
    }
    renderSeekPosition(head);
  }
  commitSeek(slider, head);
}

function endSeekGesture(): void {
  // The change consumes the gesture, including a rejected late change.
  // Accessibility sliders can send fresh input/change without a pointer
  // or keydown; a completed gesture must not leave them cancelled.
  _seekGestureStarted = false;
  _seekGestureCancelled = false;
  _seekKeyGesture = false;
}

function dropSeekKeyTarget(): void {
  clearManagedTimer(SEEK_KEY_COMMIT_TIMER);
  _seekKeyTarget = null;
}

function commitSeekKeys(slider: HTMLInputElement): void {
  if (_seekKeyTarget !== null) commitSeek(slider, _seekKeyTarget);
}

function scheduleSeekKeyCommit(slider: HTMLInputElement): void {
  if (getPlaybackModeActivitySnapshot().activity === 'paused') {
    commitSeekKeys(slider);
    // Until the seek has landed, an older position must not repaint the bar
    // and become the start of the next press.
    beginSeekDraft(slider);
    scheduleSeekDraftRelease(slider);
    return;
  }
  setManagedTimer(SEEK_KEY_COMMIT_TIMER, () => commitSeekKeys(slider), SEEK_KEY_COMMIT_DELAY_MS);
}

/**
 * A screen reader's own adjustment (VoiceOver's swipe) arrives as one input
 * event a single `step` away, with no pointer and no key. That step is the
 * pointer's precision, so move by the arrow keys' distance instead.
 */
function applyAssistiveSeekStep(slider: HTMLInputElement): void {
  if (_seekGestureStarted) return;
  const step = Number(slider.step);
  const keyboardStep = getRangeKeyboardStep(slider);
  const moved = Number(slider.value) - _lastSeekValue;
  if (keyboardStep === null || !(step > 0) || Math.abs(Math.abs(moved) - step) > step / 2) return;
  moveRangeValue(slider, _lastSeekValue, moved > 0 ? keyboardStep : -keyboardStep);
  _seekKeyGesture = true;
}

// ─── Seek Bar Input Events ──────────────────────────────────────

function initSeekBarInput(signal?: AbortSignal): void {
  const slider = document.getElementById('seek-slider') as HTMLInputElement | null;
  if (!slider) return;
  _lastSeekValue = Number(slider.value);
  document
    .getElementById('time-live')
    ?.addEventListener('click', () => seekToLiveHead(slider), { signal });

  let activePointerId: number | null = null;
  const beginPointerDraft = (event: Event, announce = true) => {
    // The pointer takes over a position that the keys have not seeked to yet.
    dropSeekKeyTarget();
    beginSeekGesture();
    _seekKeyGesture = false;
    _seekDenialFeedbackActive = false;
    if (rejectSeekInteraction(slider, announce)) {
      event.preventDefault();
      return;
    }
    beginSeekDraft(slider);
  };
  slider.addEventListener(
    'pointerdown',
    (event) => {
      if (event.button !== 0 || activePointerId !== null) return;
      activePointerId = event.pointerId;
      // A finger may only be scrolling the page: a tap or a drag explains the
      // unavailable bar through the input or change it goes on to send.
      beginPointerDraft(event, !awaitsDragDirection(slider, event));
    },
    { signal },
  );
  // Pointer-enabled browsers dispatch compatibility mouse/touch events after
  // pointerdown. Keep the legacy listeners only as a fallback so one physical
  // drag cannot open the same permission feedback twice.
  slider.addEventListener(
    'mousedown',
    (event) => {
      if (typeof PointerEvent !== 'undefined') return;
      beginPointerDraft(event);
    },
    { signal },
  );
  slider.addEventListener(
    'touchstart',
    (event) => {
      if (typeof PointerEvent !== 'undefined') return;
      beginPointerDraft(event);
    },
    {
      passive: false,
      signal,
    },
  );
  slider.addEventListener(
    'input',
    () => {
      if (rejectSeekInteraction(slider)) return;
      applyAssistiveSeekStep(slider);
      _lastSeekValue = Number(slider.value);
      // Keyboard seeks do not have a pointerdown/touchstart boundary.
      beginSeekDraft(slider);
      const formatted = fmtTime(parseFloat(slider.value));
      const tc = document.getElementById('time-curr');
      if (tc) setTextInPlace(tc, formatted);
      slider.setAttribute('aria-valuetext', formatted);
    },
    { signal },
  );

  slider.addEventListener(
    'change',
    () => {
      const seekTime = parseFloat(slider.value);
      if (!_seekKeyGesture || getSeekUnavailableReason() || _seekGestureCancelled) {
        commitSeek(slider, seekTime);
        return;
      }
      beginSeekDraft(slider);
      _seekKeyTarget = seekTime;
      if (!_seekKeyHeld) scheduleSeekKeyCommit(slider);
    },
    { signal },
  );

  // A second touch can end or lose its implicit capture while the first still
  // owns the range. Keep the timeline draft with that same pointer owner.
  const finishPointerDraft = (event: PointerEvent) => {
    if (activePointerId === null || event.pointerId !== activePointerId) return;
    activePointerId = null;
    if (event.type !== 'pointercancel') {
      scheduleSeekDraftRelease(slider);
      return;
    }
    // The browser or the system took the touch away. Drop the drag before the
    // range guard commits it, so the room stays where it was.
    const moved = slider.classList.contains('is-dragging');
    cancelRangeDrag(slider);
    if (moved) renderCurrentTimeline(slider);
    finishSeekDraft(slider);
    endSeekGesture();
  };
  const finishLegacyDraft = (event: Event) => {
    if (typeof PointerEvent !== 'undefined') return;
    if (event.type === 'touchcancel') finishSeekDraft(slider);
    else scheduleSeekDraftRelease(slider);
  };
  slider.addEventListener('mouseup', finishLegacyDraft, { signal });
  slider.addEventListener('pointerup', finishPointerDraft, { signal });
  slider.addEventListener('lostpointercapture', finishPointerDraft, { signal });
  slider.addEventListener('touchend', finishLegacyDraft, {
    passive: true,
    signal,
  });
  // Capture runs ahead of the range guard, whichever was installed first.
  slider.addEventListener('pointercancel', finishPointerDraft, { capture: true, signal });
  slider.addEventListener('touchcancel', finishLegacyDraft, {
    passive: true,
    signal,
  });
  slider.addEventListener('contextmenu', () => finishSeekDraft(slider), { signal });
  slider.addEventListener(
    'blur',
    () => {
      _seekKeyHeld = false;
      if (_seekKeyTarget !== null) commitSeekKeys(slider);
      else if (_seekKeyGesture) endSeekGesture();
      finishSeekDraft(slider);
    },
    { signal },
  );
  const seekKeys = [
    'ArrowLeft',
    'ArrowRight',
    'ArrowUp',
    'ArrowDown',
    'Home',
    'End',
    'PageUp',
    'PageDown',
  ];
  slider.addEventListener(
    'keydown',
    (event) => {
      if (!seekKeys.includes(event.key)) return;
      // A held key stays one gesture: its repeats must not carry on into the
      // next track, or past a permission that was taken away.
      if (!event.repeat || !_seekGestureStarted) {
        beginSeekGesture();
        _seekDenialFeedbackActive = false;
      }
      _seekKeyGesture = true;
      _seekKeyHeld = true;
      clearManagedTimer(SEEK_KEY_COMMIT_TIMER);
      if (rejectSeekInteraction(slider)) event.preventDefault();
    },
    { signal },
  );
  slider.addEventListener(
    'keyup',
    (event) => {
      _seekDenialFeedbackActive = false;
      if (!_seekKeyHeld || !seekKeys.includes(event.key)) return;
      _seekKeyHeld = false;
      if (_seekKeyTarget !== null) scheduleSeekKeyCommit(slider);
      else if (_seekKeyGesture) endSeekGesture();
    },
    { signal },
  );

  syncSeekAvailability(slider);
}

// ─── rAF Interpolation Loop ─────────────────────────────────────

let _rafId: number | null = null;
let _systemAudioPollTimer: number | null = null;
// Playback wants the loop; frames run only while the seek bar can be seen.
let _seekLoopActive = false;
let _rafAnchorTime = 0;
let _rafAnchorTs = 0;
let _rafLastFmtSec = -1;
let _systemAudioZerosApplied = false;
interface PendingSeekProjection {
  readonly token: number;
  readonly queueItemId: QueueItemId | null;
  readonly targetSeconds: number;
}

let _pendingProSeek: PendingSeekProjection | null = null;
const SYSTEM_AUDIO_POLL_MS = 1000;

function getPendingSeekProjection(): Pick<PendingSeekProjection, 'targetSeconds'> | null {
  return _pendingProSeek ?? getPendingOperatorSeek();
}

function createPendingSeekProjection(
  event: Readonly<ProPlaybackUiControlPendingEvent>,
): PendingSeekProjection {
  return {
    token: event.token,
    queueItemId: event.queueItemId,
    targetSeconds: event.targetSeconds,
  };
}

function clearPendingSeekProjections(): void {
  _pendingProSeek = null;
}

function keepOnlyCurrentQueueProjections(): PendingSeekProjection | null {
  const queueItemId = getCurrentQueueItemId();
  if (_pendingProSeek?.queueItemId !== queueItemId) _pendingProSeek = null;
  return _pendingProSeek;
}

function renderSeekPosition(positionSeconds: number): void {
  const safePosition = Number.isFinite(positionSeconds) ? Math.max(0, positionSeconds) : 0;
  const slider = document.getElementById('seek-slider') as HTMLInputElement | null;
  const current = document.getElementById('time-curr');
  const formatted = fmtTime(safePosition);
  if (slider) {
    setSeekSliderValue(slider, String(safePosition));
    slider.setAttribute('aria-valuetext', formatted);
  }
  if (current) setTextInPlace(current, formatted);
  _rafLastFmtSec = Math.floor(safePosition);
}

function _seekRafLoop(now: number): void {
  _rafId = null;
  // System audio has no seekable timeline — render the unavailable state once
  // and then poll at 1Hz so leaving the mode resumes ordinary interpolation.
  // Previously this branch wrote the same zeros every frame at 60fps, which
  // was wasted DOM work (and battery on mobile) for a static display.
  // We still need to poll so the loop can resume normal interpolation when
  // the user exits system-audio mode.
  if (isSystemAudioMode()) {
    if (!_systemAudioZerosApplied) {
      renderUnavailableTimeline('system-audio');
      _systemAudioZerosApplied = true;
    }
    _systemAudioPollTimer = window.setTimeout(() => {
      _systemAudioPollTimer = null;
      _rafId = requestAnimationFrame(_seekRafLoop);
    }, SYSTEM_AUDIO_POLL_MS);
    return;
  }
  _systemAudioZerosApplied = false;

  const isSeeking = getState('player.isSeeking');
  // Only interpolate while the audio is actually playing. Without this guard
  // the loop kept advancing _rafAnchorTime + dt during the host's 3-second
  // autoPlayDelay, during decode, or while paused — so the thumb crawled
  // forward (the "drrrr" jitter), then snapped back to 0 once play(0) hit
  // and reset the anchor. PLAYING_SYSTEM_AUDIO short-circuits above, so this
  // narrowing to PLAYING_AUDIO covers the only state where wall-clock
  // interpolation is correct. PAUSED / IDLE / DECODING leave the thumb
  // wherever it last was, which matches user expectation.
  const isPlaying = isFileActivelyPlaying();
  if (!isSeeking && !getPendingSeekProjection() && isPlaying) {
    const slider = document.getElementById('seek-slider') as HTMLInputElement | null;
    const tc = document.getElementById('time-curr');
    if (slider) {
      const dt = (now - _rafAnchorTs) / 1000;
      const max = parseFloat(slider.max) || 0;
      const interpolated = Math.min(_rafAnchorTime + dt, max);
      // Most frames land on the step already shown. Skip only those, never
      // sub-pixel moves: keyboard and VoiceOver stepping and drag anchoring
      // read slider.value.
      const value = snapSeekValue(interpolated, max);
      if (value !== slider.value) setSeekSliderValue(slider, value);

      const sec = Math.floor(interpolated);
      if (sec !== _rafLastFmtSec) {
        _rafLastFmtSec = sec;
        const fmt = fmtTime(interpolated);
        slider.setAttribute('aria-valuetext', fmt);
        if (tc) setTextInPlace(tc, fmt);
      }
    }
  }
  _rafId = requestAnimationFrame(_seekRafLoop);
}

function _startSeekRaf(): void {
  if (_seekLoopActive) return;
  _seekLoopActive = true;
  _rafAnchorTime = getPendingSeekProjection()?.targetSeconds ?? getTrackPosition();
  _rafAnchorTs = performance.now();
  _rafLastFmtSec = -1;
  if (isSeekBarShown()) _rafId = requestAnimationFrame(_seekRafLoop);
}

// The wide dashboard always shows the Play panel; narrower layouts show only
// the active tab. A hidden page, a cover (the screensaver, full-height chat) or
// the demo, which keeps the visualizer but lies over this bar, shows neither.
function isSeekBarShown(): boolean {
  const playTab = document.getElementById('tab-play');
  return (
    !document.hidden &&
    !document.body.hasAttribute('data-visualizer-covered') &&
    !getState('demo.active') &&
    (!playTab || playTab.classList.contains('active') || isDesktopLayout())
  );
}

function syncSeekLoopVisibility(): void {
  if (!_seekLoopActive) return;
  if (!isSeekBarShown()) {
    _cancelSeekFrames();
    return;
  }
  if (_rafId !== null || _systemAudioPollTimer !== null) return;
  // Repaint before the next frame. A tab switch captures its View Transition
  // snapshot right after ui:tab-changed, and the screensaver's exit fade
  // starts with its uncover signal. A 0 can be transient, as in the 250 ms
  // poll; the frame then interpolates from the previous anchor.
  if (!getState('player.isSeeking') && !getPendingSeekProjection() && isFileActivelyPlaying()) {
    const position = getTrackPosition();
    if (position > 0 && Number.isFinite(position)) {
      _rafAnchorTime = position;
      _rafAnchorTs = performance.now();
      renderSeekPosition(position);
    }
  }
  _rafId = requestAnimationFrame(_seekRafLoop);
}

function _stopSeekRaf(): void {
  _seekLoopActive = false;
  _cancelSeekFrames();
}

function _cancelSeekFrames(): void {
  if (_rafId !== null) {
    cancelAnimationFrame(_rafId);
    _rafId = null;
  }
  // rAF and timer handles have separate namespaces and may share a number.
  if (_systemAudioPollTimer !== null) {
    window.clearTimeout(_systemAudioPollTimer);
    _systemAudioPollTimer = null;
  }
  _systemAudioZerosApplied = false;
}

// ─── Bus Event Handlers ─────────────────────────────────────────

const _busScope = createBusScope();

function initSeekBarBusHandlers(): void {
  _busScope.dispose();
  finishSeekDraft();
  _seekKeyHeld = false;
  endSeekGesture();
  clearPendingSeekProjections();
  _proPlaybackTransitionLoading = false;
  leaveLiveTimeline();
  _totalQueueItemId = null;

  const refreshAvailability = () => {
    const slider = document.getElementById('seek-slider') as HTMLInputElement | null;
    const droppedKeyTarget = _seekKeyTarget !== null && getSeekUnavailableReason() !== null;
    if (getSeekUnavailableReason()) cancelSeekGesture();
    syncSeekAvailability();
    const timelineReason = getTimelineUnavailableReason();
    if (timelineReason) renderUnavailableTimeline(timelineReason);
    // No release follows a position that only waited for its seek.
    else if (droppedKeyTarget && slider) renderCanonicalSeekPosition(slider);
  };
  _busScope.on('state:playback.mode', refreshAvailability);
  _busScope.on('state:playback.activity', refreshAvailability);
  _busScope.on('state:network.appRole', refreshAvailability);
  _busScope.on('state:network.hostConn', refreshAvailability);
  _busScope.on('state:network.isOperator', refreshAvailability);
  _busScope.on('state:network.standardRoomCapabilities', refreshAvailability);
  _busScope.on('network:role-badge-update', refreshAvailability);
  _busScope.on('state:network.isConnecting', refreshAvailability);
  _busScope.on('state:setup.sessionStarted', refreshAvailability);
  _busScope.on('state:room.context', refreshAvailability);
  _busScope.on('state:room.context', () => {
    const context = getRoomContext();
    if (
      context.kind !== _seekGestureRoom.kind ||
      context.roomId !== _seekGestureRoom.roomId ||
      context.epoch !== _seekGestureRoom.epoch
    )
      cancelSeekGesture();
  });
  _busScope.on('state:playlist.currentQueueItemId', cancelSeekGesture);
  _busScope.on('state:youtube.currentSubIndex', cancelSeekGesture);
  _busScope.on('state:playlist.currentQueueItemId', leaveLiveTimeline);
  _busScope.on('state:youtube.currentSubIndex', leaveLiveTimeline);
  _busScope.on('state:playback.mode', cancelSeekGesture);
  _busScope.on('state:demo.active', cancelSeekGesture);
  _busScope.on('state:network.hostConn', cancelSeekGesture);
  _busScope.on('state:playback.lifecycle', refreshAvailability);
  _busScope.on('youtube:zero-start-readiness-changed', refreshAvailability);
  // Zero-start keeps its protocol identity alive briefly after PLAYING so
  // timeline calibration can finish, but iframe ownership ends at PLAYING.
  // Busy=false is the exact boundary that must repaint an otherwise unchanged
  // YouTube playback state and release the seek affordance immediately.
  _busScope.on('youtube:sync-loading', refreshAvailability);
  _busScope.on('i18n:changed', refreshAvailability);
  _busScope.on('pro-playback:transition-loading', (loading) => {
    _proPlaybackTransitionLoading = loading;
    if (loading) finishSeekDraft();
    refreshAvailability();
  });
  // Emitted inside the tab switch's View Transition callback, after the panel
  // classes change.
  _busScope.on('ui:tab-changed', syncSeekLoopVisibility);
  _busScope.on('state:demo.active', syncSeekLoopVisibility);

  // Also before the first Play: the position it starts from can move already.
  const renderStandingFilePosition = (): void => {
    if (!isPlaybackStandingFile() || getState('player.isSeeking') || _seekDraftActive) return;
    const projection = getPendingSeekProjection();
    const exactPosition = getTrackPosition();
    const pausedAt = getState('player.pausedAt');
    const positionSeconds =
      projection?.targetSeconds ?? (exactPosition > 0 || pausedAt <= 0 ? exactPosition : pausedAt);
    _rafAnchorTime = Number.isFinite(positionSeconds) && positionSeconds >= 0 ? positionSeconds : 0;
    _rafAnchorTs = performance.now();
    renderSeekPosition(_rafAnchorTime);
  };
  _busScope.on('state:player.pausedAt', renderStandingFilePosition);

  _busScope.on('ui:duration-update', (duration) => {
    const timelineReason = getTimelineUnavailableReason();
    if (timelineReason) {
      renderUnavailableTimeline(timelineReason);
      return;
    }
    leaveLiveTimeline();
    renderTotalLength(String(duration), fmtTime(duration));
    _totalQueueItemId = getCurrentQueueItemId();
    // A late join may receive PAUSE before its buffer and duration. Restore
    // that same authoritative position after the zero-length rail expands.
    renderStandingFilePosition();
  });

  _busScope.on('ui:seek-reset', (heldPositionSeconds = 0) => {
    cancelSeekGesture();
    clearManagedTimer('time-update-loop');
    _stopSeekRaf();
    // A PRO playing seek may intentionally tear down and re-prepare the same
    // resident media. Its internal stop emits seek-reset, but the
    // initiating browser keeps the requested target until canonical apply.
    const projection = keepOnlyCurrentQueueProjections();
    if (projection) {
      renderSeekPosition(projection.targetSeconds);
      return;
    }
    const timelineReason = getTimelineUnavailableReason();
    if (timelineReason) {
      renderUnavailableTimeline(timelineReason);
      return;
    }
    // A PRO resume prepares the file it already shows. It has not moved.
    if (heldPositionSeconds > 0) {
      renderSeekPosition(heldPositionSeconds);
      return;
    }
    const slider = document.getElementById('seek-slider') as HTMLInputElement | null;
    const tc = document.getElementById('time-curr');
    if (slider) {
      setSeekSliderValue(slider, '0');
      slider.setAttribute('aria-valuetext', '0:00');
    }
    if (tc) setTextInPlace(tc, '0:00');
    dropForeignTotalLength();
  });

  let _endedCheckCounter = 0;
  _busScope.on('ui:loop-start', () => {
    _endedCheckCounter = 0;
    _startSeekRaf();

    setManagedTimer(
      'time-update-loop',
      () => {
        if (shouldStopSeekLoop()) {
          clearManagedTimer('time-update-loop');
          _stopSeekRaf();
          return;
        }

        // Only refresh the rAF anchor when local audio is actually playing
        // and getTrackPosition reports a valid non-transient value. Without
        // these guards, two ways the anchor got stuck at 0 every 250ms —
        // jittering the thumb back to 0 and creating the "drrrr-snap-drrrr"
        // pattern users saw during the host's "오디오를 준비 중" window:
        //
        // 1. PLAYING_YOUTUBE / PLAYING_SYSTEM_AUDIO don't share this
        //    rAF interpolation model; getTrackPosition there returns
        //    0 (system audio) or routes through an async callback (YT)
        //    that is unrelated to the local-file thumb.
        // 2. Right after PLAYING_AUDIO is set but before player.startedAt
        //    or audioBuffer have settled, getTrackPosition can briefly
        //    return 0. Resetting the anchor to 0 in that window collapses
        //    the thumb back, then the rAF interpolation walks it forward
        //    until the next 250ms tick collapses it again. Treat 0 as
        //    transient and let the existing anchor (set by _startSeekRaf
        //    or by the previous valid tick) keep advancing via dt.
        //
        // A hidden seek bar parks its frames (_rafId stays null) and
        // re-anchors when it resumes, so it skips this refresh. The ended
        // check below still runs.
        if (_rafId !== null && !getPendingSeekProjection() && isFileActivelyPlaying()) {
          const pos = getTrackPosition();
          if (pos > 0 && Number.isFinite(pos)) {
            _rafAnchorTime = pos;
            _rafAnchorTs = performance.now();
          }
        }

        _endedCheckCounter++;
        if (_endedCheckCounter >= 2) {
          _endedCheckCounter = 0;
          bus.emit('player:check-ended');
        }
      },
      250,
      { interval: true },
    );
  });

  _busScope.on('state:playback.activity', (activity) => {
    if (activity !== 'paused' || getPlaybackModeActivitySnapshot().mode !== 'file') return;
    // Stop interpolation immediately at the exact physical pause evidence.
    // Waiting for the 250 ms safety poll leaves a visible fractional drift and
    // can let a quick resume reuse the pre-pause rAF timestamp.
    clearManagedTimer('time-update-loop');
    _stopSeekRaf();
    renderStandingFilePosition();
  });

  _busScope.on('player:stop-all-media', () => {
    cancelSeekGesture();
    clearManagedTimer('time-update-loop');
    _stopSeekRaf();
    const projection = keepOnlyCurrentQueueProjections();
    if (projection) {
      renderSeekPosition(projection.targetSeconds);
      return;
    }
  });

  _busScope.on('pro-playback:ui-control-pending', (event) => {
    if (event.kind !== 'seek') return;
    _pendingProSeek = createPendingSeekProjection(event);
    _rafAnchorTime = event.targetSeconds;
    _rafAnchorTs = performance.now();
    renderSeekPosition(event.targetSeconds);
  });

  _busScope.on('pro-playback:ui-control-settled', (event) => {
    if (event.kind !== 'seek' || _pendingProSeek?.token !== event.token) return;
    const projectedPosition = _pendingProSeek.targetSeconds;
    _pendingProSeek = null;
    // The keys have moved on from the seek that settled.
    if (_seekKeyTarget !== null) return;
    const remainingProjection = getPendingSeekProjection();
    if (remainingProjection) {
      _rafAnchorTime = remainingProjection.targetSeconds;
      _rafAnchorTs = performance.now();
      renderSeekPosition(remainingProjection.targetSeconds);
      return;
    }
    const livePosition = getTrackPosition();
    const canonicalPosition = Number.isFinite(event.positionSeconds)
      ? event.positionSeconds
      : undefined;
    // PREPARE teardown can transiently report 0 even though the previous
    // resident timeline is about to be restored. Never manufacture a 0 flash
    // on a rejected/cancelled command: leave the user's projection in place
    // until the next real engine time sample repaints it.
    const position =
      canonicalPosition ??
      (event.status === 'applied' || livePosition > 0 ? livePosition : projectedPosition);
    _rafAnchorTime = Math.max(0, position);
    _rafAnchorTs = performance.now();
    renderSeekPosition(position);
  });

  _busScope.on('player:operator-seek-changed', () => {
    const slider = document.getElementById('seek-slider') as HTMLInputElement | null;
    // A new drag, or keys that have moved on, own the bar until they seek.
    if (!slider || getState('player.isSeeking')) return;
    renderCurrentTimeline(slider);
    anchorSeekDraft(slider);
  });

  _busScope.on('state:playlist.currentQueueItemId', (queueItemId) => {
    if (_pendingProSeek && _pendingProSeek.queueItemId !== queueItemId) {
      _pendingProSeek = null;
    }
    dropForeignTotalLength();
  });

  // Mode-driven time display sync. The rAF system-audio unavailable branch is
  // unreachable on canonical entries (stopAllMedia kills the loop via
  // ui:seek-reset BEFORE mode flips), so entry zeroing must be deterministic
  // here. The 'file' repaint is its required pair: after an explicit
  // stop-sharing restore (or a guest resume from an existing buffer) no
  // ui:duration-update re-fires, so without it the unavailable display would persist.
  // ui:seek-reset keeps the length of the same file (a restart publishes none
  // again), so do not move this logic there.
  _busScope.on('state:playback.mode', (mode) => {
    if (mode === 'system-audio' || mode === null) {
      renderUnavailableTimeline(mode === 'system-audio' ? 'system-audio' : 'no-media');
    } else if (mode === 'file') {
      leaveLiveTimeline();
      const queueItemId = getCurrentQueueItemId();
      const buf = getCurrentAudioBuffer();
      const loaded = getState('files.current');
      if (
        buf &&
        Number.isFinite(buf.duration) &&
        buf.duration > 0 &&
        (!loaded || loaded.queueItemId === queueItemId)
      ) {
        renderTotalLength(String(buf.duration), fmtTime(buf.duration));
        _totalQueueItemId = queueItemId;
      }
      dropForeignTotalLength();
      const exactPosition = getTrackPosition();
      const pausedAt = getState('player.pausedAt');
      const positionSeconds = exactPosition > 0 || pausedAt <= 0 ? exactPosition : pausedAt;
      if (Number.isFinite(positionSeconds) && positionSeconds >= 0) {
        renderSeekPosition(positionSeconds);
      }
    }
  });

  // YouTube time update (seek bar + time display). The 500 ms poll repeats
  // values while paused. Seek input, renderSeekPosition, ui:seek-reset and
  // renderUnavailableTimeline also write these nodes, so compare with the live
  // DOM, not a private cache, and write only what differs.
  _busScope.on('ui:time-update', (currentFormatted, totalFormatted, seconds, duration, live) => {
    const timelineReason = getTimelineUnavailableReason();
    if (timelineReason) {
      renderUnavailableTimeline(timelineReason);
      return;
    }
    const slider = document.getElementById('seek-slider') as HTMLInputElement | null;
    const tc = document.getElementById('time-curr');
    const tt = document.getElementById('time-dur');
    const projected = getState('player.isSeeking') || getPendingSeekProjection() !== null;

    if (live) {
      renderLiveTimeline(slider, live);
      if (slider && !projected) {
        const value = snapSeekValue(seconds, live.head, Number(slider.min));
        if (slider.value !== value) setSeekSliderValue(slider, value);
      }
    } else if (duration > 0) leaveLiveTimeline();
    if (slider && duration > 0) {
      // A new max can move the value, so compare the value after it.
      if (slider.max !== String(duration)) setSeekSliderMax(slider, String(duration));
      if (!projected) {
        const value = snapSeekValue(seconds, duration);
        if (slider.value !== value) setSeekSliderValue(slider, value);
      }
    }
    // Always update time text — even during duration=0 (new video loading),
    // so the user sees "0:03" ticking instead of a frozen display.
    if (slider && !projected && slider.getAttribute('aria-valuetext') !== currentFormatted) {
      slider.setAttribute('aria-valuetext', currentFormatted);
    }
    if (tc && !projected) setTextInPlace(tc, currentFormatted);
    if (duration > 0) {
      if (tt) setTextInPlace(tt, totalFormatted);
      _totalQueueItemId = getCurrentQueueItemId();
    }
  });
}

// ─── Public Init ────────────────────────────────────────────────

export function initSeekBar(signal?: AbortSignal): void {
  initSeekBarInput(signal);
  initSeekBarBusHandlers();
  // Resume from these signals, not from an observer callback that lands after
  // the frame has already been captured or painted.
  document.addEventListener('visibilitychange', syncSeekLoopVisibility, { signal });
  document.addEventListener('mxqr:visualizer-visibility', syncSeekLoopVisibility, { signal });
  try {
    window
      .matchMedia(DESKTOP_LAYOUT_QUERY)
      .addEventListener('change', syncSeekLoopVisibility, { signal });
  } catch {
    /* matchMedia may be unavailable in tests or very old browsers. */
  }
  const timelineReason = getTimelineUnavailableReason();
  if (timelineReason) renderUnavailableTimeline(timelineReason);
}
