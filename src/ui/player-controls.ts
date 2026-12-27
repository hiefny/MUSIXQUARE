/**
 * MUSIXQUARE — Player Controls (UI)
 *
 * Manages: Play/pause/prev/next buttons, volume slider, seek bar,
 * mute toggle, role badge, media source popup, YouTube popup.
 */

import { log } from '../core/log.ts';
import { bus, createBusScope } from '../core/events.ts';
import { getState } from '../core/state.ts';
import { MAX_SYSTEM_AUDIO_DEVICES, MSG, PLAYBACK_STATE } from '../core/constants.ts';
import { formatSystemAudioProfileLabel } from '../core/system-audio-profile.ts';
import { IS_ANDROID, IS_IOS, IS_IPHONE, canCaptureSystemAudio } from '../core/platform.ts';
import { setManagedTimer, clearManagedTimer } from '../core/timers.ts';
import { t } from '../i18n/index.ts';
import type { I18nKey } from '../i18n/index.ts';
import { showToast } from './toast.ts';
import { bindDemoInlineControls } from './demo-inline-controls.ts';
import { applyUserTextFontFallback } from './user-text-font.ts';
import { setControlUnavailable } from './control-hint.ts';
import { switchTab } from './tabs.ts';
import { trackScrollEdges } from './scroll-edges.ts';
import { revealWithin } from './scroll-viewport.ts';
import {
  cycleFocusWithin,
  getFocusableWithin,
  getUiElement,
  syncOverlayState,
  animateTransition,
  copyTextToClipboard,
  updateTitleWithMarquee,
  bindPlainTextDrop,
  isInputOutsideComposition,
  normalizeEmptyContentEditable,
  refuseTextFormatting,
  toSingleLineText,
  onWindowBack,
  onOverlayStackChange,
  onFullscreenSurfaceHostChange,
  beginBackSurfaceTransition,
  isVideoFillingScreen,
  setDisabledKeepingFocus,
} from './dom.ts';
import { isFocusLost } from './focus-target.ts';
import { confirmLeaveSession } from './leave-session-confirmation.ts';
import {
  holdUpcomingFileStart,
  isFilePipelineBusyForPlay,
  isFilePlayStarting,
  togglePlay,
} from '../player/transport.ts';
import { toggleRepeat, toggleShuffle } from '../player/playlist.ts';
import {
  getCurrentAudioBuffer,
  getTrackKeyFromItem,
  isTrackFailed,
  isTrackFormatRefused,
} from '../player/_state.ts';
import { isEndedAdvanceWaiting } from '../player/ended-advance.ts';
import { exitYouTubeFullscreen } from '../player/video.ts';
import {
  getFullscreenElement,
  getFullscreenExitOwner,
  onFullscreenExitChange,
  type FullscreenTarget,
} from '../core/fullscreen.ts';
import { getCurrentQueueItemId, getQueueItemById } from '../player/queue-model.ts';
import { refuseHostCommand } from '../network/host-presence.ts';
import { hasQueueAuthority } from '../network/queue-authority.ts';
import { AUDIO_FILE_ACCEPT } from '../media/audio-file.ts';
import {
  clearPreviewDebounce,
  clearYouTubeInputState,
  getSelectedYouTubeSearchResult,
  setYouTubePrimaryButton,
} from '../youtube/search.ts';
import { retryGuestYouTubeLoad } from '../youtube/handlers.ts';
import {
  preloadYouTubeApi,
  primeYouTubePlayer,
  waitForPendingYouTubePrimeBounce,
} from '../youtube/iframe.ts';
import { YOUTUBE_PRIME_BOUNCE_TIMEOUT_MS } from '../youtube/constants.ts';
import { getYouTubePlayer, isYtLoadInProgress } from '../youtube/_state.ts';
import {
  isStandardHostYouTubePausing,
  isYouTubeAutoSyncPending,
  isYouTubeStartUnderWay,
} from '../youtube/player-runtime-bridge.ts';
import { isYouTubeStartSyncOwned } from '../youtube/start-ownership.ts';
import { initSeekBar } from './seekbar.ts';
import { installRangeDragGuard, syncRangeProgress } from './range-drag.ts';
import { initTabTitleMarquee, setTabTitlePlaying, setTabTitleTrack } from './tab-title-marquee.ts';
import { getFileDisplayName, getTrackDisplayTitle } from '../player/track-display.ts';
import { createFileStartLoadingController } from './file-start-loading.ts';
import { bindSharingActionControls } from './sharing-action-motion-port.ts';
import type {
  DataConnection,
  ProPlaybackUiControlKind,
  QueueItemId,
  TrackMeta,
  YouTubeSyncLoadingOwner,
} from '../types/index.ts';
import { scheduleSessionReset } from '../core/session-reset.ts';
import { navigateToAppHome } from '../core/navigation.ts';
import { scopePlaybackModeActivity } from './_state-hooks.ts';
import {
  isPlaybackModeFile,
  isPlaybackModeSystemAudio,
  isPlaybackModeYouTube,
  isSystemAudioLocallyPaused,
  setSystemAudioLocallyPaused,
} from '../player/ownership.ts';
import {
  getRoomContext,
  hasRoomCapability,
  isActiveStandardRoomCoordinator,
  isCoordinator,
  isStandardRoomRole,
} from '../rooms/authority.ts';
import {
  roomCapabilityFeedbackTip,
  showRoomCapabilityRequired,
} from '../rooms/permission-feedback.ts';
import {
  clearProRoomTrackChangeIntent,
  isProRoomTrackChangeIntentPending,
} from '../player/track-change-intent.ts';
import {
  getSystemAudioCapturedStartSurface,
  hasSystemAudioDeviceCapacity,
  isSystemAudioCaptureActive,
  isSystemAudioCaptureStartPending,
} from '../audio/system-audio-policy.ts';
import { keepUiTouchSoundForPress, playUiTouchSoundForPress } from '../audio/ui-sounds.ts';
import {
  canPublishProSystemAudioWithCurrentCoordinator,
  getProSystemAudioOwnerDisplayName,
  getProSystemAudioViewState,
  isLocalProSystemAudioOwner,
} from '../pro-room/system-audio-bridge.ts';
import { isProPlaybackTrackSelectionPending } from '../pro-room/playback-authority-hooks.ts';
import { getAccountSnapshot } from '../account/state.ts';
import { openAccountDialog } from './account.ts';
import {
  canPublishSynchronizedSettings,
  isSettingsSyncEnabled,
  isSynchronizedVolumeLocked,
} from '../audio/effects.ts';

// ─── Constants ───────────────────────────────────────────────────

const STANDARD_ROLE_MAP: Record<string, { labelKey: I18nKey; placementToastKey: I18nKey }> = {
  '0': { labelKey: 'common.original', placementToastKey: 'role.center_placement' },
  '-1': { labelKey: 'common.left', placementToastKey: 'role.left_placement' },
  '1': { labelKey: 'common.right', placementToastKey: 'role.right_placement' },
  '2': { labelKey: 'common.woofer', placementToastKey: 'role.subwoofer_placement' },
};

let _ytPlayButtonLoading = false;
const _ytSyncLoadingOwners = new Set<YouTubeSyncLoadingOwner>();
let _filePlayButtonLoading = false;
let _scheduledFileStartLoading = false;
let _fileStartLoadingController: ReturnType<typeof createFileStartLoadingController> | null = null;
let _proPlaybackControlLoading = false;
let _proPlaybackTransitionLoading = false;
// Only this device is going back to what its PRO room already plays (Sync, or a
// return to the page). The room does not wait, so a press still counts.
let _proPlaybackRealigning = false;
// The button showed Pause as that began. The silence in between keeps it.
let _realignmentKeepsPause = false;
let _proPlaybackControlToken: number | null = null;
let _proPlaybackControlKind: ProPlaybackUiControlKind | null = null;
// What the transport button currently shows (true = Pause icon). A press acts
// on this, not on the room state, so a silent endpoint showing Play never
// sends a room-wide Pause.
let _playIconShowsPlaying = false;
/** A host that has not answered by then is not going to, so the room as shown counts again. */
const HOST_ANSWER_WINDOW_MS = 15_000;
// The Play or Pause this administrator last asked the host for, until the room
// reaches it. It says what comes next while the room still shows the old state.
let _askedOfHost: {
  readonly conn: DataConnection;
  readonly queueItemId: QueueItemId | null;
  readonly playing: boolean;
  readonly atMs: number;
} | null = null;
let _mediaSourcePreviousFocus: HTMLElement | null = null;
// A close of the media picker whose update has not run yet: a view transition
// captures the outgoing picker first. Until then the close renders the option,
// so a start that settles in that gap (a standard share is on within it) never
// shows the fading picker's option back at System Audio.
let _mediaSourceCloseQueued = false;
let _youtubeCloseQueued = false;
let _youtubePopupPreviousFocus: HTMLElement | null = null;
let _stopWaitingForOpener: (() => void) | null = null;
let _mainSyncPending = false;
let _mainSyncRequestToken = 0;
let _mediaSourceAttentionButton: HTMLElement | null = null;
let _mediaSourceAttentionEnd: ((event: AnimationEvent) => void) | null = null;
let _sharingActionControls: ReturnType<typeof bindSharingActionControls> | null = null;

function clearMediaSourceAttentionHint(): void {
  if (_mediaSourceAttentionButton && _mediaSourceAttentionEnd) {
    _mediaSourceAttentionButton.removeEventListener('animationend', _mediaSourceAttentionEnd);
  }
  _mediaSourceAttentionButton?.classList.remove('attention-hint');
  _mediaSourceAttentionButton = null;
  _mediaSourceAttentionEnd = null;
}

function revealMediaSourceButton(options: { focus?: boolean } = {}): void {
  const button = getUiElement<HTMLButtonElement>('btn-media-source');
  if (!button) return;

  const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;
  button.scrollIntoView?.({
    behavior: reducedMotion ? 'auto' : 'smooth',
    block: 'nearest',
    inline: 'nearest',
  });
  if (options.focus !== false) button.focus({ preventScroll: true });

  clearMediaSourceAttentionHint();
  button.classList.remove('attention-hint');
  // Restart the three-pulse hint from its first pulse, even when Play is
  // tapped repeatedly before the previous animation finishes.
  void button.offsetWidth;
  button.classList.add('attention-hint');
  const onAnimationEnd = (event: AnimationEvent) => {
    if (event.target !== button || event.animationName !== 'attention-hint-fill') return;
    clearMediaSourceAttentionHint();
  };
  _mediaSourceAttentionButton = button;
  _mediaSourceAttentionEnd = onAnimationEnd;
  button.addEventListener('animationend', onAnimationEnd);
}

function isFilePlayButtonLoading(): boolean {
  const lifecycle = getState('playback.lifecycle');
  return (
    _scheduledFileStartLoading ||
    isProRoomTrackChangeIntentPending() ||
    // At the end of the playlist nothing is on its way, and no mode is set.
    (isPlaybackModeFile() && isEndedAdvanceWaiting()) ||
    lifecycle === PLAYBACK_STATE.DOWNLOADING ||
    lifecycle === PLAYBACK_STATE.AWAITING_PRELOAD ||
    lifecycle === PLAYBACK_STATE.DECODING
  );
}

function syncPlayButtonLoadingClass(): void {
  const btn = getUiElement('play-btn');
  const iframeOwnedLoading =
    _ytPlayButtonLoading || _proPlaybackControlLoading || _proPlaybackTransitionLoading;
  const systemAudioPendingLoading =
    isPlaybackModeSystemAudio() && getState('playback.activity') === 'pending';
  // Like a file being prepared. The iframe keeps its own loader, so this one
  // stays on the button; the load's deadline ends it. PRO shows its own wait.
  const youtubeLoading =
    isPlaybackModeYouTube() && getRoomContext().kind !== 'pro' && isYtLoadInProgress();
  const loading =
    iframeOwnedLoading || _filePlayButtonLoading || systemAudioPendingLoading || youtubeLoading;
  if (btn) {
    btn.classList.toggle('is-loading', loading);
    btn.toggleAttribute('data-takes-press', _proPlaybackRealigning && !_proPlaybackControlLoading);
    btn.setAttribute('aria-busy', String(loading));
  }
  bus.emit('ui:play-loading-state', loading);

  const videoWrapper = document.querySelector<HTMLElement>('.video-wrapper');
  const youtubeContainer = getUiElement('youtube-player-container');
  const overlay = getUiElement('youtube-sync-loading-overlay');
  // File preparation never makes the YouTube iframe inert. The iframe shield
  // is owned only by YouTube and PRO transition feedback.
  const showYouTubeOverlay = iframeOwnedLoading && getState('playback.mode') === 'youtube';
  if (videoWrapper) videoWrapper.setAttribute('aria-busy', String(showYouTubeOverlay));
  if (youtubeContainer instanceof HTMLElement) {
    youtubeContainer.toggleAttribute('inert', showYouTubeOverlay);
  }
  if (overlay) {
    overlay.hidden = !showYouTubeOverlay;
    overlay.setAttribute('aria-hidden', String(!showYouTubeOverlay));
  }
}

/**
 * Whether Play, Previous and Next have anything to act on: a listed track, or
 * media already on the player. The playlist answers, so the buttons look the
 * same to everyone in the room whatever was loaded last.
 */
function hasTransportMedia(): boolean {
  return (
    getState('playlist.items').length > 0 ||
    getCurrentQueueItemId() !== null ||
    isPlaybackModeFile() ||
    isPlaybackModeYouTube()
  );
}

