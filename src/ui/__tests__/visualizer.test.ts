/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { webKitStrokeRecorder } from './webkit-stroke-recorder.ts';

vi.mock('../../core/log.ts', () => ({
  log: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

vi.mock('../../core/events.ts', () => {
  type TestHandler = (...args: unknown[]) => unknown;
  const handlers = new Map<string, TestHandler[]>();
  const bus = {
    on: vi.fn((event: string, handler: TestHandler) => {
      if (!handlers.has(event)) handlers.set(event, []);
      handlers.get(event)!.push(handler);
      return () => {
        const fns = handlers.get(event);
        if (!fns) return;
        const idx = fns.indexOf(handler);
        if (idx >= 0) fns.splice(idx, 1);
      };
    }),
    emit: vi.fn((event: string, ...args: unknown[]) => {
      const fns = handlers.get(event) || [];
      fns.forEach((fn) => fn(...args));
    }),
    clear: vi.fn(() => handlers.clear()),
  };
  return {
    bus,
    createBusScope: vi.fn(() => {
      const cleanups: Array<() => void> = [];
      return {
        on: vi.fn((event: string, fn: TestHandler) => {
          cleanups.push(bus.on(event, fn));
        }),
        dispose: vi.fn(() => {
          for (const u of cleanups) u();
          cleanups.length = 0;
        }),
      };
    }),
  };
});

vi.mock('../../core/state.ts', () => {
  let state: Record<string, unknown> = {
    'playback.mode': null,
    'playback.activity': 'idle',
  };
  return {
    getState: vi.fn((path: string) => state[path]),
    setState: vi.fn((path: string, value: unknown) => {
      state[path] = value;
    }),
    resetState: vi.fn(() => {
      state = {
        'playback.mode': null,
        'playback.activity': 'idle',
      };
    }),
  };
});

vi.mock('../../audio/engine.ts', () => ({
  getAnalyser: vi.fn(() => null),
}));

vi.mock('../../core/timers.ts', () => ({
  setManagedTimer: vi.fn(),
  clearManagedTimer: vi.fn(),
}));

vi.mock('../../core/constants.ts', async (importOriginal) => {
  const actual = (await importOriginal()) as Record<string, unknown>;
  return { ...actual };
});

beforeEach(async () => {
  vi.useFakeTimers();
  // Resolve the hoisted mock queue before a second dynamic import can bypass it.
  const { resetState } = await import('../../core/state.ts');
  const { getAnalyser } = await import('../../audio/engine.ts');
  resetState();
  vi.mocked(getAnalyser).mockReturnValue(null);
  localStorage.clear();
  document.documentElement.setAttribute('data-theme', 'dark');
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    value: vi.fn(() => ({
      matches: false,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  });

  const wrapper = document.createElement('div');
  wrapper.className = 'vinyl-wrapper';
  Object.defineProperty(wrapper, 'clientWidth', { value: 240, configurable: true });
  Object.defineProperty(wrapper, 'clientHeight', { value: 240, configurable: true });
  document.body.appendChild(wrapper);
});

afterEach(async () => {
  // A lazy import a test starts but never awaits must settle here, not inside
  // the next test's own import wait.
  await vi.dynamicImportSettled();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  document.body.className = '';
  document.body.innerHTML = '';
  delete document.body.dataset.visualizerCovered;
  vi.doUnmock('../visualizer-spectrum.ts');
});

async function visibilityHarness(
  mode: 'circular' | 'spectrum',
  options: { hidden?: boolean; reduced?: boolean; deferLoad?: boolean } = {},
) {
  vi.resetModules();
  const { setState } = await import('../../core/state.ts');
  const { getAnalyser } = await import('../../audio/engine.ts');
  const { bus } = await import('../../core/events.ts');
  bus.clear();
  setState('playback.mode', 'file');
  setState('playback.activity', 'playing');
  localStorage.setItem('musixquare-viz-mode', mode);
  let size = options.hidden ? 0 : 240;
  let hidden = false;
  let reduced = options.reduced ?? false;
  let motionChange: (() => void) | undefined;
  vi.spyOn(document, 'hidden', 'get').mockImplementation(() => hidden);
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    value: vi.fn((query: string) => ({
      get matches() {
        return query.includes('reduced-motion') && reduced;
      },
      addEventListener: (_event: string, callback: () => void) => {
        if (query.includes('reduced-motion')) motionChange = callback;
      },
      removeEventListener: vi.fn(),
    })),
  });
  vi.stubGlobal('IntersectionObserver', undefined);
  vi.stubGlobal('devicePixelRatio', 1);
  const wrapper = document.querySelector<HTMLElement>('.vinyl-wrapper')!;
  Object.defineProperties(wrapper, {
    clientWidth: { configurable: true, get: () => size },
    clientHeight: { configurable: true, get: () => size },
  });
  const canvas = document.createElement('canvas');
  canvas.id = 'visualizerCanvas';
  wrapper.append(canvas);
  const ctx = {
    canvas,
    setTransform: vi.fn(),
    clearRect: vi.fn(),
    beginPath: vi.fn(),
    arc: vi.fn(),
    fill: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    quadraticCurveTo: vi.fn(),
    closePath: vi.fn(),
    stroke: vi.fn(),
    createLinearGradient: vi.fn(() => ({ addColorStop: vi.fn() })),
  };
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
    ctx as unknown as CanvasRenderingContext2D,
  );
  const analyser = {
    context: { sampleRate: 48000 },
    frequencyBinCount: 64,
    fftSize: 128,
    getFloatFrequencyData: vi.fn((data: Float32Array) => data.fill(-20)),
  };
  vi.mocked(getAnalyser).mockReturnValue(analyser as unknown as AnalyserNode);
  const pending = new Map<number, FrameRequestCallback>();
  let frameId = 0;
  let now = performance.now();
  vi.stubGlobal(
    'requestAnimationFrame',
    vi.fn((callback: FrameRequestCallback) => {
      pending.set(++frameId, callback);
      return frameId;
    }),
  );
  vi.stubGlobal(
    'cancelAnimationFrame',
    vi.fn((id: number) => pending.delete(id)),
  );
  let resize: ResizeObserverCallback | undefined;
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(callback: ResizeObserverCallback) {
        resize = callback;
      }
      observe() {}
      disconnect() {}
    },
  );
  const documentListeners = vi.spyOn(document, 'addEventListener');
  const mod = await import('../visualizer.ts');
  mod.initVisualizer();
  if (!options.deferLoad) await vi.dynamicImportSettled();
  await Promise.resolve();
  const visibility = documentListeners.mock.calls.findLast(
    ([event]) => event === 'visibilitychange',
  )![1] as EventListener;
  const cover = documentListeners.mock.calls.findLast(
    ([event]) => event === 'mxqr:visualizer-visibility',
  )![1] as EventListener;
  return {
    ctx,
    canvas,
    analyser,
    pending,
    bus,
    mod,
    step() {
      vi.advanceTimersByTime(17);
      now = performance.now();
      const callbacks = [...pending.values()];
      pending.clear();
      for (const callback of callbacks) callback(now);
    },
    setSize(next: number) {
      size = next;
      resize?.([], {} as ResizeObserver);
    },
    setCovered(next: boolean) {
      if (next) document.body.dataset.visualizerCovered = 'true';
      else delete document.body.dataset.visualizerCovered;
      cover(new Event('mxqr:visualizer-visibility'));
    },
    setHidden(next: boolean) {
      hidden = next;
      visibility(new Event('visibilitychange'));
    },
    setReduced(next: boolean) {
      reduced = next;
      motionChange?.();
    },
    setActivity(activity: 'playing' | 'paused') {
      setState('playback.activity', activity);
      bus.emit('state:playback.activity', activity, 'playback.activity');
    },
    replaceAnalyser() {
      const replacement = {
        ...analyser,
        getFloatFrequencyData: vi.fn((data: Float32Array) => data.fill(-60)),
      };
      vi.mocked(getAnalyser).mockReturnValue(replacement as unknown as AnalyserNode);
      bus.emit('audio:ready');
      return replacement;
    },
  };
}

