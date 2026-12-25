import { createBusScope } from '../core/events.ts';
import { getState } from '../core/state.ts';
import { clearManagedTimer, setManagedTimer } from '../core/timers.ts';
import { formatSystemAudioProfileLabel } from '../core/system-audio-profile.ts';
import { getDisplayedLanguage, t } from '../i18n/index.ts';
import { languageDirection } from '../i18n/locales.ts';
import { getTrackDisplayTitle } from '../player/track-display.ts';
import { beginBackSurfaceTransition, getUiElement, onWindowBack, syncOverlayState } from './dom.ts';
import { showToast } from './toast.ts';
import { beginScreensaverEntry, type ScreensaverEntry } from './screensaver-entry.ts';
import { startScreensaverBassGlow } from './screensaver-bass.ts';
import { setVisualizerCover } from './visualizer-visibility.ts';

const OVERLAY_ID = 'screensaver-overlay';
const CLOSE_TIMER = 'screensaver-close';
const COVER_TIMER = 'screensaver-cover';
let activeCleanup: (() => void) | null = null;

function youtubeIsSelected(): boolean {
  return (
    getState('playback.mode') === 'youtube' ||
    getState('player.currentTrackMeta')?.type === 'youtube'
  );
}

function currentMusic(): { title: string; subtitle: string } {
  const track = getState('player.currentTrackMeta');
  if (!track || track.type === 'youtube') return { title: '', subtitle: '' };
  const systemAudio = track.systemAudioMode || track.systemAudioPlaceholder;
  const title = systemAudio
    ? track.name === 'system-audio-receiving'
      ? t('system_audio.receiving')
      : t('system_audio.sharing')
    : getTrackDisplayTitle(track);
  const fallback = systemAudio
    ? formatSystemAudioProfileLabel(track.systemAudioSurface)
    : /\.([a-z0-9]{1,8})$/i.exec(track.name || '')?.[1]?.toUpperCase() || '';
  return {
    title,
    subtitle: getUiElement('track-artist')?.textContent?.trim() || fallback,
  };
}