/** Whether a Pause can be passed on. A chosen track on its way does not hold it back. */
function isPauseControlReady(): boolean {
  // An explicit command waits for a Standard iframe load, whose activity is not
  // settled yet. PRO dispatches to the room server before consulting the local
  // player.
  if (isPlaybackModeYouTube() && getRoomContext().kind !== 'pro' && isYtLoadInProgress())
    return false;
  return (
    !isPlaybackModeSystemAudio() &&
    hasTransportMedia() &&
    !_proPlaybackControlLoading &&
    (!_proPlaybackTransitionLoading || _proPlaybackRealigning) &&
    !isProRoomTrackChangeIntentPending() &&
    (_proPlaybackRealigning || !isPlaybackModeFile() || !isFilePipelineBusyForPlay()) &&
    hasRoomCapability('playback.control')
  );
}

/** A decoded first file can remain pending until the user asks to play. */
export function isPlaybackControlReady(): boolean {
  return isPauseControlReady() && !isProPlaybackTrackSelectionPending();
}

function noteAskedOfHost(playing: boolean): void {
  const conn = getState('network.hostConn');
  _askedOfHost = conn
    ? { conn, queueItemId: getCurrentQueueItemId(), playing, atMs: Date.now() }
    : null;
}

/** What the host was asked for and has not answered yet, or null. */
function getUnansweredHostTarget(): boolean | null {
  const asked = _askedOfHost;
  if (
    !asked ||
    asked.conn !== getState('network.hostConn') ||
    asked.queueItemId !== getCurrentQueueItemId() ||
    Date.now() - asked.atMs >= HOST_ANSWER_WINDOW_MS
  ) {
    return null;
  }
  return asked.playing;
}

/** The room's next Play or Pause replaces the Sync, which then has nothing to report. */
function endRealignmentForPress(): void {
  if (!_proPlaybackRealigning || !hasRoomCapability('playback.control')) return;
  _realignmentKeepsPause = false;
  if (_mainSyncPending) closeManualSyncOverlay();
}

export function requestControlledPlayback(
  playing: boolean,
): 'pending' | 'unchanged' | 'unavailable' {
  if (!(playing ? isPlaybackControlReady() : isPauseControlReady())) return 'unavailable';
  // A Pause waits behind a chosen track and keeps it from starting, whatever
  // the room does now.
  if (!playing && isProPlaybackTrackSelectionPending()) {
    togglePlay({ displayedPlaying: true, desiredPlaying: false });
    return 'pending';
  }
  const roomPlaying =
    _realignmentKeepsPause ||
    (getState('playback.activity') === 'playing' && !isStandardHostYouTubePausing());
  const starting =
    isFilePlayStarting() ||
    (isPlaybackModeYouTube() && (isYouTubeStartUnderWay() || isYouTubeAutoSyncPending()));
  const asked = getUnansweredHostTarget();
  // Pause also ends a start nobody hears yet. Play follows the button: a device
  // that is silent while its room plays shows Play, and is brought back in.
  const unchanged = playing
    ? roomPlaying && (_playIconShowsPlaying || starting) && asked !== false
    : !roomPlaying && !starting && asked !== true;
  // After a natural end the next track is on its way without a sign here.
  if (unchanged) {
    const held = playing ? null : holdUpcomingFileStart();
    return held === null ? 'unchanged' : held ? 'pending' : 'unavailable';
  }
  // The first track was asked for, and only the host can name it to pause it.
  if (!playing && !roomPlaying && !getCurrentQueueItemId()) return 'unavailable';
  if (
    refuseHostCommand(getState('network.hostConn'), {
      type: playing ? MSG.REQUEST_PLAY : MSG.REQUEST_PAUSE,
    })
  ) {
    return 'unavailable';
  }
  noteAskedOfHost(playing);
  endRealignmentForPress();
  // A PRO room sends the opposite of what was shown, not the target.
  togglePlay({ displayedPlaying: !playing, desiredPlaying: playing });
  return 'pending';
}

function syncPlayButtonAuthority(): void {
  const context = getRoomContext();
  const roomAuthorityApplies = context.kind === 'pro' || getState('network.appRole') !== 'idle';
  const hasAuthority = !roomAuthorityApplies || hasRoomCapability('playback.control');
  const authorityTip = roomCapabilityFeedbackTip('playback.control');
  const sharing = isPlaybackModeSystemAudio();
  const nothingToPlay = !hasTransportMedia();
  for (const id of ['play-btn', 'btn-prev', 'btn-next']) {
    const transportButton = getUiElement(id);
    if (!transportButton) continue;
    // A listener who paused the share for itself needs no permission to go on.
    const resumesShare = id === 'play-btn' && sharing && isSystemAudioLocallyPaused();
    const systemAudioLocked = sharing && !resumesShare;
    // Sharing has no transport controls. Native disabled also blocks keyboard
    // activation; authority/readiness alone remain clickable for feedback.
    transportButton.toggleAttribute('disabled', systemAudioLocked);
    const unavailable = systemAudioLocked || !hasAuthority || nothingToPlay;
    // Only a missing permission needs words: sharing and an empty queue show
    // themselves on the player.
    const reason = !hasAuthority ? authorityTip : unavailable ? '' : null;
    setControlUnavailable(transportButton, resumesShare ? null : reason);
  }
}

/** Previous or Next. With nothing to step through it guides to Media, as Play does. */
function requestTrackStep(step: 'playlist:prev-track' | 'playlist:next-track'): void {
  if (isPlaybackModeSystemAudio()) return;
  if (hasRoomCapability('playback.control') && !hasTransportMedia()) {
    showToast(t('toast.add_media_to_play'));
    revealMediaSourceButton();
    return;
  }
  bus.emit(step);
}

function refreshFilePlayButtonLoading(): void {
  _filePlayButtonLoading = isFilePlayButtonLoading();
  syncPlayButtonLoadingClass();
}

export function getStandardRolePreset(mode: number): {
  labelKey: I18nKey;
  placementToastKey: I18nKey;
} {
  return STANDARD_ROLE_MAP[String(mode)] || STANDARD_ROLE_MAP['0'];
}

export function showPlacementToastForChannel(mode: number): void {
  showToast(t(getStandardRolePreset(mode).placementToastKey));
}

// ─── Volume ──────────────────────────────────────────────────────

let _preMuteVolume = 0.5;
let _volumeKeyHeld = false;

/**
 * Remember the volume that unmuting returns to. A drag or a held key passes
 * through ever lower values on its way to 0, so only a settled volume counts.
 */
function rememberAudibleVolume(): void {
  const vol = getState('audio.masterVolume') ?? 1;
  if (vol <= 0 || _volumeKeyHeld) return;
  for (const id of ['volume-slider', 'demo-volume-slider']) {
    if (getUiElement(id)?.classList.contains('is-dragging')) return;
  }
  _preMuteVolume = vol;
}

function updateVolumeIcon(): void {
  const vol = getState('audio.masterVolume') ?? 1;
  const muted = vol === 0;
  for (const id of ['vol-icon-btn', 'demo-vol-icon-btn']) {
    const icon = getUiElement(id);
    if (!icon) continue;
    icon.classList.toggle('is-muted', muted);
    icon.setAttribute('aria-pressed', String(muted));
  }
}

/** Whether this person may add media. Only a room can withhold it, never from its host. */
function canSelectRoomMedia(): boolean {
  if (getRoomContext().kind !== 'pro' && !isStandardRoomRole('guest')) return true;
  return hasRoomCapability('media.add') || hasRoomCapability('asset.upload');
}

function getFileExtensionLabel(name: string): string {
  const match = /\.([a-z0-9]{1,8})$/i.exec(name.trim());
  return match?.[1]?.toUpperCase() || '';
}

function getCurrentFileSize(item: TrackMeta): number | null {
  const resident = getState('files.current');
  if (!resident) return null;
  const currentQueueItemId = item.queueItemId ?? getCurrentQueueItemId();
  const matchesCurrentTrack =
    !!currentQueueItemId &&
    resident.queueItemId === currentQueueItemId &&
    (!item.name || resident.name === item.name);
  if (!matchesCurrentTrack || !Number.isFinite(resident.size) || resident.size <= 0) return null;
  return resident.size;
}

function getAverageBitrateLabel(item: TrackMeta): string {
  const duration = getCurrentAudioBuffer()?.duration;
  const size = getCurrentFileSize(item);
  if (!size || !Number.isFinite(duration) || !duration || duration <= 0) return '';

  // File size / decoded duration is a container-average estimate. It remains
  // useful for VBR and lossless files without pretending we parsed codec tags.
  const kbps = Math.round((size * 8) / duration / 1000);
  return Number.isFinite(kbps) && kbps > 0 && kbps < 100_000 ? `≈${kbps} kbps` : '';
}

function getTrackSubtitle(item: TrackMeta): string {
  if (item.systemAudioMode || item.systemAudioPlaceholder) {
    return formatSystemAudioProfileLabel(item.systemAudioSurface);
  }

  if (item.type === 'youtube') return item.artist?.trim() || t('common.youtube_video');

  return [getAverageBitrateLabel(item), getFileExtensionLabel(item.name || item.file?.name || '')]
    .filter(Boolean)
    .join(' · ');
}

function renderTrackSubtitle(subtitle: string): void {
  const artistEl = getUiElement('track-artist');
  if (!artistEl) return;

  artistEl.textContent = subtitle;
  if (subtitle) {
    artistEl.title = subtitle;
    applyUserTextFontFallback(artistEl, subtitle);
  } else {
    artistEl.removeAttribute('title');
  }
}

function updateTrackSubtitle(item: TrackMeta | null): void {
  renderTrackSubtitle(
    item
      ? getTrackSubtitle(item)
      : t(canSelectRoomMedia() ? 'player.select_file_hint' : 'player.wait_for_media_hint'),
  );
}

/** The playlist's note says which side of the share this device is on, like the title. */
function syncSystemAudioPlaylistNote(): void {
  const label = getUiElement('system-audio-playlist-note')?.querySelector('[data-i18n]');
  if (!label) return;
  const receiving = getState('player.currentTrackMeta')?.name === 'system-audio-receiving';
  const key: I18nKey = receiving ? 'system_audio.receiving' : 'system_audio.sharing';
  label.setAttribute('data-i18n', key);
  label.textContent = t(key);
}

/** Refresh the track title and its source metadata row. */
function refreshTrackTitle(): void {
  // From the moment this device's share holds live audio until it is on, the
  // title reads the picker's preparing label and the row already shows the
  // share's profile label, the text it keeps once the share is on. The row
  // never empties, so nothing on the play tab moves, and when the share is on
  // only the title changes (owner decisions 2026-11-17 and 2026-11-18). A
  // newer load before the share's own STOP (a track choice, another
  // controller's change, a natural advance) ends this at once: the capture
  // stops reporting the surface, and the newer track's metadata shows here.
  const capturedSurface = getSystemAudioCapturedStartSurface();
  if (capturedSurface) {
    updateTitleWithMarquee(t('system_audio.button_preparing'));
    renderTrackSubtitle(formatSystemAudioProfileLabel(capturedSurface));
    return;
  }

  const item = getState('player.currentTrackMeta');
  if (!item) {
    updateTitleWithMarquee(t('player.no_media'));
    updateTrackSubtitle(null);
    return;
  }

  // System audio mode: always use translated string (survives language switch)
  const title =
    item.name === 'system-audio'
      ? t('system_audio.sharing')
      : item.name === 'system-audio-receiving'
        ? t('system_audio.receiving')
        : getTrackDisplayTitle(item, t('common.unknown'));

  updateTitleWithMarquee(title);
  updateTrackSubtitle(item);
}

// The browser tab title, like the Media Session, keeps naming the media while
// a share gets ready: the preparing label is the picker's status moved onto
// the play tab. It names the share once the share claims the player.
function getTabTitleTrack(): string {
  const item = getState('player.currentTrackMeta');
  if (!item) return '';

  return item.name === 'system-audio'
    ? t('system_audio.sharing')
    : item.name === 'system-audio-receiving'
      ? t('system_audio.receiving')
      : getTrackDisplayTitle(item);
}

function getTabTitlePlaying(): boolean | undefined {
  const mode = getState('playback.mode');
  const activity = getState('playback.activity');
  if (activity !== 'playing') return false;
  if (mode !== 'youtube') return true;

  const playerState = getYouTubePlayer()?.getPlayerState?.();
  if (playerState === 1) return true;
  if (playerState === 0 || playerState === 2) return false;

  // During iframe creation, background restoration, or BUFFERING, YouTube may
  // not expose a stable state. Preserve the last confirmed marquee state until
  // ui:update-play-state supplies the next authoritative transition.
  return undefined;
}

function getTabTitleSnapshot(): { track: string; playing?: boolean } {
  const playing = getTabTitlePlaying();

  return {
    track: getTabTitleTrack(),
    ...(playing === undefined ? {} : { playing }),
  };
}

function onVolInput(val: number): void {
  if (isSynchronizedVolumeLocked()) {
    syncVolumeSlider();
    return;
  }
  bus.emit('audio:set-volume', val / 100);
}

/**
 * While this device shares system audio, its own output is cut and the volume
 * reaches the participants alone, through settings sync. The host is told so
 * instead of reading a volume that nothing here follows. With sync off the
 * volume stays this device's own and applies once the share ends.
 */