function deferredSpectrum() {
  let release!: () => void;
  let reject!: (error: Error) => void;
  let finish!: () => void;
  const finished = new Promise<void>((resolve) => {
    finish = resolve;
  });
  const wait = new Promise<void>((resolve, fail) => {
    release = resolve;
    reject = fail;
  });
  const load = vi.fn(async () => {
    try {
      await wait;
      return await vi.importActual<typeof import('../visualizer-spectrum.ts')>(
        '../visualizer-spectrum.ts',
      );
    } finally {
      // Vitest's module-settled helper can observe an empty evaluator queue
      // while this asynchronous mock factory still awaits importActual.
      finish();
    }
  });
  vi.doMock('../visualizer-spectrum.ts', load);
  return { release, reject, load, finished };
}

/** Every failure of the spectrum renderer the visualizer reported, in order. */
function spectrumFailures(bus: { emit: unknown }): unknown[] {
  return vi
    .mocked(bus.emit as (...args: unknown[]) => void)
    .mock.calls.filter(
      ([event, feature]) =>
        event === 'app:lazy-feature-load-failed' && feature === 'visualizer-spectrum',
    )
    .map(([, , error]) => error);
}

/** An error and each cause below it, the error first. */
function causeChain(error: unknown): unknown[] {
  const chain: unknown[] = [];
  let current = error;
  while (current instanceof Error && !chain.includes(current)) {
    chain.push(current);
    current = current.cause;
  }
  return chain;
}