export function openScreensaver(pendingEntry?: ScreensaverEntry): void {
  if (youtubeIsSelected()) {
    pendingEntry?.release();
    showToast(t('toast.screensaver_youtube'));
    return;
  }
  if (activeCleanup) {
    pendingEntry?.release();
    return;
  }
  const entry = pendingEntry || beginScreensaverEntry();
  if (!entry || entry.closed) return;
  const motion = window.matchMedia?.('(prefers-reduced-motion: reduce)');

  const previousFocus =
    document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const overlay = document.createElement('div');
  overlay.id = OVERLAY_ID;
  overlay.className = 'active';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.setAttribute('aria-label', t('screensaver.name'));
  Object.assign(overlay.style, {
    position: 'fixed',
    top: '0',
    right: '0',
    bottom: '0',
    left: '0',
    zIndex: '5500',
    background: '#02081b',
    overflow: 'hidden',
    opacity: motion?.matches ? '1' : '0',
    transition: motion?.matches ? 'none' : 'opacity 420ms cubic-bezier(.4, 0, .2, 1)',
  });
  const frame = document.createElement('iframe');
  frame.title = t('screensaver.name');
  frame.src = '/screensaver.html';
  frame.allow = "fullscreen 'self'";
  frame.allowFullscreen = true;
  frame.setAttribute(
    'sandbox',
    'allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox',
  );
  Object.assign(frame.style, {
    width: '100%',
    height: '100%',
    border: '0',
    display: 'block',
    // A frame whose colour scheme differs from its page's is painted opaque: on a light device the
    // dark theme would put white behind the white Back button until the display has loaded.
    colorScheme: 'normal',
  });
  const fallbackBack = document.createElement('button');
  fallbackBack.type = 'button';
  fallbackBack.textContent = t('screensaver.back');
  Object.assign(fallbackBack.style, {
    position: 'absolute',
    top: 'max(20px, env(safe-area-inset-top))',
    left: '50%',
    transform: 'translateX(-50%)',
    width: 'max-content',
    maxWidth: '94vw',
    color: '#fff',
    background: 'transparent',
    border: '0',
    padding: '12px 20px',
    font: 'inherit',
    fontWeight: 'var(--font-weight-label)',
    cursor: 'pointer',
    textShadow: 'none',
    boxShadow: 'none',
  });
  overlay.append(frame, fallbackBack);

  const scope = createBusScope();
  let ready = false;
  let disposed = false;
  let closing = false;
  let finishBackSurface: (() => void) | null = null;
  let entryFrame: number | null = null;
  let stopBassGlow: (() => void) | null = null;
  let lastPayload = '';
  const finishCover = (): void => {
    clearManagedTimer(COVER_TIMER);
    if (!disposed && !closing && overlay.style.opacity === '1')
      setVisualizerCover('screensaver', true);
  };
  const sendUpdate = (force = false): void => {
    if (disposed || closing || !ready) return;
    const lang = getDisplayedLanguage();
    const payload = {
      name: t('screensaver.name'),
      backLabel: t('screensaver.back'),
      ...currentMusic(),
      lang,
      dir: languageDirection(lang),
    };
    const serialized = JSON.stringify(payload);
    if (!force && serialized === lastPayload) return;
    lastPayload = serialized;
    frame.contentWindow?.postMessage(
      { type: 'mxqr:screensaver:update', payload },
      window.location.origin,
    );
    fallbackBack.textContent = payload.backLabel;
  };

  const subtitleObserver = new MutationObserver(() => sendUpdate());
  const subtitle = getUiElement('track-artist');
  if (subtitle)
    subtitleObserver.observe(subtitle, { childList: true, characterData: true, subtree: true });

  const finishClose = (): void => {
    if (disposed) return;
    disposed = true;
    if (entryFrame !== null) cancelAnimationFrame(entryFrame);
    clearManagedTimer(CLOSE_TIMER);
    clearManagedTimer(COVER_TIMER);
    setVisualizerCover('screensaver', false);
    scope.dispose();
    subtitleObserver.disconnect();
    stopBassGlow?.();
    stopBassGlow = null;
    window.removeEventListener('message', onMessage);
    window.removeEventListener('pagehide', onPageHide);
    document.removeEventListener('keydown', onKey, true);
    overlay.removeEventListener('transitionend', onTransitionEnd);
    motion?.removeEventListener('change', onMotionChange);
    removeExitListener();
    entry.release();
    overlay.remove();
    syncOverlayState();
    finishBackSurface?.();
    finishBackSurface = null;
    if (activeCleanup === cleanup) activeCleanup = null;
    if (previousFocus?.isConnected && !previousFocus.closest('[inert]')) {
      previousFocus.focus({ preventScroll: true });
    }
  };
  const cleanup = (immediate = false): void => {
    if (disposed) return;
    if (closing && !immediate && !motion?.matches) return;
    clearManagedTimer(COVER_TIMER);
    // The underlying canvas becomes visible during the exit fade, so wake it
    // before changing opacity instead of waiting for removal from the modal stack.
    setVisualizerCover('screensaver', false);
    if (immediate || motion?.matches || overlay.style.opacity === '0') {
      finishClose();
      return;
    }
    closing = true;
    finishBackSurface = beginBackSurfaceTransition();
    if (entryFrame !== null) cancelAnimationFrame(entryFrame);
    overlay.style.opacity = '0';
    setManagedTimer(CLOSE_TIMER, finishClose, 500);
  };
  const onTransitionEnd = (event: TransitionEvent): void => {
    if (event.target !== overlay || event.propertyName !== 'opacity') return;
    if (closing) finishClose();
    else finishCover();
  };
  const onMotionChange = (): void => {
    if (!motion?.matches) return;
    overlay.style.transition = 'none';
    if (closing) finishClose();
    else {
      overlay.style.opacity = '1';
      finishCover();
    }
  };
  const onPageHide = (): void => cleanup(true);
  const removeExitListener = entry.onExit(() => cleanup());
  const enforcePlayback = (): void => {
    if (disposed) return;
    if (youtubeIsSelected()) {
      cleanup(true);
      showToast(t('toast.screensaver_youtube'));
    } else sendUpdate();
  };
  const onMessage = (event: MessageEvent<unknown>): void => {
    if (
      disposed ||
      closing ||
      event.origin !== window.location.origin ||
      event.source !== frame.contentWindow
    )
      return;
    const data = event.data;
    if (typeof data !== 'object' || data === null || !('type' in data)) return;
    if (data.type === 'mxqr:screensaver:ready') {
      if (youtubeIsSelected()) {
        enforcePlayback();
        return;
      }
      ready = true;
      sendUpdate(true);
      stopBassGlow ??= startScreensaverBassGlow(frame, motion);
      fallbackBack.hidden = true;
      if (!overlay.closest('[inert]')) frame.focus();
    } else if (data.type === 'mxqr:screensaver:close') {
      if (!overlay.closest('[inert]')) cleanup();
    }
  };
  // The display marks its document before the frame's load event. A load without the mark is an
  // error page or a display whose script did not arrive, and neither ever reports ready.
  const onLoad = (): void => {
    if (disposed || closing || ready) return;
    if (frame.contentDocument?.querySelector('html[data-screensaver="ready"]')) return;
    cleanup(true);
    showToast(t('error.load_failed', { msg: t('screensaver.name') }));
  };
  const onKey = (event: KeyboardEvent): void => {
    if (event.isComposing || overlay.closest('[inert]')) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopImmediatePropagation();
      cleanup();
    } else if (event.key === 'Tab' && !ready) {
      event.preventDefault();
      fallbackBack.focus();
    }
  };
  frame.addEventListener('load', onLoad);
  fallbackBack.addEventListener('click', () => cleanup());
  // The overlay leaves the DOM when it closes, and its listener with it.
  onWindowBack(overlay, () => {
    cleanup();
    return true;
  });
  scope.on('state:playback.mode', enforcePlayback);
  scope.on('state:player.currentTrackMeta', enforcePlayback);
  scope.on('state:files.current', () => sendUpdate());
  scope.on('audio:ready', () => sendUpdate());
  scope.on('i18n:changed', () => {
    overlay.setAttribute('aria-label', t('screensaver.name'));
    frame.title = t('screensaver.name');
    sendUpdate();
  });
  scope.on('state:setup.sessionStarted', (started) => {
    if (!started) cleanup(true);
  });
  window.addEventListener('message', onMessage);
  window.addEventListener('pagehide', onPageHide);
  document.addEventListener('keydown', onKey, true);
  overlay.addEventListener('transitionend', onTransitionEnd);
  motion?.addEventListener('change', onMotionChange);
  activeCleanup = cleanup;
  entry.container.appendChild(overlay);
  if (motion?.matches) finishCover();
  syncOverlayState(OVERLAY_ID);
  fallbackBack.focus({ preventScroll: true });
  if (!motion?.matches) {
    void overlay.offsetWidth;
    entryFrame = requestAnimationFrame(() => {
      entryFrame = null;
      if (!disposed && !closing) {
        overlay.style.opacity = '1';
        // transitionend is authoritative; the bounded fallback covers engines
        // that suppress it without freezing the canvas during the 420ms fade.
        setManagedTimer(COVER_TIMER, finishCover, 500);
      }
    });
  }
}