function volumeChangeMessage(message: string): string {
  return isPlaybackModeSystemAudio() && isSystemAudioCaptureActive() && isSettingsSyncEnabled()
    ? t('system_audio.volume_guest_only')
    : message;
}

function onVolChange(val: number): void {
  if (isSynchronizedVolumeLocked()) {
    syncVolumeSlider();
    return;
  }
  rememberAudibleVolume();
  const percent = Math.round(val);
  showToast(
    // An iPhone changes the volume of a video with its own buttons alone, so
    // there the slider can only turn YouTube off.
    IS_IPHONE && percent > 0 && isPlaybackModeYouTube()
      ? t('common.youtube_device_volume')
      : volumeChangeMessage(t('common.volume_percent', { val: percent })),
  );
  if (isSettingsSyncEnabled() && canPublishSynchronizedSettings()) {
    bus.emit('settings-sync:publish-local');
  }
}

export function commitControlVolume(percent: number): void {
  onVolInput(percent);
  onVolChange(percent);
}

function toggleMute(): void {
  if (isSynchronizedVolumeLocked()) return;
  const masterVolume = getState('audio.masterVolume') ?? 1;
  if (masterVolume > 0) {
    _preMuteVolume = masterVolume;
    bus.emit('audio:set-volume', 0);
    showToast(volumeChangeMessage(t('common.muted')));
  } else {
    bus.emit('audio:set-volume', _preMuteVolume || 0.5);
    const newVol = _preMuteVolume || 0.5;
    showToast(volumeChangeMessage(t('common.volume_percent', { val: Math.round(newVol * 100) })));
  }
  if (isSettingsSyncEnabled() && canPublishSynchronizedSettings()) {
    bus.emit('settings-sync:publish-local');
  }
}

// ─── Role Badge ──────────────────────────────────────────────────
// The badge shows the account nickname, or else HOST, PEER or LOGIN, which
// stay English in every language, or the translated word for Account.

export function updateRoleBadge(): void {
  const badge = getUiElement('role-badge');
  const text = getUiElement('role-text');
  if (!badge || !text) return;

  const snapshot = getAccountSnapshot();
  const isAuthenticated = snapshot.status === 'authenticated' && snapshot.account !== null;
  const canOfferLogin = snapshot.status === 'anonymous' && snapshot.configured !== false;
  const nickname =
    isAuthenticated && snapshot.account.profileComplete ? snapshot.account.nickname.trim() : '';
  const roleLabel = getRoomContext().kind !== 'pro' && isCoordinator() ? 'HOST' : 'PEER';
  // Loading/unavailable is not an anonymous session verdict. Calling it LOGIN
  // during startup or a bounded account outage falsely tells an authenticated
  // room member that they were signed out, and obscures the fact that the
  // existing room identity remains leased while the read recovers.
  const displayText =
    nickname ||
    (isAuthenticated ? roleLabel : canOfferLogin ? 'LOGIN' : t('account.account_title'));

  badge.classList.toggle('account-authenticated', isAuthenticated);
  text.dir = 'auto';
  text.textContent = displayText;
  applyUserTextFontFallback(text, text.textContent);
  // While the account is loading or unavailable the badge reads Account, the
  // same as its text; the dialog it opens says what is going on.
  const accountLabel = isAuthenticated
    ? `${t('account.account_title')}: ${displayText}`
    : canOfferLogin
      ? t('account.login_title')
      : t('account.account_title');
  badge.setAttribute('aria-label', accountLabel);
}

// ─── Invite Code ─────────────────────────────────────────────────

export function getInviteCode(): string {
  const codes = [getState('network.sessionCode') || '', getState('network.lastJoinCode') || ''];
  return codes.find((code) => /^\d{6}$/.test(code)) || '------';
}

export function updateInviteCodeUI(): void {
  const code = getInviteCode();
  const elements = document.querySelectorAll('.invite-code-value');
  elements.forEach((el) => {
    el.textContent = code;
    el.setAttribute('data-code', code);
  });
}

export function getConnectedDeviceCount(): number {
  const lastKnownDeviceList = getState('network.lastKnownDeviceList');
  if (Array.isArray(lastKnownDeviceList) && lastKnownDeviceList.length) {
    return lastKnownDeviceList.filter((d) => d && d.status === 'connected').length;
  }
  const connectedPeers = getState('network.connectedPeers');
  const hostConn = getState('network.hostConn');
  const appRole = getState('network.appRole');
  const sessionStarted = getState('setup.sessionStarted');
  const peerConnected = Array.isArray(connectedPeers)
    ? connectedPeers.filter((p) => p && p.status === 'connected').length
    : 0;
  if (!hostConn && (appRole === 'host' || sessionStarted || peerConnected > 0)) {
    return 1 + peerConnected;
  }
  if (hostConn && hostConn.open) return 2;
  return 1;
}

async function copyInviteCode(): Promise<void> {
  const code = getInviteCode();
  if (code === '------') return;

  const ok = await copyTextToClipboard(code);
  if (ok) {
    showToast(t('connect.code_copied'));
    document.querySelectorAll('.invite-code-value').forEach((el) => {
      el.classList.add('copied');
      setManagedTimer(
        'copied-feedback',
        () => {
          document
            .querySelectorAll('.invite-code-value')
            .forEach((e) => e.classList.remove('copied'));
        },
        600,
      );
    });
  } else {
    showToast(t('toast.copy_failed'));
  }
}

// ─── Media Source Popup ──────────────────────────────────────────

function rememberOverlayOpener(fallbackId: string): HTMLElement | null {
  const active = document.activeElement;
  if (active instanceof HTMLElement && active !== document.body) return active;
  return getUiElement(fallbackId);
}

/**
 * A window that opened over the closing sheet, such as the first YouTube
 * track's notice, covers the opener, and its own return target is a control of
 * the closed sheet. Give focus back once nothing covers the opener.
 */
function restoreOpenerOnceUncovered(opener: HTMLElement): void {
  _stopWaitingForOpener = onOverlayStackChange(() => {
    if (opener.isConnected && opener.closest('[inert]')) return;
    _stopWaitingForOpener?.();
    _stopWaitingForOpener = null;
    // After the closing window has tried its own return target.
    queueMicrotask(() => {
      if (opener.isConnected && isFocusLost()) opener.focus({ preventScroll: true });
    });
  });
}

function restoreOverlayOpener(opener: HTMLElement | null, overlay: HTMLElement): void {
  _stopWaitingForOpener?.();
  _stopWaitingForOpener = null;
  queueMicrotask(() => {
    if (opener?.isConnected && opener.closest('[inert]')) {
      restoreOpenerOnceUncovered(opener);
      return;
    }
    const active = document.activeElement;
    if (
      opener?.isConnected &&
      (!active || active === document.body || active === overlay || overlay.contains(active))
    ) {
      opener.focus({ preventScroll: true });
    }
  });
}

function handleFullscreenOverlayKeydown(overlay: HTMLElement, event: KeyboardEvent): void {
  if (event.key !== 'Tab') return;

  cycleFocusWithin(event, getFocusableWithin(overlay), overlay);
}

function isKeyboardLikeActivation(event: Event): boolean {
  return !(event instanceof MouseEvent) || event.detail === 0;
}

function openMediaSourcePopup(focusFirstAction = true): void {
  if (!hasRoomCapability('media.add') && !hasRoomCapability('asset.upload')) {
    showRoomCapabilityRequired('media.add');
    return;
  }
  const systemAudioButton = getUiElement('btn-system-audio');
  if (systemAudioButton) {
    const isProRoom = getRoomContext().kind === 'pro';
    systemAudioButton.hidden = isProRoom ? !hasRoomCapability('system-audio.publish') : false;
  }
  _mediaSourcePreviousFocus = rememberOverlayOpener('btn-media-source');
  syncSystemAudioSourceButton();
  animateTransition(() => {
    const overlay = getUiElement('media-source-overlay');
    if (overlay) {
      overlay.classList.add('active');
      syncOverlayState('media-source-overlay');
      setManagedTimer(
        'media-source-focus',
        () => {
          // A keyboard open inerts the focused opener, so the modal stack has
          // usually focused the first action already, and a fast Tab may have
          // moved on before this runs. Leave a control inside the picker that
          // holds focus. A pointer open still moves to the picker surface.
          const active = document.activeElement;
          if (focusFirstAction && active !== overlay && overlay.contains(active)) return;
          const focusTarget = focusFirstAction
            ? (getFocusableWithin(overlay)[0] ?? overlay)
            : overlay;
          focusTarget.focus({ preventScroll: true });
        },
        0,
      );
    }
  });
}

function showProSystemAudioOwnerToast(): void {
  const view = getProSystemAudioViewState();
  const name = getProSystemAudioOwnerDisplayName();
  if (view.localRequestPending) {
    showToast(t('system_audio.pro_preparing'));
  } else if (view.isLocalOwner && view.phase !== 'idle') {
    // This device shares nothing, so the lease is one it ended and the room
    // has not heard the end of yet.
    showToast(t('system_audio.pro_releasing'));
  } else if (name && view.phase === 'preparing') {
    showToast(t('system_audio.owner_preparing', { name }));
  } else if (name && view.phase === 'live') {
    showToast(t('system_audio.owner_active', { name }));
  } else {
    showToast(t('system_audio.pro_publish_failed'));
  }
}

/**
 * Render the option from the capture's start attempt alone, the same in both
 * room kinds: preparing from the click until the attempt settles. A PRO lease
 * request by itself (the acquire, a publisher recovery) is not that attempt.
 * The option is busy but never natively disabled, so it keeps focus and its
 * place in the picker's Tab cycle; the click handler ignores presses meanwhile.
 */
function syncSystemAudioSourceButton(): void {
  const button = getUiElement<HTMLButtonElement>('btn-system-audio');
  if (!button) return;
  const pending = isSystemAudioCaptureStartPending();
  button.setAttribute('aria-busy', String(pending));
  // Preparing shows itself. Otherwise the dimmed option names what a press
  // answers with: a Standard room shows it to its administrators too, although
  // only the tab that opened the room can share (a PRO room hides it instead),
  // and some devices can capture nothing.
  const otherTabOnly =
    getRoomContext().kind !== 'pro' &&
    !(isCoordinator() && hasRoomCapability('system-audio.publish'));
  const reason: I18nKey | null = otherTabOnly
    ? 'system_audio.host_tab_only_tip'
    : canCaptureSystemAudio()
      ? null
      : 'system_audio.desktop_only_tip';
  setControlUnavailable(button, pending ? '' : reason && t(reason));
  const label = button.querySelector<HTMLElement>('.media-source-label-text');
  if (!label) return;
  const key: I18nKey = pending ? 'system_audio.button_preparing' : 'system_audio.button';
  label.textContent = t(key);
  label.setAttribute('data-i18n', key);
}

function canStopLocalSystemAudio(): boolean {
  return (
    isPlaybackModeSystemAudio() &&
    (getRoomContext().kind === 'pro' ? isLocalProSystemAudioOwner() : isCoordinator())
  );
}

function syncMainMediaSourceButtonLabel(): void {
  const button = getUiElement('btn-media-source');
  if (!button) return;
  const canStopSystemAudio = canStopLocalSystemAudio();
  const accessibleKey: I18nKey = canStopSystemAudio ? 'system_audio.stop' : 'player.play_media';
  // Keep the two copy layers intact so they can cross-fade without replacing
  // their icons or briefly showing the compact stop label in the wide button.
  for (const label of button.querySelectorAll<HTMLElement>('[data-i18n]')) {
    const key = label.getAttribute('data-i18n');
    if (key === 'player.play_media_compact' || key === 'system_audio.stop')
      label.textContent = t(key);
  }
  button.setAttribute('aria-label', t(accessibleKey));
  button.setAttribute('data-i18n-aria-label', accessibleKey);
  if (canStopSystemAudio) {
    clearMediaSourceAttentionHint();
  }
  _sharingActionControls?.update(canStopSystemAudio);
}

/** A guest whose own load failed can also go into the demo its host is in. */
function canStartDemo(): boolean {
  return isCoordinator() || hasRoomCapability('room.configure') || getState('demo.hostActive');
}

/** The tour buttons of the Help tab. A PRO room hides them. */
function syncDemoButtonAuthority(): void {
  const reason = canStartDemo() ? null : t('demo.host_only_tip');
  for (const id of ['btn-demo-media', 'btn-demo-media-mobile']) {
    const button = getUiElement(id);
    if (button) setControlUnavailable(button, reason);
  }
}

function syncMediaSourceButtonAuthority(): void {
  reconcileYouTubeGestureAuthority();
  closeMediaWindowsAfterPermissionEdit();
  syncDemoButtonAuthority();
  syncMainMediaSourceButtonLabel();
  // The empty player's hint follows the same permission as this button.
  if (!getState('player.currentTrackMeta') && !getSystemAudioCapturedStartSurface())
    updateTrackSubtitle(null);
  const canSelectMedia = hasRoomCapability('media.add') || hasRoomCapability('asset.upload');
  for (const id of ['btn-media-source', 'btn-add-media']) {
    const mediaBtn = getUiElement(id);
    if (!mediaBtn) continue;
    const canStopSystemAudio = id === 'btn-media-source' && canStopLocalSystemAudio();
    const enabled =
      id === 'btn-add-media'
        ? canSelectMedia
        : isPlaybackModeSystemAudio()
          ? canStopSystemAudio
          : canSelectMedia;
    setControlUnavailable(
      mediaBtn,
      enabled
        ? null
        : id === 'btn-media-source' && isPlaybackModeSystemAudio()
          ? t('system_audio.sharing')
          : roomCapabilityFeedbackTip('media.add'),
    );
  }
}

