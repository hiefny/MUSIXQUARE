/** @vitest-environment jsdom */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NAVIGATION_COMMIT_TIMEOUT_MS } from '../navigation-contract.ts';

const integrationMocks = vi.hoisted(() => ({
  // An idle tab on the setup screen: no role, no started session, no room.
  getState: vi.fn((key?: string): unknown => {
    if (key === 'setup.sessionStarted') return false;
    if (key === 'room.context') return { roomId: null };
    return 'idle';
  }),
  showDialog: vi.fn(),
}));

vi.mock('../log.ts', () => ({
  log: {
    debug: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
  },
}));
vi.mock('../state.ts', () => ({ getState: integrationMocks.getState }));
vi.mock('../../i18n/index.ts', () => ({ t: vi.fn((key: string) => key) }));
vi.mock('../../ui/dialog.ts', () => ({ showDialog: integrationMocks.showDialog }));
vi.mock('../timers.ts', () => ({ setManagedTimer: vi.fn() }));

interface FakeWorker {
  postMessage: ReturnType<typeof vi.fn>;
}

// These integration workers intentionally model the pre-generation-protocol
// controller that a mixed-version upgrade can leave behind. The reset/pagehide
// contract must not wait for its 750 ms identity fallback.

interface IntegrationHarness {
  emitControllerChange(): void;
  reload: ReturnType<typeof vi.fn>;
  setController(controller: FakeWorker): void;
}

const actualWindow = globalThis.window;
const originalRequestAnimationFrame = Object.getOwnPropertyDescriptor(
  actualWindow,
  'requestAnimationFrame',
);
const originalServiceWorker = Object.getOwnPropertyDescriptor(navigator, 'serviceWorker');
const originalReadyState = Object.getOwnPropertyDescriptor(document, 'readyState');

function installIntegrationHarness(
  initialController: FakeWorker,
  reload: ReturnType<typeof vi.fn> = vi.fn(),
): IntegrationHarness {
  const listeners = new Map<string, Array<(event: unknown) => void>>();
  let controller = initialController;
  const registration = {
    scope: 'https://musixquare.com/',
    installing: null,
    waiting: null,
    update: vi.fn(async () => undefined),
    addEventListener: vi.fn(),
  };
  const container = {
    get controller() {
      return controller;
    },
    register: vi.fn(async () => registration),
    addEventListener(type: string, listener: (event: unknown) => void) {
      const group = listeners.get(type) || [];
      group.push(listener);
      listeners.set(type, group);
    },
  };

  Object.defineProperty(navigator, 'serviceWorker', {
    configurable: true,
    value: container,
  });
  Object.defineProperty(document, 'readyState', {
    configurable: true,
    value: 'complete',
  });
  Object.defineProperty(actualWindow, 'requestAnimationFrame', {
    configurable: true,
    value: undefined,
  });

  const locationProxy = new Proxy(
    { reload },
    {
      get(target, property) {
        if (property in target) return Reflect.get(target, property);
        return Reflect.get(actualWindow.location, property, actualWindow.location);
      },
    },
  );
  const windowProxy = new Proxy({} as Window, {
    get(_target, property) {
      if (property === 'isSecureContext') return true;
      if (property === 'location') return locationProxy;
      if (property === 'setTimeout') return globalThis.setTimeout;
      if (property === 'clearTimeout') return globalThis.clearTimeout;
      const value = Reflect.get(actualWindow, property, actualWindow) as unknown;
      return typeof value === 'function' ? value.bind(actualWindow) : value;
    },
  });
  vi.stubGlobal('window', windowProxy);

  return {
    emitControllerChange() {
      for (const listener of listeners.get('controllerchange') || []) listener({});
    },
    reload,
    setController(nextController) {
      controller = nextController;
    },
  };
}

/**
 * Whether a beforeunload in a room asks to confirm: page-lifecycle's own
 * handler, from the module graph the coordinator uses, reads the owner's
 * unload-exemption claim.
 */
let unloadPrompts: () => boolean = () => {
  throw new Error('load the coordinator first');
};

async function registerAndLoadCoordinator(): Promise<typeof import('../session-reset.ts')> {
  // Resolve hoisted mocks before another import can initialize their dependencies.
  const { registerServiceWorker } = await import('../../sw-register.ts');
  const coordinator = await import('../session-reset.ts');
  const pageLifecycle = await import('../page-lifecycle.ts');
  const handlers = pageLifecycle.initPageLifecycleHandlers({
    getRole: () => 'host',
    isRoomOpen: () => true,
    leaveSession: () => undefined,
  });
  disposeLifecycle = () => handlers.dispose();
  unloadPrompts = () => {
    const event = new Event('beforeunload', { cancelable: true });
    actualWindow.dispatchEvent(event);
    return event.defaultPrevented;
  };
  registerServiceWorker();
  await vi.waitFor(() => expect(navigator.serviceWorker.register).toHaveBeenCalledOnce());
  return coordinator;
}

let disposeLifecycle: (() => void) | null = null;