describe('Visualizer', () => {
  describe('runtime behavior', () => {
    it('rasterizes for the rendered desktop scale and clamps circular radii to the canvas', async () => {
      vi.resetModules();
      const { setState } = await import('../../core/state.ts');
      const { getAnalyser } = await import('../../audio/engine.ts');
      setState('playback.mode', 'file');
      setState('playback.activity', 'playing');

      const wrapper = document.querySelector<HTMLElement>('.vinyl-wrapper')!;
      Object.defineProperties(wrapper, {
        clientWidth: { value: 100, configurable: true },
        clientHeight: { value: 100, configurable: true },
      });
      wrapper.getBoundingClientRect = () =>
        ({
          width: 150,
          height: 150,
          top: 0,
          right: 150,
          bottom: 150,
          left: 0,
          x: 0,
          y: 0,
          toJSON: () => ({}),
        }) as DOMRect;
      vi.stubGlobal('devicePixelRatio', 2);

      const canvas = document.createElement('canvas');
      canvas.id = 'visualizerCanvas';
      document.body.appendChild(canvas);
      const ctx = {
        setTransform: vi.fn(),
        clearRect: vi.fn(),
        beginPath: vi.fn(),
        arc: vi.fn(),
        fill: vi.fn(),
        moveTo: vi.fn(),
        lineTo: vi.fn(),
        stroke: vi.fn(),
        createLinearGradient: vi.fn(() => ({ addColorStop: vi.fn() })),
      } as unknown as CanvasRenderingContext2D;
      vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx);
      vi.mocked(getAnalyser).mockReturnValue({
        context: { sampleRate: 48000 },
        frequencyBinCount: 16,
        getFloatFrequencyData: vi.fn((data: Float32Array) => data.fill(-20)),
      } as unknown as AnalyserNode);
      const frameCallbacks: FrameRequestCallback[] = [];
      vi.stubGlobal(
        'requestAnimationFrame',
        vi.fn((callback: FrameRequestCallback) => {
          frameCallbacks.push(callback);
          return frameCallbacks.length;
        }),
      );
      vi.stubGlobal('cancelAnimationFrame', vi.fn());

      const mod = await import('../visualizer.ts');
      mod.initVisualizer();
      await vi.dynamicImportSettled();
      for (let frame = 0; frame < 16; frame++) {
        frameCallbacks.shift()?.(frame * 16);
      }

      // DPR 2 x rendered body scale 1.5 reaches the guarded 3x backing ratio.
      expect(canvas.width).toBe(300);
      expect(canvas.height).toBe(300);
      expect(ctx.setTransform).toHaveBeenCalledWith(3, 0, 0, 3, 0, 0);

      const radii = vi.mocked(ctx.arc).mock.calls.map((call) => call[2]);
      expect(radii).toContain(49.5);
      expect(Math.max(...radii)).toBeLessThanOrEqual(49.5);
    });

    it.each([
      ['spectrum', 192],
      ['circular', 240],
    ] as const)(
      'draws the %s style at the width it is shown at inside a padded wrapper',
      async (mode, width) => {
        const canvasWidth = vi
          .spyOn(HTMLCanvasElement.prototype, 'clientWidth', 'get')
          // The narrow layouts pad the wrapper by 24px a side around the spectrum only.
          .mockReturnValue(192);
        const { canvas } = await visibilityHarness(mode);
        expect(canvas.width).toBe(width);
        expect(canvas.height).toBe(240);
        canvasWidth.mockRestore();
      },
    );

    it('resizes through both observed wrapper and visual viewport callbacks', async () => {
      vi.resetModules();
      const { setState } = await import('../../core/state.ts');
      const { getAnalyser } = await import('../../audio/engine.ts');
      const { setManagedTimer } = await import('../../core/timers.ts');
      setState('playback.mode', 'file');
      setState('playback.activity', 'playing');

      let logicalSize = 240;
      const wrapper = document.querySelector<HTMLElement>('.vinyl-wrapper')!;
      Object.defineProperties(wrapper, {
        clientWidth: { get: () => logicalSize, configurable: true },
        clientHeight: { get: () => logicalSize, configurable: true },
      });
      wrapper.getBoundingClientRect = () =>
        ({
          width: logicalSize,
          height: logicalSize,
          top: 0,
          right: logicalSize,
          bottom: logicalSize,
          left: 0,
          x: 0,
          y: 0,
          toJSON: () => ({}),
        }) as DOMRect;

      const resizeCallbacks: {
        observed?: ResizeObserverCallback;
        viewport?: EventListener;
      } = {};
      const observe = vi.fn();
      class ResizeObserverMock {
        constructor(callback: ResizeObserverCallback) {
          resizeCallbacks.observed = callback;
        }
        observe = observe;
        disconnect = vi.fn();
        unobserve = vi.fn();
      }
      vi.stubGlobal('ResizeObserver', ResizeObserverMock);

      const visualViewport = {
        addEventListener: vi.fn((type: string, listener: EventListener) => {
          if (type === 'resize') resizeCallbacks.viewport = listener;
        }),
        removeEventListener: vi.fn(),
      };
      vi.stubGlobal('visualViewport', visualViewport);

      const canvas = document.createElement('canvas');
      canvas.id = 'visualizerCanvas';
      document.body.appendChild(canvas);
      const ctx = {
        setTransform: vi.fn(),
        clearRect: vi.fn(),
        beginPath: vi.fn(),
        arc: vi.fn(),
        fill: vi.fn(),
        moveTo: vi.fn(),
        lineTo: vi.fn(),
        stroke: vi.fn(),
        createLinearGradient: vi.fn(() => ({ addColorStop: vi.fn() })),
      } as unknown as CanvasRenderingContext2D;
      vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx);
      vi.mocked(getAnalyser).mockReturnValue({
        context: { sampleRate: 48000 },
        frequencyBinCount: 16,
        getFloatFrequencyData: vi.fn((data: Float32Array) => data.fill(-20)),
      } as unknown as AnalyserNode);
      vi.stubGlobal(
        'requestAnimationFrame',
        vi.fn(() => 1),
      );
      const cancelAnimationFrame = vi.fn();
      vi.stubGlobal('cancelAnimationFrame', cancelAnimationFrame);

      const mod = await import('../visualizer.ts');
      mod.initVisualizer();
      await vi.dynamicImportSettled();

      expect(observe).toHaveBeenCalledWith(wrapper);
      expect(visualViewport.addEventListener).toHaveBeenCalledWith('resize', expect.any(Function));

      logicalSize = 320;
      expect(resizeCallbacks.observed).toBeDefined();
      resizeCallbacks.observed?.([], {} as ResizeObserver);
      expect(canvas.width).toBe(320);
      expect(cancelAnimationFrame).toHaveBeenCalled();

      logicalSize = 360;
      expect(resizeCallbacks.viewport).toBeDefined();
      resizeCallbacks.viewport?.(new Event('resize'));
      expect(canvas.width).toBe(360);
      expect(setManagedTimer).toHaveBeenCalledWith('viz-resize', expect.any(Function), 100);
    });

    it.each(['circular', 'spectrum'] as const)(
      'keeps the active %s drawing on unchanged layout signals but still handles DPR changes',
      async (mode) => {
        vi.resetModules();
        localStorage.setItem('musixquare-viz-mode', mode);
        const { setState } = await import('../../core/state.ts');
        const { getAnalyser } = await import('../../audio/engine.ts');
        const { setManagedTimer } = await import('../../core/timers.ts');
        setState('playback.mode', 'file');
        setState('playback.activity', 'playing');
        vi.stubGlobal('devicePixelRatio', 1);
        let size = 240;
        const wrapper = document.querySelector<HTMLElement>('.vinyl-wrapper')!;
        Object.defineProperties(wrapper, {
          clientWidth: { get: () => size, configurable: true },
          clientHeight: { get: () => size, configurable: true },
        });
        const canvas = document.createElement('canvas');
        canvas.id = 'visualizerCanvas';
        wrapper.appendChild(canvas);
        const ctx = {
          setTransform: vi.fn(),
          clearRect: vi.fn(),
          beginPath: vi.fn(),
          arc: vi.fn(),
          fill: vi.fn(),
          moveTo: vi.fn(),
          lineTo: vi.fn(),
          quadraticCurveTo: vi.fn(),
          closePath: vi.fn(),
          stroke: vi.fn(),
          createLinearGradient: vi.fn(() => ({ addColorStop: vi.fn() })),
        } as unknown as CanvasRenderingContext2D;
        vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx);
        const analyser = {
          context: { sampleRate: 48000 },
          frequencyBinCount: 64,
          smoothingTimeConstant: 0.8,
          getFloatFrequencyData: vi.fn((data: Float32Array) => data.fill(-20)),
        } as unknown as AnalyserNode;
        vi.mocked(getAnalyser).mockReturnValue(analyser);
        const frames: FrameRequestCallback[] = [];
        let frameId = 0;
        vi.stubGlobal(
          'requestAnimationFrame',
          vi.fn((callback: FrameRequestCallback) => {
            frames.push(callback);
            return ++frameId;
          }),
        );
        const cancelFrame = vi.fn();
        vi.stubGlobal('cancelAnimationFrame', cancelFrame);
        const windowListeners = vi.spyOn(window, 'addEventListener');
        const viewportListeners = vi.fn();
        vi.stubGlobal('visualViewport', { addEventListener: viewportListeners });
        let observer: ResizeObserverCallback | undefined;
        vi.stubGlobal(
          'ResizeObserver',
          class {
            constructor(callback: ResizeObserverCallback) {
              observer = callback;
            }
            observe() {}
            disconnect() {}
          },
        );
        const mod = await import('../visualizer.ts');
        mod.initVisualizer();
        await vi.dynamicImportSettled();
        for (let frame = 0; frame < 4; frame++) frames.shift()?.(frame * 16);
        expect(ctx.fill).toHaveBeenCalled();
        const windowResize = windowListeners.mock.calls.findLast(
          ([type]) => type === 'resize',
        )![1] as EventListener;
        const viewportResize = viewportListeners.mock.calls.find(
          ([type]) => type === 'resize',
        )![1] as EventListener;
        cancelFrame.mockClear();
        vi.mocked(setManagedTimer).mockClear();
        vi.mocked(ctx.clearRect).mockClear();
        for (const signal of [
          () => windowResize(new Event('resize')),
          () => viewportResize(new Event('resize')),
          () => observer?.([], {} as ResizeObserver),
        ])
          signal();
        expect(cancelFrame).not.toHaveBeenCalled();
        expect(setManagedTimer).not.toHaveBeenCalled();
        expect(ctx.clearRect).not.toHaveBeenCalled();
        frames.shift()?.(64);
        expect(ctx.clearRect).toHaveBeenCalled();
        expect(analyser.smoothingTimeConstant).toBe(0);

        // Same backing dimensions do not imply the same logical coordinates.
        size = 120;
        vi.stubGlobal('devicePixelRatio', 2);
        windowResize(new Event('resize'));
        expect(canvas.width).toBe(240);
        expect(canvas.height).toBe(240);
        expect(ctx.setTransform).toHaveBeenLastCalledWith(2, 0, 0, 2, 0, 0);
        expect(cancelFrame).toHaveBeenCalled();
        expect(setManagedTimer).toHaveBeenCalledWith('viz-resize', expect.any(Function), 100);
      },
    );

    it('keeps canvas geometry finite when the analyser returns NaN', async () => {
      vi.resetModules();
      const { setState } = await import('../../core/state.ts');
      const { getAnalyser } = await import('../../audio/engine.ts');
      setState('playback.mode', 'file');
      setState('playback.activity', 'playing');

      const canvas = document.createElement('canvas');
      canvas.id = 'visualizerCanvas';
      document.body.appendChild(canvas);
      const ctx = {
        setTransform: vi.fn(),
        scale: vi.fn(),
        clearRect: vi.fn(),
        beginPath: vi.fn(),
        arc: vi.fn(),
        fill: vi.fn(),
        moveTo: vi.fn(),
        lineTo: vi.fn(),
        stroke: vi.fn(),
        createLinearGradient: vi.fn(() => ({ addColorStop: vi.fn() })),
      } as unknown as CanvasRenderingContext2D;
      vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx);
      vi.mocked(getAnalyser).mockReturnValue({
        context: { sampleRate: 48000 },
        frequencyBinCount: 16,
        getFloatFrequencyData: vi.fn((data: Float32Array) => data.fill(Number.NaN)),
      } as unknown as AnalyserNode);
      vi.stubGlobal(
        'requestAnimationFrame',
        vi.fn(() => 1),
      );
      vi.stubGlobal('cancelAnimationFrame', vi.fn());

      const mod = await import('../visualizer.ts');
      mod.initVisualizer();
      await vi.dynamicImportSettled();

      expect(ctx.arc).toHaveBeenCalled();
      for (const call of vi.mocked(ctx.arc).mock.calls) {
        expect(call.every((value) => typeof value !== 'number' || Number.isFinite(value))).toBe(
          true,
        );
      }
    });

    it('hydrates persisted spectrum mode before drawing the initial resting frame', async () => {
      vi.resetModules();
      localStorage.setItem('musixquare-viz-mode', 'spectrum');

      const restingCanvas = document.createElement('canvas');
      restingCanvas.id = 'visualizerCanvas';
      document.body.appendChild(restingCanvas);

      const ctx = {
        setTransform: vi.fn(),
        scale: vi.fn(),
        clearRect: vi.fn(),
        beginPath: vi.fn(),
        arc: vi.fn(),
        fill: vi.fn(),
        moveTo: vi.fn(),
        lineTo: vi.fn(),
        stroke: vi.fn(),
        createLinearGradient: vi.fn(() => ({ addColorStop: vi.fn() })),
      } as unknown as CanvasRenderingContext2D;
      vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx);

      const mod = await import('../visualizer.ts');
      mod.initVisualizer();
      await vi.dynamicImportSettled();

      expect(document.body.classList.contains('viz-spectrum')).toBe(true);
      expect(document.body.classList.contains('viz-circular')).toBe(false);
      expect(ctx.lineTo).toHaveBeenCalled();
      expect(ctx.arc).not.toHaveBeenCalled();
    });

    it('toggles and persists the mode from click and keyboard activation without duplicate bindings', async () => {
      vi.resetModules();

      const restingCanvas = document.createElement('canvas');
      restingCanvas.id = 'visualizerCanvas';
      document.body.appendChild(restingCanvas);
      const modeLabel = document.createElement('span');
      modeLabel.id = 'visualizer-current-mode';
      document.body.appendChild(modeLabel);

      const ctx = {
        setTransform: vi.fn(),
        scale: vi.fn(),
        clearRect: vi.fn(),
        beginPath: vi.fn(),
        arc: vi.fn(),
        fill: vi.fn(),
        moveTo: vi.fn(),
        lineTo: vi.fn(),
        stroke: vi.fn(),
        createLinearGradient: vi.fn(() => ({ addColorStop: vi.fn() })),
      } as unknown as CanvasRenderingContext2D;
      vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx);

      const mod = await import('../visualizer.ts');
      mod.initVisualizer();
      await vi.dynamicImportSettled();
      mod.initVisualizer();
      await vi.dynamicImportSettled();

      restingCanvas.click();

      expect(document.body.classList.contains('viz-spectrum')).toBe(true);
      // The name carries the mode, so a press cycles it without aria-pressed.
      expect(restingCanvas.hasAttribute('aria-pressed')).toBe(false);
      expect(restingCanvas.dataset.visualizerMode).toBe('spectrum');
      expect(modeLabel.getAttribute('data-i18n')).toBe('player.visualizer_spectrum');
      expect(localStorage.getItem('musixquare-viz-mode')).toBe('spectrum');

      const space = new KeyboardEvent('keydown', {
        key: ' ',
        bubbles: true,
        cancelable: true,
      });
      restingCanvas.dispatchEvent(space);

      expect(space.defaultPrevented).toBe(true);
      expect(document.body.classList.contains('viz-circular')).toBe(true);
      expect(restingCanvas.hasAttribute('aria-pressed')).toBe(false);
      expect(modeLabel.getAttribute('data-i18n')).toBe('player.visualizer_circular');
      expect(localStorage.getItem('musixquare-viz-mode')).toBe('circular');

      restingCanvas.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }),
      );
      expect(document.body.classList.contains('viz-spectrum')).toBe(true);
      expect(localStorage.getItem('musixquare-viz-mode')).toBe('spectrum');
    });

    it.each(['circular', 'spectrum', null] as const)(
      'locks demo presentation and restores the %s app preference after the exit curtain',
      async (preference) => {
        vi.resetModules();
        if (preference) localStorage.setItem('musixquare-viz-mode', preference);
        const { setState } = await import('../../core/state.ts');
        const { bus } = await import('../../core/events.ts');
        setState('demo.active', true);

        const restingCanvas = document.createElement('canvas');
        restingCanvas.id = 'visualizerCanvas';
        document.body.appendChild(restingCanvas);
        const ctx = {
          setTransform: vi.fn(),
          scale: vi.fn(),
          clearRect: vi.fn(),
          beginPath: vi.fn(),
          arc: vi.fn(),
          fill: vi.fn(),
          moveTo: vi.fn(),
          lineTo: vi.fn(),
          stroke: vi.fn(),
          createLinearGradient: vi.fn(() => ({ addColorStop: vi.fn() })),
        } as unknown as CanvasRenderingContext2D;
        vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx);

        const mod = await import('../visualizer.ts');
        mod.initVisualizer();
        await vi.dynamicImportSettled();
        mod.initVisualizer();
        await vi.dynamicImportSettled();
        expect(document.body.classList.contains('viz-spectrum')).toBe(true);
        expect(restingCanvas.getAttribute('role')).toBe('img');
        expect(restingCanvas.getAttribute('tabindex')).toBe('-1');
        expect(restingCanvas.hasAttribute('aria-pressed')).toBe(false);
        expect(restingCanvas.hasAttribute('aria-describedby')).toBe(false);
        restingCanvas.click();
        for (const key of ['Enter', ' ']) {
          restingCanvas.dispatchEvent(new KeyboardEvent('keydown', { key, cancelable: true }));
        }

        expect(document.body.classList.contains('viz-spectrum')).toBe(true);
        expect(localStorage.getItem('musixquare-viz-mode')).toBe(preference);

        // Runtime has exited, but the demo is still visible while its curtain closes.
        document.body.classList.add('mode-demo');
        setState('demo.active', false);
        bus.emit('state:demo.active', false, 'demo.active');
        restingCanvas.click();
        expect(document.body.classList.contains('viz-spectrum')).toBe(true);
        expect(restingCanvas.getAttribute('role')).toBe('img');
        expect(localStorage.getItem('musixquare-viz-mode')).toBe(preference);

        document.body.classList.remove('mode-demo');
        bus.emit('visualizer:refresh-presentation');
        expect(restingCanvas.dataset.visualizerMode).toBe(preference ?? 'circular');
        expect(restingCanvas.getAttribute('role')).toBe('button');
        expect(restingCanvas.getAttribute('tabindex')).toBe('0');
        expect(restingCanvas.hasAttribute('aria-pressed')).toBe(false);
        expect(restingCanvas.getAttribute('aria-describedby')).toBe('visualizer-mode-hint');
        expect(localStorage.getItem('musixquare-viz-mode')).toBe(preference);
      },
    );

    it('remembers the app choice through demo and reinitialization when storage is unavailable', async () => {
      vi.resetModules();
      localStorage.setItem('musixquare-viz-mode', 'circular');

      const restingCanvas = document.createElement('canvas');
      restingCanvas.id = 'visualizerCanvas';
      document.body.appendChild(restingCanvas);

      const ctx = {
        setTransform: vi.fn(),
        scale: vi.fn(),
        clearRect: vi.fn(),
        beginPath: vi.fn(),
        arc: vi.fn(),
        fill: vi.fn(),
        moveTo: vi.fn(),
        lineTo: vi.fn(),
        stroke: vi.fn(),
        createLinearGradient: vi.fn(() => ({ addColorStop: vi.fn() })),
      } as unknown as CanvasRenderingContext2D;
      vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx);

      const [{ bus }, mod] = await Promise.all([
        import('../../core/events.ts'),
        import('../visualizer.ts'),
      ]);
      const { setState } = await import('../../core/state.ts');
      vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
        throw new Error('Storage unavailable');
      });
      mod.initVisualizer();
      await vi.dynamicImportSettled();
      restingCanvas.click();
      expect(restingCanvas.dataset.visualizerMode).toBe('spectrum');
      restingCanvas.click();
      expect(restingCanvas.dataset.visualizerMode).toBe('circular');
      vi.mocked(ctx.arc).mockClear();
      vi.mocked(ctx.lineTo).mockClear();

      setState('demo.active', true);
      bus.emit('state:demo.active', true, 'demo.active');

      expect(document.body.classList.contains('viz-spectrum')).toBe(true);
      expect(document.body.classList.contains('viz-circular')).toBe(false);
      expect(ctx.lineTo).toHaveBeenCalled();
      expect(ctx.arc).not.toHaveBeenCalled();
      expect(localStorage.getItem('musixquare-viz-mode')).toBe('circular');

      mod.initVisualizer();
      await vi.dynamicImportSettled();
      setState('demo.active', false);
      bus.emit('state:demo.active', false, 'demo.active');
      expect(restingCanvas.dataset.visualizerMode).toBe('circular');
      restingCanvas.click();
      expect(restingCanvas.dataset.visualizerMode).toBe('spectrum');
      setState('demo.active', true);
      bus.emit('state:demo.active', true, 'demo.active');
      mod.initVisualizer();
      await vi.dynamicImportSettled();
      setState('demo.active', false);
      bus.emit('state:demo.active', false, 'demo.active');
      expect(restingCanvas.dataset.visualizerMode).toBe('spectrum');
      expect(localStorage.getItem('musixquare-viz-mode')).toBe('circular');
    });

    it('applies the initial paused playback activity through the visualizer subscription', async () => {
      vi.resetModules();
      const { setState } = await import('../../core/state.ts');
      setState('playback.mode', 'file');
      setState('playback.activity', 'paused');

      const restingCanvas = document.createElement('canvas');
      restingCanvas.id = 'visualizerCanvas';
      document.body.appendChild(restingCanvas);

      const ctx = {
        setTransform: vi.fn(),
        scale: vi.fn(),
        clearRect: vi.fn(),
        beginPath: vi.fn(),
        arc: vi.fn(),
        fill: vi.fn(),
        moveTo: vi.fn(),
        lineTo: vi.fn(),
        stroke: vi.fn(),
        createLinearGradient: vi.fn(() => ({ addColorStop: vi.fn() })),
      } as unknown as CanvasRenderingContext2D;
      vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx);

      const mod = await import('../visualizer.ts');
      mod.initVisualizer();
      await vi.dynamicImportSettled();

      expect(ctx.arc).toHaveBeenCalled();
    });

    it('keeps the paused spectrum grid neutral after a circular round trip on the WebKit GPU recorder', async () => {
      vi.resetModules();
      const { setState } = await import('../../core/state.ts');
      setState('playback.mode', 'file');
      setState('playback.activity', 'paused');
      localStorage.setItem('musixquare-viz-mode', 'spectrum');

      const restingCanvas = document.createElement('canvas');
      restingCanvas.id = 'visualizerCanvas';
      document.querySelector('.vinyl-wrapper')!.append(restingCanvas);
      const { ctx, painted } = webKitStrokeRecorder(restingCanvas);
      vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx);

      const mod = await import('../visualizer.ts');
      mod.initVisualizer();
      await vi.dynamicImportSettled();
      restingCanvas.click();
      painted.length = 0;
      restingCanvas.click();
      await vi.dynamicImportSettled();

      expect(restingCanvas.dataset.visualizerMode).toBe('spectrum');
      const frames = painted.length / 4;
      expect(frames).toBeGreaterThanOrEqual(2);
      const restingFrame = [
        expect.any(Object),
        expect.any(Object),
        expect.any(Object),
        'rgba(59, 130, 246, 0.38)',
      ];
      expect(painted).toEqual(Array.from({ length: frames }, () => restingFrame).flat());
    });

    it('settles a cached circular frame before drawing the final resting frame', async () => {
      vi.resetModules();
      const { setState } = await import('../../core/state.ts');
      const { getAnalyser } = await import('../../audio/engine.ts');
      setState('playback.mode', 'file');
      setState('playback.activity', 'playing');

      const restingCanvas = document.createElement('canvas');
      restingCanvas.id = 'visualizerCanvas';
      document.body.appendChild(restingCanvas);

      const ctx = {
        setTransform: vi.fn(),
        scale: vi.fn(),
        clearRect: vi.fn(),
        beginPath: vi.fn(),
        arc: vi.fn(),
        fill: vi.fn(),
        lineTo: vi.fn(),
        moveTo: vi.fn(),
        stroke: vi.fn(),
        createLinearGradient: vi.fn(() => ({ addColorStop: vi.fn() })),
      } as unknown as CanvasRenderingContext2D;
      vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx);

      const analyser = {
        context: { sampleRate: 48000 },
        frequencyBinCount: 16,
        getFloatFrequencyData: vi.fn((data: Float32Array) => data.fill(-20)),
      } as unknown as AnalyserNode;
      vi.mocked(getAnalyser).mockReturnValue(analyser);

      const rafCallbacks: FrameRequestCallback[] = [];
      const requestAnimationFrameMock = vi.fn((cb: FrameRequestCallback) => {
        rafCallbacks.push(cb);
        return rafCallbacks.length;
      });
      vi.stubGlobal('requestAnimationFrame', requestAnimationFrameMock);
      vi.stubGlobal('cancelAnimationFrame', vi.fn());

      const { bus } = await import('../../core/events.ts');
      bus.clear();
      const mod = await import('../visualizer.ts');
      mod.initVisualizer();
      await vi.dynamicImportSettled();

      vi.mocked(ctx.arc).mockClear();
      requestAnimationFrameMock.mockClear();
      rafCallbacks.length = 0;

      bus.emit('visualizer:fade-out');

      expect(requestAnimationFrameMock).toHaveBeenCalledTimes(1);
      rafCallbacks[0](performance.now() + 200);
      expect(ctx.arc).toHaveBeenCalled();
    });

    it('keeps spectrum at rest while warming up a fresh analyser start', async () => {
      vi.resetModules();
      localStorage.setItem('musixquare-viz-mode', 'spectrum');

      const { setState } = await import('../../core/state.ts');
      const { getAnalyser } = await import('../../audio/engine.ts');
      setState('playback.mode', 'file');
      setState('playback.activity', 'playing');

      const restingCanvas = document.createElement('canvas');
      restingCanvas.id = 'visualizerCanvas';
      document.body.appendChild(restingCanvas);

      const ctx = {
        setTransform: vi.fn(),
        scale: vi.fn(),
        clearRect: vi.fn(),
        beginPath: vi.fn(),
        arc: vi.fn(),
        fill: vi.fn(),
        lineTo: vi.fn(),
        moveTo: vi.fn(),
        quadraticCurveTo: vi.fn(),
        closePath: vi.fn(),
        stroke: vi.fn(),
        createLinearGradient: vi.fn(() => ({ addColorStop: vi.fn() })),
      } as unknown as CanvasRenderingContext2D;
      vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx);

      const analyser = {
        context: { sampleRate: 48000 },
        frequencyBinCount: 64,
        smoothingTimeConstant: 0.8,
        getFloatFrequencyData: vi.fn((data: Float32Array) => data.fill(-20)),
      } as unknown as AnalyserNode;
      vi.mocked(getAnalyser).mockReturnValue(analyser);

      const rafCallbacks: FrameRequestCallback[] = [];
      const requestAnimationFrameMock = vi.fn((cb: FrameRequestCallback) => {
        rafCallbacks.push(cb);
        return rafCallbacks.length;
      });
      vi.stubGlobal('requestAnimationFrame', requestAnimationFrameMock);
      vi.stubGlobal('cancelAnimationFrame', vi.fn());

      const mod = await import('../visualizer.ts');
      mod.initVisualizer();
      await vi.dynamicImportSettled();

      expect(ctx.fill).not.toHaveBeenCalled();
      expect(analyser.smoothingTimeConstant).toBe(0);

      for (const cb of [...rafCallbacks]) {
        cb(performance.now() + 16);
      }

      expect(ctx.fill).not.toHaveBeenCalled();
      expect(analyser.smoothingTimeConstant).toBe(0);

      rafCallbacks.at(-1)?.(performance.now() + 34);

      expect(ctx.fill).toHaveBeenCalled();
    });
  });

  describe('visibility and motion lifecycle', () => {
    it.each(['circular', 'spectrum'] as const)(
      'does not start %s while hidden and wakes at its real size',
      async (mode) => {
        const h = await visibilityHarness(mode, { hidden: true });
        expect(h.pending.size).toBe(0);
        expect(h.analyser.getFloatFrequencyData).not.toHaveBeenCalled();
        h.mod.startVisualizer();
        expect(h.pending.size).toBe(0);
        h.setSize(240);
        h.step();
        h.step();
        h.step();
        expect(h.canvas.width).toBe(240);
        expect(h.canvas.height).toBe(240);
        expect(h.analyser.getFloatFrequencyData).toHaveBeenCalled();
        expect(h.ctx.fill).toHaveBeenCalled();
        expect(h.pending.size).toBe(1);
      },
    );

    it.each(['cover', 'zero-size', 'document'] as const)(
      'resumes the existing spectrum after %s without a new warmup',
      async (boundary) => {
        const h = await visibilityHarness('spectrum');
        h.step();
        h.step();
        h.step();
        expect(h.ctx.quadraticCurveTo).toHaveBeenCalled();
        const change = (hide: boolean) => {
          if (boundary === 'cover') h.setCovered(hide);
          else if (boundary === 'zero-size') h.setSize(hide ? 0 : 240);
          else h.setHidden(hide);
        };
        change(true);
        h.analyser.getFloatFrequencyData.mockClear();
        h.ctx.quadraticCurveTo.mockClear();
        expect(h.pending.size).toBe(0);
        h.mod.startVisualizer();
        h.step();
        expect(h.analyser.getFloatFrequencyData).not.toHaveBeenCalled();
        expect(h.ctx.quadraticCurveTo).not.toHaveBeenCalled();
        change(false);
        expect(h.pending.size).toBe(1);
        h.step();
        // A restarted spectrum would draw only its resting line for 33 ms.
        expect(h.ctx.quadraticCurveTo).toHaveBeenCalled();
        expect(h.pending.size).toBe(1);
      },
    );

    it.each(['circular', 'spectrum'] as const)(
      'keeps a deliberately paused %s frame through visibility changes',
      async (mode) => {
        const h = await visibilityHarness(mode);
        h.step();
        h.step();
        h.step();
        const arcs = h.ctx.arc.mock.calls.slice(-2);
        h.bus.emit('visualizer:hold-frame');
        h.setActivity('paused');
        expect(h.pending.size).toBe(0);
        h.analyser.getFloatFrequencyData.mockClear();
        h.ctx.arc.mockClear();
        h.ctx.quadraticCurveTo.mockClear();
        h.setCovered(true);
        h.setSize(0);
        h.setSize(240);
        h.setCovered(false);
        expect(h.pending.size).toBe(0);
        expect(h.analyser.getFloatFrequencyData).not.toHaveBeenCalled();
        if (mode === 'circular') expect(h.ctx.arc.mock.calls.slice(-2)).toEqual(arcs);
        else expect(h.ctx.quadraticCurveTo).toHaveBeenCalled();
      },
    );

    it.each(['circular', 'spectrum'] as const)(
      'keeps %s static under reduced motion and resumes when disabled',
      async (mode) => {
        const h = await visibilityHarness(mode, { reduced: true });
        expect(h.pending.size).toBe(0);
        expect(h.analyser.getFloatFrequencyData).not.toHaveBeenCalled();
        h.setReduced(false);
        await Promise.resolve();
        h.step();
        h.step();
        h.step();
        expect(h.ctx.fill).toHaveBeenCalled();
        expect(h.pending.size).toBe(1);
        h.setReduced(true);
        h.analyser.getFloatFrequencyData.mockClear();
        h.step();
        expect(h.pending.size).toBe(0);
        expect(h.analyser.getFloatFrequencyData).not.toHaveBeenCalled();
        h.setReduced(false);
        h.step();
        expect(h.pending.size).toBe(1);
      },
    );

    it('replaces a suspended analyser without resuming the previous source closure', async () => {
      const h = await visibilityHarness('spectrum');
      h.step();
      h.step();
      h.step();
      h.setCovered(true);
      const replacement = h.replaceAnalyser();
      h.analyser.getFloatFrequencyData.mockClear();
      expect(replacement.getFloatFrequencyData).not.toHaveBeenCalled();
      expect(h.pending.size).toBe(0);
      h.setCovered(false);
      h.step();
      h.step();
      h.step();
      expect(replacement.getFloatFrequencyData).toHaveBeenCalled();
      expect(h.analyser.getFloatFrequencyData).not.toHaveBeenCalled();
      expect(h.pending.size).toBe(1);
    });
  });

  describe('lazy spectrum renderer', () => {
    it('does not request the optional renderer during default circular startup', async () => {
      const deferred = deferredSpectrum();
      const h = await visibilityHarness('circular', { deferLoad: true });
      await Promise.resolve();
      expect(deferred.load).not.toHaveBeenCalled();
      expect(h.pending.size).toBe(1);
      expect(h.ctx.arc).toHaveBeenCalled();
      deferred.release();
    });

    it('presents the spectrum control and resting line immediately and fences a later mode change', async () => {
      const deferred = deferredSpectrum();
      const h = await visibilityHarness('spectrum', { deferLoad: true });
      expect(h.canvas.getAttribute('data-visualizer-mode')).toBe('spectrum');
      expect(h.canvas.hasAttribute('aria-pressed')).toBe(false);
      expect(h.ctx.stroke).toHaveBeenCalled();
      expect(h.analyser.getFloatFrequencyData).not.toHaveBeenCalled();
      expect(h.pending.size).toBe(0);
      h.canvas.click();
      expect(h.canvas.getAttribute('data-visualizer-mode')).toBe('circular');
      deferred.release();
      await deferred.finished;
      await vi.dynamicImportSettled();
      h.step();
      expect(h.ctx.quadraticCurveTo).not.toHaveBeenCalled();
      expect(h.ctx.arc).toHaveBeenCalled();
      expect(h.pending.size).toBe(1);
    });

    it('does not turn a pause during loading back into playback and reuses the loaded renderer', async () => {
      const deferred = deferredSpectrum();
      const h = await visibilityHarness('spectrum', { deferLoad: true });
      h.bus.emit('visualizer:hold-frame');
      h.setActivity('paused');
      deferred.release();
      await deferred.finished;
      await vi.dynamicImportSettled();
      expect(h.analyser.getFloatFrequencyData).not.toHaveBeenCalled();
      expect(h.pending.size).toBe(0);
      h.setActivity('playing');
      h.step();
      h.step();
      h.step();
      expect(h.ctx.quadraticCurveTo).toHaveBeenCalled();
      expect(h.pending.size).toBe(1);
      h.canvas.click();
      await Promise.resolve();
      h.canvas.click();
      expect(h.pending.size).toBe(1);
      expect(deferred.load).toHaveBeenCalledTimes(1);
    });

    it('uses the current analyser and keeps the visibility gate when loading resolves', async () => {
      const deferred = deferredSpectrum();
      const h = await visibilityHarness('spectrum', { deferLoad: true });
      h.setCovered(true);
      const replacement = h.replaceAnalyser();
      deferred.release();
      await deferred.finished;
      await vi.dynamicImportSettled();
      expect(h.pending.size).toBe(0);
      expect(replacement.getFloatFrequencyData).not.toHaveBeenCalled();
      h.setCovered(false);
      h.step();
      h.step();
      h.step();
      expect(replacement.getFloatFrequencyData).toHaveBeenCalled();
      expect(h.analyser.getFloatFrequencyData).not.toHaveBeenCalled();
      expect(h.pending.size).toBe(1);
    });

    /** Fails the first `failures` loads of the renderer, then gives the real one. */
    async function failingSpectrum(failures: number) {
      const { bus } = await import('../../core/events.ts');
      vi.mocked(bus.emit).mockClear();
      const load = vi.fn(() => {
        if (load.mock.calls.length <= failures)
          throw new TypeError('Failed to fetch dynamically imported module');
        return vi.importActual<typeof import('../visualizer-spectrum.ts')>(
          '../visualizer-spectrum.ts',
        );
      });
      vi.doMock('../visualizer-spectrum.ts', load);
      return load;
    }

    it('shows the circle when the remembered spectrum cannot be loaded, and asks for nothing at later starts', async () => {
      const load = await failingSpectrum(Infinity);
      const h = await visibilityHarness('spectrum');
      await vi.waitFor(() =>
        expect(h.canvas.getAttribute('data-visualizer-mode')).toBe('circular'),
      );
      expect(document.body.classList.contains('viz-circular')).toBe(true);
      expect(h.pending.size).toBe(1);
      h.step();
      expect(h.ctx.arc).toHaveBeenCalled();

      for (let start = 0; start < 3; start++) {
        h.setActivity('paused');
        h.setActivity('playing');
        h.bus.emit('visualizer:start');
        h.mod.startVisualizer();
        h.bus.emit('visualizer:refresh-presentation');
        await vi.dynamicImportSettled();
      }
      expect(h.canvas.getAttribute('data-visualizer-mode')).toBe('circular');
      expect(spectrumFailures(h.bus)).toHaveLength(0);
      expect(load).toHaveBeenCalledTimes(1);
      // The next visit tries the remembered spectrum again.
      expect(localStorage.getItem('musixquare-viz-mode')).toBe('spectrum');
    });

    it('loads the spectrum again when the person picks it after a failure', async () => {
      const load = await failingSpectrum(1);
      const h = await visibilityHarness('spectrum');
      await vi.waitFor(() =>
        expect(h.canvas.getAttribute('data-visualizer-mode')).toBe('circular'),
      );

      h.canvas.click();
      expect(h.canvas.getAttribute('data-visualizer-mode')).toBe('spectrum');
      await vi.waitFor(() => {
        h.step();
        expect(h.ctx.quadraticCurveTo).toHaveBeenCalled();
      });
      expect(load).toHaveBeenCalledTimes(2);
      expect(spectrumFailures(h.bus)).toHaveLength(0);
    });

    it('reports a picked spectrum that cannot be loaded once for each pick', async () => {
      const load = await failingSpectrum(Infinity);
      const h = await visibilityHarness('circular');
      for (const pick of [1, 2]) {
        h.canvas.click();
        await vi.waitFor(() => expect(spectrumFailures(h.bus)).toHaveLength(pick));
        expect(h.canvas.getAttribute('data-visualizer-mode')).toBe('circular');
        h.mod.startVisualizer();
        await vi.dynamicImportSettled();
        expect(spectrumFailures(h.bus)).toHaveLength(pick);
        expect(load).toHaveBeenCalledTimes(pick);
      }
      // The import's own error stays the root of the report, whatever wraps it.
      expect(
        causeChain(spectrumFailures(h.bus)[0]).some((cause) => cause instanceof TypeError),
      ).toBe(true);
    });

    it('keeps the resting line in the demo and loads the spectrum at the next track', async () => {
      const load = await failingSpectrum(1);
      document.body.classList.add('mode-demo');
      const h = await visibilityHarness('circular');
      await vi.waitFor(() => expect(load).toHaveBeenCalledTimes(1));
      await vi.dynamicImportSettled();
      expect(h.canvas.getAttribute('data-visualizer-mode')).toBe('spectrum');
      expect(h.ctx.arc).not.toHaveBeenCalled();

      h.mod.startVisualizer();
      await vi.waitFor(() => {
        h.step();
        expect(h.ctx.quadraticCurveTo).toHaveBeenCalled();
      });
      expect(spectrumFailures(h.bus)).toHaveLength(0);
    });

    it('names the network when a picked spectrum fails offline, and an update when it fails online', async () => {
      await failingSpectrum(Infinity);
      const h = await visibilityHarness('circular');
      try {
        for (const [index, online] of [false, true].entries()) {
          Object.defineProperty(navigator, 'onLine', { configurable: true, value: online });
          h.canvas.click();
          await vi.waitFor(() => expect(spectrumFailures(h.bus)).toHaveLength(index + 1));
          expect(spectrumFailures(h.bus)[index]).toMatchObject({ whileOffline: !online });
        }
      } finally {
        Reflect.deleteProperty(navigator, 'onLine');
      }
    });
  });
});