function canConfigureQueueMode(): boolean {
  return hasRoomCapability('queue.mutate');
}

function syncQueueModeButtonAuthority(): void {
  const reason = canConfigureQueueMode() ? null : roomCapabilityFeedbackTip('queue.mutate');
  for (const id of ['btn-repeat', 'btn-shuffle']) {
    const button = getUiElement(id);
    if (button) setControlUnavailable(button, reason);
  }
}

function closeMediaSourcePopup(restoreFocus = true): void {
  clearManagedTimer('media-source-focus');
  const returnFocus = _mediaSourcePreviousFocus;
  _mediaSourcePreviousFocus = null;
  _mediaSourceCloseQueued = true;
  animateTransition(
    () => {
      _mediaSourceCloseQueued = false;
      const overlay = getUiElement('media-source-overlay');
      if (overlay) {
        overlay.classList.remove('active');
        syncOverlayState();
        if (restoreFocus) restoreOverlayOpener(returnFocus, overlay);
      }
      // In the same update as the close, so a picker closing on a captured
      // share never shows the option back at System Audio while it fades.
      syncSystemAudioSourceButton();
    },
    { closingWindow: true },
  );
}

function openYouTubePopup(returnFocus?: HTMLElement | null): void {
  if (!hasRoomCapability('media.add')) {
    showRoomCapabilityRequired('media.add');
    return;
  }
  invalidateYouTubeGestureSubmit();
  _youtubePopupPreviousFocus =
    returnFocus ?? rememberOverlayOpener('btn-youtube-source') ?? _mediaSourcePreviousFocus;
  // This click is a second explicit iOS gesture after room setup. If the
  // eager primer was not ready for the setup tap (or its first bounce timed
  // out), retry it here before the user spends time entering a URL.
  primeYouTubePlayer();
  // Opening this window is the first sign that a video will follow.
  preloadYouTubeApi();
  animateTransition(() => {
    const overlay = getUiElement('youtube-url-overlay');
    if (overlay) {
      overlay.classList.add('active');
      syncOverlayState('youtube-url-overlay');
    }
    clearYouTubeInputState();
    const input = getUiElement('youtube-url-input') as HTMLElement | null;
    if (input && overlay) {
      setManagedTimer(
        'yt-url-focus',
        () => {
          if (
            !input.isConnected ||
            !overlay.classList.contains('active') ||
            overlay.closest('[inert]')
          )
            return;
          // The modal stack may already have focused the input, and the user
          // may have moved on. Only fill an unassigned initial focus slot.
          const active = document.activeElement;
          if (!active || active === document.body || active === overlay) {
            input.focus({ preventScroll: true });
          }
        },
        100,
      );
    }
  });
}

let youtubeGestureSubmitGeneration = 0;
let youtubeGestureSubmitOwner: number | null = null;
let releaseYouTubeGestureSubmit: (() => void) | null = null;
let isYouTubeGestureAuthorityCurrent: (() => boolean) | null = null;
/** The big button's last click ran a search (it read Search). A cached search
 *  settles on the next microtask, so the second tap of a double tap can land
 *  on Add to Playlist: that click (detail 2 or more) is ignored. The next
 *  click or any input clears it; no timer is involved. */
let youtubePrimaryRanSearch = false;

function invalidateYouTubeGestureSubmit(): void {
  youtubeGestureSubmitGeneration++;
  youtubeGestureSubmitOwner = null;
  releaseYouTubeGestureSubmit?.();
  releaseYouTubeGestureSubmit = null;
  isYouTubeGestureAuthorityCurrent = null;
}

function reconcileYouTubeGestureAuthority(): void {
  if (isYouTubeGestureAuthorityCurrent && !isYouTubeGestureAuthorityCurrent()) {
    invalidateYouTubeGestureSubmit();
  }
}

function submitYouTubeSearch(input: HTMLElement): void {
  const searchButton = getUiElement<HTMLButtonElement>('youtube-search-btn');
  if (!searchButton || searchButton.disabled) return;
  bus.emit('youtube:search-from-input');
  if (IS_IOS || IS_ANDROID) input.blur();
}

function submitYouTubeFromGesture(input: HTMLElement): void {
  if (youtubeGestureSubmitOwner !== null) return;

  // Non-iOS and already-primed clients stay in this synchronous branch, so a
  // concrete video load still runs in the original click/Enter call stack.
  // retryPending makes this FINAL gesture call playVideo() again instead of
  // merely waiting for an older popup-open attempt that may still time out.
  const mustWaitForPrimeProof = primeYouTubePlayer({ retryPending: true });
  if (!mustWaitForPrimeProof) {
    bus.emit('youtube:load-from-input');
    if (IS_IOS || IS_ANDROID) input.blur();
    return;
  }

  // If popup-open priming was still pending, or its timeout re-armed a retry,
  // spend this final gesture on the silent bounce first. Once PLAYING proves
  // WebKit accepted it, the resident iframe remains unlocked for the concrete
  // async load. A bounded failure simply falls through to the visible tap
  // fallback rather than trapping the submit action.
  const submitGeneration = ++youtubeGestureSubmitGeneration;
  youtubeGestureSubmitOwner = submitGeneration;
  const submittedText = input.textContent || '';
  const submittedResult = getSelectedYouTubeSearchResult(submittedText);
  const playButton = getUiElement<HTMLButtonElement>('youtube-play-btn');
  const context = getRoomContext();
  const hostConnection = getState('network.hostConn');
  const wasStandardHost = isStandardRoomRole('host');
  const wasStandardGuest = isStandardRoomRole('guest');
  const sessionCode = getState('network.sessionCode');
  const sessionStarted = getState('setup.sessionStarted');
  isYouTubeGestureAuthorityCurrent = () => {
    const current = getRoomContext();
    return (
      current.kind === context.kind &&
      current.roomId === context.roomId &&
      current.epoch === context.epoch &&
      getState('network.hostConn') === hostConnection &&
      isStandardRoomRole('host') === wasStandardHost &&
      isStandardRoomRole('guest') === wasStandardGuest &&
      getState('network.sessionCode') === sessionCode &&
      getState('setup.sessionStarted') === sessionStarted &&
      hasRoomCapability('media.add')
    );
  };
  releaseYouTubeGestureSubmit = () => {
    if (!playButton?.isConnected) return;
    // A newer input, pick or preview already set the button for its state.
    if (
      (input.textContent || '') === submittedText &&
      getSelectedYouTubeSearchResult(submittedText) === submittedResult
    )
      setYouTubePrimaryButton('add');
  };
  setYouTubePrimaryButton('busy');

  waitForPendingYouTubePrimeBounce(YOUTUBE_PRIME_BOUNCE_TIMEOUT_MS)
    .catch((error) => log.debug('[YouTube Prime] submit wait failed:', error))
    .then(() => {
      if (
        youtubeGestureSubmitGeneration !== submitGeneration ||
        youtubeGestureSubmitOwner !== submitGeneration
      ) {
        return;
      }
      const overlay = getUiElement('youtube-url-overlay');
      if (overlay && !overlay.classList.contains('active')) return;
      if ((input.textContent || '') !== submittedText) return;
      if (getSelectedYouTubeSearchResult(submittedText) !== submittedResult) return;
      bus.emit('youtube:load-from-input');
      if (IS_IOS || IS_ANDROID) input.blur();
    })
    .finally(() => {
      if (
        youtubeGestureSubmitGeneration !== submitGeneration ||
        youtubeGestureSubmitOwner !== submitGeneration
      ) {
        return;
      }
      invalidateYouTubeGestureSubmit();
    })
    .catch((error) => {
      log.warn('[YouTube Prime] Submit flow failed', error);
    });
}

/**
 * Closes the media picker and the YouTube window once this device can add
 * nothing any more, and returns whether one of them was open.
 */
function closeMediaWindowsWithoutPermission(): boolean {
  if (hasRoomCapability('media.add') || hasRoomCapability('asset.upload')) return false;
  const isOpen = (id: string) => getUiElement(id)?.classList.contains('active') === true;
  const picker = !_mediaSourceCloseQueued && isOpen('media-source-overlay');
  const youtube = !_youtubeCloseQueued && isOpen('youtube-url-overlay');
  if (picker) closeMediaSourcePopup();
  if (youtube) closeYouTubePopup();
  return picker || youtube;
}

/**
 * Every administrator keeps effects.control, so it tells an edit of the media
 * permission from a link that is away or an account that is being checked,
 * which leave no capability at all. The end of all administrator rights has
 * its own notice and event (network:administrator-rights-ended).
 */
function closeMediaWindowsAfterPermissionEdit(): void {
  if (hasRoomCapability('effects.control') && closeMediaWindowsWithoutPermission()) {
    showRoomCapabilityRequired('media.add');
  }
}

function closeYouTubePopup(restoreFocus = true): void {
  invalidateYouTubeGestureSubmit();
  clearManagedTimer('yt-url-focus');
  clearPreviewDebounce();
  clearYouTubeInputState();
  const ytInput = getUiElement('youtube-url-input');
  if (ytInput) ytInput.textContent = '';
  const returnFocus = _youtubePopupPreviousFocus;
  _youtubePopupPreviousFocus = null;
  _youtubeCloseQueued = true;
  animateTransition(
    () => {
      _youtubeCloseQueued = false;
      const overlay = getUiElement('youtube-url-overlay');
      if (overlay) {
        overlay.classList.remove('active');
        syncOverlayState();
        if (restoreFocus) restoreOverlayOpener(returnFocus, overlay);
      }
    },
    { closingWindow: true },
  );
}

/** Closes the media picker, unless it is closed or already closing. */
function closeOpenMediaSourcePopup(restoreFocus = true): void {
  if (
    !_mediaSourceCloseQueued &&
    getUiElement('media-source-overlay')?.classList.contains('active')
  ) {
    closeMediaSourcePopup(restoreFocus);
  }
}

/**
 * The tour takes the whole screen, on every device of the room. On a desktop
 * the media windows would be painted over it, and they are inert under it.
 * A file picker that is already open still adds the file it returns.
 */
function closeMediaWindowsForDemo(): void {
  closeOpenMediaSourcePopup(false);
  if (getUiElement('youtube-url-overlay')?.classList.contains('active')) closeYouTubePopup(false);
}

// ─── File Selector ───────────────────────────────────────────────

function openFileSelector(): void {
  if (!hasRoomCapability('asset.upload')) {
    showRoomCapabilityRequired('asset.upload');
    return;
  }
  const input = getUiElement<HTMLInputElement>('file-input');
  if (!input) {
    log.warn('[UI] #file-input not found');
    showToast(t('toast.cant_select_file'));
    return;
  }
  bus.emit('app:file-picker', 'open');
  input.click();
}

// ─── Sync Button ─────────────────────────────────────────────────

type ManualSyncOverlayRuntime = typeof import('./manual-sync-overlay-runtime.ts');
type MainSyncUnavailableReason =
  import('./manual-sync-overlay-runtime.ts').MainSyncUnavailableReason;
let _manualSyncOverlayRuntime: ManualSyncOverlayRuntime | null = null;
let _manualSyncOverlayLoad: Promise<ManualSyncOverlayRuntime> | null = null;
let _manualSyncOverlayRequest = 0;

function loadManualSyncOverlayRuntime(): Promise<ManualSyncOverlayRuntime> {
  _manualSyncOverlayLoad ??= import('./manual-sync-overlay-runtime.ts')
    .then((runtime) => {
      _manualSyncOverlayRuntime = runtime;
      return runtime;
    })
    .catch((error: unknown) => {
      _manualSyncOverlayLoad = null;
      throw error;
    });
  return _manualSyncOverlayLoad;
}

function closeManualSyncOverlay(cancelPending = true): void {
  _manualSyncOverlayRequest += 1;
  _manualSyncOverlayRuntime?.closeManualSyncOverlayRuntime(cancelPending);
}

function getMainSyncUnavailableReason(): MainSyncUnavailableReason | null {
  if (_mainSyncPending) return 'not-ready';
  if (isPlaybackModeSystemAudio()) return 'system-audio';
  if (isPlaybackModeYouTube() && isYouTubeStartSyncOwned()) return 'not-ready';

  const hostConn = getState('network.hostConn');
  const room = getRoomContext();
  const isProRoom = room.kind === 'pro';
  const hasMedia = isPlaybackModeFile() || isPlaybackModeYouTube();
  // This device gave up the room's file: waiting does not bring it.
  if (
    (isProRoom || hostConn?.open) &&
    !isPlaybackModeYouTube() &&
    !getCurrentAudioBuffer() &&
    !isFilePipelineBusyForPlay() &&
    isTrackFailed(getTrackKeyFromItem(getQueueItemById(getCurrentQueueItemId())))
  ) {
    return 'unplayable';
  }
  if (!hasMedia) {
    // A guest without media waits only while the host's room state or a chosen
    // track is still on its way. Otherwise the room has nothing playing.
    const waitsForHost =
      !!hostConn &&
      (!hostConn.open ||
        !hasQueueAuthority(hostConn) ||
        getCurrentQueueItemId() !== null ||
        isFilePipelineBusyForPlay());
    return waitsForHost ? 'not-ready' : 'no-media';
  }
  if (hostConn && !hostConn.open) return 'not-ready';
  if (!hostConn && !isProRoom && !isActiveStandardRoomCoordinator()) return 'not-ready';

  if (isPlaybackModeFile()) {
    if (isFilePipelineBusyForPlay()) return 'not-ready';
    if (hostConn && !getCurrentAudioBuffer()) return 'not-ready';
    if (!hostConn && !isProRoom && (!getCurrentQueueItemId() || !getCurrentAudioBuffer())) {
      return 'not-ready';
    }
  }
  return null;
}

