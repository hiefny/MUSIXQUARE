/** @vitest-environment jsdom */

import { afterEach, beforeAll, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  decodeQr: vi.fn(),
  warn: vi.fn(),
}));

vi.mock('jsqr', () => ({
  default: mocks.decodeQr,
}));

vi.mock('../../core/log.ts', () => ({
  log: { warn: mocks.warn },
}));

import { initGuestQrScanner, stopGuestQrScanner } from '../setup-qr-scanner.ts';
import { setGuestQrScanBusy } from '../setup-qr-spinner.ts';

type FrameCallback = (now: number) => void;

interface FakeCamera {
  stream: MediaStream;
  track: MediaStreamTrack;
  stop: ReturnType<typeof vi.fn>;
}

let frameCallbacks = new Map<number, FrameCallback>();
let nextFrameId = 0;
let getUserMedia = vi.fn();
let play = vi.fn();
let pause = vi.fn();
let drawImage = vi.fn();
let getImageData = vi.fn();

function renderScanner(): void {
  document.body.innerHTML = `
    <div id="setup-guest-qr-stage">
      <input id="setup-join-code" />
      <button id="btn-setup-qr-scan" type="button"></button>
      <div id="setup-qr-camera" hidden>
        <video id="setup-qr-video"></video>
        <button id="btn-setup-qr-close" type="button"></button>
      </div>
    </div>
  `;
}

function fakeCamera(settings: MediaTrackSettings = {}): FakeCamera {
  const stop = vi.fn();
  const track = Object.assign(new EventTarget(), {
    kind: 'video',
    readyState: 'live' as MediaStreamTrackState,
    muted: false,
    enabled: true,
    stop,
    getSettings: () => settings,
  }) as unknown as MediaStreamTrack;
  const stream = {
    active: true,
    getTracks: () => [track],
    getVideoTracks: () => [track],
  } as unknown as MediaStream;
  return { stream, track, stop };
}

function deferred<T>(): {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (reason: unknown) => void;
} {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((onResolve, onReject) => {
    resolve = onResolve;
    reject = onReject;
  });
  return { promise, resolve, reject };
}

function setVisibility(value: 'visible' | 'hidden'): void {
  Object.defineProperty(document, 'visibilityState', { configurable: true, value });
}

function setVideoFrameReady(ready: boolean): void {
  const video = document.getElementById('setup-qr-video') as HTMLVideoElement;
  Object.defineProperties(video, {
    readyState: {
      configurable: true,
      value: ready ? HTMLMediaElement.HAVE_CURRENT_DATA : HTMLMediaElement.HAVE_NOTHING,
    },
    videoWidth: { configurable: true, value: ready ? 1 : 0 },
    videoHeight: { configurable: true, value: ready ? 1 : 0 },
    requestVideoFrameCallback: { configurable: true, value: undefined },
    cancelVideoFrameCallback: { configurable: true, value: undefined },
  });
}

async function flushScannerStart(): Promise<void> {
  for (let index = 0; index < 12; index += 1) await Promise.resolve();
}

function runNextFrame(now: number): void {
  const entry = frameCallbacks.entries().next().value as [number, FrameCallback] | undefined;
  if (!entry) throw new Error('Expected a queued scanner frame');
  frameCallbacks.delete(entry[0]);
  entry[1](now);
}

async function runLayoutFrame(): Promise<void> {
  await flushScannerStart();
  expect(frameCallbacks.size).toBeGreaterThan(0);
  runNextFrame(0);
  await flushScannerStart();
}

async function openScannerWithReadyCamera(camera: FakeCamera): Promise<void> {
  getUserMedia.mockResolvedValue(camera.stream);
  document.getElementById('btn-setup-qr-scan')?.click();
  await runLayoutFrame();
  document.getElementById('setup-qr-video')?.dispatchEvent(new Event('loadeddata'));
  await flushScannerStart();
}

async function waitForScannerFrame(): Promise<void> {
  await vi.waitFor(() => expect(frameCallbacks.size).toBeGreaterThan(0));
}

function cameraError(name: string): Error {
  return Object.assign(new Error(name), { name });
}

beforeAll(() => {
  renderScanner();
  vi.stubGlobal('requestAnimationFrame', (callback: FrameCallback) => {
    const id = ++nextFrameId;
    frameCallbacks.set(id, callback);
    return id;
  });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => frameCallbacks.delete(id));

  Object.defineProperty(HTMLMediaElement.prototype, 'play', {
    configurable: true,
    value: (...args: unknown[]) => play(...args),
  });
  Object.defineProperty(HTMLMediaElement.prototype, 'pause', {
    configurable: true,
    value: (...args: unknown[]) => pause(...args),
  });
  Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', {
    configurable: true,
    value: () => ({ drawImage, getImageData }),
  });
});

beforeEach(() => {
  stopGuestQrScanner();
  vi.clearAllMocks();
  frameCallbacks.clear();
  setVisibility('visible');
  setVideoFrameReady(true);
  play.mockResolvedValue(undefined);
  getImageData.mockReturnValue({
    data: new Uint8ClampedArray(4),
    width: 1,
    height: 1,
  });
  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true,
    value: { getUserMedia: (...args: unknown[]) => getUserMedia(...args) },
  });

  const button = document.getElementById('btn-setup-qr-scan') as HTMLButtonElement;
  button.disabled = false;
  button.hidden = false;
});

afterEach(() => {
  stopGuestQrScanner();
  vi.useRealTimers();
});

