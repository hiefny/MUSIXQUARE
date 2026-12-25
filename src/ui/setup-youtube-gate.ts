import { isYouTubePrimeReadyForGesture, waitForYouTubePrimeReady } from '../youtube/player.ts';
import { t, type I18nKey } from '../i18n/index.ts';
import { setGuestQrScanBusy } from './setup-qr-spinner.ts';

/** Reserve the next real tap for a ready iframe; never replay it asynchronously. */
export function gateSetupYouTubeGesture(options: {
  startButton: HTMLButtonElement | null;
  scanButton: HTMLButtonElement | null;
  waitingKey: I18nKey;
  signal?: AbortSignal;
}): { readonly pending: boolean; cancel: () => void } {
  const controller = new AbortController();
  const start = options.startButton;
  const scan = options.scanButton;
  const label = start?.textContent ?? '';
  const labelKey = start?.dataset.i18n as I18nKey | undefined;
  let pending = !isYouTubePrimeReadyForGesture() && !options.signal?.aborted;
  const release = (): void => {
    if (!pending) return;
    pending = false;
    if (start?.isConnected) {
      start.disabled = false;
      if (labelKey) start.dataset.i18n = labelKey;
      else delete start.dataset.i18n;
      start.textContent = labelKey ? t(labelKey) : label;
      start.removeAttribute('aria-busy');
    }
    if (scan?.isConnected) {
      scan.disabled = false;
      setGuestQrScanBusy(scan, false);
    }
  };
  const cancel = (): void => {
    release();
    controller.abort();
    options.signal?.removeEventListener('abort', cancel);
  };
  if (pending) {
    if (start) {
      start.disabled = true;
      start.dataset.i18n = options.waitingKey;
      start.textContent = t(options.waitingKey);
      start.setAttribute('aria-busy', 'true');
    }
    if (scan) {
      scan.disabled = true;
      setGuestQrScanBusy(scan, true);
    }
    options.signal?.addEventListener('abort', cancel, { once: true });
    void waitForYouTubePrimeReady(controller.signal).then(cancel, cancel);
  }
  return {
    get pending() {
      return pending;
    },
    cancel,
  };
}