function getMainSyncUnavailableMessage(reason: MainSyncUnavailableReason): string {
  if (reason === 'system-audio') return t('toast.sync_not_in_system_audio');
  // The full sentence asks to choose media, which not everyone may do.
  if (reason === 'no-media')
    return t(canSelectRoomMedia() ? 'toast.sync_no_media' : 'player.no_media');
  if (reason === 'unplayable') {
    const key = getTrackKeyFromItem(getQueueItemById(getCurrentQueueItemId()));
    return t(isTrackFormatRefused(key) ? 'error.long_file_format' : 'toast.track_unplayable_here');
  }
  return t('toast.sync_not_ready');
}

/**
 * The button's hint names the state that blocks it in one phrase; the tap
 * keeps the toast's sentences. Sharing and an empty player read the same as on
 * the media button and the seek bar.
 */
function getMainSyncUnavailableTip(reason: MainSyncUnavailableReason): string {
  if (reason === 'system-audio') return t('system_audio.sharing');
  if (reason === 'no-media') return t('player.no_media');
  if (reason === 'unplayable') return t('player.track_unplayable_tip');
  return t('player.not_ready_tip');
}

function syncMainSyncButtonState(): void {
  const button = getUiElement('btn-sync');
  if (!button) return;
  const reason = getMainSyncUnavailableReason();
  setControlUnavailable(button, reason ? getMainSyncUnavailableTip(reason) : null);
  button.setAttribute('aria-busy', String(_mainSyncPending));

  const label = button.querySelector<HTMLElement>('.play-action-label, [data-i18n]');
  if (!label) return;
  const visibleKey: I18nKey = _mainSyncPending ? 'player.syncing_compact' : 'player.sync_compact';
  // The full name of the shortened visible label, without the ellipsis. It
  // keeps the label's own word, so a voice command that says it still works.
  const accessibleKey: I18nKey = _mainSyncPending ? 'player.syncing_aria' : 'player.sync_aria';
  label.textContent = t(visibleKey);
  label.setAttribute('data-i18n', visibleKey);
  button.setAttribute('aria-label', t(accessibleKey));
  button.setAttribute('data-i18n-aria-label', accessibleKey);
}

function beginMainSyncRequest(): number {
  _mainSyncRequestToken += 1;
  _mainSyncPending = true;
  syncMainSyncButtonState();
  return _mainSyncRequestToken;
}

function finishMainSyncRequest(token: number): void {
  if (token !== _mainSyncRequestToken) return;
  _mainSyncPending = false;
  syncMainSyncButtonState();
}

function handleMainSyncBtn(): void {
  // The running press opens the panel itself; another press must not retire it.
  if (_mainSyncPending) return;
  const unavailableReason = getMainSyncUnavailableReason();
  if (unavailableReason) {
    closeManualSyncOverlay();
    // A guest whose YouTube load failed has nothing left to wait for.
    if (unavailableReason === 'not-ready' && retryGuestYouTubeLoad()) return;
    showToast(getMainSyncUnavailableMessage(unavailableReason));
    return;
  }
  const request = ++_manualSyncOverlayRequest;
  void loadManualSyncOverlayRuntime().then(
    (runtime) => {
      if (request !== _manualSyncOverlayRequest) return;
      runtime.handleMainSyncButtonRuntime({
        getUnavailableReason: getMainSyncUnavailableReason,
        getUnavailableMessage: getMainSyncUnavailableMessage,
        beginRequest: beginMainSyncRequest,
        finishRequest: finishMainSyncRequest,
      });
    },
    (error: unknown) => {
      if (request !== _manualSyncOverlayRequest) return;
      log.warn('[UI] Manual-sync controls failed to load', error);
      showToast(t('toast.sync_not_ready'));
    },
  );
}

function handleDemoSyncBtn(): void {
  if (!getState('demo.active') || isPlaybackModeSystemAudio()) return;
  getUiElement('btn-demo-sync')?.focus();
  const request = ++_manualSyncOverlayRequest;
  void loadManualSyncOverlayRuntime().then(
    (runtime) => {
      if (request !== _manualSyncOverlayRequest || !getState('demo.active')) return;
      runtime.openDemoSyncRuntime();
    },
    (error: unknown) => {
      if (request !== _manualSyncOverlayRequest) return;
      log.warn('[UI] Demo sync controls failed to load', error);
      showToast(t('toast.sync_not_ready'));
    },
  );
}

function syncDemoTransportControls(): void {
  const disabled = !getState('demo.active') || getState('demo.loading');
  // A guest's press still says that the button is the host's.
  const unavailable = disabled || !!getState('network.hostConn');
  const nextButton = getUiElement<HTMLButtonElement>('btn-demo-next-track');
  if (nextButton) {
    setDisabledKeepingFocus(nextButton, disabled);
    nextButton.setAttribute('aria-disabled', String(unavailable));
  }
  const syncButton = getUiElement<HTMLButtonElement>('btn-demo-sync');
  if (syncButton) syncButton.disabled = isPlaybackModeSystemAudio();
}

// ─── Logo Return to Main ─────────────────────────────────────────

let _logoNavBusy = false;

async function handleLogoReturnToMain(): Promise<void> {
  if (_logoNavBusy) return;
  _logoNavBusy = true;

  try {
    const setupOverlay = getUiElement('setup-overlay');
    const isOnMain = !!(setupOverlay && setupOverlay.classList.contains('active'));
    if (isOnMain) {
      switchTab('play');
      return;
    }

    const hostConn = getState('network.hostConn');
    const appRole = getState('network.appRole');
    const hasSession = !!(hostConn || appRole === 'host');
    if (hasSession && !(await confirmLeaveSession('start-screen'))) return;

    // A hard same-origin replacement clears in-memory media without leaving an
    // invite/PRO auto-join route behind in browser history. The navigation
    // owner bounds the update hand-off and navigates home after it either way.
    scheduleSessionReset(t('dialog.leaving_session'), {
      async prepare(signal) {
        const hardReset = await import('../core/sw-hard-reset.ts');
        if (!signal.aborted) await hardReset.default(signal);
      },
      navigate: () => navigateToAppHome(),
    });
  } finally {
    _logoNavBusy = false;
  }
}

// ─── Android Range Drag Guard ────────────────────────────────────

function installAndroidRangeScrollFix(signal: AbortSignal): void {
  if (!IS_ANDROID) return;
  try {
    const locks = new Map<HTMLElement, { count: number; overflowY: string }>();
    const options = { passive: true, signal };
    // Horizontal sliders let a vertical swipe scroll; only the equalizer bands
    // are dragged along the scroll direction.
    document.querySelectorAll('input[type="range"].eq-slider').forEach((range) => {
      const scrollParent = range.closest('.tab-content') as HTMLElement | null;
      if (!scrollParent) return;

      const owner = locks.get(scrollParent) ?? { count: 0, overflowY: '' };
      locks.set(scrollParent, owner);
      let active = false;
      const release = () => {
        if (!active) return;
        active = false;
        if (--owner.count === 0) scrollParent.style.overflowY = owner.overflowY;
      };
      const onTouch = (event: Event) => {
        if (event.type === 'touchstart') {
          if (active) return;
          active = true;
          if (owner.count++ === 0) owner.overflowY = scrollParent.style.overflowY;
          scrollParent.style.overflowY = 'hidden';
        } else if (active && !(event as TouchEvent).targetTouches?.length) {
          release();
        }
      };

      for (const type of ['touchstart', 'touchend', 'touchcancel']) {
        range.addEventListener(type, onTouch, options);
      }
      // Retiring this scope releases its lock even while a finger remains down.
      signal.addEventListener('abort', release, { once: true });
    });
  } catch (e) {
    log.debug('[Android] Range scroll fix init failed:', e);
  }
}

// ─── Volume Sync ─────────────────────────────────────────────────

function syncVolumeSlider(): void {
  const vol = getState('audio.masterVolume') ?? 1;
  for (const id of ['volume-slider', 'demo-volume-slider']) {
    const vSlider = getUiElement<HTMLInputElement>(id);
    if (!vSlider) continue;
    vSlider.value = String(vol * 100);
    syncRangeProgress(vSlider);
  }
  updateVolumeIcon();
}

function syncVolumeAuthorityUI(): void {
  const locked = isSynchronizedVolumeLocked();
  const focusUnlocked: HTMLElement[] = [];
  for (const id of ['volume-control-group', 'demo-volume-control-group']) {
    const group = getUiElement(id);
    if (!group) continue;
    // The lock and its end each take away the element the focus is on: the
    // group and its slider hand it to each other.
    const active = document.activeElement;
    if (locked) {
      group.tabIndex = 0;
      if (active !== group && group.contains(active)) group.focus({ preventScroll: true });
    } else {
      group.removeAttribute('tabindex');
      if (active === group) focusUnlocked.push(group);
    }
    group.setAttribute('aria-label', t('player.volume'));
    // The disabled slider and mute button cannot take a pointer or focus, so
    // the group that receives the attempt carries the reason. A hint is not
    // read everywhere (iOS VoiceOver skips it), so the reason is the group's
    // description as well (its authored #<id>-reason node).
    const reason = locked ? roomCapabilityFeedbackTip('effects.control') : null;
    setControlUnavailable(group, reason, { describe: true });
  }
  for (const id of ['volume-slider', 'vol-icon-btn', 'demo-volume-slider', 'demo-vol-icon-btn']) {
    const control = getUiElement(id) as HTMLInputElement | HTMLButtonElement | null;
    if (!control) continue;
    control.disabled = locked;
    control.setAttribute('aria-disabled', String(locked));
  }
  for (const group of focusUnlocked) {
    group.querySelector<HTMLElement>('input[type="range"]')?.focus({ preventScroll: true });
  }
}

function explainLockedVolume(event: Event): void {
  if (event.defaultPrevented || !isSynchronizedVolumeLocked()) return;
  event.preventDefault();
  event.stopImmediatePropagation();
  if (event instanceof KeyboardEvent && event.repeat) return;
  showRoomCapabilityRequired('effects.control');
}

// ─── Init ────────────────────────────────────────────────────────

const _busScope = createBusScope();
let _domAbort: AbortController | null = null;
let _closeDemoInlineControls = () => {};