describe('service-worker reset recovery integration', () => {
  let coordinator: typeof import('../session-reset.ts') | null;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.resetModules();
    vi.clearAllMocks();
    coordinator = null;
    localStorage.clear();
    document.documentElement.className = '';
    document.body.innerHTML = '<main id="app"></main>';
    integrationMocks.showDialog.mockResolvedValue(undefined);
  });

  afterEach(() => {
    coordinator?.__resetPageNavigationForTests();
    disposeLifecycle?.();
    disposeLifecycle = null;
    vi.unstubAllGlobals();
    if (originalRequestAnimationFrame) {
      Object.defineProperty(actualWindow, 'requestAnimationFrame', originalRequestAnimationFrame);
    } else {
      Reflect.deleteProperty(actualWindow, 'requestAnimationFrame');
    }
    if (originalServiceWorker) {
      Object.defineProperty(navigator, 'serviceWorker', originalServiceWorker);
    } else {
      Reflect.deleteProperty(navigator, 'serviceWorker');
    }
    if (originalReadyState) {
      Object.defineProperty(document, 'readyState', originalReadyState);
    }
    vi.useRealTimers();
  });

  it('recovers a no-op reload and accepts exactly one later controllerchange', async () => {
    const harness = installIntegrationHarness({ postMessage: vi.fn() });
    coordinator = await registerAndLoadCoordinator();

    harness.setController({ postMessage: vi.fn() });
    harness.emitControllerChange();
    expect(coordinator.isSessionResetPending()).toBe(true);
    expect(vi.getTimerCount()).toBeGreaterThan(0);
    expect(unloadPrompts()).toBe(true);
    vi.advanceTimersByTime(120);
    expect(unloadPrompts()).toBe(false);
    expect(harness.reload).toHaveBeenCalledOnce();

    vi.advanceTimersByTime(NAVIGATION_COMMIT_TIMEOUT_MS);
    expect(coordinator.isSessionResetPending()).toBe(false);
    expect(unloadPrompts()).toBe(true);

    harness.setController({ postMessage: vi.fn() });
    harness.emitControllerChange();
    harness.emitControllerChange();
    vi.advanceTimersByTime(120);

    expect(harness.reload).toHaveBeenCalledTimes(2);
    expect(unloadPrompts()).toBe(false);
  });

  it('recovers a throwing reload and accepts exactly one later controllerchange', async () => {
    const reload = vi
      .fn()
      .mockImplementationOnce(() => {
        throw new Error('reload failed');
      })
      .mockImplementation(() => undefined);
    const harness = installIntegrationHarness({ postMessage: vi.fn() }, reload);
    coordinator = await registerAndLoadCoordinator();

    harness.setController({ postMessage: vi.fn() });
    harness.emitControllerChange();
    expect(() => vi.advanceTimersByTime(120)).not.toThrow();
    expect(coordinator.isSessionResetPending()).toBe(false);
    expect(unloadPrompts()).toBe(true);

    harness.setController({ postMessage: vi.fn() });
    harness.emitControllerChange();
    harness.emitControllerChange();
    vi.advanceTimersByTime(120);

    expect(reload).toHaveBeenCalledTimes(2);
    expect(unloadPrompts()).toBe(false);
  });

  it('keeps a pagehide-committed reload latched against later controllerchange', async () => {
    const harness = installIntegrationHarness({ postMessage: vi.fn() });
    coordinator = await registerAndLoadCoordinator();

    harness.setController({ postMessage: vi.fn() });
    harness.emitControllerChange();
    vi.advanceTimersByTime(120);
    actualWindow.dispatchEvent(new Event('pagehide'));
    vi.advanceTimersByTime(10_000);

    harness.setController({ postMessage: vi.fn() });
    harness.emitControllerChange();
    vi.advanceTimersByTime(120);

    expect(coordinator.isSessionResetPending()).toBe(true);
    expect(harness.reload).toHaveBeenCalledOnce();
    // The committed reload keeps its exemption.
    expect(unloadPrompts()).toBe(false);
  });

  it('releases a committed reload only after the old document returns', async () => {
    const harness = installIntegrationHarness({ postMessage: vi.fn() });
    coordinator = await registerAndLoadCoordinator();

    harness.setController({ postMessage: vi.fn() });
    harness.emitControllerChange();
    vi.advanceTimersByTime(120);
    actualWindow.dispatchEvent(new Event('pagehide'));
    actualWindow.dispatchEvent(new Event('pageshow'));
    expect(coordinator.isSessionResetPending()).toBe(false);

    harness.setController({ postMessage: vi.fn() });
    harness.emitControllerChange();
    harness.emitControllerChange();
    vi.advanceTimersByTime(120);

    expect(harness.reload).toHaveBeenCalledTimes(2);
  });

  it('cancels a pre-action committed reset before accepting one successor', async () => {
    const harness = installIntegrationHarness({ postMessage: vi.fn() });
    coordinator = await registerAndLoadCoordinator();

    harness.setController({ postMessage: vi.fn() });
    harness.emitControllerChange();
    actualWindow.dispatchEvent(new Event('pagehide'));
    vi.advanceTimersByTime(1_000);
    expect(harness.reload).not.toHaveBeenCalled();
    expect(coordinator.isSessionResetPending()).toBe(true);

    actualWindow.dispatchEvent(new Event('pageshow'));
    vi.advanceTimersByTime(1_000);
    expect(harness.reload).not.toHaveBeenCalled();
    expect(coordinator.isSessionResetPending()).toBe(false);

    harness.setController({ postMessage: vi.fn() });
    harness.emitControllerChange();
    harness.emitControllerChange();
    vi.advanceTimersByTime(120);

    expect(harness.reload).toHaveBeenCalledOnce();
  });
});
