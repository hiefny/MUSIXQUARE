/** @vitest-environment jsdom */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  isYouTubePrimeReadyForGesture: vi.fn<() => boolean>(),
  waitForYouTubePrimeReady: vi.fn<(signal?: AbortSignal) => Promise<void>>(),
}));

vi.mock('../../youtube/player.ts', () => mocks);

import { t } from '../../i18n/index.ts';
import { gateSetupYouTubeGesture } from '../setup-youtube-gate.ts';

function deferred(): {
  promise: Promise<void>;
  resolve: () => void;
  reject: (error: Error) => void;
} {
  let resolve!: () => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<void>((onResolve, onReject) => {
    resolve = onResolve;
    reject = onReject;
  });
  return { promise, resolve, reject };
}

function buttons(): { startButton: HTMLButtonElement; scanButton: HTMLButtonElement } {
  return {
    startButton: document.getElementById('start') as HTMLButtonElement,
    scanButton: document.getElementById('scan') as HTMLButtonElement,
  };
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.isYouTubePrimeReadyForGesture.mockReturnValue(false);
  document.body.innerHTML = '<button id="start">Start</button><button id="scan">Scan</button>';
});

afterEach(() => {
  vi.useRealTimers();
});

describe('setup YouTube gesture gate', () => {
  it('leaves already ready controls and unrelated disabled state untouched', () => {
    mocks.isYouTubePrimeReadyForGesture.mockReturnValue(true);
    const controls = buttons();
    controls.scanButton.disabled = true;
    const gate = gateSetupYouTubeGesture({ ...controls, waitingKey: 'common.wait' });

    expect(gate.pending).toBe(false);
    expect(mocks.waitForYouTubePrimeReady).not.toHaveBeenCalled();
    expect(controls.startButton.disabled).toBe(false);
    expect(controls.startButton.textContent).toBe('Start');
    gate.cancel();
    expect(controls.scanButton.disabled).toBe(true);
  });

  it('reserves both controls until ready without replaying a click', async () => {
    const readiness = deferred();
    mocks.waitForYouTubePrimeReady.mockReturnValue(readiness.promise);
    const controls = buttons();
    const click = vi.fn();
    controls.startButton.addEventListener('click', click);
    controls.scanButton.addEventListener('click', click);
    const gate = gateSetupYouTubeGesture({ ...controls, waitingKey: 'common.wait' });

    expect(gate.pending).toBe(true);
    expect(controls.startButton.disabled).toBe(true);
    expect(controls.scanButton.disabled).toBe(true);
    expect(controls.startButton.textContent).toBe(t('common.wait'));
    expect(controls.startButton.getAttribute('aria-busy')).toBe('true');
    expect(controls.scanButton.getAttribute('aria-busy')).toBe('true');
    controls.startButton.click();
    controls.scanButton.click();
    expect(click).not.toHaveBeenCalled();

    mocks.isYouTubePrimeReadyForGesture.mockReturnValue(true);
    readiness.resolve();
    await Promise.resolve();

    expect(gate.pending).toBe(false);
    expect(controls.startButton.disabled).toBe(false);
    expect(controls.scanButton.disabled).toBe(false);
    expect(controls.startButton.textContent).toBe('Start');
    expect(controls.startButton.hasAttribute('aria-busy')).toBe(false);
    expect(controls.scanButton.getAttribute('aria-busy')).toBe('false');
    expect(click).not.toHaveBeenCalled();
    controls.startButton.click();
    expect(click).toHaveBeenCalledOnce();
  });

  it('keeps both labels as keys, so a language change reaches them while it waits', async () => {
    const readiness = deferred();
    mocks.waitForYouTubePrimeReady.mockReturnValue(readiness.promise);
    const controls = buttons();
    controls.startButton.dataset.i18n = 'common.start';
    gateSetupYouTubeGesture({ ...controls, waitingKey: 'common.wait' });
    expect(controls.startButton.dataset.i18n).toBe('common.wait');

    readiness.resolve();
    await Promise.resolve();

    // The label on release is the current language's, not the one saved before.
    expect(controls.startButton.dataset.i18n).toBe('common.start');
    expect(controls.startButton.textContent).toBe(t('common.start'));
  });

  it('releases the controls when the bounded wait expires without readiness', async () => {
    vi.useFakeTimers();
    mocks.waitForYouTubePrimeReady.mockImplementation(
      () => new Promise<void>((resolve) => setTimeout(resolve, 5000)),
    );
    const controls = buttons();
    const gate = gateSetupYouTubeGesture({ ...controls, waitingKey: 'common.wait' });

    await vi.advanceTimersByTimeAsync(4999);
    expect(gate.pending).toBe(true);
    await vi.advanceTimersByTimeAsync(1);

    expect(mocks.isYouTubePrimeReadyForGesture()).toBe(false);
    expect(gate.pending).toBe(false);
    expect(controls.startButton.disabled).toBe(false);
    expect(controls.scanButton.disabled).toBe(false);
    expect(controls.startButton.textContent).toBe('Start');
  });

  it('releases the controls if preparation rejects', async () => {
    const readiness = deferred();
    mocks.waitForYouTubePrimeReady.mockReturnValue(readiness.promise);
    const controls = buttons();
    const gate = gateSetupYouTubeGesture({ ...controls, waitingKey: 'common.wait' });

    readiness.reject(new Error('API unavailable'));
    await Promise.resolve();

    expect(gate.pending).toBe(false);
    expect(controls.startButton.disabled).toBe(false);
    expect(controls.scanButton.disabled).toBe(false);
    expect(controls.startButton.textContent).toBe('Start');
  });

  it('aborts its wait immediately and keeps a late completion from unlocking the next gate', async () => {
    const first = deferred();
    const second = deferred();
    mocks.waitForYouTubePrimeReady
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise);
    const controls = buttons();
    const owner = new AbortController();
    const gate = gateSetupYouTubeGesture({
      ...controls,
      waitingKey: 'common.wait',
      signal: owner.signal,
    });
    const waitSignal = mocks.waitForYouTubePrimeReady.mock.calls[0]?.[0];

    owner.abort();
    expect(gate.pending).toBe(false);
    expect(waitSignal?.aborted).toBe(true);
    expect(controls.startButton.textContent).toBe('Start');
    const next = gateSetupYouTubeGesture({ ...controls, waitingKey: 'pro.connecting_server' });
    first.resolve();
    await Promise.resolve();

    expect(next.pending).toBe(true);
    expect(controls.startButton.disabled).toBe(true);
    expect(controls.scanButton.disabled).toBe(true);
    expect(controls.startButton.textContent).toBe(t('pro.connecting_server'));
    second.resolve();
    await Promise.resolve();
    expect(next.pending).toBe(false);
  });

  it('does not modify replacement controls when detached controls finish preparing', async () => {
    const readiness = deferred();
    mocks.waitForYouTubePrimeReady.mockReturnValue(readiness.promise);
    const gate = gateSetupYouTubeGesture({ ...buttons(), waitingKey: 'common.wait' });
    document.body.innerHTML =
      '<button id="start" disabled aria-busy="true">Joining</button><button id="scan" disabled>Scan</button>';
    const replacements = buttons();

    readiness.resolve();
    await Promise.resolve();

    expect(gate.pending).toBe(false);
    expect(replacements.startButton.disabled).toBe(true);
    expect(replacements.scanButton.disabled).toBe(true);
    expect(replacements.startButton.textContent).toBe('Joining');
    expect(replacements.startButton.getAttribute('aria-busy')).toBe('true');
  });

  it('does not reserve controls for an already aborted owner', () => {
    const owner = new AbortController();
    owner.abort();
    const controls = buttons();
    const gate = gateSetupYouTubeGesture({
      ...controls,
      waitingKey: 'common.wait',
      signal: owner.signal,
    });

    expect(gate.pending).toBe(false);
    expect(mocks.waitForYouTubePrimeReady).not.toHaveBeenCalled();
    expect(controls.startButton.disabled).toBe(false);
    expect(controls.scanButton.disabled).toBe(false);
    expect(controls.startButton.textContent).toBe('Start');
  });

  it('keeps the guest QR spinner turning through its fade-out and pauses once hidden', async () => {
    document.body.innerHTML = `
      <button id="start">Start</button>
      <button id="scan" aria-busy="false">
        <span class="material-elastic-spinner setup-qr-join-spinner is-paused" aria-hidden="true"></span>
      </button>
    `;
    const readiness = deferred();
    mocks.waitForYouTubePrimeReady.mockReturnValue(readiness.promise);
    const controls = buttons();
    const spinner = controls.scanButton.querySelector<HTMLElement>('.setup-qr-join-spinner')!;
    const endTransition = (propertyName: string): void => {
      const event = new Event('transitionend');
      Object.defineProperty(event, 'propertyName', { value: propertyName });
      spinner.dispatchEvent(event);
    };

    gateSetupYouTubeGesture({ ...controls, waitingKey: 'common.wait' });
    expect(spinner.classList.contains('is-paused')).toBe(false);

    readiness.resolve();
    await Promise.resolve();
    expect(controls.scanButton.getAttribute('aria-busy')).toBe('false');
    expect(spinner.classList.contains('is-paused')).toBe(false);

    endTransition('opacity');
    expect(spinner.classList.contains('is-paused')).toBe(false);
    endTransition('visibility');
    expect(spinner.classList.contains('is-paused')).toBe(true);
  });

  it('pauses the guest QR spinner via fallback timer and cancels it if gated again', async () => {
    vi.useFakeTimers();
    document.body.innerHTML = `
      <button id="start">Start</button>
      <button id="scan" aria-busy="false">
        <span class="material-elastic-spinner setup-qr-join-spinner is-paused" aria-hidden="true"></span>
      </button>
    `;
    const first = deferred();
    const second = deferred();
    mocks.waitForYouTubePrimeReady
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise);
    const controls = buttons();
    const spinner = controls.scanButton.querySelector<HTMLElement>('.setup-qr-join-spinner')!;

    gateSetupYouTubeGesture({ ...controls, waitingKey: 'common.wait' });
    first.resolve();
    await Promise.resolve();
    vi.advanceTimersByTime(249);
    expect(spinner.classList.contains('is-paused')).toBe(false);
    vi.advanceTimersByTime(1);
    expect(spinner.classList.contains('is-paused')).toBe(true);

    // Re-gating while a fade-out timer is still pending must not pause the live spinner.
    const third = deferred();
    mocks.waitForYouTubePrimeReady.mockReturnValueOnce(third.promise);
    gateSetupYouTubeGesture({ ...controls, waitingKey: 'common.wait' });
    expect(spinner.classList.contains('is-paused')).toBe(false);
    second.resolve();
    await Promise.resolve();
    gateSetupYouTubeGesture({ ...controls, waitingKey: 'common.wait' });
    vi.advanceTimersByTime(1_000);
    expect(spinner.classList.contains('is-paused')).toBe(false);
    third.resolve();
    await Promise.resolve();
  });

  it('pauses the guest QR spinner immediately when readiness settles during a view transition', async () => {
    document.body.innerHTML = `
      <button id="start">Start</button>
      <button id="scan" aria-busy="false">
        <span class="material-elastic-spinner setup-qr-join-spinner is-paused" aria-hidden="true"></span>
      </button>
    `;
    document.documentElement.classList.add('in-view-transition');
    try {
      const readiness = deferred();
      mocks.waitForYouTubePrimeReady.mockReturnValue(readiness.promise);
      const controls = buttons();
      const spinner = controls.scanButton.querySelector<HTMLElement>('.setup-qr-join-spinner')!;

      gateSetupYouTubeGesture({ ...controls, waitingKey: 'common.wait' });
      readiness.resolve();
      await Promise.resolve();

      expect(controls.scanButton.getAttribute('aria-busy')).toBe('false');
      expect(spinner.classList.contains('is-paused')).toBe(true);
    } finally {
      document.documentElement.classList.remove('in-view-transition');
    }
  });
});