export function initPlayerControls(): void {
  // Release prior-init subscriptions and replaceable DOM listeners so HMR /
  // future re-init paths don't stack duplicate handlers. Matches the pattern
  // in connect.ts and playlist-view.ts.
  _busScope.dispose();
  invalidateYouTubeGestureSubmit();
  _busScope.on('state:room.context', reconcileYouTubeGestureAuthority);
  _busScope.on('state:network.hostConn', reconcileYouTubeGestureAuthority);
  _busScope.on('state:network.sessionCode', reconcileYouTubeGestureAuthority);
  _busScope.on('state:setup.sessionStarted', reconcileYouTubeGestureAuthority);
  _busScope.on('state:network.standardRoomCapabilities', reconcileYouTubeGestureAuthority);
  _domAbort?.abort();
  _closeDemoInlineControls();
  _fileStartLoadingController?.destroy();
  _fileStartLoadingController = null;
  clearMediaSourceAttentionHint();
  _domAbort = new AbortController();
  const { signal: domSignal } = _domAbort;
  const syncAction = getUiElement<HTMLButtonElement>('btn-sync');
  const mediaAction = getUiElement<HTMLButtonElement>('btn-media-source');
  const actions = mediaAction?.closest<HTMLElement>('.play-action-buttons');
  _sharingActionControls =
    actions && syncAction && mediaAction
      ? bindSharingActionControls(actions, syncAction, mediaAction, domSignal)
      : null;
  _ytSyncLoadingOwners.clear();
  _ytPlayButtonLoading = false;
  _filePlayButtonLoading = false;
  _scheduledFileStartLoading = false;
  _proPlaybackControlLoading = false;
  _proPlaybackTransitionLoading = false;
  _proPlaybackRealigning = false;
  _realignmentKeepsPause = false;
  _proPlaybackControlToken = null;
  _proPlaybackControlKind = null;
  _playIconShowsPlaying = false;
  _askedOfHost = null;
  // Re-initialization must never inherit an interaction shield owned by a
  // disposed subscription scope.
  syncPlayButtonLoadingClass();
  initTabTitleMarquee(getTabTitleSnapshot);

  const $on = (id: string, evt: string, fn: EventListener) => {
    const el = getUiElement(id);
    if (el) el.addEventListener(evt, fn, { signal: domSignal });
  };

  const bindOverlayKeyboard = (id: string, close: () => void) => {
    const overlay = getUiElement(id);
    if (!overlay || overlay.dataset.keyboardBound === '1') return;
    overlay.dataset.keyboardBound = '1';
    overlay.addEventListener('keydown', (event) => {
      handleFullscreenOverlayKeydown(overlay, event);
    });
    // Back and Escape close the window as its own Close or Cancel does.
    onWindowBack(overlay, () => {
      if (!overlay.classList.contains('active')) return false;
      close();
      return true;
    });
  };
  bindOverlayKeyboard('media-source-overlay', closeMediaSourcePopup);
  bindOverlayKeyboard('youtube-url-overlay', closeYouTubePopup);
  // Back leaves a fullscreen video first, as Android already does natively.
  const videoWrapper = document.querySelector<HTMLElement>('.video-wrapper');
  if (videoWrapper) {
    onWindowBack(
      videoWrapper,
      () => {
        if (!isVideoFillingScreen()) return false;
        exitYouTubeFullscreen(beginBackSurfaceTransition());
        return true;
      },
      domSignal,
    );
  }

  // Owner decision O2 (2026-10-23): while the screensaver's own fullscreen exit
  // settles (at most FULLSCREEN_SETTLEMENT_MS), a tap could only join that
  // exit, so the toggle is briefly unavailable and comes back when it settles.
  const syncFullscreenToggleAvailability = (): void => {
    const toggle = getUiElement('btn-fullscreen');
    const unavailable = getFullscreenExitOwner() === 'screensaver';
    if (!toggle || unavailable === (toggle.getAttribute('aria-disabled') === 'true')) return;
    if (unavailable) toggle.setAttribute('aria-disabled', 'true');
    else toggle.removeAttribute('aria-disabled');
  };
  syncFullscreenToggleAvailability();
  const stopFullscreenToggleSync = onFullscreenExitChange(syncFullscreenToggleAvailability);
  domSignal.addEventListener('abort', stopFullscreenToggleSync, { once: true });
  // Full screen is a two-state toggle with a fixed name, so aria-pressed says
  // whether the player fills the screen, natively or with the iOS shell. The
  // back handler above asks the same question.
  const syncFullscreenTogglePressed = (): void => {
    const toggle = getUiElement('btn-fullscreen');
    if (!toggle) return;
    const pressed = String(isVideoFillingScreen());
    if (toggle.getAttribute('aria-pressed') !== pressed)
      toggle.setAttribute('aria-pressed', pressed);
  };
  syncFullscreenTogglePressed();
  const stopFullscreenPressedSync = onFullscreenSurfaceHostChange(syncFullscreenTogglePressed);
  domSignal.addEventListener('abort', stopFullscreenPressedSync, { once: true });
  const fullscreenShell = document.querySelector('.video-wrapper');
  if (fullscreenShell) {
    const shellObserver = new MutationObserver(syncFullscreenTogglePressed);
    shellObserver.observe(fullscreenShell, { attributes: true, attributeFilter: ['class'] });
    domSignal.addEventListener('abort', () => shellObserver.disconnect(), { once: true });
  }
  $on('btn-fullscreen', 'click', () => {
    if (getFullscreenExitOwner() === 'screensaver') return;
    const videoWrapper = document.querySelector<FullscreenTarget>('.video-wrapper');
    const target = videoWrapper || (document.documentElement as FullscreenTarget);

    const enterFake = () => {
      // A native fullscreen request can reject after playback has already
      // advanced to a local file. Never let that late rejection resurrect the
      // YouTube-only fake fullscreen shell around non-YouTube playback.
      if (getState('playback.mode') !== 'youtube') return;
      videoWrapper?.classList.add('fake-fullscreen');
      document.body.classList.add('has-fake-fullscreen');
    };
    const exitFake = () => {
      videoWrapper?.classList.remove('fake-fullscreen');
      document.body.classList.remove('has-fake-fullscreen');
    };

    const isFakeFullscreen = videoWrapper?.classList.contains('fake-fullscreen');
    const isFullscreen = Boolean(getFullscreenElement() || isFakeFullscreen);

    try {
      if (!isFullscreen) {
        if (target.requestFullscreen) {
          target.requestFullscreen().then(() => {
            // A fullscreen request may settle after Next has already handed
            // playback to a local file. Teardown again now that the browser
            // has actually installed the fullscreen element.
            if (getState('playback.mode') !== 'youtube') exitYouTubeFullscreen();
          }, enterFake);
        } else if (target.webkitRequestFullscreen) {
          // webkit's call is sync and silent on failure — verify after a tick.
          // Shipping engines return nothing; a promise is verified the same way.
          Promise.resolve(target.webkitRequestFullscreen()).catch(() => {});
          setManagedTimer(
            'webkit-fullscreen-fallback',
            () => {
              if (getState('playback.mode') !== 'youtube') {
                exitYouTubeFullscreen();
                return;
              }
              if (!getFullscreenElement()) enterFake();
            },
            100,
          );
        } else {
          enterFake();
        }
      } else {
        exitYouTubeFullscreen(beginBackSurfaceTransition(), { scope: 'document' });
      }
    } catch {
      // Synchronous webkit call can throw — fall back to fake fullscreen toggle.
      if (isFakeFullscreen) exitFake();
      else enterFake();
    }
  });

  // Role badge
  const roleBadge = getUiElement('role-badge');
  if (roleBadge) {
    roleBadge.addEventListener(
      'click',
      (event) => {
        event.preventDefault();
        event.stopPropagation();
        playUiTouchSoundForPress(event);
        openAccountDialog();
      },
      { signal: domSignal },
    );
  }

  // Logo — native <button>, so Enter/Space auto-fires click (no keydown handler needed)
  const logo = getUiElement('app-logo') || document.querySelector('.app-logo');
  if (logo) {
    logo.addEventListener(
      'click',
      (e) => {
        e.preventDefault();
        e.stopPropagation();
        playUiTouchSoundForPress(e);
        handleLogoReturnToMain().catch((error) => {
          log.warn('[Navigation] Logo return-to-main flow failed', error);
          showToast(t('error.network_generic'));
        });
      },
      { signal: domSignal },
    );
  }

  // Player buttons
  // Browsers click a focused button again for every repeat of a held Enter.
  for (const id of ['btn-prev', 'play-btn', 'btn-next']) {
    $on(id, 'keydown', (event) => {
      const { key, repeat } = event as KeyboardEvent;
      if (repeat && key === 'Enter') event.preventDefault();
    });
  }
  $on('btn-prev', 'click', () => requestTrackStep('playlist:prev-track'));
  $on('play-btn', 'click', (event) => {
    if (!isPlaybackModeSystemAudio() || isSystemAudioLocallyPaused()) {
      bus.emit('player:toggle-play', event.isTrusted);
    }
  });
  $on('btn-next', 'click', () => requestTrackStep('playlist:next-track'));
  // Disabled native controls cannot deliver clicks. Their wrapper receives
  // pointer attempts via CSS and stays keyboard reachable to explain the lock.
  getUiElement('volume-control-group')?.addEventListener('click', explainLockedVolume, {
    capture: true,
    signal: domSignal,
  });
  $on('volume-control-group', 'keydown', (event) => {
    const { key } = event as KeyboardEvent;
    if (key === 'Enter' || key === ' ') explainLockedVolume(event);
  });
  // Mute button — native <button>, so Enter/Space auto-fires click
  $on('vol-icon-btn', 'click', () => toggleMute());
  $on('demo-vol-icon-btn', 'click', () => toggleMute());
  $on('volume-slider', 'input', function (this: HTMLInputElement) {
    onVolInput(Number(this.value));
  });
  $on('volume-slider', 'change', function (this: HTMLInputElement) {
    onVolChange(Number(this.value));
  });
  for (const id of ['volume-slider', 'demo-volume-slider']) {
    $on(id, 'keydown', () => {
      _volumeKeyHeld = true;
    });
    for (const released of ['keyup', 'blur']) {
      $on(id, released, () => {
        _volumeKeyHeld = false;
        rememberAudibleVolume();
      });
    }
  }
  $on('btn-sync', 'click', () => handleMainSyncBtn());
  _closeDemoInlineControls = bindDemoInlineControls({
    signal: domSignal,
    onOpen: () => {
      syncDemoTransportControls();
      syncVolumeSlider();
      syncVolumeAuthorityUI();
    },
    onClose: () => {
      _manualSyncOverlayRequest += 1;
    },
    onSync: handleDemoSyncBtn,
  });
  $on('btn-demo-next-track', 'click', () => bus.emit('demo:next-track'));
  getUiElement('demo-volume-control-group')?.addEventListener('click', explainLockedVolume, {
    capture: true,
    signal: domSignal,
  });
  $on('demo-volume-control-group', 'keydown', (event) => {
    const { key } = event as KeyboardEvent;
    if (key === 'Enter' || key === ' ') explainLockedVolume(event);
  });
  $on('demo-volume-slider', 'input', function (this: HTMLInputElement) {
    onVolInput(Number(this.value));
  });
  $on('demo-volume-slider', 'change', function (this: HTMLInputElement) {
    onVolChange(Number(this.value));
  });
  $on('btn-media-source', 'click', (event) => {
    if (isPlaybackModeSystemAudio()) {
      if (getRoomContext().kind === 'pro') {
        if (!isLocalProSystemAudioOwner()) {
          showProSystemAudioOwnerToast();
          return;
        }
      } else if (!canStopLocalSystemAudio()) {
        // The press asked for media, not to share, so name what blocks it.
        showToast(t('system_audio.host_active'));
        return;
      }
      bus.emit('system-audio:stop');
    } else {
      openMediaSourcePopup(isKeyboardLikeActivation(event));
    }
  });

  // Playlist tab
  $on('btn-repeat', 'click', () => {
    if (!canConfigureQueueMode()) {
      showRoomCapabilityRequired('queue.mutate');
      return;
    }
    bus.emit('playlist:toggle-repeat');
  });
  $on('btn-shuffle', 'click', () => {
    if (!canConfigureQueueMode()) {
      showRoomCapabilityRequired('queue.mutate');
      return;
    }
    bus.emit('playlist:toggle-shuffle');
  });
  $on('btn-add-media', 'click', (event) => openMediaSourcePopup(isKeyboardLikeActivation(event)));

  // Media source popup
  $on('btn-local-file', 'click', () => openFileSelector());
  $on('btn-youtube-source', 'click', () => {
    const returnFocus = _mediaSourcePreviousFocus;
    closeMediaSourcePopup(false);
    openYouTubePopup(returnFocus);
  });
  $on('btn-system-audio', 'click', (event) => {
    // A share is getting ready: the option reads as preparing and is
    // aria-disabled but focusable, so Enter and Space still reach this
    // handler. A further press has nothing to add, not even a toast.
    if (isSystemAudioCaptureStartPending()) return;
    const isProRoom = getRoomContext().kind === 'pro';
    if (!hasRoomCapability('system-audio.publish')) {
      showRoomCapabilityRequired('system-audio.publish');
      return;
    }
    if (!isProRoom && !isCoordinator()) {
      showRoomCapabilityRequired('system-audio.publish');
      return;
    }
    if (isSystemAudioCaptureActive()) {
      // This device already shares (the picker opened from the playlist's
      // add button). The capture refuses a second start without a word, so
      // close the picker, as a press here always has.
      closeMediaSourcePopup();
      return;
    }
    if (isProRoom) {
      const view = getProSystemAudioViewState();
      if (view.localRequestPending || (view.initialized && view.phase !== 'idle')) {
        showProSystemAudioOwnerToast();
        return;
      }
      if (!canPublishProSystemAudioWithCurrentCoordinator()) {
        showToast(t('system_audio.pro_publish_failed'));
        return;
      }
    }
    if (canCaptureSystemAudio()) {
      if (!hasSystemAudioDeviceCapacity()) {
        showToast(t('system_audio.device_limit', { count: MAX_SYSTEM_AUDIO_DEVICES }));
        return;
      }
      // The capture calls getDisplayMedia, and in a PRO room begins the
      // lease, synchronously inside this click's user activation. The picker
      // stays open while the browser's share window is open, as it stays open
      // until a chosen file arrives (owner proposal 2026-11-03), and closes
      // once the capture holds live audio (system-audio:start-captured, owner
      // decision 2026-11-17). The option turns preparing before this press
      // reaches the touch sound's listener on the document; the press keeps
      // its sound.
      keepUiTouchSoundForPress(event);
      bus.emit('system-audio:start');
      syncSystemAudioSourceButton();
    } else {
      showToast(t('system_audio.desktop_only'));
    }
  });
  if (!canCaptureSystemAudio()) {
    getUiElement('btn-system-audio')?.classList.add('unsupported');
  }
  $on('btn-close-media-popup', 'click', () => closeMediaSourcePopup());

  // Demo button (Help tab — desktop + mobile). The demo decides what a guest's
  // press does: it knows whether the host's demo is still running.
  function handleDemoMediaClick(): void {
    bus.emit('demo:enter');
  }
  $on('btn-demo-media', 'click', handleDemoMediaClick);
  $on('btn-demo-media-mobile', 'click', handleDemoMediaClick);

  // Screensaver button (Help tab — desktop + mobile). The shared opener requests
  // fullscreen synchronously, so it must run inside this click's activation.
  const handleScreensaverClick = (): void => {
    bus.emit('ui:open-screensaver');
  };
  $on('btn-screensaver', 'click', handleScreensaverClick);
  $on('btn-screensaver-mobile', 'click', handleScreensaverClick);

  // YouTube popup (contenteditable)
  const ytInput = getUiElement('youtube-url-input');
  if (ytInput) {
    let composing = false;
    ytInput.addEventListener(
      'compositionstart',
      () => {
        composing = true;
      },
      { signal: domSignal },
    );
    ytInput.addEventListener(
      'compositionend',
      () => {
        composing = false;
      },
      { signal: domSignal },
    );
    ytInput.addEventListener(
      'input',
      (e) => {
        if (isInputOutsideComposition(e)) composing = false;
        invalidateYouTubeGestureSubmit();
        youtubePrimaryRanSearch = false;
        // Stray-<br> placeholder restore — shared helper, see dom.ts.
        normalizeEmptyContentEditable(ytInput, e);
        const inputText = ytInput.textContent || '';
        applyUserTextFontFallback(ytInput, inputText);
        // The preview also sets the magnifier next to the box.
        bus.emit('youtube:preview', inputText);
      },
      { signal: domSignal },
    );
    ytInput.addEventListener(
      'keydown',
      (e) => {
        if (e.key === 'Enter') {
          if (composing || e.isComposing || e.keyCode === 229) return;
          e.preventDefault();
          if (e.repeat) return;
          const results = getUiElement('youtube-search-results');
          if (results?.getAttribute('aria-busy') === 'true') return;
          const searchButton = getUiElement('youtube-search-btn') as HTMLButtonElement | null;
          const selected = getSelectedYouTubeSearchResult(ytInput.textContent || '');
          if (!selected && searchButton && !searchButton.disabled) {
            submitYouTubeSearch(ytInput);
            return;
          }
          // URL preview deliberately keeps this button disabled while a
          // playlist manifest is being prefetched. A fast Enter press must
          // honor the same gate as a physical button click, otherwise iOS falls
          // back to the asynchronous iframe indexer and loses this gesture.
          const playButton = getUiElement('youtube-play-btn') as HTMLButtonElement | null;
          playButton?.click();
        }
      },
      { signal: domSignal },
    );
    refuseTextFormatting(ytInput, domSignal);
    ytInput.addEventListener(
      'paste',
      (e) => {
        e.preventDefault();
        const clipboard = (e as ClipboardEvent).clipboardData;
        const text =
          clipboard?.getData('text/plain') ||
          clipboard?.getData('text/uri-list') ||
          clipboard?.getData('URL') ||
          '';
        document.execCommand('insertText', false, toSingleLineText(text));
      },
      { signal: domSignal },
    );
    // A dragged link carries its title as text in some browsers, so the
    // address comes first here.
    bindPlainTextDrop(
      ytInput,
      (data) =>
        toSingleLineText(
          data.getData('text/uri-list') || data.getData('URL') || data.getData('text/plain'),
        ),
      { signal: domSignal },
    );

    const results = getUiElement('youtube-search-results');
    const submitResult = (target: EventTarget | null): void => {
      if (composing || youtubeGestureSubmitOwner !== null || !results || results.hidden) return;
      if (results.getAttribute('aria-busy') === 'true') return;
      const row =
        target instanceof Element
          ? target.closest<HTMLButtonElement>('button.yt-search-result[data-video-id]')
          : null;
      if (!row || !results.contains(row)) return;
      if (!getSelectedYouTubeSearchResult(ytInput.textContent || '')) return;
      const playButton = getUiElement<HTMLButtonElement>('youtube-play-btn');
      if (!playButton || playButton.disabled) return;
      // Selecting is synchronous. Delegate submission to Add in the same
      // gesture stack so its preview gate and iOS unlock path stay shared.
      row.click();
      playButton.click();
    };
    results?.addEventListener(
      'keydown',
      (event) => {
        if (event.key !== 'Enter' || composing || event.isComposing || event.keyCode === 229)
          return;
        event.preventDefault();
        if (!event.repeat) submitResult(event.target);
      },
      { signal: domSignal },
    );
    results?.addEventListener(
      'dblclick',
      (event) => {
        event.preventDefault();
        submitResult(event.target);
      },
      { signal: domSignal },
    );
  }
  $on('btn-yt-cancel', 'click', () => closeYouTubePopup());
  if (ytInput) {
    $on('youtube-search-btn', 'click', () => submitYouTubeSearch(ytInput));
    // The big button searches while it reads Search and looks the link up
    // again while it reads Retry (src/youtube/search.ts sets data-mode). It
    // adds otherwise.
    $on('youtube-play-btn', 'click', (event) => {
      const playButton = event.currentTarget as HTMLElement;
      if (playButton.dataset.mode === 'search') {
        youtubePrimaryRanSearch = true;
        submitYouTubeSearch(ytInput);
        return;
      }
      if (playButton.dataset.mode === 'retry') {
        bus.emit('youtube:preview', ytInput.textContent || '');
        return;
      }
      const repeat = youtubePrimaryRanSearch && (event as MouseEvent).detail >= 2;
      youtubePrimaryRanSearch = false;
      if (!repeat) submitYouTubeFromGesture(ytInput);
    });
  }

  // Seek bar
  initSeekBar(domSignal);

  // Range sliders use their own dataset-backed one-shot installation and must
  // remain live when the replaceable listener scope is aborted.
  installRangeDragGuard();

  syncVolumeSlider();
  syncVolumeAuthorityUI();
  _volumeKeyHeld = false;
  rememberAudibleVolume();
  // Room settings and window.mx change the volume without these sliders.
  _busScope.on('state:audio.masterVolume', rememberAudibleVolume);

  // Keep vertical band drags from scrolling the containing tab on Android.
  installAndroidRangeScrollFix(domSignal);

  // A short screen starts the list, the link's card or the line that says why
  // nothing can be added below its edge. The Add button already acts on the
  // first row or the card, and only the line explains why it is off, so bring
  // each into view.
  const revealInYouTubeSheet = (selector: string): void => {
    const sheet = getUiElement('youtube-url-overlay');
    const target = sheet?.querySelector<HTMLElement>(selector);
    if (sheet && target) revealWithin(target, sheet);
  };
  _busScope.on('youtube:search-results-shown', () => revealInYouTubeSheet('.yt-search-result'));
  _busScope.on('youtube:link-preview-ready', () => revealInYouTubeSheet('.yt-preview-card'));
  _busScope.on('youtube:input-problem-shown', () => revealInYouTubeSheet('.yt-preview-meta'));
  _busScope.on('youtube:input-accepted', () => closeYouTubePopup());
  const sheetScroller =
    getUiElement('youtube-url-overlay')?.querySelector<HTMLElement>('.setup-join-area');
  if (sheetScroller) {
    domSignal.addEventListener('abort', trackScrollEdges(sheetScroller), { once: true });
  }

  // Volume sync
  _busScope.on('audio:volume-changed', () => {
    syncVolumeSlider();
  });
  _busScope.on('settings-sync:changed', syncVolumeAuthorityUI);
  _busScope.on('state:network.standardRoomCapabilities', syncVolumeAuthorityUI);
  _busScope.on('state:room.context', syncVolumeAuthorityUI);
  _busScope.on('state:setup.sessionStarted', syncVolumeAuthorityUI);

  // Role badge update events
  _busScope.on('network:role-badge-update', () => {
    updateRoleBadge();
    syncVolumeAuthorityUI();
    // A first plain-member answer can leave both isOperator and capabilities
    // unchanged. Its role projection still resolves the pending labels.
    syncMediaSourceButtonAuthority();
    syncQueueModeButtonAuthority();
    syncPlayButtonAuthority();
    // The same answer follows the host's first playlist, so an empty room is
    // known to be empty from here on.
    syncMainSyncButtonState();
  });
  // The badge shows only the account nickname or HOST/PEER/LOGIN, so sync
  // latency samples never change it. Clock correction stays off the panel.
  _busScope.on('state:network.myDeviceLabel', updateRoleBadge);

  // Ordinary guests cannot select media, while every authenticated PRO
  // controller can. Derive the visual affordance from the same capability
  // guard as the click handler instead of the legacy host/guest topology.
  _busScope.on('state:network.hostConn', () => {
    syncMediaSourceButtonAuthority();
    syncQueueModeButtonAuthority();
    syncPlayButtonAuthority();
    syncVolumeAuthorityUI();
    syncMainSyncButtonState();
  });
  const refreshAuthorityFeedback = () => {
    syncMediaSourceButtonAuthority();
    syncQueueModeButtonAuthority();
    syncPlayButtonAuthority();
    syncVolumeAuthorityUI();
  };
  _busScope.on('state:network.isConnecting', refreshAuthorityFeedback);
  _busScope.on('state:setup.sessionStarted', refreshAuthorityFeedback);
  _busScope.on('state:network.appRole', () => {
    updateRoleBadge();
    syncVolumeAuthorityUI();
    syncMediaSourceButtonAuthority();
    syncQueueModeButtonAuthority();
    syncPlayButtonAuthority();
    syncMainSyncButtonState();
  });
  _busScope.on('state:network.standardRoomCapabilities', () => {
    syncMediaSourceButtonAuthority();
    syncQueueModeButtonAuthority();
    syncPlayButtonAuthority();
  });
  _busScope.on('state:room.context', () => {
    updateRoleBadge();
    syncMediaSourceButtonAuthority();
    syncQueueModeButtonAuthority();
    syncPlayButtonAuthority();
    syncMainSyncButtonState();
  });
  updateRoleBadge();
  syncMediaSourceButtonAuthority();
  syncQueueModeButtonAuthority();
  syncPlayButtonAuthority();
  syncMainSyncButtonState();

  // Refresh copy composed outside data-i18n, including authority feedback and
  // the account badge, even when their underlying state has not changed.
  // i18n:changed fires after DOM translation, so playback metadata wins over placeholders.
  const refreshPlayerText = () => {
    refreshTrackTitle();
    setTabTitleTrack(getTabTitleTrack());
    updateRoleBadge();
    syncPlayButtonAuthority();
    syncMediaSourceButtonAuthority();
    syncQueueModeButtonAuthority();
    syncMainSyncButtonState();
    syncVolumeAuthorityUI();
  };
  _busScope.on('i18n:changed', refreshPlayerText);
  _busScope.on('ui:player-panel-visible', refreshPlayerText);

  // Peer disconnected: update UI
  _busScope.on('network:peer-disconnected', (peerId) => {
    log.info(`[UI] Peer disconnected: ${peerId}`);
    updateRoleBadge();
  });

  // Invite code container click delegation
  document.addEventListener(
    'click',
    (e) => {
      const target = (e.target as HTMLElement)?.closest?.('.invite-code-container');
      if (target) {
        e.preventDefault();
        copyInviteCode().catch((error) => {
          log.warn('[Connect] Invite code copy failed', error);
          showToast(t('toast.copy_failed'));
        });
      }
    },
    { signal: domSignal },
  );

  // Invite code update events
  _busScope.on('ui:settings-tab-opened', () => {
    updateInviteCodeUI();
  });

  // File input handler
  const fileInput = getUiElement<HTMLInputElement>('file-input');
  if (fileInput) {
    fileInput.accept = AUDIO_FILE_ACCEPT;
    // The native picker can play a preview without ever hiding this page.
    // Cancel leaves the source panel open, but also ends the audio handoff.
    const pickerClosed = (): void => bus.emit('app:file-picker', 'close');
    fileInput.addEventListener('cancel', pickerClosed, { signal: domSignal });
    fileInput.addEventListener(
      'change',
      (e) => {
        pickerClosed();
        closeMediaSourcePopup();
        bus.emit('app:files-selected', (e.target as HTMLInputElement).files);
        (e.target as HTMLInputElement).value = '';
      },
      { signal: domSignal },
    );
  }

  // Storage error handler (prevent silent error swallowing)
  _busScope.on('storage:error', (error, filename) => {
    log.error(`[Storage] Error for ${filename}:`, error);
    showToast(
      t('toast.file_save_error', {
        name: filename ? getFileDisplayName(filename) : t('common.unknown'),
      }),
    );
  });

  _busScope.on('storage:read-error', (data) => {
    const d = data as Record<string, unknown>;
    log.error('[Storage] Read error:', d?.filename, d?.error);
    showToast(
      t('toast.file_read_error', {
        name: d?.filename ? getFileDisplayName(String(d.filename)) : t('common.unknown'),
      }),
    );
  });

  _busScope.on('storage:session-mismatch', (data) => {
    const d = data as Record<string, unknown>;
    log.warn('[Storage] Session mismatch:', d?.filename);
    showToast(t('toast.session_mismatch'));
  });

  // ── Bus Event Bridge ──────────────────────────────────────────

  // Toast
  _busScope.on('ui:show-toast', (message, options) => {
    showToast(message, options);
  });
  _busScope.on('ui:reveal-media-source', revealMediaSourceButton);

  // Transport button state (enabled/disabled)
  // aria-disabled instead of HTML `disabled` so the click handler still
  // fires when there's no media and shows the empty-playlist hint that real
  // `disabled` would silence. Room media and room authority change
  // independently, so both are projected whenever either may have changed.
  _busScope.on('ui:play-btn-state', () => syncPlayButtonAuthority());

  // Play/Pause visual state — derived from playback activity + YouTube play event
  function updatePlayIcon(playing: boolean): void {
    if (_proPlaybackControlKind === 'pause') {
      playing = false;
    } else if (_realignmentKeepsPause) {
      playing = true;
    }
    _playIconShowsPlaying = playing;
    const btn = getUiElement('play-btn');
    // The button names what a press does now, like its icon; no aria-pressed.
    const nameKey: I18nKey = playing ? 'common.pause' : 'player.play_aria';
    btn?.setAttribute('data-i18n-aria-label', nameKey);
    btn?.setAttribute('aria-label', t(nameKey));
    const icon = btn?.querySelector('path');
    if (icon) {
      icon.setAttribute(
        'd',
        playing
          ? 'M6 19h4V5H6v14zm8-14v14h4V5h-4z' // pause icon
          : 'M8 5v14l11-7z',
      ); // play icon
    }
  }

  function isPlayingHere(): boolean {
    const mode = getState('playback.mode');
    return mode === 'youtube'
      ? getYouTubePlayer()?.getPlayerState?.() === 1
      : mode !== null &&
          getState('playback.activity') === 'playing' &&
          !isSystemAudioLocallyPaused();
  }

  scopePlaybackModeActivity(
    _busScope,
    (playback) => {
      syncPlayButtonAuthority();
      syncMainSyncButtonState();
      syncMediaSourceButtonAuthority();
      let playing =
        playback.activity === 'playing' && playback.mode !== null && !isSystemAudioLocallyPaused();
      if (_askedOfHost?.playing === playing) _askedOfHost = null;
      if (playback.mode === 'youtube') {
        // The playback mode transitions to youtube the moment iframe creation
        // starts (setEngineMode in iframe.ts), well before the video actually
        // plays — assuming "playing" here would briefly show the pause icon
        // over a silent loading iframe. Defer to the iframe's real PlayerState
        // (1 = PLAYING). ui:update-play-state below refines this once YT
        // emits its first PLAYING/PAUSED transition.
        const ytPlayer = getYouTubePlayer();
        playing = ytPlayer?.getPlayerState?.() === 1;
      }
      updatePlayIcon(playing);

      // Clear YouTube sync spinner when leaving YouTube mode
      if (playback.mode !== 'youtube') {
        _ytSyncLoadingOwners.clear();
        _ytPlayButtonLoading = false;
      }
      // The composite loading state may outlive a mode boundary (notably a
      // PRO transition). Reconcile the iframe shield on every mode change so
      // it appears only while the active engine is YouTube.
      syncPlayButtonLoadingClass();
    },
    { immediate: true },
  );

  _busScope.on('state:systemAudio.isLocallyPaused', () => {
    if (!isPlaybackModeSystemAudio()) return;
    syncPlayButtonAuthority();
    updatePlayIcon(isPlayingHere());
  });

  // Playback activity can read as playing before the YouTube player plays; this
  // event carries the state of the video itself.
  _busScope.on('ui:update-play-state', (playing) => {
    if (isPlaybackModeYouTube()) {
      updatePlayIcon(playing);
    }
  });

  // YouTube auto-sync loading spinner on play button
  _busScope.on('youtube:sync-loading', (loading, owner) => {
    if (owner) {
      if (loading) _ytSyncLoadingOwners.add(owner);
      else _ytSyncLoadingOwners.delete(owner);
    } else if (!loading) {
      // An unscoped false is the teardown hard reset used by mode/session
      // owners that invalidate every outstanding synchronization operation.
      _ytSyncLoadingOwners.clear();
    }
    _ytPlayButtonLoading = _ytSyncLoadingOwners.size > 0;
    syncPlayButtonLoadingClass();
    // Keep readiness projection current across busy transitions. Manual Sync
    // remains disabled until the protocol itself reaches idle; onPhaseChange
    // emits the final readiness event for that later boundary.
    syncMainSyncButtonState();
  });

  _busScope.on('youtube:load-progress-changed', syncPlayButtonLoadingClass);

  // Coordinator-free PRO playback has a server-owned PREPARE barrier rather
  // than the legacy YouTube rendezvous. Reflect that shared wait on every
  // participant, including file transitions and devices that did not initiate
  // the selection themselves.
  _busScope.on('pro-playback:transition-loading', (loading, realigning = false) => {
    const keptPause = _realignmentKeepsPause;
    _realignmentKeepsPause = realigning && (keptPause || _playIconShowsPlaying);
    _proPlaybackTransitionLoading = !!loading;
    // A realigned file is scheduled a moment ahead, and is still silent when its
    // preparation settles.
    _proPlaybackRealigning = loading
      ? realigning
      : _proPlaybackRealigning && _scheduledFileStartLoading;
    if (keptPause && !_realignmentKeepsPause) updatePlayIcon(isPlayingHere());
    syncPlayButtonLoadingClass();
  });

  _busScope.on('pro-playback:ui-control-pending', (event) => {
    _proPlaybackControlToken = event.token;
    _proPlaybackControlKind = event.kind;
    _proPlaybackControlLoading =
      event.kind === 'play' || (event.kind === 'seek' && event.wasPlaying);
    if (event.kind === 'pause') updatePlayIcon(false);
    syncPlayButtonLoadingClass();
  });

  _busScope.on('pro-playback:ui-control-settled', (event) => {
    if (_proPlaybackControlToken !== event.token) return;
    _proPlaybackControlToken = null;
    _proPlaybackControlKind = null;
    _proPlaybackControlLoading = false;
    syncPlayButtonLoadingClass();

    if (event.status !== 'applied') updatePlayIcon(isPlayingHere());
  });

  _fileStartLoadingController = createFileStartLoadingController((pending) => {
    _scheduledFileStartLoading = pending;
    if (!pending && !_proPlaybackTransitionLoading) _proPlaybackRealigning = false;
    refreshFilePlayButtonLoading();
  });
  _busScope.on('player:ended-advance-changed', refreshFilePlayButtonLoading);
  _busScope.on('state:playback.lifecycle', () => {
    refreshFilePlayButtonLoading();
    syncMainSyncButtonState();
  });
  _busScope.on('state:network.pendingTrackChangeQueueItemId', () => {
    refreshFilePlayButtonLoading();
    syncMainSyncButtonState();
  });
  _busScope.on('state:network.hostConn', (hostConn) => {
    if (!hostConn && isProRoomTrackChangeIntentPending()) {
      clearProRoomTrackChangeIntent();
    }
  });
  _busScope.on('state:network.isOperator', (isOperator) => {
    if (!isOperator && isProRoomTrackChangeIntentPending()) {
      clearProRoomTrackChangeIntent();
    }
    // A standard-room ADMIN grant/revoke changes media-source capabilities
    // without changing hostConn or room.context.
    syncMediaSourceButtonAuthority();
    syncQueueModeButtonAuthority();
    syncPlayButtonAuthority();
    syncVolumeAuthorityUI();
  });
  _busScope.on('state:room.context', () => {
    const context = getState('room.context');
    if (
      isProRoomTrackChangeIntentPending() &&
      (context.kind !== 'pro' || context.role !== 'member')
    ) {
      clearProRoomTrackChangeIntent();
    }
  });
  _busScope.on('network:administrator-rights-ended', () => {
    closeMediaWindowsWithoutPermission();
  });
  _busScope.on('pro-system-audio:state-changed', () => {
    syncMediaSourceButtonAuthority();
  });
  _busScope.on('ui:close-media-source', () => closeOpenMediaSourcePopup());
  // The capture's start attempt holds live audio and goes on (owner decision
  // 2026-11-17). The picker closes now, once per start, returning focus to
  // its opener (the media button, or the playlist's add button); the close
  // renders the option, still preparing, inside its own update. A picker the
  // person already closed, or is closing, is left to that close. The play tab
  // shows the share preparing until the attempt settles.
  _busScope.on('system-audio:start-captured', () => {
    closeOpenMediaSourcePopup();
    refreshTrackTitle();
  });
  // The capture's start attempt ended. An ending before the capture held live
  // audio leaves the picker as it is, with the option ready again and focus
  // where it was; no ending opens or closes the picker, and a close still
  // queued renders the option in its own update. The title shows what the
  // player shows: the share once it is on, otherwise what the capture kept or
  // put back when the start ended.
  _busScope.on('system-audio:start-settled', () => {
    if (!_mediaSourceCloseQueued) syncSystemAudioSourceButton();
    refreshTrackTitle();
  });
  _busScope.on('state:playback.failedTrackKeys', syncMainSyncButtonState);
  _busScope.on('state:playlist.currentQueueItemId', () => {
    syncPlayButtonAuthority();
    syncMainSyncButtonState();
  });
  _busScope.on('state:playlist.items', () => {
    syncPlayButtonAuthority();
    syncMainSyncButtonState();
    const pendingQueueItemId = getState('network.pendingTrackChangeQueueItemId');
    if (
      pendingQueueItemId &&
      !getState('playlist.items').some((item) => item.queueItemId === pendingQueueItemId)
    ) {
      clearProRoomTrackChangeIntent();
    }
  });

  // Player actions
  _busScope.on('player:toggle-play', (trusted) => {
    if (isSystemAudioLocallyPaused()) {
      setSystemAudioLocallyPaused(false);
      return;
    }
    // A PRO endpoint that is still preparing shows a spinner the pointer cannot
    // press; keep the keyboard path equally inert until media is ready.
    if (
      _proPlaybackTransitionLoading &&
      (!_proPlaybackRealigning || _proPlaybackControlLoading) &&
      getRoomContext().kind === 'pro'
    )
      return;
    if (
      trusted &&
      IS_IOS &&
      !_playIconShowsPlaying &&
      !_proPlaybackControlLoading &&
      isPlaybackModeFile() &&
      getState('playback.activity') === 'paused' &&
      !isFilePipelineBusyForPlay() &&
      !isProRoomTrackChangeIntentPending() &&
      hasRoomCapability('playback.control')
    ) {
      bus.emit('audio:file-play-gesture');
    }
    // The keyboard reaches the button behind its spinner. A press while a shared
    // YouTube start is under way always cancels it.
    const startUnderWay =
      !_proPlaybackRealigning && isPlaybackModeYouTube() && isYouTubeStartUnderWay();
    const displayedPlaying = _playIconShowsPlaying || startUnderWay;
    if (isPlaybackControlReady()) noteAskedOfHost(!displayedPlaying);
    endRealignmentForPress();
    togglePlay({ displayedPlaying });
  });

  // Playlist actions
  _busScope.on('playlist:toggle-repeat', () => {
    toggleRepeat();
  });

  _busScope.on('playlist:toggle-shuffle', () => {
    toggleShuffle();
  });

  // Metadata update (track title in player UI)
  _busScope.on('state:player.currentTrackMeta', () => {
    refreshTrackTitle();
    syncSystemAudioPlaylistNote();
  });
  syncSystemAudioPlaylistNote();
  _busScope.on('state:files.current', refreshTrackTitle);

  // Sync display update. Automatic clock correction continues internally;
  // this surface intentionally exposes only the participant's manual offset.
  _busScope.on('sync:display-update', () => {
    _manualSyncOverlayRuntime?.refreshManualSyncOverlayRuntime();
  });
  _busScope.on('sync:close-manual', closeManualSyncOverlay);
  _busScope.on('state:demo.active', () => {
    syncDemoTransportControls();
    if (getState('demo.active')) {
      closeMediaWindowsForDemo();
    } else {
      closeManualSyncOverlay();
      _closeDemoInlineControls();
    }
  });
  _busScope.on('state:demo.hostActive', syncDemoButtonAuthority);
  _busScope.on('state:demo.loading', syncDemoTransportControls);
  _busScope.on('state:network.hostConn', syncDemoTransportControls);

  const closeManualSyncIfInvalid = () => {
    syncDemoTransportControls();
    _manualSyncOverlayRuntime?.refreshManualSyncOverlayRuntime();
    if (
      getState('demo.active')
        ? isPlaybackModeSystemAudio()
        : _manualSyncOverlayRuntime
          ? !_manualSyncOverlayRuntime.canUseManualSyncPanelRuntime()
          : getMainSyncUnavailableReason() !== null
    ) {
      // PRO reconciliation can briefly replace its decoded resource. Hide the
      // unavailable editor without cancelling that same request; the runtime
      // still fences completion against room, connection, and track changes.
      closeManualSyncOverlay(false);
    }
  };
  const reconcileStandardRoomSyncAvailability = () => {
    closeManualSyncIfInvalid();
    // Standard-host readiness also depends on these two setup fields. During
    // reload recovery, restored playback can render first and room activation
    // can settle later; without repainting here aria-disabled/title stay stale
    // even though the click guard correctly sees an active coordinator.
    syncMainSyncButtonState();
  };
  _busScope.on('state:playback.mode', closeManualSyncIfInvalid);
  _busScope.on('state:playback.activity', closeManualSyncIfInvalid);
  _busScope.on('state:network.hostConn', closeManualSyncIfInvalid);
  _busScope.on('state:network.appRole', closeManualSyncIfInvalid);
  _busScope.on('state:room.context', closeManualSyncIfInvalid);
  _busScope.on('state:setup.sessionStarted', reconcileStandardRoomSyncAvailability);
  _busScope.on('state:network.sessionCode', reconcileStandardRoomSyncAvailability);
  _busScope.on('player:buffer-changed', () => {
    refreshTrackTitle();
    closeManualSyncIfInvalid();
    syncMainSyncButtonState();
  });
  _busScope.on('youtube:zero-start-readiness-changed', syncMainSyncButtonState);

  // YouTube time update — handled by seekbar.ts

  // ── Tab Title Marquee ───────────────────────────────────────────

  // Metadata can arrive before or after the remote playback state. Keeping
  // title and motion as independent inputs makes both event orders converge.
  setTabTitleTrack(getTabTitleTrack());
  _busScope.on('state:player.currentTrackMeta', () => {
    setTabTitleTrack(getTabTitleTrack());
  });

  scopePlaybackModeActivity(
    _busScope,
    () => {
      const playing = getTabTitlePlaying();
      if (playing !== undefined) setTabTitlePlaying(playing);
    },
    { immediate: true },
  );

  // The title follows the YouTube video itself, as the play button does.
  _busScope.on('ui:update-play-state', (playing) => {
    if (!isPlaybackModeYouTube()) return;
    setTabTitlePlaying(playing);
  });

  log.info('[PlayerControls] Initialized');
}