describe('guest setup QR scanner', () => {
  it('runs the start hook synchronously before requesting the camera on each scan tap', async () => {
    const camera = fakeCamera();
    const order: string[] = [];
    let inClick = false;
    const onStartFromGesture = vi.fn(() => {
      expect(inClick).toBe(true);
      order.push('gesture');
    });
    getUserMedia.mockImplementation(() => {
      order.push('camera');
      return Promise.resolve(camera.stream);
    });
    initGuestQrScanner({
      isCurrent: () => true,
      onStartFromGesture,
      onCode: vi.fn(),
      onError: vi.fn(),
    });

    inClick = true;
    document.getElementById('btn-setup-qr-scan')?.click();
    inClick = false;
    expect(order).toEqual(['gesture', 'camera']);
    await runLayoutFrame();
    document.getElementById('setup-qr-video')?.dispatchEvent(new Event('loadeddata'));
    await flushScannerStart();
    document.getElementById('btn-setup-qr-close')?.click();

    inClick = true;
    document.getElementById('btn-setup-qr-scan')?.click();
    inClick = false;
    expect(order).toEqual(['gesture', 'camera', 'gesture', 'camera']);
    expect(onStartFromGesture).toHaveBeenCalledTimes(2);
  });

  it.each(['disabled', 'stale'] as const)(
    'does not run the start hook for a %s scan attempt',
    (reason) => {
      const onStartFromGesture = vi.fn();
      initGuestQrScanner({
        isCurrent: () => reason !== 'stale',
        onStartFromGesture,
        onCode: vi.fn(),
        onError: vi.fn(),
      });
      const button = document.getElementById('btn-setup-qr-scan') as HTMLButtonElement;
      button.disabled = reason === 'disabled';

      button.dispatchEvent(new MouseEvent('click', { bubbles: true }));

      expect(onStartFromGesture).not.toHaveBeenCalled();
      expect(getUserMedia).not.toHaveBeenCalled();
    },
  );

  it('continues camera acquisition when optional media priming throws', async () => {
    const camera = fakeCamera();
    const error = new Error('media priming failed');
    initGuestQrScanner({
      isCurrent: () => true,
      onStartFromGesture: () => {
        throw error;
      },
      onCode: vi.fn(),
      onError: vi.fn(),
    });

    await openScannerWithReadyCamera(camera);

    expect(mocks.warn).toHaveBeenCalledWith('[Setup QR] Gesture start hook failed', error);
    expect(getUserMedia).toHaveBeenCalledOnce();
    expect((document.getElementById('setup-qr-video') as HTMLVideoElement).srcObject).toBe(
      camera.stream,
    );
  });

  it('stops every camera track and clears the video when the scanner is cancelled', async () => {
    const camera = fakeCamera();
    const onCode = vi.fn();
    const onError = vi.fn();
    initGuestQrScanner({ isCurrent: () => true, onCode, onError });

    await openScannerWithReadyCamera(camera);
    expect((document.getElementById('setup-qr-video') as HTMLVideoElement).srcObject).toBe(
      camera.stream,
    );

    document.getElementById('btn-setup-qr-close')?.click();

    expect(camera.stop).toHaveBeenCalledOnce();
    expect((document.getElementById('setup-qr-video') as HTMLVideoElement).srcObject).toBeNull();
    expect(document.getElementById('setup-qr-camera')?.hidden).toBe(true);
    expect(onCode).not.toHaveBeenCalled();
    expect(onError).not.toHaveBeenCalled();
  });

  it.each([
    ['NotAllowedError', 'permission-denied'],
    ['SecurityError', 'permission-denied'],
    ['NotFoundError', 'camera-not-found'],
  ] as const)('classifies getUserMedia %s without retrying', async (name, expected) => {
    getUserMedia.mockRejectedValue(cameraError(name));
    const onError = vi.fn();
    initGuestQrScanner({ isCurrent: () => true, onCode: vi.fn(), onError });

    document.getElementById('btn-setup-qr-scan')?.click();
    await flushScannerStart();

    expect(getUserMedia).toHaveBeenCalledOnce();
    expect(onError).toHaveBeenCalledOnce();
    expect(onError).toHaveBeenCalledWith(expected);
    expect(document.getElementById('setup-qr-camera')?.hidden).toBe(true);
  });

  it('gives focus back to the scan button when the camera does not open', async () => {
    getUserMedia.mockRejectedValue(cameraError('NotFoundError'));
    const button = document.getElementById('btn-setup-qr-scan')!;
    const input = document.getElementById('setup-join-code')!;
    initGuestQrScanner({ isCurrent: () => true, onCode: vi.fn(), onError: vi.fn() });

    button.focus();
    button.click();
    expect(document.activeElement).toBe(document.body);
    await flushScannerStart();
    expect(document.activeElement).toBe(button);

    // Someone who went on to the code field stays there.
    button.click();
    input.focus();
    await flushScannerStart();
    expect(document.activeElement).toBe(input);
  });

  it.each([
    ['NotAllowedError', 'permission-denied'],
    ['NotFoundError', 'camera-not-found'],
  ])('leaves one log line for a camera that did not open: %s', async (error, reason) => {
    getUserMedia.mockRejectedValue(cameraError(error));
    initGuestQrScanner({ isCurrent: () => true, onCode: vi.fn(), onError: vi.fn() });

    document.getElementById('btn-setup-qr-scan')?.click();
    await flushScannerStart();

    expect(mocks.warn).toHaveBeenCalledExactlyOnceWith('[Setup QR] Camera did not open', {
      reason,
      error,
    });
  });

  it('leaves one log line where the browser has no camera API', async () => {
    const mediaDevices = navigator.mediaDevices;
    Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: undefined });
    try {
      initGuestQrScanner({ isCurrent: () => true, onCode: vi.fn(), onError: vi.fn() });
      document.getElementById('btn-setup-qr-scan')?.click();
      await flushScannerStart();
    } finally {
      Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: mediaDevices });
    }

    expect(mocks.warn).toHaveBeenCalledExactlyOnceWith('[Setup QR] Camera did not open', {
      reason: 'camera-unavailable',
      error: 'no camera API',
    });
  });

  it('classifies a synchronous getUserMedia throw without leaking the camera UI', async () => {
    getUserMedia.mockImplementation(() => {
      throw cameraError('NotAllowedError');
    });
    const onError = vi.fn();
    initGuestQrScanner({ isCurrent: () => true, onCode: vi.fn(), onError });

    document.getElementById('btn-setup-qr-scan')?.click();
    expect(getUserMedia).toHaveBeenCalledOnce();
    await flushScannerStart();

    expect(onError).toHaveBeenCalledOnce();
    expect(onError).toHaveBeenCalledWith('permission-denied');
    expect(document.getElementById('setup-qr-camera')?.hidden).toBe(true);
  });

  it('retries a settled generic acquisition failure with simpler constraints', async () => {
    const camera = fakeCamera();
    getUserMedia
      .mockRejectedValueOnce(cameraError('AbortError'))
      .mockResolvedValueOnce(camera.stream);
    const onError = vi.fn();
    const onStartFromGesture = vi.fn();
    initGuestQrScanner({ isCurrent: () => true, onStartFromGesture, onCode: vi.fn(), onError });

    document.getElementById('btn-setup-qr-scan')?.click();
    await runLayoutFrame();

    expect(getUserMedia).toHaveBeenCalledTimes(2);
    expect(onStartFromGesture).toHaveBeenCalledOnce();
    expect(getUserMedia.mock.calls[0]?.[0]).toMatchObject({
      video: { width: { ideal: 1280 }, height: { ideal: 1280 } },
    });
    expect(getUserMedia.mock.calls[1]?.[0]).toEqual({
      audio: false,
      video: { facingMode: { ideal: 'environment' } },
    });
    expect(onError).not.toHaveBeenCalled();
  });

  it('blurs the code input before requesting the camera', async () => {
    const camera = fakeCamera();
    const input = document.getElementById('setup-join-code') as HTMLInputElement;
    input.focus();
    getUserMedia.mockImplementation(() => {
      expect(document.activeElement).not.toBe(input);
      return Promise.resolve(camera.stream);
    });
    initGuestQrScanner({ isCurrent: () => true, onCode: vi.fn(), onError: vi.fn() });

    document.getElementById('btn-setup-qr-scan')?.click();
    expect(getUserMedia).toHaveBeenCalledOnce();
    await runLayoutFrame();
    document.getElementById('setup-qr-video')?.dispatchEvent(new Event('loadeddata'));
    await flushScannerStart();
  });

  // Some browsers make the page shorter for the keyboard. On the lowest screens
  // the open camera takes the place of the code, and the mark keeps the field
  // that is typed in, also while a press on the X takes the focus off it.
  it('marks an open camera whose code field was tapped, until it closes', async () => {
    const view = document.getElementById('setup-qr-camera')!;
    const input = document.getElementById('setup-join-code') as HTMLInputElement;
    const x = document.getElementById('btn-setup-qr-close')!;
    initGuestQrScanner({ isCurrent: () => true, onCode: vi.fn(), onError: vi.fn() });
    input.focus();
    expect(view.classList.contains('is-code-in-use')).toBe(false);

    await openScannerWithReadyCamera(fakeCamera());
    expect(view.classList.contains('is-code-in-use')).toBe(false);
    input.focus();
    expect(view.classList.contains('is-code-in-use')).toBe(true);
    x.focus();
    expect(view.classList.contains('is-code-in-use')).toBe(true);
    x.click();
    expect(view.hidden).toBe(true);
    expect(view.classList.contains('is-code-in-use')).toBe(false);
  });

  it.each(['visibilitychange', 'pagehide'] as const)(
    'discards a late camera stream after %s while permission is pending',
    async (eventName) => {
      const pending = deferred<MediaStream>();
      const camera = fakeCamera();
      getUserMedia.mockReturnValue(pending.promise);
      const onError = vi.fn();
      initGuestQrScanner({ isCurrent: () => true, onCode: vi.fn(), onError });

      document.getElementById('btn-setup-qr-scan')?.click();
      if (eventName === 'visibilitychange') {
        setVisibility('hidden');
        document.dispatchEvent(new Event(eventName));
      } else {
        window.dispatchEvent(new Event(eventName));
      }
      pending.resolve(camera.stream);
      await flushScannerStart();

      expect(camera.stop).toHaveBeenCalledOnce();
      expect(play).not.toHaveBeenCalled();
      expect(onError).not.toHaveBeenCalled();
    },
  );

  it.each(['visibilitychange', 'pagehide'] as const)(
    'stops an active camera immediately on %s',
    async (eventName) => {
      const camera = fakeCamera();
      initGuestQrScanner({ isCurrent: () => true, onCode: vi.fn(), onError: vi.fn() });
      await openScannerWithReadyCamera(camera);

      if (eventName === 'visibilitychange') {
        setVisibility('hidden');
        document.dispatchEvent(new Event(eventName));
      } else {
        window.dispatchEvent(new Event(eventName));
      }

      expect(camera.stop).toHaveBeenCalledOnce();
      expect((document.getElementById('setup-qr-video') as HTMLVideoElement).srcObject).toBeNull();
    },
  );

  it('accepts only the canonical domain and emits one join code', async () => {
    const camera = fakeCamera();
    mocks.decodeQr
      .mockReturnValueOnce({ data: 'https://evil.example/musixquare.com/123456' })
      .mockReturnValueOnce({ data: 'https://musixquare.com.evil/123456' })
      .mockReturnValueOnce({ data: 'https://musixquare.com/123456/extra' })
      .mockReturnValueOnce({ data: 'MUSIXQUARE.COM/654321' });
    const onCode = vi.fn();
    const onStartFromGesture = vi.fn();
    initGuestQrScanner({ isCurrent: () => true, onStartFromGesture, onCode, onError: vi.fn() });

    await openScannerWithReadyCamera(camera);
    await waitForScannerFrame();
    runNextFrame(100);
    runNextFrame(200);
    runNextFrame(300);
    runNextFrame(400);

    expect(onCode).toHaveBeenCalledOnce();
    expect(onCode).toHaveBeenCalledWith('654321');
    expect(onStartFromGesture).toHaveBeenCalledOnce();
    expect(frameCallbacks).toHaveLength(0);
  });

  it('accepts a proven frame even when video.play remains pending', async () => {
    const camera = fakeCamera();
    const pendingPlay = deferred<void>();
    play.mockReturnValue(pendingPlay.promise);
    const onError = vi.fn();
    initGuestQrScanner({ isCurrent: () => true, onCode: vi.fn(), onError });

    await openScannerWithReadyCamera(camera);

    expect(getUserMedia).toHaveBeenCalledOnce();
    expect((document.getElementById('setup-qr-video') as HTMLVideoElement).srcObject).toBe(
      camera.stream,
    );
    expect(onError).not.toHaveBeenCalled();
  });

  it('falls back to post-attach media events when video frame callbacks throw', async () => {
    const camera = fakeCamera();
    const video = document.getElementById('setup-qr-video') as HTMLVideoElement;
    Object.defineProperty(video, 'requestVideoFrameCallback', {
      configurable: true,
      value: () => {
        throw new Error('partial WebKit implementation');
      },
    });
    const onError = vi.fn();
    initGuestQrScanner({ isCurrent: () => true, onCode: vi.fn(), onError });

    getUserMedia.mockResolvedValue(camera.stream);
    document.getElementById('btn-setup-qr-scan')?.click();
    await runLayoutFrame();
    video.dispatchEvent(new Event('loadeddata'));
    await flushScannerStart();

    expect(video.srcObject).toBe(camera.stream);
    expect(onError).not.toHaveBeenCalled();
  });

  it('survives a throwing video frame callback cancellation after a proven frame', async () => {
    const camera = fakeCamera();
    const video = document.getElementById('setup-qr-video') as HTMLVideoElement;
    const videoFrameProof: { callback?: VideoFrameRequestCallback } = {};
    Object.defineProperties(video, {
      requestVideoFrameCallback: {
        configurable: true,
        value: (callback: VideoFrameRequestCallback) => {
          videoFrameProof.callback = callback;
          return 7;
        },
      },
      cancelVideoFrameCallback: {
        configurable: true,
        value: () => {
          throw new Error('partial WebKit cancellation');
        },
      },
    });
    const onError = vi.fn();
    initGuestQrScanner({ isCurrent: () => true, onCode: vi.fn(), onError });

    getUserMedia.mockResolvedValue(camera.stream);
    document.getElementById('btn-setup-qr-scan')?.click();
    await runLayoutFrame();
    const proveFrame = videoFrameProof.callback;
    if (!proveFrame) throw new Error('Expected a video frame proof callback');
    proveFrame(0, {} as VideoFrameCallbackMetadata);
    await flushScannerStart();

    expect(video.srcObject).toBe(camera.stream);
    expect(onError).not.toHaveBeenCalled();
  });

  it('closes an active scanner when its camera track ends', async () => {
    const camera = fakeCamera();
    const onError = vi.fn();
    initGuestQrScanner({ isCurrent: () => true, onCode: vi.fn(), onError });
    await openScannerWithReadyCamera(camera);

    camera.track.dispatchEvent(new Event('ended'));

    expect(camera.stop).toHaveBeenCalledOnce();
    expect(onError).toHaveBeenCalledWith('camera-start-stalled');
    expect(document.getElementById('setup-qr-camera')?.hidden).toBe(true);
  });

  it('tolerates a transient mute but closes once when the active mute persists', async () => {
    vi.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'],
    });
    const camera = fakeCamera();
    const onError = vi.fn();
    initGuestQrScanner({ isCurrent: () => true, onCode: vi.fn(), onError });
    await openScannerWithReadyCamera(camera);

    Object.defineProperty(camera.track, 'muted', { configurable: true, value: true });
    camera.track.dispatchEvent(new Event('mute'));
    await vi.advanceTimersByTimeAsync(1_000);
    Object.defineProperty(camera.track, 'muted', { configurable: true, value: false });
    camera.track.dispatchEvent(new Event('unmute'));
    await vi.advanceTimersByTimeAsync(1_000);

    expect(camera.stop).not.toHaveBeenCalled();
    expect(onError).not.toHaveBeenCalled();

    Object.defineProperty(camera.track, 'muted', { configurable: true, value: true });
    camera.track.dispatchEvent(new Event('mute'));
    await vi.advanceTimersByTimeAsync(1_500);

    expect(camera.stop).toHaveBeenCalledOnce();
    expect(onError).toHaveBeenCalledOnce();
    expect(onError).toHaveBeenCalledWith('camera-start-stalled');
  });

  it('does not let a stale decoder failure stop the replacement scanner', async () => {
    const first = fakeCamera();
    const second = fakeCamera();
    const replacementError = vi.fn();
    initGuestQrScanner({ isCurrent: () => true, onCode: vi.fn(), onError: vi.fn() });
    await openScannerWithReadyCamera(first);

    getUserMedia.mockResolvedValue(second.stream);
    mocks.decodeQr.mockImplementationOnce(() => {
      initGuestQrScanner({
        isCurrent: () => true,
        onCode: vi.fn(),
        onError: replacementError,
      });
      document.getElementById('btn-setup-qr-scan')?.click();
      throw new Error('stale decoder failure');
    });
    runNextFrame(100);
    await runLayoutFrame();
    document.getElementById('setup-qr-video')?.dispatchEvent(new Event('loadeddata'));
    await flushScannerStart();

    expect(first.stop).toHaveBeenCalledOnce();
    expect(second.stop).not.toHaveBeenCalled();
    expect((document.getElementById('setup-qr-video') as HTMLVideoElement).srcObject).toBe(
      second.stream,
    );
    expect(replacementError).not.toHaveBeenCalled();
  });

  it('retries once after pending play produces no frame, then starts the second stream', async () => {
    vi.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'],
    });
    const first = fakeCamera();
    const second = fakeCamera();
    const pendingPlay = deferred<void>();
    getUserMedia.mockResolvedValueOnce(first.stream).mockResolvedValueOnce(second.stream);
    play.mockReturnValueOnce(pendingPlay.promise).mockResolvedValueOnce(undefined);
    setVideoFrameReady(false);
    const onError = vi.fn();
    initGuestQrScanner({ isCurrent: () => true, onCode: vi.fn(), onError });

    document.getElementById('btn-setup-qr-scan')?.click();
    await runLayoutFrame();
    await vi.advanceTimersByTimeAsync(3_000);
    setVideoFrameReady(true);
    await runLayoutFrame();
    await runLayoutFrame();
    document.getElementById('setup-qr-video')?.dispatchEvent(new Event('loadeddata'));
    await flushScannerStart();

    expect(getUserMedia).toHaveBeenCalledTimes(2);
    expect(first.stop).toHaveBeenCalledOnce();
    expect(second.stop).not.toHaveBeenCalled();
    expect((document.getElementById('setup-qr-video') as HTMLVideoElement).srcObject).toBe(
      second.stream,
    );
    expect(onError).not.toHaveBeenCalled();
  });

  it('reports one distinct failure and restores the button after both attempts stall', async () => {
    vi.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'],
    });
    const first = fakeCamera();
    const second = fakeCamera({
      width: 1280,
      height: 720,
      frameRate: 30,
      facingMode: 'environment',
    });
    getUserMedia.mockResolvedValueOnce(first.stream).mockResolvedValueOnce(second.stream);
    play.mockReturnValue(new Promise<void>(() => undefined));
    setVideoFrameReady(false);
    const onError = vi.fn();
    initGuestQrScanner({ isCurrent: () => true, onCode: vi.fn(), onError });

    document.getElementById('btn-setup-qr-scan')?.click();
    await runLayoutFrame();
    await vi.advanceTimersByTimeAsync(3_000);
    await runLayoutFrame();
    await runLayoutFrame();
    await vi.advanceTimersByTimeAsync(3_000);

    expect(first.stop).toHaveBeenCalledOnce();
    expect(second.stop).toHaveBeenCalledOnce();
    expect(onError).toHaveBeenCalledOnce();
    expect(onError).toHaveBeenCalledWith('camera-start-stalled');
    expect(document.getElementById('setup-qr-camera')?.hidden).toBe(true);
    expect(document.getElementById('btn-setup-qr-scan')?.hidden).toBe(false);
    expect(mocks.warn).toHaveBeenCalledWith(
      '[Setup QR] Camera start stalled',
      expect.objectContaining({
        attemptCount: 2,
        phase: 'timeout',
        visibility: 'visible',
        streamActive: true,
        track: expect.objectContaining({
          readyState: 'live',
          settings: {
            width: 1280,
            height: 720,
            frameRate: 30,
            facingMode: 'environment',
          },
        }),
        video: expect.objectContaining({ videoWidth: 0, videoHeight: 0 }),
      }),
    );
  });

  it('keeps a late first play settlement inert after the retry succeeds', async () => {
    vi.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'],
    });
    const first = fakeCamera();
    const second = fakeCamera();
    const firstPlay = deferred<void>();
    getUserMedia.mockResolvedValueOnce(first.stream).mockResolvedValueOnce(second.stream);
    play.mockReturnValueOnce(firstPlay.promise).mockResolvedValueOnce(undefined);
    setVideoFrameReady(false);
    const onError = vi.fn();
    initGuestQrScanner({ isCurrent: () => true, onCode: vi.fn(), onError });

    document.getElementById('btn-setup-qr-scan')?.click();
    await runLayoutFrame();
    await vi.advanceTimersByTimeAsync(3_000);
    setVideoFrameReady(true);
    await runLayoutFrame();
    await runLayoutFrame();
    document.getElementById('setup-qr-video')?.dispatchEvent(new Event('loadeddata'));
    await flushScannerStart();
    firstPlay.resolve();
    await flushScannerStart();

    expect(first.stop).toHaveBeenCalledOnce();
    expect(second.stop).not.toHaveBeenCalled();
    expect((document.getElementById('setup-qr-video') as HTMLVideoElement).srcObject).toBe(
      second.stream,
    );
    expect(onError).not.toHaveBeenCalled();
  });

  it('times out a pending acquisition without starting an overlapping request', async () => {
    vi.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'],
    });
    const pending = deferred<MediaStream>();
    const late = fakeCamera();
    getUserMedia.mockReturnValue(pending.promise);
    const onError = vi.fn();
    initGuestQrScanner({ isCurrent: () => true, onCode: vi.fn(), onError });

    document.getElementById('btn-setup-qr-scan')?.click();
    await flushScannerStart();
    await vi.advanceTimersByTimeAsync(12_000);

    expect(getUserMedia).toHaveBeenCalledOnce();
    expect(onError).toHaveBeenCalledWith('camera-start-stalled');
    expect(document.getElementById('setup-qr-camera')?.hidden).toBe(true);

    pending.resolve(late.stream);
    await flushScannerStart();
    expect(late.stop).toHaveBeenCalledOnce();
  });

  it('closes the open camera on Escape, and leaves the key alone otherwise', async () => {
    const press = () => {
      const key = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
      (document.activeElement ?? document.body).dispatchEvent(key);
      return key.defaultPrevented;
    };
    const cameraView = document.getElementById('setup-qr-camera')!;
    const button = document.getElementById('btn-setup-qr-scan')!;
    const camera = fakeCamera();
    initGuestQrScanner({ isCurrent: () => true, onCode: vi.fn(), onError: vi.fn() });
    expect(press()).toBe(false);

    await openScannerWithReadyCamera(camera);
    const stage = document.getElementById('setup-guest-qr-stage')!;
    stage.setAttribute('inert', '');
    expect(press()).toBe(false);
    expect(cameraView.hidden).toBe(false);
    stage.removeAttribute('inert');

    expect(press()).toBe(true);
    expect(cameraView.hidden).toBe(true);
    expect(camera.stop).toHaveBeenCalledOnce();
    expect(document.activeElement).toBe(button);

    await openScannerWithReadyCamera(fakeCamera());
    const input = document.getElementById('setup-join-code')!;
    input.focus();
    expect(press()).toBe(true);
    expect(cameraView.hidden).toBe(true);
    expect(document.activeElement).toBe(input);
  });

  describe('while the browser asks to allow the camera', () => {
    function askForPermission(): { answer: (state: PermissionState) => void } {
      const status = Object.assign(new EventTarget(), { state: 'prompt' as PermissionState });
      Object.defineProperty(navigator, 'permissions', {
        configurable: true,
        value: { query: vi.fn(async () => status) },
      });
      onTestFinished(() => {
        Reflect.deleteProperty(navigator, 'permissions');
      });
      return {
        answer: (state) => {
          status.state = state;
          status.dispatchEvent(new Event('change'));
        },
      };
    }

    async function pressScan(): Promise<{
      pending: ReturnType<typeof deferred<MediaStream>>;
      onError: ReturnType<typeof vi.fn>;
    }> {
      vi.useFakeTimers({
        toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'],
      });
      const pending = deferred<MediaStream>();
      getUserMedia.mockReturnValue(pending.promise);
      const onError = vi.fn();
      initGuestQrScanner({ isCurrent: () => true, onCode: vi.fn(), onError });
      document.getElementById('btn-setup-qr-scan')?.click();
      expect(getUserMedia).toHaveBeenCalledOnce();
      await flushScannerStart();
      return { pending, onError };
    }

    it('opens the camera for a person who took 30 seconds to allow it', async () => {
      const permission = askForPermission();
      const { pending, onError } = await pressScan();
      const camera = fakeCamera();

      await vi.advanceTimersByTimeAsync(30_000);
      expect(onError).not.toHaveBeenCalled();
      permission.answer('granted');
      pending.resolve(camera.stream);
      await runLayoutFrame();

      expect(camera.stop).not.toHaveBeenCalled();
      expect((document.getElementById('setup-qr-video') as HTMLVideoElement).srcObject).toBe(
        camera.stream,
      );
      expect(onError).not.toHaveBeenCalled();
    });

    it('gives an allowed camera its 12 seconds from the answer', async () => {
      const permission = askForPermission();
      const { onError } = await pressScan();
      await vi.advanceTimersByTimeAsync(20_000);
      permission.answer('granted');
      await vi.advanceTimersByTimeAsync(11_999);
      expect(onError).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1);
      expect(onError).toHaveBeenCalledExactlyOnceWith('camera-start-stalled');
    });

    it('still ends a wait that nobody ever answers', async () => {
      askForPermission();
      const { onError } = await pressScan();
      await vi.advanceTimersByTimeAsync(60_000);
      expect(onError).toHaveBeenCalledExactlyOnceWith('camera-start-stalled');
    });

    it('stops a camera allowed after the person closed the view', async () => {
      const permission = askForPermission();
      const { pending, onError } = await pressScan();
      await vi.advanceTimersByTimeAsync(20_000);
      document.getElementById('btn-setup-qr-close')?.click();
      const late = fakeCamera();
      permission.answer('granted');
      pending.resolve(late.stream);
      await flushScannerStart();
      expect(late.stop).toHaveBeenCalledOnce();
      expect(onError).not.toHaveBeenCalled();
    });
  });

  it('silently cancels the watchdog while the document becomes hidden', async () => {
    vi.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'],
    });
    const camera = fakeCamera();
    const pendingPlay = deferred<void>();
    getUserMedia.mockResolvedValue(camera.stream);
    play.mockReturnValue(pendingPlay.promise);
    setVideoFrameReady(false);
    const onError = vi.fn();
    initGuestQrScanner({ isCurrent: () => true, onCode: vi.fn(), onError });

    document.getElementById('btn-setup-qr-scan')?.click();
    await runLayoutFrame();
    setVisibility('hidden');
    document.dispatchEvent(new Event('visibilitychange'));
    await vi.advanceTimersByTimeAsync(6_000);

    expect(getUserMedia).toHaveBeenCalledOnce();
    expect(camera.stop).toHaveBeenCalledOnce();
    expect(onError).not.toHaveBeenCalled();
    expect((document.getElementById('setup-qr-video') as HTMLVideoElement).srcObject).toBeNull();
  });

  it('retries rejected video playback and reports the exhausted startup distinctly', async () => {
    const first = fakeCamera();
    const second = fakeCamera();
    getUserMedia.mockResolvedValueOnce(first.stream).mockResolvedValueOnce(second.stream);
    play.mockRejectedValue(cameraError('NotSupportedError'));
    setVideoFrameReady(false);
    const onError = vi.fn();
    initGuestQrScanner({ isCurrent: () => true, onCode: vi.fn(), onError });

    document.getElementById('btn-setup-qr-scan')?.click();
    await runLayoutFrame();
    await runLayoutFrame();
    await runLayoutFrame();

    expect(first.stop).toHaveBeenCalledOnce();
    expect(second.stop).toHaveBeenCalledOnce();
    expect(onError).toHaveBeenCalledWith('camera-start-stalled');
  });

  it('cleans up the stream when the decoder throws during a frame', async () => {
    const camera = fakeCamera();
    mocks.decodeQr.mockImplementationOnce(() => {
      throw new Error('decoder failed');
    });
    const onError = vi.fn();
    initGuestQrScanner({ isCurrent: () => true, onCode: vi.fn(), onError });

    await openScannerWithReadyCamera(camera);
    await waitForScannerFrame();
    runNextFrame(100);

    expect(camera.stop).toHaveBeenCalledOnce();
    expect(onError).toHaveBeenCalledWith('camera-unavailable');
    expect(frameCallbacks).toHaveLength(0);
  });
});

