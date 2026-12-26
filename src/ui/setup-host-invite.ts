/** Host setup invitation QR crossfade. */

import { drawInviteQr } from '../core/invite-qr.ts';
import { log } from '../core/log.ts';
import { afterViewTransitions } from './dom.ts';
import { cancelSetupQrSpinnerPause, pauseSetupQrSpinnerAfterHide } from './setup-qr-spinner.ts';

const HOST_INVITE_STAGE_ID = 'setup-host-invite-stage';
const HOST_INVITE_PLACEHOLDER_QR_ID = 'setup-host-qr-placeholder';
const HOST_INVITE_QR_ID = 'setup-host-qr';
const INVITE_CODE_RE = /^\d{6}$/;

let hostInviteRenderGeneration = 0;
let cancelHostInviteSpinnerReveal: (() => void) | null = null;

function hostInviteElements(): {
  stage: HTMLElement;
  placeholderQr: HTMLElement;
  roomQr: HTMLElement;
} | null {
  const stage = document.getElementById(HOST_INVITE_STAGE_ID);
  const placeholderQr = document.getElementById(HOST_INVITE_PLACEHOLDER_QR_ID);
  const roomQr = document.getElementById(HOST_INVITE_QR_ID);
  if (!stage || !placeholderQr || !roomQr) return null;
  return { stage, placeholderQr, roomQr };
}

function setHostInviteLoading(elements: { stage: HTMLElement }, loading: boolean): void {
  cancelHostInviteSpinnerReveal?.();
  cancelHostInviteSpinnerReveal = null;
  const { stage } = elements;
  const spinner = stage.querySelector<HTMLElement>('.setup-host-qr-loading-spinner');
  cancelSetupQrSpinnerPause(spinner);
  stage.setAttribute('aria-busy', String(loading));
  if (!loading) {
    const wasLoading = stage.classList.contains('is-room-qr-loading');
    stage.classList.remove('is-room-qr-loading');
    if (spinner) {
      if (!wasLoading || spinner.classList.contains('is-paused'))
        spinner.classList.add('is-paused');
      else pauseSetupQrSpinnerAfterHide(spinner);
    }
    return;
  }
  const show = (): void => {
    cancelHostInviteSpinnerReveal = null;
    // Without a native page transition the host area may have just left
    // display:none. Establish the transparent state before starting its fade.
    if (spinner && !stage.classList.contains('is-room-qr-loading')) {
      void getComputedStyle(spinner).opacity;
    }
    // Resume in the same style change as the fade-in, from where the loop stopped.
    spinner?.classList.remove('is-paused');
    stage.classList.add('is-room-qr-loading');
  };
  // A spinner on screen stays. One that would appear during a view
  // transition of the page (the Host tap's own, whose batch is still
  // pending here) waits until it ends, so it is never in the page's images:
  // there iOS 26 can paint its turning parts from main-thread state, and
  // they jump when the transition ends. A room code that arrives first
  // cancels it, and the spinner never shows.
  if (stage.classList.contains('is-room-qr-loading')) {
    if (spinner?.getClientRects().length) {
      show();
      return;
    }
    stage.classList.remove('is-room-qr-loading');
  }
  spinner?.classList.add('is-paused');
  cancelHostInviteSpinnerReveal = afterViewTransitions(show);
}

export function finishHostInviteLoading(): void {
  const elements = hostInviteElements();
  if (elements) setHostInviteLoading(elements, false);
}

export function resetHostInviteVisual(): void {
  hostInviteRenderGeneration += 1;
  const elements = hostInviteElements();
  if (!elements) return;

  elements.stage.classList.remove('is-room-qr-visible', 'is-room-qr-failed');
  setHostInviteLoading(elements, true);
  elements.roomQr.setAttribute('aria-hidden', 'true');
  elements.roomQr.replaceChildren();
}

export async function revealHostInviteQr(code: string, isCurrent: () => boolean): Promise<boolean> {
  if (!INVITE_CODE_RE.test(code)) return false;

  const elements = hostInviteElements();
  if (!elements) return false;

  const generation = ++hostInviteRenderGeneration;
  elements.stage.classList.remove('is-room-qr-failed');
  setHostInviteLoading(elements, true);

  try {
    const svg = await drawInviteQr(code);

    if (generation !== hostInviteRenderGeneration || !isCurrent()) return false;
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('focusable', 'false');
    elements.roomQr.replaceChildren(svg);
    elements.roomQr.setAttribute('aria-hidden', 'false');
    void elements.stage.offsetWidth;
    elements.stage.classList.add('is-room-qr-visible');
    setHostInviteLoading(elements, false);
    return true;
  } catch (error) {
    if (generation === hostInviteRenderGeneration) {
      setHostInviteLoading(elements, false);
      // The placeholder looks like a real QR, so it may not stay as one.
      elements.stage.classList.add('is-room-qr-failed');
      log.warn('[Setup] Host invitation QR generation failed', error);
    }
    return false;
  }
}
