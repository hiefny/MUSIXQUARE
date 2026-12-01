/** Shared pause-after-hide lifecycle for setup QR loading spinners. */

// The spinner's 0.18 s fade-out, plus a margin. Reduced motion turns the
// transition off, so no transitionend arrives there.
const SETUP_QR_SPINNER_PAUSE_FALLBACK_MS = 250;

const pendingPauses = new WeakMap<HTMLElement, () => void>();

export function cancelSetupQrSpinnerPause(spinner: HTMLElement | null): void {
  if (!spinner) return;
  const cancel = pendingPauses.get(spinner);
  if (!cancel) return;
  pendingPauses.delete(spinner);
  cancel();
}

// Opacity and visibility hide the spinner but keep its four turning parts
// (src/ui/material-elastic-spinner.ts) running while waiting. Pause them
// once the fade-out ends. display:none would skip the fade-in and restart the loop.
export function pauseSetupQrSpinnerAfterHide(spinner: HTMLElement): () => void {
  cancelSetupQrSpinnerPause(spinner);
  const pause = (): void => {
    cancel();
    spinner.classList.add('is-paused');
  };
  // Only the fade-out moves visibility; the fade-in shows it at once.
  const onTransitionEnd = (event: TransitionEvent): void => {
    if (event.target === spinner && event.propertyName === 'visibility') pause();
  };
  const timer = window.setTimeout(pause, SETUP_QR_SPINNER_PAUSE_FALLBACK_MS);
  const cancel = (): void => {
    if (pendingPauses.get(spinner) === cancel) pendingPauses.delete(spinner);
    window.clearTimeout(timer);
    spinner.removeEventListener('transitionend', onTransitionEnd);
  };
  pendingPauses.set(spinner, cancel);
  spinner.addEventListener('transitionend', onTransitionEnd);
  return cancel;
}

export function setGuestQrScanBusy(
  scanButton: HTMLButtonElement | null,
  busy: boolean,
  options?: { removeAttribute?: boolean },
): void {
  if (!scanButton) return;
  const wasBusy = scanButton.getAttribute('aria-busy') === 'true';
  const spinner = scanButton.querySelector<HTMLElement>('.setup-qr-join-spinner');
  cancelSetupQrSpinnerPause(spinner);

  if (busy) {
    if (spinner) spinner.classList.toggle('is-paused', Boolean(scanButton.hidden));
    scanButton.setAttribute('aria-busy', 'true');
    return;
  }

  if (options?.removeAttribute) scanButton.removeAttribute('aria-busy');
  else scanButton.setAttribute('aria-busy', 'false');

  if (!spinner) return;
  if (
    !wasBusy ||
    scanButton.hidden ||
    document.documentElement.classList.contains('in-view-transition') ||
    spinner.classList.contains('is-paused')
  ) {
    spinner.classList.add('is-paused');
    return;
  }
  pauseSetupQrSpinnerAfterHide(spinner);
}