// The QR decoder is not in the install precache, so its import can fail
// although the camera works. That failure names the network, whatever the
// browser reports; a camera failure, or a failure of the loaded decoder,
// keeps the camera message.
describe('a QR decoder that could not load', () => {
  function setOnline(online: boolean): void {
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: online });
  }

  function failDecoderImport(): void {
    vi.doMock('jsqr', () => {
      throw new TypeError('Failed to fetch dynamically imported module');
    });
  }

  afterEach(() => {
    Reflect.deleteProperty(navigator, 'onLine');
    // Every other row decodes with this file's decoder mock and draws on this
    // file's canvas.
    vi.doMock('jsqr', () => ({ default: mocks.decodeQr }));
    Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', {
      configurable: true,
      value: () => ({ drawImage, getImageData }),
    });
  });

  it('reports a decoder that could not load offline as a network failure', async () => {
    const camera = fakeCamera();
    const onError = vi.fn();
    initGuestQrScanner({ isCurrent: () => true, onCode: vi.fn(), onError });
    setOnline(false);
    failDecoderImport();

    await openScannerWithReadyCamera(camera);

    await vi.waitFor(() => expect(onError).toHaveBeenCalledOnce());
    expect(onError).toHaveBeenCalledWith('network-unavailable');
    expect(mocks.warn).toHaveBeenCalledExactlyOnceWith(
      '[Setup QR] Scan did not start',
      expect.objectContaining({ reason: 'network-unavailable' }),
    );
    expect(camera.stop).toHaveBeenCalledOnce();
    expect(document.getElementById('setup-qr-camera')?.hidden).toBe(true);
  });

  it('names the network, and from the second failure in a row the refresh, while the browser reports a network', async () => {
    const onError = vi.fn();
    initGuestQrScanner({ isCurrent: () => true, onCode: vi.fn(), onError });
    const scan = async (reason: string | null) => {
      onError.mockClear();
      const camera = fakeCamera();
      await openScannerWithReadyCamera(camera);
      if (reason) {
        await vi.waitFor(() => expect(onError).toHaveBeenCalledExactlyOnceWith(reason));
        expect(camera.stop).toHaveBeenCalledOnce();
      } else {
        await waitForScannerFrame();
        stopGuestQrScanner();
      }
    };
    await scan(null);

    failDecoderImport();
    await scan('network-unavailable');
    await scan('decoder-reload-required');
    // A refresh without a network could lose the page.
    setOnline(false);
    await scan('network-unavailable');
    setOnline(true);

    // A decoder that arrives starts the count again.
    vi.doMock('jsqr', () => ({ default: mocks.decodeQr }));
    await scan(null);
    failDecoderImport();
    await scan('network-unavailable');
  });

  it('keeps the camera message offline for a decoder that fails on a frame', async () => {
    const camera = fakeCamera();
    mocks.decodeQr.mockImplementationOnce(() => {
      throw new Error('decoder failed');
    });
    const onError = vi.fn();
    initGuestQrScanner({ isCurrent: () => true, onCode: vi.fn(), onError });
    setOnline(false);

    await openScannerWithReadyCamera(camera);
    await waitForScannerFrame();
    runNextFrame(100);

    expect(onError).toHaveBeenCalledExactlyOnceWith('camera-unavailable');
  });

  it('keeps the camera message offline when the frame scan cannot start after the decoder loaded', async () => {
    // Only a decoder that could not load names the network. A canvas with no
    // 2D context throws before the first frame, after the decoder loaded, so
    // the scanner start handles that failure rather than the scan loop.
    const camera = fakeCamera();
    const onError = vi.fn();
    Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', {
      configurable: true,
      value: () => null,
    });
    initGuestQrScanner({ isCurrent: () => true, onCode: vi.fn(), onError });
    setOnline(false);

    await openScannerWithReadyCamera(camera);

    await vi.waitFor(() => expect(onError).toHaveBeenCalledOnce());
    expect(onError).toHaveBeenCalledWith('camera-unavailable');
    expect(camera.stop).toHaveBeenCalledOnce();
  });

  it('keeps the permission message offline for a camera the user refused', async () => {
    getUserMedia.mockRejectedValue(cameraError('NotAllowedError'));
    const onError = vi.fn();
    initGuestQrScanner({ isCurrent: () => true, onCode: vi.fn(), onError });
    setOnline(false);

    document.getElementById('btn-setup-qr-scan')?.click();
    await flushScannerStart();

    expect(onError).toHaveBeenCalledExactlyOnceWith('permission-denied');
  });

  it('shows the camera as starting until its first picture, and not once it is closed', async () => {
    const camera = document.getElementById('setup-qr-camera')!;
    const starting = () => camera.classList.contains('is-camera-starting');
    initGuestQrScanner({ isCurrent: () => true, onCode: vi.fn(), onError: vi.fn() });

    getUserMedia.mockResolvedValue(fakeCamera().stream);
    document.getElementById('btn-setup-qr-scan')?.click();
    expect(starting()).toBe(true);
    await runLayoutFrame();
    expect(starting()).toBe(true);
    document.getElementById('setup-qr-video')?.dispatchEvent(new Event('loadeddata'));
    await flushScannerStart();
    expect(starting()).toBe(false);

    stopGuestQrScanner();
    getUserMedia.mockReturnValue(new Promise(() => {}));
    document.getElementById('btn-setup-qr-scan')?.click();
    expect(starting()).toBe(true);
    document.getElementById('btn-setup-qr-close')?.click();
    expect(starting()).toBe(false);
  });

  it('keeps the spinner of a join that runs on while the camera closes', async () => {
    const button = document.getElementById('btn-setup-qr-scan') as HTMLButtonElement;
    button.innerHTML = '<span class="setup-qr-join-spinner is-paused"></span>';
    const spinner = button.querySelector<HTMLElement>('.setup-qr-join-spinner')!;
    mocks.decodeQr.mockReturnValueOnce({ data: 'https://musixquare.com/654321' });
    initGuestQrScanner({
      isCurrent: () => true,
      // As setupSetGuestJoinBusy does when the join starts.
      onCode: () => {
        button.disabled = true;
        setGuestQrScanBusy(button, true);
      },
      onError: vi.fn(),
    });

    await openScannerWithReadyCamera(fakeCamera());
    await waitForScannerFrame();
    runNextFrame(100);
    expect(spinner.classList.contains('is-paused')).toBe(true);
    await vi.waitFor(() => expect(button.hidden).toBe(false));
    expect(document.getElementById('setup-qr-camera')?.hidden).toBe(true);
    expect(button.getAttribute('aria-busy')).toBe('true');
    expect(spinner.classList.contains('is-paused')).toBe(false);

    // Another app in front of a running join closes no camera, nor its spinner.
    setVisibility('hidden');
    document.dispatchEvent(new Event('visibilitychange'));
    expect(button.getAttribute('aria-busy')).toBe('true');
  });

  it('keeps the guest join spinner paused while the camera scanner opens and closes', async () => {
    const button = document.getElementById('btn-setup-qr-scan') as HTMLButtonElement;
    button.innerHTML =
      '<span class="material-elastic-spinner setup-qr-join-spinner is-paused" aria-hidden="true"></span>';
    const spinner = button.querySelector<HTMLElement>('.setup-qr-join-spinner')!;
    const camera = fakeCamera();
    initGuestQrScanner({ isCurrent: () => true, onCode: vi.fn(), onError: vi.fn() });

    await openScannerWithReadyCamera(camera);
    expect(button.hidden).toBe(true);
    expect(button.getAttribute('aria-busy')).toBe('true');
    expect(spinner.classList.contains('is-paused')).toBe(true);

    stopGuestQrScanner();
    expect(button.hidden).toBe(false);
    expect(button.hasAttribute('aria-busy')).toBe(false);
    expect(spinner.classList.contains('is-paused')).toBe(true);
  });
});
