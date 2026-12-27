/**
 * @vitest-environment jsdom
 *
 * The service-worker update machine (src/sw-register.ts, registry RO-22) on
 * the real page navigation owner (src/core/session-reset.ts, RO-23): its
 * transition table (Phase 3, C6-9 increment 1, tests only on unchanged code),
 * and the stuck-Apply-then-logo characterization (C6-9 increment 2, the input
 * of C6-10 / P3-10).
 *
 * Real: sw-register.ts with sw-update-coordination.ts and sw-prompt-lock.ts;
 * session-reset.ts with document-reload.ts and page-lifecycle.ts, wired once
 * per document with initPageNavigation as app.ts wires it; navigation.ts; the
 * lazy sw-hard-reset.ts with sw-update-completion.ts. Replaced: the browser's
 * service-worker registration (one model shared by every document of the tab,
 * see "Service-worker registration" below), the location sinks (recorded no-op
 * navigations, __helpers__/navigation-sinks.ts), the clock (fake timers, so
 * frames are 16 ms and the reset paints after two), the update dialog (open
 * until a test answers it), app state, room authority, i18n (keys) and the
 * hourly update-check timer.
 *
 * The logo request below is a copy of the one in src/ui/player-controls.ts
 * (handleLogoReturnToMain), as in __helpers__/page-navigation-harness.ts;
 * page-navigation-harness-parity.test.ts pins that source and both copies, so
 * a change there updates both copies.
 *
 * How to read a row: `from` is the machine state before the event, `then` the
 * state the event leaves, and `effects` everything the row observed, from the
 * first step to the last: every SKIP_WAITING with the document that sent it
 * and its worker, every navigation the page asked for (sink calls; "reload
 * (threw)" is a reload sink that threw), every update dialog, and the
 * next-document markers (timestamps as milliseconds after the row started,
 * t+0). The states are those of `activationState` in sw-register.ts. "latched"
 * means the update reload is still scheduled while the prompt has left the
 * named phase: on main 08003954 the module reload latch (_swReloading) under
 * that state, since C6-9 the `prompt` of the one 'reload-scheduled' state.
 *
 * The machine's state is private to sw-register.ts, so `then` is not read: a
 * row checks it only through a later step that behaves differently in that
 * state, such as the probe steps of S1b and S2b, and rows X12b to X19, which
 * send the next event while the reload is still latched. Where a row has no
 * such step, its `then` is the reading of the code, not a checked outcome.
 * Rows labelled "[keeps: C6-9]" have the same effects on main 08003954 and
 * after C6-9 replaced the latch with the typed state.
 */
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import {
  NAVIGATION_COMMIT_TIMEOUT_MS,
  NAVIGATION_PREPARE_TIMEOUT_MS,
} from '../navigation-contract.ts';
import {
  APP_BUILD_FLOOR_CHECK_MIN_INTERVAL_MS,
  APP_BUILD_FLOOR_READ_TIMEOUT_MS,
  CACHE_CLIENT_STATUS,
  CACHE_STATUS_REQUEST,
} from '../../sw-update-coordination.ts';
import { stubNavigationSinks, type NavigationSinks } from './__helpers__/navigation-sinks.ts';
import { createFloorReadStub, type FloorReadStub } from './__helpers__/app-build-floor-read.ts';

// ─── App state, dialogs and module mocks ─────────────────────────────

interface AppModel {
  role: 'idle' | 'host' | 'guest';
  sessionStarted: boolean;
  roomId: string | null;
  joinCode: string;
}

interface OpenDialog {
  readonly doc: number;
  readonly title: string;
  readonly message: string;
  /** Whether it offers Later (a secondary button). */
  readonly later: boolean;
  /** `closeOnBack` as asked: false keeps the dialog open on history Back. */
  readonly closeOnBack: boolean | undefined;
  /** How it closed: the answer, or 'superseded' when the machine withdrew it. */
  readonly outcome: string | undefined;
  /** 'fallback' is the dialog module's answer when its DOM is missing. */
  answer(action: 'ok' | 'secondary' | 'fallback'): void;
}

const mocks = vi.hoisted(() => {
  const app = { role: 'idle', sessionStarted: false, roomId: null, joinCode: '' } as {
    role: string;
    sessionStarted: boolean;
    roomId: string | null;
    joinCode: string;
  };
  const dialogs: Array<{
    doc: number;
    title: string;
    message: string;
    later: boolean;
    closeOnBack: boolean | undefined;
    outcome: string | undefined;
    answer(action: string): void;
  }> = [];
  const page = { doc: 0 };
  return {
    app,
    dialogs,
    page,
    getState(key: string): unknown {
      if (key === 'network.appRole') return app.role;
      if (key === 'network.lastJoinCode') return app.joinCode;
      if (key === 'setup.sessionStarted') return app.sessionStarted;
      if (key === 'demo.active' || key === 'demo.loading') return false;
      return undefined;
    },
    /** The update dialog: open until answered, or until its signal aborts it. */
    showDialog(options: {
      title?: string;
      message: string | (() => string);
      secondaryText?: string;
      closeOnBack?: boolean;
      signal?: AbortSignal;
    }): Promise<{ action: string }> {
      return new Promise((resolve) => {
        const message = typeof options.message === 'function' ? options.message() : options.message;
        const entry = {
          doc: page.doc,
          title: options.title ?? '',
          message,
          later: options.secondaryText !== undefined,
          closeOnBack: options.closeOnBack,
          outcome: undefined as string | undefined,
          answer: (action: string): void => finish(action),
        };
        const finish = (action: string): void => {
          if (entry.outcome !== undefined) return;
          entry.outcome = action;
          resolve({ action });
        };
        dialogs.push(entry);
        if (options.signal?.aborted) finish('superseded');
        options.signal?.addEventListener('abort', () => finish('superseded'), { once: true });
      });
    },
  };
});

vi.mock('../log.ts', () => ({
  log: { debug: vi.fn(), error: vi.fn(), info: vi.fn(), warn: vi.fn() },
}));
vi.mock('../state.ts', () => ({ getState: (key: string) => mocks.getState(key) }));
vi.mock('../../i18n/index.ts', () => ({ t: (key: string) => key }));
vi.mock('../../ui/dialog.ts', () => ({
  showDialog: (options: Parameters<typeof mocks.showDialog>[0]) => mocks.showDialog(options),
}));
vi.mock('../timers.ts', () => ({ setManagedTimer: vi.fn() }));
vi.mock('../../rooms/authority.ts', () => ({
  getRoomContext: () => ({ kind: 'standard', roomId: mocks.app.roomId }),
  isStandardRoomOpenHere: () => mocks.app.role === 'host',
  isStandardRoomRole: (role: string) => mocks.app.role === role,
  subscribeRoomAuthorityLifecycle: () => () => undefined,
}));

const MSG_REFRESHING = 'dialog.refreshing_session';
const MSG_LEAVING = 'dialog.leaving_session';
const MSG_APPLY = 'dialog.sw_update_apply_msg';
const MSG_GUEST = 'dialog.sw_update_room_guest_msg';
const MSG_HOST = 'dialog.sw_update_room_host_msg';
/** A synthetic room code. */
const ROOM_CODE = '000001';
const OUTSIDE: AppModel = { role: 'idle', sessionStarted: false, roomId: null, joinCode: '' };
const ROOM_GUEST: AppModel = {
  role: 'guest',
  sessionStarted: true,
  roomId: ROOM_CODE,
  joinCode: ROOM_CODE,
};
const ROOM_HOST: AppModel = {
  role: 'host',
  sessionStarted: true,
  roomId: ROOM_CODE,
  joinCode: ROOM_CODE,
};

/** The URL the lazy hard-reset chunk loads from: its import.meta.url under Vitest. */
const HARD_RESET_CHUNK_URL = pathToFileURL(resolve('src/core/sw-hard-reset.ts')).href;
/** The fake clock's start; every row runs from t+0. */
const T0 = Date.parse('2026-10-24T00:00:00.000Z');
/** Long enough for the reset to paint and run its navigation (two 16 ms frames). */
const PAINT_MS = 100;
/** The prompt election without Web Locks settles for 50 ms. */
const PROMPT_MS = 100;
/** The navigation owner recovers a navigation that has not committed by then. */
const COMMIT_DEADLINE_MS = NAVIGATION_COMMIT_TIMEOUT_MS;

const actualWindow = globalThis.window;

// ─── Service-worker registration ─────────────────────────────────────
// Models one tab's view of the origin's registration: the active worker
// (controller), one waiting worker and an installing one, shared by every
// document the tab loads. Each document gets its own container and
// registration objects with their own listeners, as a browser gives each
// document its own ServiceWorkerContainer. A worker answers the generation
// request (MXQR_SW_GENERATION_REQUEST) with its cache version at once, as the
// worker in browser/service-worker.ts does; `silent` models a pre-protocol
// worker that never answers. Since App 9.0.854 a worker also answers the
// windows question (MXQR_SW_WINDOWS_REQUEST) at once with the tab's
// `setOtherWindows` answer (0 unless a row says otherwise: this tab is the
// only window), and records who asked it. SKIP_WAITING is recorded and
// activates nothing: a test activates the waiting worker with `activate()`
// when the row says the browser did, so a stalled activation (Chromium took
// 43-66 s while the page was loading, 2026-10-17) is a row that never calls
// it. Leaves out the worker's own install and activate events,
// clients.claim() timing and the cache-status protocol (answered by nothing
// here).

interface FakeWorker {
  readonly version: string;
  readonly scriptURL: string;
  state: ServiceWorkerState;
  readonly postMessage: Mock<(message: unknown) => void>;
  addEventListener(type: string, listener: () => void): void;
  removeEventListener(type: string, listener: () => void): void;
}

type Listener = (event: unknown) => void;

interface PageDocument {
  readonly index: number;
  readonly owner: typeof import('../session-reset.ts');
  /** Another navigation holds the page: a direct reset that leaves for home. */
  leave(): void;
  /** The logo reset, as player-controls.ts asks for it. */
  logoReset(): void;
  pagehide(persisted?: boolean): void;
  pageshow(persisted?: boolean): void;
  visible(): void;
  /** The page goes to the background (visibilitychange to hidden, no pagehide). */
  hidden(): void;
  /** The window load event of a document opened with `loaded: false`. */
  load(): Promise<void>;
}

interface Tab {
  readonly sinks: NavigationSinks;
  readonly skipWaiting: string[];
  /** Each registration.update() call, by the document that made it. */
  readonly updates: string[];
  /**
   * The App build floor read of every document of this tab (the forced
   * update's start and resume check, Inc 7): `open` installs it as `fetch`,
   * and it answers 0 (no floor) unless a row says otherwise.
   */
  readonly floor: FloorReadStub;
  /** Each windows question (App 9.0.854) a document asked a worker: "docN → vNNN". */
  readonly windowQuestions: string[];
  /**
   * How a worker answers the windows question from now on: the other windows
   * of the origin it sees (0 by default), null when it cannot tell, or
   * 'silent' for no answer at all.
   */
  setOtherWindows(answer: number | null | 'silent'): void;
  readonly controller: FakeWorker | null;
  readonly waiting: FakeWorker | null;
  /**
   * Open a document in this tab; the previous one is gone without running
   * anything more. `build` is the cache generation of the code the document
   * runs (a production build's __MXQR_BUILD_CACHE_VERSION__); unknown if left
   * out, as in every other test build.
   */
  open(options: {
    app?: AppModel;
    navigation?: NavigationTimingType;
    build?: string;
    /** false: the window load event has not fired yet, so registration waits for it. */
    loaded?: boolean;
  }): Promise<PageDocument>;
  /** One of the live document's resources finishes loading now (a resource timing entry). */
  finishResource(name?: string): void;
  /** Close the tab's live document the same way. */
  close(): void;
  /** A newer worker installs and waits. */
  install(version: string, options?: { silent?: boolean }): FakeWorker;
  /** The waiting worker activates and takes control (this tab's SKIP_WAITING, or another tab's). */
  activate(): void;
  /** Another tab applied `version`: a worker this document never saw takes control. */
  replaceController(version: string, options?: { silent?: boolean }): FakeWorker;
  /** The registration is gone: the page has no controller any more. */
  dropController(): void;
  /**
   * The controller asks the live document whether its old caches may go
   * (CACHE_STATUS_REQUEST); returns the document's CACHE_CLIENT_STATUS reply.
   */
  requestCacheStatus(): unknown;
  /** The next reload sink call throws. */
  failNextReload(): void;
  navigations(): string[];
}

function createTab(activeVersion: string): Tab {
  let liveDoc = 0;
  const containerListeners = new Map<number, Map<string, Set<Listener>>>();
  const registrationListeners = new Map<number, Map<string, Set<Listener>>>();
  const docSinkStart = new Map<number, number>();
  const skipWaiting: string[] = [];
  const updates: string[] = [];
  const floor = createFloorReadStub();
  const windowQuestions: string[] = [];
  let otherWindows: number | null | 'silent' = 0;
  let controller: FakeWorker | null = null;
  let waiting: FakeWorker | null = null;
  let installing: FakeWorker | null = null;
  let closeLiveDocument: (() => void) | null = null;
  // The live document's resource timing: each finished resource's URL and end.
  const resourceEntries: Array<{ name: string; responseEnd: number }> = [];

  const emit = (map: Map<number, Map<string, Set<Listener>>>, type: string, event: unknown) => {
    for (const listener of [...(map.get(liveDoc)?.get(type) ?? [])]) listener(event);
  };
  const listen = (map: Map<number, Map<string, Set<Listener>>>, doc: number) => ({
    add(type: string, listener: Listener) {
      const byType = map.get(doc) ?? new Map<string, Set<Listener>>();
      map.set(doc, byType);
      const set = byType.get(type) ?? new Set<Listener>();
      byType.set(type, set);
      set.add(listener);
    },
    remove(type: string, listener: Listener) {
      map.get(doc)?.get(type)?.delete(listener);
    },
  });

  const stateListeners = new WeakMap<FakeWorker, Set<() => void>>();
  const fireStateChange = (worker: FakeWorker): void => {
    for (const listener of [...(stateListeners.get(worker) ?? [])]) listener();
  };
  const createWorker = (version: string, state: ServiceWorkerState, silent = false): FakeWorker => {
    const listeners = new Set<() => void>();
    const worker: FakeWorker = {
      version,
      scriptURL: 'https://musixquare.com/service-worker.js',
      state,
      postMessage: vi.fn((message: unknown) => {
        const data = message as { type?: unknown; requestId?: unknown } | null;
        if (data?.type === 'SKIP_WAITING') {
          skipWaiting.push(`doc${liveDoc} → ${version}`);
          return;
        }
        if (data?.type === 'MXQR_SW_WINDOWS_REQUEST') {
          windowQuestions.push(`doc${liveDoc} → ${version}`);
          if (!silent && otherWindows !== 'silent') {
            emit(containerListeners, 'message', {
              data: {
                type: 'MXQR_SW_WINDOWS_RESPONSE',
                requestId: data.requestId,
                otherWindows,
              },
              source: worker,
            });
          }
          return;
        }
        if (data?.type === 'MXQR_SW_GENERATION_REQUEST' && !silent) {
          emit(containerListeners, 'message', {
            data: {
              type: 'MXQR_SW_GENERATION_RESPONSE',
              requestId: data.requestId,
              cacheVersion: version,
            },
            source: worker,
          });
        }
      }),
      addEventListener(type, listener) {
        if (type === 'statechange') listeners.add(listener);
      },
      removeEventListener(type, listener) {
        if (type === 'statechange') listeners.delete(listener);
      },
    };
    stateListeners.set(worker, listeners);
    return worker;
  };

  controller = createWorker(activeVersion, 'activated');
  const listeners: TrackedListener[] = [];
  const sinks = stubSecureNavigationSinks(listeners);
  for (const target of [document, globalThis] as EventTarget[]) {
    const add = target.addEventListener.bind(target);
    vi.spyOn(target, 'addEventListener').mockImplementation((type, listener, options) => {
      listeners.push({ target, type, listener, options });
      add(type, listener, options);
    });
  }

  const tab: Tab = {
    sinks,
    skipWaiting,
    updates,
    floor,
    windowQuestions,
    setOtherWindows(answer) {
      otherWindows = answer;
    },
    get controller() {
      return controller;
    },
    get waiting() {
      return waiting;
    },
    async open({ app = OUTSIDE, navigation = 'navigate', build, loaded = true }) {
      closeLiveDocument?.();
      vi.resetModules();
      vi.stubGlobal('__MXQR_BUILD_CACHE_VERSION__', build);
      vi.stubGlobal('fetch', floor.fetch);
      resourceEntries.length = 0;
      liveDoc += 1;
      const doc = liveDoc;
      mocks.page.doc = doc;
      Object.assign(mocks.app, app);
      docSinkStart.set(doc, sinks.calls.length);
      document.body.innerHTML = '';
      document.documentElement.lang = 'en';
      setVisibility('visible', false);

      const container = listen(containerListeners, doc);
      const registrationEvents = listen(registrationListeners, doc);
      const registration = {
        scope: 'https://musixquare.com/',
        get installing() {
          return installing;
        },
        get waiting() {
          return waiting;
        },
        update: vi.fn(() => {
          updates.push(`doc${doc}`);
          return Promise.resolve(undefined);
        }),
        addEventListener: registrationEvents.add,
      };
      Object.defineProperty(navigator, 'serviceWorker', {
        configurable: true,
        value: {
          get controller() {
            return controller;
          },
          register: vi.fn(async () => registration),
          getRegistration: vi.fn(async () => registration),
          addEventListener: container.add,
          removeEventListener: container.remove,
          // The hard reset's port (HARD_RESET_CLAIM_EVENT) is an event the
          // page dispatches on its own container.
          dispatchEvent: (event: Event) => {
            emit(containerListeners, event.type, event);
            return true;
          },
        },
      });
      vi.stubGlobal('performance', {
        now: () => Date.now() - T0,
        getEntriesByType: (type: string) =>
          type === 'navigation'
            ? [{ type: navigation }]
            : type === 'resource'
              ? resourceEntries.map((entry) => ({ ...entry }))
              : [],
      });

      // Every listener this document adds on the window or the document goes
      // when the tab opens the next one, as an unloaded document's do.
      const firstListener = listeners.length;

      Object.defineProperty(document, 'readyState', {
        configurable: true,
        value: loaded ? 'complete' : 'loading',
      });
      const owner = await import('../session-reset.ts');
      const navigationIntents = await import('../navigation.ts');
      const hardResetModule = await import('../sw-hard-reset.ts');
      const { registerServiceWorker } = await import('../../sw-register.ts');
      // app.ts:1301-1324: the navigation owner's back-forward cache recovery.
      owner.initPageNavigation({
        getRole: () => mocks.app.role,
        bfcacheReloadMessage: () => MSG_REFRESHING,
        log: { info: () => undefined },
      });
      registerServiceWorker();
      await vi.advanceTimersByTimeAsync(0);

      closeLiveDocument = () => {
        closeLiveDocument = null;
        for (const { target, type, listener, options } of listeners.splice(firstListener)) {
          target.removeEventListener(type, listener, options);
        }
        // Its timers (the reset's paint and commit deadline, the hard reset's
        // activation wait) die with it. Clearing them also rewinds the fake
        // clock to its start, so the time is put back.
        const now = Date.now();
        vi.clearAllTimers();
        vi.setSystemTime(now);
        document.body.innerHTML = '';
        document.documentElement.className = '';
      };

      const dispatch = (type: 'pagehide' | 'pageshow', persisted: boolean) =>
        actualWindow.dispatchEvent(new PageTransitionEvent(type, { persisted }));
      return {
        index: doc,
        owner,
        leave() {
          owner.scheduleSessionReset(MSG_LEAVING, () => navigationIntents.navigateToAppHome());
        },
        logoReset() {
          // src/ui/player-controls.ts handleLogoReturnToMain, after its
          // "return home?" question; page-navigation-harness-parity.test.ts
          // pins this copy. The module is preloaded for this document, but the
          // browser records the chunk's load as it does on a tap: a resource
          // of the page that finished just now (2026-10-24 real-browser check).
          const loadHardReset = () => {
            tab.finishResource(HARD_RESET_CHUNK_URL);
            return Promise.resolve(hardResetModule);
          };
          owner.scheduleSessionReset(MSG_LEAVING, {
            async prepare(signal) {
              const hardReset = await loadHardReset();
              if (!signal.aborted) await hardReset.default(signal);
            },
            navigate: () => navigationIntents.navigateToAppHome(),
          });
        },
        pagehide(persisted = false) {
          dispatch('pagehide', persisted);
          setVisibility('hidden');
        },
        pageshow(persisted = false) {
          setVisibility('visible', false);
          dispatch('pageshow', persisted);
        },
        visible() {
          setVisibility('visible');
        },
        hidden() {
          setVisibility('hidden');
        },
        async load() {
          Object.defineProperty(document, 'readyState', { configurable: true, value: 'complete' });
          actualWindow.dispatchEvent(new Event('load'));
          await vi.advanceTimersByTimeAsync(0);
        },
      };
    },
    close() {
      closeLiveDocument?.();
    },
    finishResource(name = 'https://musixquare.com/assets/page-resource.js') {
      resourceEntries.push({ name, responseEnd: Date.now() - T0 });
    },
    install(version, { silent = false } = {}) {
      const worker = createWorker(version, 'installing', silent);
      installing = worker;
      emit(registrationListeners, 'updatefound', {});
      const previous = waiting;
      worker.state = 'installed';
      installing = null;
      waiting = worker;
      if (previous) {
        previous.state = 'redundant';
        fireStateChange(previous);
      }
      fireStateChange(worker);
      return worker;
    },
    activate() {
      const next = waiting;
      if (!next) throw new Error('no waiting worker to activate');
      if (controller) {
        controller.state = 'redundant';
      }
      next.state = 'activated';
      waiting = null;
      controller = next;
      fireStateChange(next);
      emit(containerListeners, 'controllerchange', {});
    },
    replaceController(version, { silent = false } = {}) {
      const next = createWorker(version, 'activated', silent);
      if (waiting?.version === version) waiting = null;
      controller = next;
      emit(containerListeners, 'controllerchange', {});
      return next;
    },
    dropController() {
      controller = null;
      emit(containerListeners, 'controllerchange', {});
    },
    requestCacheStatus() {
      const asking = controller;
      if (!asking) throw new Error('no controller to ask');
      const sent = asking.postMessage.mock.calls.length;
      emit(containerListeners, 'message', {
        data: { type: CACHE_STATUS_REQUEST, cacheVersion: asking.version },
        source: asking,
      });
      return asking.postMessage.mock.calls
        .slice(sent)
        .map(([message]) => message)
        .find((message) => (message as { type?: unknown }).type === CACHE_CLIENT_STATUS);
    },
    failNextReload() {
      const record = sinks.reload.getMockImplementation();
      sinks.reload.mockImplementationOnce(() => {
        record?.();
        failedReloads.add(sinks.calls.length - 1);
        throw new Error('reload failed');
      });
    },
    navigations() {
      return sinks.calls.map((call, index) => {
        let doc = 1;
        for (const [candidate, start] of docSinkStart) if (index >= start) doc = candidate;
        const target = call.url === null ? '' : ` ${call.url}`;
        return `doc${doc} ${call.op}${target}${failedReloads.has(index) ? ' (threw)' : ''}`;
      });
    },
  };
  const failedReloads = new Set<number>();
  return tab;
}

interface TrackedListener {
  readonly target: EventTarget;
  readonly type: string;
  readonly listener: EventListenerOrEventListenerObject | null;
  readonly options?: boolean | AddEventListenerOptions;
}

/**
 * The recorded location sinks on a window that reports a secure context and
 * records the listeners a document adds, so the tab can remove them.
 */
function stubSecureNavigationSinks(listeners: TrackedListener[]): NavigationSinks {
  const sinks = stubNavigationSinks();
  const sinkWindow = globalThis.window;
  const addWindowListener = (
    type: string,
    listener: EventListenerOrEventListenerObject | null,
    options?: boolean | AddEventListenerOptions,
  ): void => {
    const target: EventTarget = actualWindow;
    listeners.push({ target, type, listener, options });
    target.addEventListener(type, listener, options);
  };
  vi.stubGlobal(
    'window',
    new Proxy({} as Window, {
      get(_target, property) {
        if (property === 'isSecureContext') return true;
        if (property === 'addEventListener') return addWindowListener;
        return Reflect.get(sinkWindow, property) as unknown;
      },
    }),
  );
  return sinks;
}

function setVisibility(state: DocumentVisibilityState, dispatch = true): void {
  Object.defineProperty(document, 'visibilityState', { configurable: true, value: state });
  if (dispatch) document.dispatchEvent(new Event('visibilitychange'));
}

// ─── Rows ────────────────────────────────────────────────────────────

/**
 * The next-document markers, by their literal keys: a version N page writes
 * what version N+1 reads, so the keys and the moments they are written stay
 * byte-identical (core/navigation-contract.ts).
 */
type MarkerKey =
  'sw-updated-at' | 'sw-controller-confirmed-at' | 'mxqr_reconnect_target' | 'mxqr-swu';

interface Effects {
  readonly skipWaiting: readonly string[];
  readonly navigations: readonly string[];
  readonly dialogs: readonly string[];
  readonly markers: Readonly<Record<MarkerKey, string | null>>;
}

function readMarkers(): Effects['markers'] {
  const read = (key: MarkerKey): string | null => {
    const value = sessionStorage.getItem(key);
    if (value === null || key === 'mxqr_reconnect_target' || key === 'mxqr-swu') return value;
    const offset = Number(value) - T0;
    return offset >= 0 ? `t+${offset}` : `t${offset}`;
  };
  return {
    'sw-updated-at': read('sw-updated-at'),
    'sw-controller-confirmed-at': read('sw-controller-confirmed-at'),
    mxqr_reconnect_target: read('mxqr_reconnect_target'),
    'mxqr-swu': read('mxqr-swu'),
  };
}

function observe(tab: Tab): Effects {
  return {
    skipWaiting: [...tab.skipWaiting],
    navigations: tab.navigations(),
    dialogs: mocks.dialogs.map((dialog) => `doc${dialog.doc} ${dialog.message}`),
    markers: readMarkers(),
  };
}

const NO_MARKERS: Effects['markers'] = {
  'sw-updated-at': null,
  'sw-controller-confirmed-at': null,
  mxqr_reconnect_target: null,
  'mxqr-swu': null,
};

/** Advance the fake clock to `ms` after the row's start. */
async function at(ms: number): Promise<void> {
  const now = Date.now() - T0;
  if (ms < now) throw new Error(`t+${ms} is in the past (now t+${now})`);
  await vi.advanceTimersByTimeAsync(ms - now);
}

function dialog(index: number): OpenDialog {
  const found = mocks.dialogs[index];
  if (!found) throw new Error(`no dialog #${index}`);
  return found as OpenDialog;
}

/**
 * sessionStorage denied, as in some private or embedded contexts: every read
 * and write throws. Returns the undo.
 */
function denySessionStorage(): () => void {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage');
  const denied = (): never => {
    throw new DOMException('denied', 'SecurityError');
  };
  Object.defineProperty(globalThis, 'sessionStorage', {
    configurable: true,
    value: { getItem: denied, setItem: denied, removeItem: denied },
  });
  return () => {
    if (original) Object.defineProperty(globalThis, 'sessionStorage', original);
    else Reflect.deleteProperty(globalThis, 'sessionStorage');
  };
}

/** Another tab now owns the update prompt for `version`. */
function foreignPromptLease(version: string): void {
  const key = 'mxqr-sw-update-prompt-lease-v1';
  localStorage.setItem(
    key,
    JSON.stringify({
      identity: version,
      owner: 'client:another-tab',
      updatedAt: Date.now(),
      expiresAt: Date.now() + 300_000,
    }),
  );
  globalThis.dispatchEvent(new StorageEvent('storage', { key }));
}

type State =
  | 'passive'
  | 'prompting'
  | 'awaiting-local-controller'
  | 'reload-scheduled'
  | 'passive, latched'
  | 'awaiting-local-controller, latched';

interface Row {
  readonly id: string;
  readonly from: State | 'none';
  readonly event: string;
  readonly then: State;
  readonly label: string;
  readonly run: (tab: Tab) => Promise<void>;
  readonly effects: Effects;
}

/** An idle page outside a room whose controller another tab replaced: reload-scheduled. */
async function scheduleOutsideReload(tab: Tab): Promise<PageDocument> {
  const page = await tab.open({ app: OUTSIDE });
  tab.replaceController('v494');
  await at(PAINT_MS);
  return page;
}

/**
 * A hosted room answers Apply on another tab's update while its own prompt
 * for a newer worker is open (X12 up to its Apply); the reload then recovers
 * at its commit deadline with that prompt still open.
 */
async function recoverWithPromptOpen(tab: Tab): Promise<void> {
  await tab.open({ app: ROOM_HOST });
  tab.replaceController('v494');
  await at(PROMPT_MS);
  tab.install('v495');
  await at(2 * PROMPT_MS);
  expect(mocks.dialogs).toHaveLength(2);
  dialog(0).answer('ok');
  await at(6_000);
  expect(tab.navigations()).toEqual(['doc1 reload']);
}

const ROWS: readonly Row[] = [
  // ── SKIP_WAITING sends ──────────────────────────────────────────────
  {
    id: 'S1a',
    from: 'passive',
    event:
      'a worker is waiting when the page opens within 30 s of an update reload (cooldown): quiet SKIP_WAITING once the page has been quiet for 1 s; it activates (outside a room)',
    then: 'reload-scheduled',
    label:
      '[keeps: C6-9] [flips: C6-10, owner decision P3-9 A: the quiet promotion waits until the page loads are quiet]',
    async run(tab) {
      sessionStorage.setItem('sw-updated-at', String(T0 - 1_000));
      sessionStorage.setItem('sw-controller-confirmed-at', String(T0 - 1_000));
      tab.install('v494');
      await tab.open({ app: OUTSIDE, navigation: 'reload' });
      await at(900);
      expect(tab.skipWaiting).toEqual([]);
      await at(1_500);
      tab.activate();
      await at(1_500 + PAINT_MS);
    },
    effects: {
      skipWaiting: ['doc1 → v494'],
      navigations: ['doc1 reload'],
      dialogs: [],
      markers: { ...NO_MARKERS, 'sw-updated-at': 't+1500', 'sw-controller-confirmed-at': 't+1500' },
    },
  },
  {
    id: 'S1c',
    from: 'passive',
    event:
      "as S1a, but the page's resources keep finishing until t+1200: the quiet SKIP_WAITING waits until no resource has finished for 1 s",
    then: 'reload-scheduled',
    label: '[added: C6-10, owner decision P3-9 A]',
    async run(tab) {
      sessionStorage.setItem('sw-updated-at', String(T0 - 1_000));
      sessionStorage.setItem('sw-controller-confirmed-at', String(T0 - 1_000));
      tab.install('v494');
      const page = tab.open({ app: OUTSIDE, navigation: 'reload' });
      tab.finishResource();
      await page;
      for (const ms of [400, 800, 1_200]) {
        await at(ms);
        tab.finishResource();
      }
      await at(2_100);
      expect(tab.skipWaiting).toEqual([]);
      await at(2_500);
      expect(tab.skipWaiting).toEqual(['doc1 → v494']);
      tab.activate();
      await at(2_500 + PAINT_MS);
    },
    effects: {
      skipWaiting: ['doc1 → v494'],
      navigations: ['doc1 reload'],
      dialogs: [],
      markers: { ...NO_MARKERS, 'sw-updated-at': 't+2500', 'sw-controller-confirmed-at': 't+2500' },
    },
  },
  {
    id: 'S1b',
    from: 'passive',
    event: 'the same cooldown promotion in a hosted room; it activates',
    then: 'passive',
    label:
      '[keeps: C6-9] [flips: C6-10, owner decision P3-9 A: the quiet promotion waits until the page loads are quiet]',
    async run(tab) {
      sessionStorage.setItem('sw-updated-at', String(T0 - 1_000));
      sessionStorage.setItem('sw-controller-confirmed-at', String(T0 - 1_000));
      tab.install('v494');
      await tab.open({ app: ROOM_HOST, navigation: 'reload' });
      await at(1_500);
      tab.activate();
      await at(1_500 + PAINT_MS);
      // Probe: passive, so another tab's update is offered too.
      tab.replaceController('v495');
      await at(2_000);
    },
    effects: {
      skipWaiting: ['doc1 → v494'],
      navigations: [],
      dialogs: [`doc1 ${MSG_HOST}`, `doc1 ${MSG_HOST}`],
      markers: {
        ...NO_MARKERS,
        'sw-updated-at': 't-1000',
        'sw-controller-confirmed-at': 't-1000',
      },
    },
  },
  {
    id: 'S2a',
    from: 'passive',
    event:
      'a waiting worker reuses the active cache generation: quiet SKIP_WAITING once the page has been quiet for 1 s; it activates (outside a room)',
    then: 'reload-scheduled',
    label:
      '[keeps: C6-9] [flips: C6-10, owner decision P3-9 A: the quiet promotion waits until the page loads are quiet]',
    async run(tab) {
      tab.install('v493');
      await tab.open({ app: OUTSIDE });
      await at(900);
      expect(tab.skipWaiting).toEqual([]);
      await at(1_500);
      tab.activate();
      await at(1_500 + PAINT_MS);
    },
    effects: {
      skipWaiting: ['doc1 → v493'],
      navigations: ['doc1 reload'],
      dialogs: [],
      markers: { ...NO_MARKERS, 'sw-updated-at': 't+1500', 'sw-controller-confirmed-at': 't+1500' },
    },
  },
  {
    id: 'S2b',
    from: 'passive',
    event: 'the same same-generation promotion in a hosted room; it activates',
    then: 'passive',
    label:
      '[keeps: C6-9] [flips: C6-10, owner decision P3-9 A: the quiet promotion waits until the page loads are quiet]',
    async run(tab) {
      tab.install('v493');
      await tab.open({ app: ROOM_HOST });
      await at(1_500);
      tab.activate();
      await at(1_500 + PAINT_MS);
      // Probe: passive, so another tab's update is offered.
      tab.replaceController('v495');
      await at(2_000);
    },
    effects: {
      skipWaiting: ['doc1 → v493'],
      navigations: [],
      dialogs: [`doc1 ${MSG_HOST}`],
      markers: NO_MARKERS,
    },
  },
  {
    id: 'S3a',
    from: 'prompting',
    event: 'Apply outside a room; the worker activates',
    then: 'reload-scheduled',
    label: '[keeps: C6-9]',
    async run(tab) {
      await tab.open({ app: OUTSIDE });
      tab.install('v494');
      await at(PROMPT_MS);
      dialog(0).answer('ok');
      await at(1_000);
      expect(readMarkers()['sw-updated-at']).toBe(`t+${PROMPT_MS}`);
      expect(readMarkers()['sw-controller-confirmed-at']).toBeNull();
      tab.activate();
      await at(1_000 + PAINT_MS);
    },
    effects: {
      skipWaiting: ['doc1 → v494'],
      navigations: ['doc1 reload'],
      dialogs: [`doc1 ${MSG_APPLY}`],
      markers: {
        ...NO_MARKERS,
        'sw-updated-at': 't+1000',
        'sw-controller-confirmed-at': 't+1000',
      },
    },
  },
  {
    id: 'S3b',
    from: 'prompting',
    event:
      'Apply as a room guest; the worker activates (awaiting-local-controller reloads without asking)',
    then: 'reload-scheduled',
    label: '[keeps: C6-9]',
    async run(tab) {
      await tab.open({ app: ROOM_GUEST });
      tab.install('v494');
      await at(PROMPT_MS);
      dialog(0).answer('ok');
      await at(1_000);
      tab.activate();
      await at(1_000 + PAINT_MS);
    },
    effects: {
      skipWaiting: ['doc1 → v494'],
      navigations: [`doc1 href /${ROOM_CODE}`],
      dialogs: [`doc1 ${MSG_GUEST}`],
      markers: {
        ...NO_MARKERS,
        'sw-updated-at': 't+1000',
        'sw-controller-confirmed-at': 't+1000',
        mxqr_reconnect_target: ROOM_CODE,
      },
    },
  },
  {
    id: 'S4',
    from: 'prompting',
    event: 'Apply after a newer worker replaced the prompted one; the newer worker activates',
    then: 'reload-scheduled',
    label: '[keeps: C6-9]',
    async run(tab) {
      await tab.open({ app: OUTSIDE });
      tab.install('v494');
      await at(PROMPT_MS);
      tab.install('v495');
      dialog(0).answer('ok');
      await at(1_000);
      expect(readMarkers()['sw-updated-at']).toBe(`t+${PROMPT_MS}`);
      tab.activate();
      await at(1_000 + PAINT_MS);
    },
    effects: {
      skipWaiting: ['doc1 → v495'],
      navigations: ['doc1 reload'],
      dialogs: [`doc1 ${MSG_APPLY}`],
      markers: {
        ...NO_MARKERS,
        'sw-updated-at': 't+1000',
        'sw-controller-confirmed-at': 't+1000',
      },
    },
  },
  {
    id: 'S5a',
    from: 'passive',
    event:
      'the logo reset outside a room with an update put off with Later: the update machine sends SKIP_WAITING for it (on main, the hard reset itself) and the worker activates inside the 1.5 s wait; the navigation home commits',
    then: 'passive',
    label: '[keeps: C6-9] [keeps effects: C6-10, owner decision P3-8 A]',
    async run(tab) {
      const page = await tab.open({ app: OUTSIDE });
      tab.install('v494');
      await at(PROMPT_MS);
      dialog(0).answer('secondary');
      await at(1_000);
      page.logoReset();
      await at(1_300);
      tab.activate();
      await at(1_400);
      page.pagehide();
      await at(8_000);
    },
    // Until C6-10 the update machine read the hard reset's activation as a
    // passive controller change and asked for its aligned reload, which waited
    // behind the logo navigation and never ran once that navigation committed.
    // Since C6-10 the machine asks for nothing while the logo's navigation holds
    // the page (no second reload request) and writes the same markers.
    effects: {
      skipWaiting: ['doc1 → v494'],
      navigations: ['doc1 replace /'],
      dialogs: [`doc1 ${MSG_APPLY}`],
      markers: {
        ...NO_MARKERS,
        'sw-updated-at': 't+1300',
        'sw-controller-confirmed-at': 't+1300',
        'mxqr-swu': 'Update applied',
      },
    },
  },
  {
    id: 'S5e',
    from: 'passive',
    event:
      'as S5a, but the navigation home does not commit within its 5 s deadline: the aligned reload then runs (on main the one queued behind it, since C6-10 the decision put off until the page was released)',
    then: 'reload-scheduled',
    label:
      '[keeps: C6-9] [keeps navigations: C6-10, owner decision P3-8 A: outside a room, an aligned reload; the markers carry the moment the decision ran]',
    async run(tab) {
      const page = await tab.open({ app: OUTSIDE });
      tab.install('v494');
      await at(PROMPT_MS);
      dialog(0).answer('secondary');
      await at(1_000);
      page.logoReset();
      await at(1_300);
      tab.activate();
      await at(1_300 + COMMIT_DEADLINE_MS + PAINT_MS);
    },
    effects: {
      skipWaiting: ['doc1 → v494'],
      navigations: ['doc1 replace /', 'doc1 reload'],
      dialogs: [`doc1 ${MSG_APPLY}`],
      markers: {
        ...NO_MARKERS,
        'sw-updated-at': 't+6300',
        'sw-controller-confirmed-at': 't+6300',
        'mxqr-swu': 'Update applied',
      },
    },
  },
  {
    id: 'S5b',
    from: 'passive',
    event:
      'the logo reset as a room guest while another tab owns the prompt: the worker activates and the navigation home commits',
    then: 'passive',
    label:
      '[keeps: C6-9] [flips: C6-10, owner decision P3-8 A: no update dialog under the reset screen]',
    async run(tab) {
      const page = await tab.open({ app: ROOM_GUEST });
      foreignPromptLease('v494');
      tab.install('v494');
      await at(1_000);
      page.logoReset();
      await at(1_300);
      tab.activate();
      await at(1_400);
      page.pagehide();
      await at(8_000);
    },
    // On main a room asked about the passive controller change, so an update
    // dialog opened under the reset screen while the page left. The markers
    // are new since C6-10: the machine records the logo's request and the
    // activation it saw, as for an Apply.
    effects: {
      skipWaiting: ['doc1 → v494'],
      navigations: ['doc1 replace /'],
      dialogs: [],
      markers: {
        ...NO_MARKERS,
        'sw-updated-at': 't+1300',
        'sw-controller-confirmed-at': 't+1300',
        'mxqr-swu': 'Update applied',
      },
    },
  },
  {
    id: 'S5f',
    from: 'passive',
    event:
      'as S5b, but the navigation home does not commit within its deadline: once the page is released, the room asks once',
    then: 'passive',
    label:
      '[keeps dialogs: C6-9] [C6-10, owner decision P3-8 A: the room is asked when the page stays, not under the reset screen]',
    async run(tab) {
      const page = await tab.open({ app: ROOM_GUEST });
      foreignPromptLease('v494');
      tab.install('v494');
      await at(1_000);
      page.logoReset();
      await at(1_300);
      tab.activate();
      await at(1_400);
      expect(page.owner.isSessionResetPending()).toBe(true);
      expect(mocks.dialogs).toHaveLength(0);
      await at(1_300 + COMMIT_DEADLINE_MS + PAINT_MS);
      expect(page.owner.isSessionResetPending()).toBe(false);
      await at(8_000);
    },
    effects: {
      skipWaiting: ['doc1 → v494'],
      navigations: ['doc1 replace /'],
      dialogs: [`doc1 ${MSG_GUEST}`],
      markers: {
        ...NO_MARKERS,
        'sw-updated-at': 't+1300',
        'sw-controller-confirmed-at': 't+1300',
        'mxqr-swu': 'Update applied',
      },
    },
  },
  {
    id: 'S5c',
    from: 'passive',
    event:
      "the logo reset with a waiting update whose activation stalls: the update machine's SKIP_WAITING, then after the 1.5 s wait the hard reset's own (temporary, P3-12 A); home at the prepare deadline, no toast",
    then: 'passive',
    label:
      '[keeps: C6-9] [flips: C6-10, owner decisions P3-11 A, P3-12 A: the machine records the request; a second SKIP_WAITING from the temporary timeout fallback]',
    async run(tab) {
      const page = await tab.open({ app: OUTSIDE });
      tab.install('v494');
      await at(PROMPT_MS);
      dialog(0).answer('secondary');
      await at(1_000);
      page.logoReset();
      await at(4_000);
      page.pagehide();
      await at(8_000);
    },
    effects: {
      skipWaiting: ['doc1 → v494', 'doc1 → v494'],
      navigations: ['doc1 replace /'],
      dialogs: [`doc1 ${MSG_APPLY}`],
      markers: { ...NO_MARKERS, 'sw-updated-at': 't+1024' },
    },
  },
  {
    id: 'S5d',
    from: 'reload-scheduled',
    event:
      "the logo reset during a stalled Apply: the Apply's own reset screen already holds the page, so the logo changes nothing; the worker activates and the update reload leaves",
    then: 'reload-scheduled',
    label: '[flips: C6-10, owner decision P3-8 A] [flips: Apply shows its screen at once]',
    async run(tab) {
      const page = await tab.open({ app: OUTSIDE });
      tab.install('v494');
      await at(PROMPT_MS);
      dialog(0).answer('ok');
      await at(1_000);
      page.logoReset();
      await at(1_300);
      expect(tab.navigations()).toEqual([]);
      tab.activate();
      await at(1_400);
      page.pagehide();
      await at(10_000);
    },
    effects: {
      skipWaiting: ['doc1 → v494'],
      navigations: ['doc1 reload'],
      dialogs: [`doc1 ${MSG_APPLY}`],
      markers: {
        ...NO_MARKERS,
        'sw-updated-at': 't+1300',
        'sw-controller-confirmed-at': 't+1300',
      },
    },
  },
  {
    id: 'S5g',
    from: 'passive',
    event:
      "the logo reset while the page's own loads are still finishing: nothing is promoted and the page goes home at once; the next page offers the update with the usual dialog",
    then: 'passive',
    label: '[added: C6-10, owner decision P3-9 A]',
    async run(tab) {
      const page = await tab.open({ app: OUTSIDE });
      tab.install('v494');
      await at(PROMPT_MS);
      dialog(0).answer('secondary');
      await at(1_000);
      tab.finishResource();
      await at(1_300);
      page.logoReset();
      await at(1_300 + PAINT_MS);
      expect(tab.navigations()).toEqual(['doc1 replace /']);
      page.pagehide();
      await tab.open({ app: OUTSIDE });
      await at(1_300 + PAINT_MS + 1_000 + PROMPT_MS);
    },
    effects: {
      skipWaiting: [],
      navigations: ['doc1 replace /'],
      dialogs: [`doc1 ${MSG_APPLY}`, `doc2 ${MSG_APPLY}`],
      markers: NO_MARKERS,
    },
  },
  {
    id: 'S5h',
    from: 'prompting',
    event:
      'the logo reset while the update prompt is open (queued behind the return-home question): the prompt is withdrawn, the update machine applies the update, the navigation home commits',
    then: 'passive',
    label: '[added: C6-10, owner decision P3-8 A: no update dialog under the reset screen]',
    async run(tab) {
      const page = await tab.open({ app: OUTSIDE });
      tab.install('v494');
      await at(1_000);
      expect(mocks.dialogs).toHaveLength(1);
      page.logoReset();
      await at(1_100);
      expect(dialog(0).outcome).toBe('superseded');
      tab.activate();
      await at(1_200);
      page.pagehide();
      await at(8_000);
    },
    effects: {
      skipWaiting: ['doc1 → v494'],
      navigations: ['doc1 replace /'],
      dialogs: [`doc1 ${MSG_APPLY}`],
      markers: {
        ...NO_MARKERS,
        'sw-updated-at': 't+1100',
        'sw-controller-confirmed-at': 't+1100',
        'mxqr-swu': 'Update applied',
      },
    },
  },
  {
    id: 'S5i',
    from: 'none',
    event:
      'the logo reset before the window load event, so there is no update machine yet: the hard reset promotes on its own once the page is quiet; the worker activates',
    then: 'passive',
    label: '[keeps: C6-9] [owner decision P3-12 A: the no-machine promotion stays]',
    async run(tab) {
      tab.install('v494');
      const page = await tab.open({ app: OUTSIDE, loaded: false });
      await at(1_000);
      page.logoReset();
      await at(1_300);
      tab.activate();
      await at(1_400);
      page.pagehide();
      await at(8_000);
    },
    effects: {
      skipWaiting: ['doc1 → v494'],
      navigations: ['doc1 replace /'],
      dialogs: [],
      markers: { ...NO_MARKERS, 'mxqr-swu': 'Update applied' },
    },
  },
  {
    id: 'S5j',
    from: 'none',
    event:
      'as S5i, but a resource of the page finished 300 ms before: nothing is promoted (the page is still loading), and the page goes home at once',
    then: 'passive',
    label: '[added: C6-10, owner decision P3-9 A]',
    async run(tab) {
      tab.install('v494');
      const page = await tab.open({ app: OUTSIDE, loaded: false });
      await at(1_000);
      tab.finishResource();
      await at(1_300);
      page.logoReset();
      await at(1_300 + PAINT_MS);
      expect(tab.navigations()).toEqual(['doc1 replace /']);
      page.pagehide();
      await at(8_000);
    },
    effects: {
      skipWaiting: [],
      navigations: ['doc1 replace /'],
      dialogs: [],
      markers: NO_MARKERS,
    },
  },
  {
    id: 'S5k',
    from: 'passive',
    event:
      "as S1a, but the logo is tapped before the quiet promotion has sent: the machine promotes the worker for the logo, and the quiet promotion, once the page is quiet again (1 s after the hard reset's chunk), finds the worker no longer its own and sends nothing; the worker activates inside the logo's 1.5 s wait",
    then: 'passive',
    label:
      "[added: R2 review, C6-10 owner decision P3-8 A: a worker the logo promotes is the hard reset's]",
    async run(tab) {
      sessionStorage.setItem('sw-updated-at', String(T0 - 1_000));
      sessionStorage.setItem('sw-controller-confirmed-at', String(T0 - 1_000));
      tab.install('v494');
      const page = await tab.open({ app: OUTSIDE, navigation: 'reload' });
      await at(200);
      page.logoReset();
      await at(200 + PAINT_MS);
      expect(tab.skipWaiting).toEqual(['doc1 → v494']);
      // The quiet promotion's wait ends by t+1550 (the chunk finished at
      // t+300); the logo's own 1.5 s wait runs until t+1800.
      await at(1_700);
      expect(tab.skipWaiting).toEqual(['doc1 → v494']);
      tab.activate();
      await at(1_800);
      page.pagehide();
      await at(8_000);
    },
    effects: {
      skipWaiting: ['doc1 → v494'],
      navigations: ['doc1 replace /'],
      dialogs: [],
      markers: {
        ...NO_MARKERS,
        'sw-updated-at': 't+1700',
        'sw-controller-confirmed-at': 't+1700',
        'mxqr-swu': 'Update applied',
      },
    },
  },

  // ── Exits from reload-scheduled ─────────────────────────────────────
  {
    id: 'X1',
    from: 'reload-scheduled',
    event:
      'no pagehide within the 5 s commit deadline (a no-op reload); later another update activates',
    then: 'passive',
    label: '[keeps: C6-9]',
    async run(tab) {
      await scheduleOutsideReload(tab);
      await at(6_000);
      tab.replaceController('v495');
      await at(6_000 + PAINT_MS);
    },
    effects: {
      skipWaiting: [],
      navigations: ['doc1 reload', 'doc1 reload'],
      dialogs: [],
      markers: {
        ...NO_MARKERS,
        'sw-updated-at': 't+6000',
        'sw-controller-confirmed-at': 't+6000',
      },
    },
  },
  {
    id: 'X2',
    from: 'reload-scheduled',
    event: 'the reload sink throws; later another update activates',
    then: 'passive',
    label: '[keeps: C6-9]',
    async run(tab) {
      tab.failNextReload();
      await scheduleOutsideReload(tab);
      await at(1_000);
      tab.replaceController('v495');
      await at(1_000 + PAINT_MS);
    },
    effects: {
      skipWaiting: [],
      navigations: ['doc1 reload (threw)', 'doc1 reload'],
      dialogs: [],
      markers: {
        ...NO_MARKERS,
        'sw-updated-at': 't+1000',
        'sw-controller-confirmed-at': 't+1000',
      },
    },
  },
  {
    id: 'X3a',
    from: 'reload-scheduled',
    event:
      'pagehide, then the same document returns (pageshow, not persisted); later another update activates',
    then: 'passive',
    label: '[keeps: C6-9]',
    async run(tab) {
      const page = await scheduleOutsideReload(tab);
      page.pagehide();
      await at(500);
      page.pageshow();
      await at(1_000);
      tab.replaceController('v495');
      await at(1_000 + PAINT_MS);
    },
    effects: {
      skipWaiting: [],
      navigations: ['doc1 reload', 'doc1 reload'],
      dialogs: [],
      markers: {
        ...NO_MARKERS,
        'sw-updated-at': 't+1000',
        'sw-controller-confirmed-at': 't+1000',
      },
    },
  },
  {
    id: 'X3b',
    from: 'reload-scheduled',
    event:
      'pagehide, then the same document is only made visible again (iOS); later another update activates',
    then: 'passive',
    label: '[keeps: C6-9]',
    async run(tab) {
      const page = await scheduleOutsideReload(tab);
      page.pagehide();
      await at(500);
      page.visible();
      await at(1_000);
      tab.replaceController('v495');
      await at(1_000 + PAINT_MS);
    },
    effects: {
      skipWaiting: [],
      navigations: ['doc1 reload', 'doc1 reload'],
      dialogs: [],
      markers: {
        ...NO_MARKERS,
        'sw-updated-at': 't+1000',
        'sw-controller-confirmed-at': 't+1000',
      },
    },
  },
  {
    id: 'X4',
    from: 'reload-scheduled',
    event: 'pagehide and no return (the reload committed); another update activates',
    then: 'reload-scheduled',
    label: '[keeps: C6-9]',
    async run(tab) {
      const page = await scheduleOutsideReload(tab);
      page.pagehide();
      await at(5_000);
      tab.replaceController('v495');
      await at(10_000);
    },
    effects: {
      skipWaiting: [],
      navigations: ['doc1 reload'],
      dialogs: [],
      markers: { ...NO_MARKERS, 'sw-updated-at': 't+0', 'sw-controller-confirmed-at': 't+0' },
    },
  },
  {
    id: 'X5',
    from: 'reload-scheduled',
    event:
      'the back-forward cache returns the document (pageshow persisted): the owner settles the update reload and makes its own bounded reload, which then recovers; later another update activates',
    then: 'passive',
    label: '[keeps: C6-9]',
    async run(tab) {
      const page = await scheduleOutsideReload(tab);
      page.pagehide(true);
      await at(500);
      page.pageshow(true);
      await at(500 + PAINT_MS + COMMIT_DEADLINE_MS + 100);
      tab.replaceController('v495');
      await at(6_000 + PAINT_MS);
    },
    effects: {
      skipWaiting: [],
      navigations: ['doc1 reload', 'doc1 reload', 'doc1 reload'],
      dialogs: [],
      markers: {
        ...NO_MARKERS,
        'sw-updated-at': 't+5700',
        'sw-controller-confirmed-at': 't+5700',
      },
    },
  },
  {
    id: 'X6',
    from: 'reload-scheduled',
    event:
      'another update activates while the reload is pending (the successor is recorded); the reload then recovers at its commit deadline',
    then: 'reload-scheduled',
    label: '[keeps: C6-9]',
    async run(tab) {
      await scheduleOutsideReload(tab);
      await at(500);
      tab.replaceController('v495');
      await at(1_000);
      expect(tab.navigations()).toEqual(['doc1 reload']);
      await at(5_500);
    },
    // The successor's reload is reserved inside the recovery, at the deadline.
    effects: {
      skipWaiting: [],
      navigations: ['doc1 reload', 'doc1 reload'],
      dialogs: [],
      markers: {
        ...NO_MARKERS,
        'sw-updated-at': 't+5032',
        'sw-controller-confirmed-at': 't+5032',
      },
    },
  },
  {
    id: 'X7',
    from: 'reload-scheduled',
    event:
      'a successor of the same cache generation activates while the reload is pending; the reload recovers; later a newer update activates',
    then: 'passive',
    label: '[keeps: C6-9]',
    async run(tab) {
      await scheduleOutsideReload(tab);
      await at(500);
      tab.replaceController('v494');
      await at(6_000);
      expect(tab.navigations()).toEqual(['doc1 reload']);
      tab.replaceController('v495');
      await at(6_000 + PAINT_MS);
    },
    effects: {
      skipWaiting: [],
      navigations: ['doc1 reload', 'doc1 reload'],
      dialogs: [],
      markers: {
        ...NO_MARKERS,
        'sw-updated-at': 't+6000',
        'sw-controller-confirmed-at': 't+6000',
      },
    },
  },
  {
    id: 'X8',
    from: 'reload-scheduled',
    event:
      'a successor activates while the reload is pending, then the page loses its controller; the reload recovers; later a newer update activates',
    then: 'passive',
    label: '[keeps: C6-9]',
    async run(tab) {
      await scheduleOutsideReload(tab);
      await at(500);
      tab.replaceController('v495');
      await at(600);
      tab.dropController();
      await at(6_000);
      expect(tab.navigations()).toEqual(['doc1 reload']);
      tab.replaceController('v496');
      await at(6_000 + PAINT_MS);
    },
    effects: {
      skipWaiting: [],
      navigations: ['doc1 reload', 'doc1 reload'],
      dialogs: [],
      markers: {
        ...NO_MARKERS,
        'sw-updated-at': 't+6000',
        'sw-controller-confirmed-at': 't+6000',
      },
    },
  },
  {
    id: 'X9',
    from: 'awaiting-local-controller',
    event:
      "a room guest's Apply is answered and activates while another navigation holds the page; that navigation then recovers: the Apply's /CODE return runs then (on main it was refused at once and lost); it recovers too; later another update activates",
    then: 'passive',
    label:
      '[flips: C6-10, owner decision P3-8 A: a decision put off while a navigation holds the page runs when the page is released]',
    async run(tab) {
      const page = await tab.open({ app: ROOM_GUEST });
      tab.install('v494');
      await at(PROMPT_MS);
      await at(1_000);
      page.leave();
      dialog(0).answer('ok');
      await at(1_050);
      tab.activate();
      expect(page.owner.isSessionResetPending()).toBe(true);
      await at(1_050 + PAINT_MS + COMMIT_DEADLINE_MS + 100);
      expect(tab.navigations()).toEqual(['doc1 replace /', `doc1 href /${ROOM_CODE}`]);
      await at(12_000);
      expect(page.owner.isSessionResetPending()).toBe(false);
      tab.replaceController('v495');
      await at(13_000);
    },
    effects: {
      skipWaiting: ['doc1 → v494'],
      navigations: ['doc1 replace /', `doc1 href /${ROOM_CODE}`],
      dialogs: [`doc1 ${MSG_GUEST}`, `doc1 ${MSG_GUEST}`],
      markers: {
        ...NO_MARKERS,
        'sw-updated-at': 't+6024',
        'sw-controller-confirmed-at': 't+6024',
        mxqr_reconnect_target: ROOM_CODE,
      },
    },
  },
  {
    id: 'X10a',
    from: 'reload-scheduled',
    event:
      'the update reload outside a room waits behind another navigation, which recovers: the reload then runs (on main queued at once, since C6-10 asked for when the page is released); another update activates during it',
    then: 'reload-scheduled',
    label:
      '[keeps navigations: C6-9, C6-10] [C6-10, owner decision P3-8 A: the markers carry the moment the reload was asked for]',
    async run(tab) {
      const page = await tab.open({ app: OUTSIDE });
      page.leave();
      await at(50);
      tab.replaceController('v494');
      await at(50 + PAINT_MS + COMMIT_DEADLINE_MS + 50);
      expect(tab.navigations()).toEqual(['doc1 replace /', 'doc1 reload']);
      tab.replaceController('v495');
      await at(6_000);
    },
    effects: {
      skipWaiting: [],
      navigations: ['doc1 replace /', 'doc1 reload'],
      dialogs: [],
      markers: { ...NO_MARKERS, 'sw-updated-at': 't+5032', 'sw-controller-confirmed-at': 't+5032' },
    },
  },
  {
    id: 'X10b',
    from: 'reload-scheduled',
    event:
      'the update reload outside a room waits behind another navigation, which commits: the reload never runs (since C6-10 it is never asked for)',
    then: 'passive',
    label:
      '[keeps navigations: C6-9, C6-10] [C6-10: a later controller change in the departed document only records its markers]',
    async run(tab) {
      const page = await tab.open({ app: OUTSIDE });
      page.leave();
      await at(50);
      tab.replaceController('v494');
      await at(50 + PAINT_MS);
      page.pagehide();
      await at(5_000);
      tab.replaceController('v495');
      await at(6_000);
    },
    effects: {
      skipWaiting: [],
      navigations: ['doc1 replace /'],
      dialogs: [],
      markers: { ...NO_MARKERS, 'sw-updated-at': 't+5000', 'sw-controller-confirmed-at': 't+5000' },
    },
  },
  {
    id: 'X11',
    from: 'reload-scheduled',
    event:
      'the update reload waits behind a navigation that left, and the back-forward cache returns the document: the owner drops the queued reload (its caller hears), makes its own bounded reload, which recovers; later another update activates',
    then: 'passive',
    label: '[keeps: C6-9]',
    async run(tab) {
      const page = await tab.open({ app: OUTSIDE });
      page.leave();
      await at(50);
      tab.replaceController('v494');
      await at(50 + PAINT_MS);
      page.pagehide(true);
      await at(500);
      page.pageshow(true);
      await at(500 + PAINT_MS + COMMIT_DEADLINE_MS + 100);
      tab.replaceController('v495');
      await at(6_000 + PAINT_MS);
    },
    effects: {
      skipWaiting: [],
      navigations: ['doc1 replace /', 'doc1 reload', 'doc1 reload'],
      dialogs: [],
      markers: {
        ...NO_MARKERS,
        'sw-updated-at': 't+5700',
        'sw-controller-confirmed-at': 't+5700',
      },
    },
  },
  {
    id: 'X12',
    from: 'reload-scheduled',
    event:
      "a hosted room: another tab's update is applied from its dialog while this tab's own prompt for a newer worker is open; that prompt then loses its lease to a third tab; a still newer worker installs",
    then: 'passive, latched',
    label:
      '[keeps: C6-9] [flips timing: C6-10, owner decision P3-9 A: the quiet promotion waits until the page loads are quiet]',
    async run(tab) {
      await tab.open({ app: ROOM_HOST });
      tab.replaceController('v494');
      await at(PROMPT_MS);
      tab.install('v495');
      await at(2 * PROMPT_MS);
      expect(mocks.dialogs).toHaveLength(2);
      dialog(0).answer('ok');
      await at(2 * PROMPT_MS + 50);
      foreignPromptLease('v495');
      await at(2 * PROMPT_MS + 100);
      // While latched, a waiting worker is still taken up: the cooldown
      // promotion sends a quiet SKIP_WAITING once the page is quiet.
      tab.install('v496');
      await at(1_500);
    },
    effects: {
      skipWaiting: ['doc1 → v496'],
      navigations: ['doc1 reload'],
      dialogs: [`doc1 ${MSG_HOST}`, `doc1 ${MSG_HOST}`],
      markers: { ...NO_MARKERS, 'sw-updated-at': 't+200', 'sw-controller-confirmed-at': 't+200' },
    },
  },
  {
    id: 'X13',
    from: 'reload-scheduled',
    event:
      'as X12, but the open prompt is answered Later while the reload is pending (not reachable by a user: the reset screen keeps the dialog inert); a newer worker installs',
    then: 'passive, latched',
    label:
      '[keeps: C6-9] [flips timing: C6-10, owner decision P3-9 A: the quiet promotion waits until the page loads are quiet]',
    async run(tab) {
      await tab.open({ app: ROOM_HOST });
      tab.replaceController('v494');
      await at(PROMPT_MS);
      tab.install('v495');
      await at(2 * PROMPT_MS);
      dialog(0).answer('ok');
      await at(2 * PROMPT_MS + 50);
      dialog(1).answer('secondary');
      await at(2 * PROMPT_MS + 100);
      tab.install('v496');
      await at(1_500);
    },
    effects: {
      skipWaiting: ['doc1 → v496'],
      navigations: ['doc1 reload'],
      dialogs: [`doc1 ${MSG_HOST}`, `doc1 ${MSG_HOST}`],
      markers: { ...NO_MARKERS, 'sw-updated-at': 't+200', 'sw-controller-confirmed-at': 't+200' },
    },
  },
  {
    id: 'X14',
    from: 'reload-scheduled',
    event:
      'as X12, but a newer worker replaces the prompted one and the prompt is answered Apply while the reload is pending (not reachable by a user); the reload recovers, then the newer worker activates',
    then: 'awaiting-local-controller, latched',
    label: '[keeps: C6-9]',
    async run(tab) {
      await tab.open({ app: ROOM_HOST });
      tab.replaceController('v494');
      await at(PROMPT_MS);
      tab.install('v495');
      await at(2 * PROMPT_MS);
      dialog(0).answer('ok');
      await at(2 * PROMPT_MS + 50);
      tab.install('v496');
      dialog(1).answer('ok');
      await at(2 * PROMPT_MS + 100);
      expect(readMarkers()['sw-controller-confirmed-at']).toBeNull();
      await at(6_000);
      tab.activate();
      await at(6_000 + PAINT_MS);
    },
    // After the recovery the page is awaiting the newer worker, so its
    // activation reloads a hosted room without asking.
    effects: {
      skipWaiting: ['doc1 → v496'],
      navigations: ['doc1 reload', 'doc1 reload'],
      dialogs: [`doc1 ${MSG_HOST}`, `doc1 ${MSG_HOST}`],
      markers: {
        ...NO_MARKERS,
        'sw-updated-at': 't+6000',
        'sw-controller-confirmed-at': 't+6000',
      },
    },
  },
  {
    id: 'X15',
    from: 'reload-scheduled',
    event:
      'as X12, but the prompt (its worker still waiting) is answered Apply while the reload is pending (not reachable by a user); the reload recovers; later another update activates',
    then: 'reload-scheduled',
    label: '[keeps: C6-9]',
    async run(tab) {
      await tab.open({ app: ROOM_HOST });
      tab.replaceController('v494');
      await at(PROMPT_MS);
      tab.install('v495');
      await at(2 * PROMPT_MS);
      dialog(0).answer('ok');
      await at(2 * PROMPT_MS + 50);
      dialog(1).answer('ok');
      await at(6_000);
      tab.replaceController('v496');
      await at(6_000 + PAINT_MS);
    },
    // The Apply is dropped: no SKIP_WAITING, and the prompted worker stays
    // waiting, not asked about again in this page.
    effects: {
      skipWaiting: [],
      navigations: ['doc1 reload'],
      dialogs: [`doc1 ${MSG_HOST}`, `doc1 ${MSG_HOST}`, `doc1 ${MSG_HOST}`],
      markers: { ...NO_MARKERS, 'sw-updated-at': 't+200', 'sw-controller-confirmed-at': 't+200' },
    },
  },
  // ── Events while the update reload is still latched ─────────────────
  // X12 to X14 leave a latched state but end before anything that behaves
  // differently with or without the latch. These rows send the next event
  // before the reload's commit-deadline recovery (t+5224): a newer controller
  // waits for that recovery, which then reloads for it without asking (X12b,
  // X12c, X13b, X14b, X18, X19); a second approved reload is refused (X16); a
  // prompt that lets go while the reload is pending still takes up a newer
  // waiting worker (X12d) but does not ask about a controller change again
  // (X17).
  {
    id: 'X12b',
    from: 'passive, latched',
    event:
      'X12, then the quietly promoted worker activates before the reload recovers (activation within milliseconds of SKIP_WAITING)',
    then: 'reload-scheduled',
    label:
      '[keeps: C6-9] [flips timing: C6-10, owner decision P3-9 A: the quiet promotion waits until the page loads are quiet]',
    async run(tab) {
      await tab.open({ app: ROOM_HOST });
      tab.replaceController('v494');
      await at(PROMPT_MS);
      tab.install('v495');
      await at(2 * PROMPT_MS);
      dialog(0).answer('ok');
      await at(2 * PROMPT_MS + 50);
      foreignPromptLease('v495');
      await at(2 * PROMPT_MS + 100);
      tab.install('v496');
      await at(1_400);
      tab.activate();
      await at(8_000);
    },
    effects: {
      skipWaiting: ['doc1 → v496'],
      navigations: ['doc1 reload', 'doc1 reload'],
      dialogs: [`doc1 ${MSG_HOST}`, `doc1 ${MSG_HOST}`],
      markers: {
        ...NO_MARKERS,
        'sw-updated-at': 't+5224',
        'sw-controller-confirmed-at': 't+5224',
      },
    },
  },
  {
    id: 'X12c',
    from: 'passive, latched',
    event:
      'X12 where sessionStorage is denied: with no cooldown the newer worker is offered while the reload is latched; its Apply is dropped (as X15), and another tab applies it before the reload recovers',
    then: 'reload-scheduled',
    label: '[keeps: C6-9]',
    async run(tab) {
      const restoreSessionStorage = denySessionStorage();
      try {
        await tab.open({ app: ROOM_HOST });
        tab.replaceController('v494');
        await at(PROMPT_MS);
        tab.install('v495');
        await at(2 * PROMPT_MS);
        dialog(0).answer('ok');
        await at(2 * PROMPT_MS + 50);
        foreignPromptLease('v495');
        await at(2 * PROMPT_MS + 100);
        tab.install('v496');
        await at(2 * PROMPT_MS + 300);
        expect(mocks.dialogs).toHaveLength(3);
        dialog(2).answer('ok');
        await at(600);
        tab.activate();
        await at(8_000);
      } finally {
        restoreSessionStorage();
      }
    },
    effects: {
      skipWaiting: [],
      navigations: ['doc1 reload', 'doc1 reload'],
      dialogs: [`doc1 ${MSG_HOST}`, `doc1 ${MSG_HOST}`, `doc1 ${MSG_HOST}`],
      markers: NO_MARKERS,
    },
  },
  {
    id: 'X12d',
    from: 'reload-scheduled',
    event:
      'as X12, but the newer worker installs before the prompt loses its lease: the prompt lets go and takes up the newer worker with a quiet SKIP_WAITING',
    then: 'passive, latched',
    label:
      '[keeps: C6-9] [flips timing: C6-10, owner decision P3-9 A: the quiet promotion waits until the page loads are quiet]',
    async run(tab) {
      await tab.open({ app: ROOM_HOST });
      tab.replaceController('v494');
      await at(PROMPT_MS);
      tab.install('v495');
      await at(2 * PROMPT_MS);
      dialog(0).answer('ok');
      await at(2 * PROMPT_MS + 50);
      tab.install('v496');
      await at(2 * PROMPT_MS + 100);
      foreignPromptLease('v495');
      await at(1_500);
    },
    effects: {
      skipWaiting: ['doc1 → v496'],
      navigations: ['doc1 reload'],
      dialogs: [`doc1 ${MSG_HOST}`, `doc1 ${MSG_HOST}`],
      markers: {
        ...NO_MARKERS,
        'sw-updated-at': 't+200',
        'sw-controller-confirmed-at': 't+200',
      },
    },
  },
  {
    id: 'X13b',
    from: 'passive, latched',
    event: 'X13, then the quietly promoted worker activates before the reload recovers',
    then: 'reload-scheduled',
    label:
      '[keeps: C6-9] [flips timing: C6-10, owner decision P3-9 A: the quiet promotion waits until the page loads are quiet]',
    async run(tab) {
      await tab.open({ app: ROOM_HOST });
      tab.replaceController('v494');
      await at(PROMPT_MS);
      tab.install('v495');
      await at(2 * PROMPT_MS);
      dialog(0).answer('ok');
      await at(2 * PROMPT_MS + 50);
      dialog(1).answer('secondary');
      await at(2 * PROMPT_MS + 100);
      tab.install('v496');
      await at(1_400);
      tab.activate();
      await at(8_000);
    },
    effects: {
      skipWaiting: ['doc1 → v496'],
      navigations: ['doc1 reload', 'doc1 reload'],
      dialogs: [`doc1 ${MSG_HOST}`, `doc1 ${MSG_HOST}`],
      markers: {
        ...NO_MARKERS,
        'sw-updated-at': 't+5224',
        'sw-controller-confirmed-at': 't+5224',
      },
    },
  },
  {
    id: 'X14b',
    from: 'awaiting-local-controller, latched',
    event: 'X14, but the newer worker activates before the reload recovers',
    then: 'reload-scheduled',
    label: '[keeps: C6-9]',
    async run(tab) {
      await tab.open({ app: ROOM_HOST });
      tab.replaceController('v494');
      await at(PROMPT_MS);
      tab.install('v495');
      await at(2 * PROMPT_MS);
      dialog(0).answer('ok');
      await at(2 * PROMPT_MS + 50);
      tab.install('v496');
      dialog(1).answer('ok');
      await at(2 * PROMPT_MS + 100);
      tab.activate();
      await at(8_000);
    },
    effects: {
      skipWaiting: ['doc1 → v496'],
      navigations: ['doc1 reload', 'doc1 reload'],
      dialogs: [`doc1 ${MSG_HOST}`, `doc1 ${MSG_HOST}`],
      markers: {
        ...NO_MARKERS,
        'sw-updated-at': 't+5224',
        'sw-controller-confirmed-at': 't+5224',
      },
    },
  },
  {
    id: 'X16',
    from: 'reload-scheduled',
    event:
      "a hosted room asks about two updates other tabs applied; both offers are answered Apply, the second while the first Apply's reload is pending",
    then: 'reload-scheduled',
    label: '[keeps: C6-9]',
    async run(tab) {
      await tab.open({ app: ROOM_HOST });
      tab.replaceController('v494');
      await at(PROMPT_MS);
      tab.replaceController('v495');
      await at(2 * PROMPT_MS);
      expect(mocks.dialogs).toHaveLength(2);
      dialog(0).answer('ok');
      await at(2 * PROMPT_MS + 20);
      dialog(1).answer('ok');
      await at(8_000);
    },
    effects: {
      skipWaiting: [],
      navigations: ['doc1 reload'],
      dialogs: [`doc1 ${MSG_HOST}`, `doc1 ${MSG_HOST}`],
      markers: {
        ...NO_MARKERS,
        'sw-updated-at': 't+200',
        'sw-controller-confirmed-at': 't+200',
      },
    },
  },
  {
    id: 'X17',
    from: 'reload-scheduled',
    event:
      "a hosted room: another tab applies an update while this tab's own prompt is open; the earlier offer is answered Apply; the prompt then loses its lease while the reload is pending",
    then: 'passive, latched',
    label: '[keeps: C6-9]',
    async run(tab) {
      await tab.open({ app: ROOM_HOST });
      tab.replaceController('v494');
      await at(PROMPT_MS);
      tab.install('v495');
      await at(2 * PROMPT_MS);
      expect(mocks.dialogs).toHaveLength(2);
      tab.replaceController('v496');
      await at(2 * PROMPT_MS + 50);
      dialog(0).answer('ok');
      await at(2 * PROMPT_MS + 100);
      foreignPromptLease('v495');
      await at(8_000);
    },
    effects: {
      skipWaiting: [],
      navigations: ['doc1 reload'],
      dialogs: [`doc1 ${MSG_HOST}`, `doc1 ${MSG_HOST}`],
      markers: {
        ...NO_MARKERS,
        'sw-updated-at': 't+250',
        'sw-controller-confirmed-at': 't+250',
      },
    },
  },
  {
    id: 'X18',
    from: 'reload-scheduled',
    event:
      'as X12, but another tab activates the prompted worker while the reload is pending, and the prompt is then answered Later (not reachable by a user)',
    then: 'passive, latched',
    label: '[keeps: C6-9]',
    async run(tab) {
      await tab.open({ app: ROOM_HOST });
      tab.replaceController('v494');
      await at(PROMPT_MS);
      tab.install('v495');
      await at(2 * PROMPT_MS);
      dialog(0).answer('ok');
      await at(2 * PROMPT_MS + 50);
      tab.replaceController('v495');
      await at(2 * PROMPT_MS + 100);
      dialog(1).answer('secondary');
      await at(8_000);
    },
    effects: {
      skipWaiting: [],
      navigations: ['doc1 reload', 'doc1 reload'],
      dialogs: [`doc1 ${MSG_HOST}`, `doc1 ${MSG_HOST}`],
      markers: {
        ...NO_MARKERS,
        'sw-updated-at': 't+5224',
        'sw-controller-confirmed-at': 't+5224',
      },
    },
  },

  {
    id: 'X19',
    from: 'reload-scheduled',
    event:
      "a hosted room: while another tab's update is offered, a pre-protocol worker (it never answers the generation request) takes over; the offer is answered Apply before that worker's generation request times out",
    then: 'reload-scheduled',
    label: '[keeps: C6-9]',
    async run(tab) {
      await tab.open({ app: ROOM_HOST });
      tab.replaceController('v494');
      await at(PROMPT_MS);
      tab.replaceController('v495', { silent: true });
      await at(2 * PROMPT_MS);
      dialog(0).answer('ok');
      await at(8_000);
    },
    effects: {
      skipWaiting: [],
      navigations: ['doc1 reload', 'doc1 reload'],
      dialogs: [`doc1 ${MSG_HOST}`],
      markers: {
        ...NO_MARKERS,
        'sw-updated-at': 't+5224',
        'sw-controller-confirmed-at': 't+5224',
      },
    },
  },

  // ── The reload recovers while the prompt is still open ──────────────
  // Scheduling the reload set aside the open prompt's phase, so the recovery
  // returns the page to passive with that prompt still open (the design's
  // overwrite path). The prompt is answered only after the recovery.
  {
    id: 'X20',
    from: 'passive',
    event:
      'X12 up to its Apply; the reload recovers with the prompt open; the prompt is answered Later; another tab then applies a newer update',
    then: 'passive',
    label: '[keeps: C6-9]',
    async run(tab) {
      await recoverWithPromptOpen(tab);
      dialog(1).answer('secondary');
      await at(6_500);
      tab.replaceController('v496');
      await at(7_000);
    },
    effects: {
      skipWaiting: [],
      navigations: ['doc1 reload'],
      dialogs: [`doc1 ${MSG_HOST}`, `doc1 ${MSG_HOST}`, `doc1 ${MSG_HOST}`],
      markers: {
        ...NO_MARKERS,
        'sw-updated-at': 't+200',
        'sw-controller-confirmed-at': 't+200',
      },
    },
  },
  {
    id: 'X21',
    from: 'passive',
    event:
      "as X20, but the prompt is answered Apply: another tab's update already took over, so the page reloads for it without SKIP_WAITING; the prompted worker activates while that reload is pending",
    then: 'reload-scheduled',
    label: '[keeps: C6-9]',
    async run(tab) {
      await recoverWithPromptOpen(tab);
      dialog(1).answer('ok');
      await at(6_500);
      tab.activate();
      await at(7_000);
    },
    effects: {
      skipWaiting: [],
      navigations: ['doc1 reload', 'doc1 reload'],
      dialogs: [`doc1 ${MSG_HOST}`, `doc1 ${MSG_HOST}`],
      markers: {
        ...NO_MARKERS,
        'sw-updated-at': 't+6000',
        'sw-controller-confirmed-at': 't+6000',
      },
    },
  },
  {
    id: 'X22',
    from: 'passive',
    event:
      'as X20, but a newer worker installs before the prompt is answered Apply: one SKIP_WAITING, the Apply to the replacement (on main the cooldown promotion sent one first; since C6-10 it waits for quiet and finds the worker taken)',
    then: 'reload-scheduled',
    label: '[flips: C6-10, owner decision P3-9 A]',
    async run(tab) {
      await recoverWithPromptOpen(tab);
      tab.install('v496');
      await at(6_200);
      dialog(1).answer('ok');
      await at(6_500);
      tab.activate();
      await at(7_000);
    },
    effects: {
      skipWaiting: ['doc1 → v496'],
      navigations: ['doc1 reload', 'doc1 reload'],
      dialogs: [`doc1 ${MSG_HOST}`, `doc1 ${MSG_HOST}`],
      markers: {
        ...NO_MARKERS,
        'sw-updated-at': 't+6500',
        'sw-controller-confirmed-at': 't+6500',
      },
    },
  },
  {
    id: 'P3-7',
    from: 'reload-scheduled',
    event:
      "a room guest's Apply: the /CODE return recovers at its commit deadline; the same generation is then seen again (a duplicate controllerchange, a successor of the same generation); later a newer update activates",
    then: 'passive',
    label: '[keeps: C6-9] [owner decision P3-7 A: a recovered Apply stays passive]',
    async run(tab) {
      await tab.open({ app: ROOM_GUEST });
      tab.install('v494');
      await at(PROMPT_MS);
      dialog(0).answer('ok');
      await at(500);
      tab.activate();
      await at(500 + PAINT_MS + COMMIT_DEADLINE_MS + 100);
      expect(tab.navigations()).toEqual([`doc1 href /${ROOM_CODE}`]);
      // The same generation does not bring the dialog back.
      tab.replaceController('v494');
      await at(6_500);
      expect(mocks.dialogs).toHaveLength(1);
      tab.replaceController('v495');
      await at(7_000);
    },
    effects: {
      skipWaiting: ['doc1 → v494'],
      navigations: [`doc1 href /${ROOM_CODE}`],
      dialogs: [`doc1 ${MSG_GUEST}`, `doc1 ${MSG_GUEST}`],
      markers: {
        ...NO_MARKERS,
        'sw-updated-at': 't+500',
        'sw-controller-confirmed-at': 't+500',
        mxqr_reconnect_target: ROOM_CODE,
      },
    },
  },
];

// ─── Suite ───────────────────────────────────────────────────────────

let tab: Tab | null = null;
const originalServiceWorker = Object.getOwnPropertyDescriptor(navigator, 'serviceWorker');
const originalReadyState = Object.getOwnPropertyDescriptor(document, 'readyState');

beforeEach(() => {
  vi.useFakeTimers({ now: T0 });
  sessionStorage.clear();
  localStorage.clear();
  mocks.dialogs.length = 0;
  Object.assign(mocks.app, OUTSIDE);
  Object.defineProperty(document, 'readyState', { configurable: true, value: 'complete' });
  tab = null;
});

afterEach(() => {
  tab?.close();
  vi.clearAllTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
  document.documentElement.className = '';
  Reflect.deleteProperty(document, 'visibilityState');
  if (originalServiceWorker)
    Object.defineProperty(navigator, 'serviceWorker', originalServiceWorker);
  else Reflect.deleteProperty(navigator, 'serviceWorker');
  if (originalReadyState) Object.defineProperty(document, 'readyState', originalReadyState);
  sessionStorage.clear();
  localStorage.clear();
  vi.useRealTimers();
});

describe('update machine transition table on the real navigation owner (C6-9 increment 1)', () => {
  it.each(ROWS)('$id $from: $event -> $then $label', async (row) => {
    tab = createTab('v493');
    await row.run(tab);
    expect(observe(tab)).toEqual(row.effects);
  });
});

/**
 * The stalled-Apply-then-logo case: C6-9 increment 2 recorded it as the input
 * of C6-10 (owner decision P3-10 A, "absorb an already-approved late
 * activation, only if reproduced first"), and C6-10 flipped it. Apply sends
 * SKIP_WAITING and the activation stalls (as Chromium's did for 43-66 s while
 * a page was loading, 2026-10-17). On main 08003954 and C6-9 the logo reset
 * sent a second SKIP_WAITING, waited its 1.5 s and went home; the new home
 * document opened under the old controller with the worker still waiting, and
 * when the late activation reached it, it reloaded once more (within the 30 s
 * cooldown, after promoting the worker a third time) or asked again and
 * reloaded on the answer (after it). Since C6-10 the logo waits for the Apply's
 * activation until its prepare window closes and sends nothing (P3-8 A); the
 * new document, which already runs that generation's code (navigation is
 * network-first, browser/service-worker.ts), absorbs the late activation: no
 * reload, no dialog, no toast (P3-10 A). A document that runs older code (a
 * cache fallback) still reloads. Since forced update Inc 5 (train 9.0.14) the
 * same document also promotes a still-waiting worker of that generation
 * quietly after the 30 s cooldown instead of asking again.
 */
describe('Apply while the old worker still finishes a download', () => {
  it('shows the reset screen at once and leaves as soon as the new worker takes control', async () => {
    tab = createTab('v493');
    const page = await tab.open({ app: ROOM_HOST });
    tab.install('v494');
    await at(PROMPT_MS);
    dialog(0).answer('ok');
    await at(PROMPT_MS + 1);
    expect(page.owner.isSessionResetPending()).toBe(true);
    await at(PROMPT_MS + PAINT_MS + 1_000);
    expect(tab.navigations()).toEqual([]);
    tab.activate();
    await at(PROMPT_MS + PAINT_MS + 1_001);
    expect(tab.navigations()).toEqual(['doc1 reload']);
  });

  it('leaves at the end of the prepare window without it, and does not confirm an activation that lands after', async () => {
    tab = createTab('v493');
    await tab.open({ app: ROOM_GUEST });
    tab.install('v494');
    await at(PROMPT_MS);
    dialog(0).answer('ok');
    await at(PROMPT_MS + PAINT_MS + NAVIGATION_PREPARE_TIMEOUT_MS);
    expect(tab.navigations()).toEqual([`doc1 href /${ROOM_CODE}`]);
    await at(4_000);
    tab.activate();
    await at(4_100);
    expect(observe(tab)).toEqual({
      skipWaiting: ['doc1 → v494'],
      navigations: [`doc1 href /${ROOM_CODE}`],
      dialogs: [`doc1 ${MSG_GUEST}`],
      markers: {
        ...NO_MARKERS,
        'sw-updated-at': `t+${PROMPT_MS}`,
        mxqr_reconnect_target: ROOM_CODE,
      },
    });
  });

  it('gives the room back when that reload does not take the page away, and asks again when the activation lands', async () => {
    tab = createTab('v493');
    const page = await tab.open({ app: ROOM_HOST });
    tab.install('v494');
    await at(PROMPT_MS);
    dialog(0).answer('ok');
    await at(12_000);
    expect(page.owner.isSessionResetPending()).toBe(false);
    expect(tab.navigations()).toEqual(['doc1 reload']);
    tab.activate();
    await at(12_000 + PAINT_MS);
    expect(tab.navigations()).toEqual(['doc1 reload']);
    expect(mocks.dialogs.map(({ message }) => message)).toEqual([MSG_HOST, MSG_HOST]);
  });
});

describe('a stalled Apply and the document after it (C6-9 input, flipped by C6-10 / P3-10 A)', () => {
  /** Apply in an idle page and a stalled activation: its reload leaves without it. */
  async function stallApplyUntilItsReload(): Promise<Tab> {
    const stalled = createTab('v493');
    tab = stalled;
    const page = await stalled.open({ app: OUTSIDE });
    stalled.install('v494');
    await at(PROMPT_MS);
    dialog(0).answer('ok');
    await at(PROMPT_MS + 1_500);
    // The Apply's reload waits for its activation...
    expect(stalled.navigations()).toEqual([]);
    expect(stalled.skipWaiting).toEqual(['doc1 → v494']);
    // ...until its prepare window closes, then leaves.
    await at(PROMPT_MS + PAINT_MS + NAVIGATION_PREPARE_TIMEOUT_MS);
    expect(stalled.navigations()).toEqual(['doc1 reload']);
    expect(stalled.skipWaiting).toEqual(['doc1 → v494']);
    page.pagehide();
    return stalled;
  }

  it('within the 30 s cooldown, the new document absorbs the late activation of the generation it runs: no reload, no dialog [flipped: C6-10, owner decision P3-10 A]', async () => {
    const stalled = await stallApplyUntilItsReload();
    await stalled.open({ app: OUTSIDE, navigation: 'reload', build: 'v494' });
    await at(3_500);
    stalled.activate();
    await at(6_000);
    // The absorbing document is aligned with its new controller, as after the
    // aligned reload: the new worker may retire the old caches now.
    expect(stalled.requestCacheStatus()).toMatchObject({ cacheVersion: 'v494', ready: true });

    // Until C6-10: three SKIP_WAITING sends for one Apply, and the new home
    // document reloaded once more (on the logo path of that time).
    expect(observe(stalled)).toEqual({
      skipWaiting: ['doc1 → v494'],
      navigations: ['doc1 reload'],
      dialogs: [`doc1 ${MSG_APPLY}`],
      markers: {
        ...NO_MARKERS,
        'sw-updated-at': 't+3500',
        'sw-controller-confirmed-at': 't+3500',
      },
    });
  });

  it('a new document that runs the older code (a cache fallback) is not absorbed: it reloads for the late activation [added: C6-10, owner decision P3-10 A]', async () => {
    const stalled = await stallApplyUntilItsReload();
    await stalled.open({ app: OUTSIDE, navigation: 'reload', build: 'v493' });
    await at(3_500);
    stalled.activate();
    await at(3_500 + PAINT_MS);

    expect(observe(stalled)).toEqual({
      skipWaiting: ['doc1 → v494'],
      navigations: ['doc1 reload', 'doc2 reload'],
      dialogs: [`doc1 ${MSG_APPLY}`],
      markers: {
        ...NO_MARKERS,
        'sw-updated-at': 't+3500',
        'sw-controller-confirmed-at': 't+3500',
      },
    });
  });

  it('after the cooldown, the new document promotes the waiting worker of the generation it runs once its loads are quiet, without asking again; the activation is absorbed with no reload [flipped: C6-10, owner decision P3-10 A] [flipped: forced update Inc 5, P3-10 A extended to a late install]', async () => {
    const stalled = await stallApplyUntilItsReload();
    await at(40_000);
    await stalled.open({ app: OUTSIDE, navigation: 'reload', build: 'v494' });
    // The quiet promotion waits for the page's loads to go quiet (1 s).
    await at(40_000 + 1_000 + PROMPT_MS);
    expect(mocks.dialogs).toHaveLength(1);
    expect(stalled.skipWaiting).toEqual(['doc1 → v494', 'doc2 → v494']);
    stalled.activate();
    await at(42_000);
    expect(stalled.requestCacheStatus()).toMatchObject({ cacheVersion: 'v494', ready: true });
    await at(42_000 + PAINT_MS);

    // Until C6-10 the activation waited for the dialog, and its Apply then
    // reloaded the new document (on the logo path of that time).
    // From C6-10 until forced update Inc 5 the new document asked again (a
    // second update dialog) and the late activation withdrew it.
    expect(observe(stalled)).toEqual({
      skipWaiting: ['doc1 → v494', 'doc2 → v494'],
      navigations: ['doc1 reload'],
      dialogs: [`doc1 ${MSG_APPLY}`],
      markers: {
        ...NO_MARKERS,
        'sw-updated-at': 't+41100',
        'sw-controller-confirmed-at': 't+41100',
      },
    });
  });
});

/**
 * The absorb is scoped to this tab's own request (owner decision P3-10 A):
 * a document absorbs an activation only while the next-document markers say
 * an earlier document of this tab asked for one and did not see it land. A
 * document that already runs the new code, opened with no such request,
 * treats another tab's activation as before (R2 review pin).
 */
describe('a document already on the new code, with no request of its own (P3-10 A scope)', () => {
  it('outside a room, makes its aligned reload when another tab applies that generation [added: R2 review]', async () => {
    tab = createTab('v493');
    await tab.open({ app: OUTSIDE, navigation: 'navigate', build: 'v494' });
    await at(1_000);
    tab.replaceController('v494');
    await at(1_000 + PAINT_MS);

    expect(observe(tab)).toEqual({
      skipWaiting: [],
      navigations: ['doc1 reload'],
      dialogs: [],
      markers: {
        ...NO_MARKERS,
        'sw-updated-at': 't+1000',
        'sw-controller-confirmed-at': 't+1000',
      },
    });
  });

  it('in a room, asks once when another tab applies that generation [added: R2 review]', async () => {
    tab = createTab('v493');
    await tab.open({ app: ROOM_GUEST, navigation: 'navigate', build: 'v494' });
    await at(1_000);
    tab.replaceController('v494');
    await at(1_000 + PROMPT_MS);

    expect(observe(tab)).toEqual({
      skipWaiting: [],
      navigations: [],
      dialogs: [`doc1 ${MSG_GUEST}`],
      markers: NO_MARKERS,
    });
  });
});

// ─── Forced update (train 9.0.14, Inc 5) ─────────────────────────────

/**
 * The forced update (RO-22 forced entry; RO-51 return-time precedence). A
 * refusal below the App build floor reaches the machine through the port in
 * src/core/app-build.ts; the page builds here are v785 and the floor 786, so
 * the page is below it. Every row takes the hourly update-check lease first
 * (another tab checked a moment ago), so each `reg.update()` it counts is the
 * forced entry's own.
 */
describe('forced update on the real navigation owner (train 9.0.14)', () => {
  const FORCED_APPLY_KEY = 'mxqr-forced-apply';
  const PAGE_BUILD = 'v785';
  const CREATING_HOST: AppModel = {
    role: 'host',
    sessionStarted: false,
    roomId: null,
    joinCode: '',
  };

  /** The forced-update port of the live document (the module graph `open` loaded). */
  const livePort = (): Promise<typeof import('../app-build.ts')> => import('../app-build.ts');

  const forcedRequest = (
    overrides: { minAppBuild?: unknown; admitted?: boolean; returnCode?: string | null } = {},
  ) => ({ minAppBuild: 786, admitted: false, returnCode: null, ...overrides });

  /** Every dialog asked for: its document, kind, message and how it closed. */
  function dialogLog(): string[] {
    return mocks.dialogs.map((entry) => {
      const kind =
        entry.title !== 'dialog.sw_update_title' ? entry.title : entry.later ? 'later' : 'forced';
      const closed = entry.outcome === undefined ? '' : ` -> ${entry.outcome}`;
      return `doc${entry.doc} ${kind} ${entry.message}${closed}`;
    });
  }

  /** The dialog on screen: dialog.ts shows one at a time, in order, skipping withdrawn ones. */
  function onScreen(): string | null {
    const log = dialogLog();
    const index = mocks.dialogs.findIndex((entry) => entry.outcome === undefined);
    return index === -1 ? null : (log[index] ?? null);
  }

  beforeEach(() => {
    localStorage.setItem(
      'mxqr-sw-update-check-lease-v1',
      JSON.stringify({
        owner: 'client:another-tab',
        updatedAt: Date.now(),
        expiresAt: Date.now() + 3_600_000,
      }),
    );
  });

  it('F1 a worker is waiting: the forced dialog has no Later, Back and Escape keep it; Apply sends one SKIP_WAITING through the sink, then the aligned reload', async () => {
    tab = createTab(PAGE_BUILD);
    tab.install('v786');
    await tab.open({ app: OUTSIDE, build: PAGE_BUILD });
    const port = await livePort();
    expect(port.isForcedAppUpdatePending()).toBe(false);

    expect(port.requestForcedAppUpdate(forcedRequest())).toBe(true);
    expect(port.isForcedAppUpdatePending()).toBe(true);
    expect(dialogLog()).toEqual([`doc1 forced ${MSG_APPLY}`]);
    expect(dialog(0)).toMatchObject({ later: false, closeOnBack: false });
    // The startup offer of that worker waited for quiet loads; it yields.
    await at(2_000);
    expect(dialogLog()).toEqual([`doc1 forced ${MSG_APPLY}`]);

    dialog(0).answer('ok');
    await at(2_100);
    expect(tab.skipWaiting).toEqual(['doc1 → v786']);
    expect(sessionStorage.getItem(FORCED_APPLY_KEY)).toBe('785:786');
    tab.activate();
    await at(2_100 + PAINT_MS);
    expect(observe(tab)).toEqual({
      skipWaiting: ['doc1 → v786'],
      navigations: ['doc1 reload'],
      dialogs: [`doc1 ${MSG_APPLY}`],
      markers: { ...NO_MARKERS, 'sw-updated-at': 't+2100', 'sw-controller-confirmed-at': 't+2100' },
    });
    expect(tab.updates).toEqual([]);
  });

  it('F2 no worker is waiting: reg.update once at the latch; Apply asks for the activation, updates once more and reloads unconfirmed; the next document absorbs its generation', async () => {
    tab = createTab(PAGE_BUILD);
    const page = await tab.open({ app: OUTSIDE, build: PAGE_BUILD });
    const port = await livePort();

    expect(port.requestForcedAppUpdate(forcedRequest())).toBe(true);
    expect(tab.updates).toEqual(['doc1']);
    expect(dialogLog()).toEqual([`doc1 forced ${MSG_APPLY}`]);
    await at(1_000);
    dialog(0).answer('ok');
    await at(1_000 + PAINT_MS);
    expect(tab.updates).toEqual(['doc1', 'doc1']);
    expect(tab.navigations()).toEqual(['doc1 reload']);
    expect(readMarkers()).toEqual({ ...NO_MARKERS, 'sw-updated-at': 't+1000' });
    expect(sessionStorage.getItem(FORCED_APPLY_KEY)).toBe('785:786');

    // The reload's own update check installed the new worker, and the reload
    // loaded the newest code (navigation is network-first).
    tab.install('v786');
    page.pagehide();
    await tab.open({ app: OUTSIDE, navigation: 'reload', build: 'v786' });
    await at(3_000);
    tab.activate();
    await at(3_000 + PAINT_MS);
    expect(observe(tab)).toEqual({
      skipWaiting: ['doc2 → v786'],
      navigations: ['doc1 reload'],
      dialogs: [`doc1 ${MSG_APPLY}`],
      markers: { ...NO_MARKERS, 'sw-updated-at': 't+3000', 'sw-controller-confirmed-at': 't+3000' },
    });
  });

  it('F2b the new worker installs 40 s after that reload: the document that asked for it promotes it quietly and absorbs it, with no dialog and no second reload', async () => {
    tab = createTab(PAGE_BUILD);
    const page = await tab.open({ app: OUTSIDE, build: PAGE_BUILD });
    const port = await livePort();
    port.requestForcedAppUpdate(forcedRequest());
    await at(1_000);
    dialog(0).answer('ok');
    await at(1_000 + PAINT_MS);
    page.pagehide();
    await tab.open({ app: OUTSIDE, navigation: 'reload', build: 'v786' });

    await at(41_100);
    tab.install('v786');
    await at(41_100 + 1_000 + PROMPT_MS);
    expect(tab.skipWaiting).toEqual(['doc2 → v786']);
    tab.activate();
    await at(43_000);
    expect(observe(tab)).toEqual({
      skipWaiting: ['doc2 → v786'],
      navigations: ['doc1 reload'],
      dialogs: [`doc1 ${MSG_APPLY}`],
      markers: {
        ...NO_MARKERS,
        'sw-updated-at': 't+42200',
        'sw-controller-confirmed-at': 't+42200',
      },
    });
  });

  it('F2c a document already on the new code with no request of its own takes a late install of that code without a dialog while it is the only window: one quiet SKIP_WAITING once its loads are quiet, and the activation is absorbed with no reload, no dialog and no marker [flipped: App 9.0.854, owner decision 2026-12-03]', async () => {
    tab = createTab(PAGE_BUILD);
    await tab.open({ app: OUTSIDE, build: 'v786' });
    await at(40_000);
    tab.install('v786');
    await at(40_000 + PROMPT_MS);
    // Until App 9.0.854 the dialog with Later was open here.
    expect(mocks.dialogs).toEqual([]);
    expect(tab.windowQuestions).toEqual(['doc1 → v786']);
    expect(tab.skipWaiting).toEqual([]);
    await at(41_000 + PROMPT_MS);
    expect(tab.windowQuestions).toEqual(['doc1 → v786', 'doc1 → v786']);
    expect(tab.skipWaiting).toEqual(['doc1 → v786']);
    tab.activate();
    await at(42_000);
    expect(tab.requestCacheStatus()).toMatchObject({ cacheVersion: 'v786', ready: true });
    await at(42_000 + PAINT_MS + COMMIT_DEADLINE_MS);
    expect(observe(tab)).toEqual({
      skipWaiting: ['doc1 → v786'],
      navigations: [],
      dialogs: [],
      markers: NO_MARKERS,
    });
  });

  it('F2d a host reloaded in place by a forced Apply without a worker: a generation other than its own taking control within the 30 s cooldown gets the aligned reload, not the activated-elsewhere dialog [added: old-version removal train 2, OV-B09, passes before and after]', async () => {
    tab = createTab(PAGE_BUILD);
    const page = await tab.open({ app: ROOM_HOST, build: PAGE_BUILD });
    const port = await livePort();
    expect(port.requestForcedAppUpdate(forcedRequest({ admitted: true }))).toBe(true);
    await at(1_000);
    dialog(0).answer('ok');
    await at(1_000 + PAINT_MS);
    // A Standard host reloads in place, with its request recorded unconfirmed.
    expect(tab.navigations()).toEqual(['doc1 reload']);
    expect(readMarkers()).toEqual({ ...NO_MARKERS, 'sw-updated-at': 't+1000' });

    // The host takes its room again in the new document, which runs v786
    // (so it would absorb v786). Another tab applies a newer release first.
    page.pagehide();
    await tab.open({ app: ROOM_HOST, navigation: 'reload', build: 'v786' });
    await at(3_000);
    tab.replaceController('v787');
    await at(3_000 + PAINT_MS);

    // Without the unfinished-update-reload branch of
    // handlePassiveControllerChange, this host would be asked again with the
    // room host's update dialog.
    expect(observe(tab)).toEqual({
      skipWaiting: [],
      navigations: ['doc1 reload', 'doc2 reload'],
      dialogs: [`doc1 ${MSG_HOST}`],
      markers: { ...NO_MARKERS, 'sw-updated-at': 't+3000', 'sw-controller-confirmed-at': 't+3000' },
    });
  });

  it('F4 the ordinary prompt is open: the forced request withdraws it and offers the same worker without Later', async () => {
    tab = createTab(PAGE_BUILD);
    await tab.open({ app: OUTSIDE, build: PAGE_BUILD });
    const port = await livePort();
    tab.install('v786');
    await at(PROMPT_MS);
    expect(dialogLog()).toEqual([`doc1 later ${MSG_APPLY}`]);

    expect(port.requestForcedAppUpdate(forcedRequest())).toBe(true);
    expect(dialogLog()).toEqual([
      `doc1 later ${MSG_APPLY} -> superseded`,
      `doc1 forced ${MSG_APPLY}`,
    ]);
    expect(onScreen()).toBe(`doc1 forced ${MSG_APPLY}`);
    await at(2 * PROMPT_MS);
    expect(mocks.dialogs).toHaveLength(2);
    expect(tab.updates).toEqual([]);
    dialog(1).answer('ok');
    await at(3 * PROMPT_MS);
    expect(tab.skipWaiting).toEqual(['doc1 → v786']);
    tab.activate();
    await at(3 * PROMPT_MS + PAINT_MS);
    expect(tab.navigations()).toEqual(['doc1 reload']);
  });

  it('F4b an ordinary offer still resolving the worker generation returns silently: one forced dialog, whose Apply still activates', async () => {
    tab = createTab(PAGE_BUILD);
    await tab.open({ app: OUTSIDE, build: PAGE_BUILD });
    const port = await livePort();
    // A worker that never answers the generation request: 750 ms to resolve.
    tab.install('v786', { silent: true });
    await at(100);
    expect(port.requestForcedAppUpdate(forcedRequest())).toBe(true);
    await at(2_000);
    expect(dialogLog()).toEqual([`doc1 forced ${MSG_APPLY}`]);
    dialog(0).answer('ok');
    await at(2_100);
    expect(tab.skipWaiting).toEqual(['doc1 → v786']);
  });

  it('F4b an ordinary offer still electing the prompt lease releases it and returns silently', async () => {
    tab = createTab(PAGE_BUILD);
    await tab.open({ app: OUTSIDE, build: PAGE_BUILD });
    const port = await livePort();
    tab.install('v786');
    // Without Web Locks the election settles for 50 ms after writing the lease.
    await at(10);
    expect(localStorage.getItem('mxqr-sw-update-prompt-lease-v1')).not.toBeNull();
    expect(port.requestForcedAppUpdate(forcedRequest())).toBe(true);
    await at(2 * PROMPT_MS);
    expect(dialogLog()).toEqual([`doc1 forced ${MSG_APPLY}`]);
    expect(localStorage.getItem('mxqr-sw-update-prompt-lease-v1')).toBeNull();
    dialog(0).answer('ok');
    await at(3 * PROMPT_MS);
    expect(tab.skipWaiting).toEqual(['doc1 → v786']);
  });

  it('F5 the lineage key of this build and floor: false and no dialog, so the caller shows its own error', async () => {
    sessionStorage.setItem(FORCED_APPLY_KEY, '785:786');
    tab = createTab(PAGE_BUILD);
    await tab.open({ app: OUTSIDE, build: PAGE_BUILD });
    const port = await livePort();

    expect(port.requestForcedAppUpdate(forcedRequest())).toBe(false);
    expect(port.isForcedAppUpdatePending()).toBe(false);
    await at(1_000);
    expect(mocks.dialogs).toHaveLength(0);
    expect(tab.updates).toEqual([]);
  });

  it('F5b the same build with a stored floor not lower is guarded; a higher floor presents once and the key never moves down', async () => {
    sessionStorage.setItem(FORCED_APPLY_KEY, '785:787');
    tab = createTab(PAGE_BUILD);
    await tab.open({ app: OUTSIDE, build: PAGE_BUILD });
    const port = await livePort();

    expect(port.requestForcedAppUpdate(forcedRequest({ minAppBuild: 786 }))).toBe(false);
    expect(port.requestForcedAppUpdate(forcedRequest({ minAppBuild: 787 }))).toBe(false);
    expect(mocks.dialogs).toHaveLength(0);
    expect(port.requestForcedAppUpdate(forcedRequest({ minAppBuild: 788 }))).toBe(true);
    expect(dialogLog()).toEqual([`doc1 forced ${MSG_APPLY}`]);
    dialog(0).answer('ok');
    await at(PAINT_MS);
    expect(sessionStorage.getItem(FORCED_APPLY_KEY)).toBe('785:788');
  });

  it('F5b a key of an older build does not guard this one, and an Apply keeps a higher stored floor', async () => {
    sessionStorage.setItem(FORCED_APPLY_KEY, '784:787');
    tab = createTab(PAGE_BUILD);
    await tab.open({ app: OUTSIDE, build: PAGE_BUILD });
    const port = await livePort();

    expect(port.requestForcedAppUpdate(forcedRequest({ minAppBuild: 786 }))).toBe(true);
    expect(dialogLog()).toEqual([`doc1 forced ${MSG_APPLY}`]);
    // A higher floor stored for this build while the dialog was up.
    sessionStorage.setItem(FORCED_APPLY_KEY, '785:787');
    dialog(0).answer('ok');
    await at(PAINT_MS);
    expect(sessionStorage.getItem(FORCED_APPLY_KEY)).toBe('785:787');
  });

  it.each(['785:abc', '0785:786', '785', 'x', '785:786:1', ' 785:786', '785:-1'])(
    'F5b a malformed stored key %j counts as absent',
    async (stored) => {
      sessionStorage.setItem(FORCED_APPLY_KEY, stored);
      tab = createTab(PAGE_BUILD);
      await tab.open({ app: OUTSIDE, build: PAGE_BUILD });
      const port = await livePort();
      expect(port.requestForcedAppUpdate(forcedRequest())).toBe(true);
      expect(dialogLog()).toEqual([`doc1 forced ${MSG_APPLY}`]);
    },
  );

  it('F6 a floor this build meets, or a malformed one: false and nothing shown', async () => {
    tab = createTab(PAGE_BUILD);
    await tab.open({ app: OUTSIDE, build: PAGE_BUILD });
    const port = await livePort();
    for (const minAppBuild of [785, 700, 0, -1, 786.5, null, undefined, 'abc', {}]) {
      expect(port.requestForcedAppUpdate(forcedRequest({ minAppBuild })), String(minAppBuild)).toBe(
        false,
      );
    }
    expect(port.isForcedAppUpdatePending()).toBe(false);
    await at(1_000);
    expect(mocks.dialogs).toHaveLength(0);
    expect(tab.updates).toEqual([]);
  });

  it('F7 a second request while the forced dialog is open: true and no second dialog', async () => {
    tab = createTab(PAGE_BUILD);
    await tab.open({ app: OUTSIDE, build: PAGE_BUILD });
    const port = await livePort();
    expect(port.requestForcedAppUpdate(forcedRequest())).toBe(true);
    expect(port.requestForcedAppUpdate(forcedRequest({ admitted: true }))).toBe(true);
    await at(1_000);
    expect(mocks.dialogs).toHaveLength(1);
  });

  it('F8 an update reload already scheduled: the request latches, shows nothing and reports pending', async () => {
    tab = createTab(PAGE_BUILD);
    const page = await scheduleOutsideReload(tab);
    const port = await livePort();
    expect(tab.navigations()).toEqual(['doc1 reload']);

    expect(port.requestForcedAppUpdate(forcedRequest())).toBe(true);
    expect(port.isForcedAppUpdatePending()).toBe(true);
    page.pagehide();
    await at(8_000);
    expect(mocks.dialogs).toHaveLength(0);
    expect(tab.updates).toEqual([]);
  });

  it('F8 an Apply waiting for its activation: the request latches and shows nothing; the activation reloads', async () => {
    tab = createTab(PAGE_BUILD);
    await tab.open({ app: OUTSIDE, build: PAGE_BUILD });
    const port = await livePort();
    tab.install('v786');
    await at(PROMPT_MS);
    dialog(0).answer('ok');
    await at(1_000);
    expect(tab.skipWaiting).toEqual(['doc1 → v786']);

    expect(port.requestForcedAppUpdate(forcedRequest())).toBe(true);
    expect(port.isForcedAppUpdatePending()).toBe(true);
    await at(2_000);
    expect(mocks.dialogs).toHaveLength(1);
    tab.activate();
    await at(2_000 + PAINT_MS);
    expect(tab.navigations()).toEqual(['doc1 reload']);
    expect(tab.updates).toEqual([]);
  });

  it("F8c this document's own forced Apply is reloading: a second request at that floor answers true, shows nothing and reports pending (its lineage key guards only the next document)", async () => {
    tab = createTab(PAGE_BUILD);
    const page = await tab.open({ app: OUTSIDE, build: PAGE_BUILD });
    const port = await livePort();
    expect(port.requestForcedAppUpdate(forcedRequest())).toBe(true);
    dialog(0).answer('ok');
    await at(PAINT_MS);
    expect(tab.navigations()).toEqual(['doc1 reload']);
    expect(sessionStorage.getItem(FORCED_APPLY_KEY)).toBe('785:786');

    expect(port.requestForcedAppUpdate(forcedRequest())).toBe(true);
    expect(port.isForcedAppUpdatePending()).toBe(true);
    // A higher floor is latched the same way, and asks nothing new.
    expect(port.requestForcedAppUpdate(forcedRequest({ minAppBuild: 787 }))).toBe(true);
    page.pagehide();
    await at(8_000);
    expect(mocks.dialogs).toHaveLength(1);
    expect(tab.navigations()).toEqual(['doc1 reload']);
  });

  it("F17b this document's own forced Apply recovers: the forced dialog is presented again, and a request at that floor while it is up answers true with no second dialog; a fallback then presents again", async () => {
    tab = createTab(PAGE_BUILD);
    await tab.open({ app: OUTSIDE, build: PAGE_BUILD });
    const port = await livePort();
    port.requestForcedAppUpdate(forcedRequest());
    dialog(0).answer('ok');
    await at(PAINT_MS);
    expect(tab.navigations()).toEqual(['doc1 reload']);

    await at(PAINT_MS + COMMIT_DEADLINE_MS + PAINT_MS);
    expect(dialogLog()).toEqual([`doc1 forced ${MSG_APPLY} -> ok`, `doc1 forced ${MSG_APPLY}`]);
    expect(port.requestForcedAppUpdate(forcedRequest())).toBe(true);
    expect(port.isForcedAppUpdatePending()).toBe(true);
    expect(mocks.dialogs).toHaveLength(2);

    // The re-presented dialog has no DOM: the next request presents again.
    dialog(1).answer('fallback');
    await at(PAINT_MS + COMMIT_DEADLINE_MS + PAINT_MS + PROMPT_MS);
    expect(port.isForcedAppUpdatePending()).toBe(false);
    expect(port.requestForcedAppUpdate(forcedRequest())).toBe(true);
    expect(mocks.dialogs).toHaveLength(3);
  });

  it('F10 another tab holds the prompt lease: the forced dialog still shows here', async () => {
    tab = createTab(PAGE_BUILD);
    await tab.open({ app: OUTSIDE, build: PAGE_BUILD });
    const port = await livePort();
    foreignPromptLease('v786');
    tab.install('v786');
    await at(1_000);
    expect(mocks.dialogs).toHaveLength(0);

    expect(port.requestForcedAppUpdate(forcedRequest())).toBe(true);
    expect(dialogLog()).toEqual([`doc1 forced ${MSG_APPLY}`]);
    dialog(0).answer('ok');
    await at(1_100);
    expect(tab.skipWaiting).toEqual(['doc1 → v786']);
  });

  it('F11 another tab activates the worker while the forced dialog is open: Apply makes the aligned reload and sends no SKIP_WAITING', async () => {
    tab = createTab(PAGE_BUILD);
    tab.install('v786');
    await tab.open({ app: OUTSIDE, build: PAGE_BUILD });
    const port = await livePort();
    port.requestForcedAppUpdate(forcedRequest());
    await at(500);
    tab.activate();
    await at(1_000);
    expect(tab.navigations()).toEqual([]);
    dialog(0).answer('ok');
    await at(1_000 + PAINT_MS);
    expect(observe(tab)).toEqual({
      skipWaiting: [],
      navigations: ['doc1 reload'],
      dialogs: [`doc1 ${MSG_APPLY}`],
      markers: { ...NO_MARKERS, 'sw-updated-at': 't+1000', 'sw-controller-confirmed-at': 't+1000' },
    });
  });

  it('F12 a generation put off with Later earlier: the forced dialog offers it anyway', async () => {
    tab = createTab(PAGE_BUILD);
    await tab.open({ app: OUTSIDE, build: PAGE_BUILD });
    const port = await livePort();
    tab.install('v786');
    await at(PROMPT_MS);
    dialog(0).answer('secondary');
    await at(1_000);

    expect(port.requestForcedAppUpdate(forcedRequest())).toBe(true);
    expect(dialogLog()).toEqual([
      `doc1 later ${MSG_APPLY} -> secondary`,
      `doc1 forced ${MSG_APPLY}`,
    ]);
    dialog(1).answer('ok');
    await at(1_100);
    expect(tab.skipWaiting).toEqual(['doc1 → v786']);
  });

  it("F13 a Standard host with an open room: the room host's message, and Apply reloads in place", async () => {
    tab = createTab(PAGE_BUILD);
    await tab.open({ app: ROOM_HOST, build: PAGE_BUILD });
    const port = await livePort();
    port.requestForcedAppUpdate(forcedRequest({ admitted: true }));
    expect(dialogLog()).toEqual([`doc1 forced ${MSG_HOST}`]);
    dialog(0).answer('ok');
    await at(PAINT_MS);
    expect(tab.navigations()).toEqual(['doc1 reload']);
    expect(readMarkers()).toEqual({ ...NO_MARKERS, 'sw-updated-at': 't+0' });
  });

  it('F14 a host refused while creating its room (never admitted): the apply message, not the room-closes one', async () => {
    tab = createTab(PAGE_BUILD);
    await tab.open({ app: CREATING_HOST, build: PAGE_BUILD });
    const port = await livePort();
    port.requestForcedAppUpdate(forcedRequest({ admitted: false }));
    expect(dialogLog()).toEqual([`doc1 forced ${MSG_APPLY}`]);
    dialog(0).answer('ok');
    await at(PAINT_MS);
    expect(tab.navigations()).toEqual(['doc1 reload']);
  });

  it("F15 a guest refused on a code typed on the home screen: Apply returns to that room's /CODE start screen", async () => {
    tab = createTab(PAGE_BUILD);
    await tab.open({ app: OUTSIDE, build: PAGE_BUILD });
    const port = await livePort();
    port.requestForcedAppUpdate(forcedRequest({ returnCode: ROOM_CODE }));
    expect(dialogLog()).toEqual([`doc1 forced ${MSG_APPLY}`]);
    dialog(0).answer('ok');
    await at(PAINT_MS);
    expect(tab.navigations()).toEqual([`doc1 href /${ROOM_CODE}`]);
    expect(readMarkers()).toEqual({
      ...NO_MARKERS,
      'sw-updated-at': 't+0',
      mxqr_reconnect_target: ROOM_CODE,
    });
  });

  it('F16 a page without a controller (after a hard reload): the dialog without a worker; Apply updates and reloads', async () => {
    tab = createTab(PAGE_BUILD);
    tab.dropController();
    tab.install('v786');
    await tab.open({ app: OUTSIDE, build: PAGE_BUILD });
    const port = await livePort();
    expect(port.requestForcedAppUpdate(forcedRequest())).toBe(true);
    expect(dialogLog()).toEqual([`doc1 forced ${MSG_APPLY}`]);
    expect(tab.updates).toEqual([]);
    dialog(0).answer('ok');
    await at(PAINT_MS);
    expect(tab.updates).toEqual(['doc1']);
    expect(tab.skipWaiting).toEqual([]);
    expect(tab.navigations()).toEqual(['doc1 reload']);
  });

  it('F17 the update reload recovers (it never committed): the forced dialog is presented again, and a tap is still needed', async () => {
    tab = createTab(PAGE_BUILD);
    await scheduleOutsideReload(tab);
    const port = await livePort();
    port.requestForcedAppUpdate(forcedRequest());
    expect(mocks.dialogs).toHaveLength(0);

    await at(PAINT_MS + COMMIT_DEADLINE_MS + PAINT_MS);
    expect(dialogLog()).toEqual([`doc1 forced ${MSG_APPLY}`]);
    expect(port.isForcedAppUpdatePending()).toBe(true);
    await at(8_000);
    expect(tab.navigations()).toEqual(['doc1 reload']);
    // Another tab's worker already controls this page: Apply aligns with it.
    dialog(0).answer('ok');
    await at(8_000 + PAINT_MS);
    expect(tab.navigations()).toEqual(['doc1 reload', 'doc1 reload']);
    expect(tab.skipWaiting).toEqual([]);
  });

  it('F18 the dialog module has no DOM (fallback): nothing is pending, and the next request presents again', async () => {
    tab = createTab(PAGE_BUILD);
    await tab.open({ app: OUTSIDE, build: PAGE_BUILD });
    const port = await livePort();
    port.requestForcedAppUpdate(forcedRequest());
    dialog(0).answer('fallback');
    await at(PROMPT_MS);
    expect(port.isForcedAppUpdatePending()).toBe(false);
    expect(tab.navigations()).toEqual([]);

    expect(port.requestForcedAppUpdate(forcedRequest())).toBe(true);
    expect(dialogLog()).toEqual([
      `doc1 forced ${MSG_APPLY} -> fallback`,
      `doc1 forced ${MSG_APPLY}`,
    ]);
    // The same floor: no second update check.
    expect(tab.updates).toEqual(['doc1']);
    dialog(1).answer('ok');
    await at(PROMPT_MS + PAINT_MS);
    expect(port.isForcedAppUpdatePending()).toBe(true);
    expect(tab.navigations()).toEqual(['doc1 reload']);
  });

  it('F19 a refusal before the window load event: the early handler shows the forced dialog; the machine keeps its latch, queues no ordinary prompt, and Apply takes the waiting worker', async () => {
    tab = createTab(PAGE_BUILD);
    tab.install('v786');
    const page = await tab.open({ app: OUTSIDE, build: PAGE_BUILD, loaded: false });
    const port = await livePort();

    expect(port.requestForcedAppUpdate(forcedRequest())).toBe(true);
    expect(dialogLog()).toEqual([`doc1 forced ${MSG_APPLY}`]);
    expect(tab.updates).toEqual([]);
    await page.load();
    await at(3_000);
    expect(dialogLog()).toEqual([`doc1 forced ${MSG_APPLY}`]);
    // A worker is waiting, so the takeover needs no update check.
    expect(tab.updates).toEqual([]);

    dialog(0).answer('ok');
    await at(3_100);
    expect(tab.skipWaiting).toEqual(['doc1 → v786']);
    tab.activate();
    await at(3_100 + PAINT_MS);
    expect(tab.navigations()).toEqual(['doc1 reload']);
  });

  it('F20 reg.update runs once when the latched floor rises: the same floor again asks nothing, a higher floor once more', async () => {
    tab = createTab(PAGE_BUILD);
    await tab.open({ app: OUTSIDE, build: PAGE_BUILD });
    const port = await livePort();
    port.requestForcedAppUpdate(forcedRequest({ minAppBuild: 786 }));
    expect(tab.updates).toEqual(['doc1']);
    port.requestForcedAppUpdate(forcedRequest({ minAppBuild: 786 }));
    port.requestForcedAppUpdate(forcedRequest({ minAppBuild: 785 }));
    expect(tab.updates).toEqual(['doc1']);
    port.requestForcedAppUpdate(forcedRequest({ minAppBuild: 787 }));
    expect(tab.updates).toEqual(['doc1', 'doc1']);
    expect(mocks.dialogs).toHaveLength(1);
    dialog(0).answer('ok');
    await at(PAINT_MS);
    expect(sessionStorage.getItem(FORCED_APPLY_KEY)).toBe('785:787');
  });

  it('F21 a worker installs while the dialog without a worker is open: Apply hands it to the Apply branch (one SKIP_WAITING), then the aligned reload; one dialog was ever shown', async () => {
    tab = createTab(PAGE_BUILD);
    await tab.open({ app: OUTSIDE, build: PAGE_BUILD });
    const port = await livePort();
    port.requestForcedAppUpdate(forcedRequest());
    expect(tab.updates).toEqual(['doc1']);
    await at(1_000);
    // The update check's result: a worker installs and waits.
    tab.install('v786');
    await at(3_000);
    expect(dialogLog()).toEqual([`doc1 forced ${MSG_APPLY}`]);

    dialog(0).answer('ok');
    await at(3_100);
    expect(tab.skipWaiting).toEqual(['doc1 → v786']);
    tab.activate();
    await at(3_100 + PAINT_MS);
    expect(observe(tab)).toEqual({
      skipWaiting: ['doc1 → v786'],
      navigations: ['doc1 reload'],
      dialogs: [`doc1 ${MSG_APPLY}`],
      markers: { ...NO_MARKERS, 'sw-updated-at': 't+3100', 'sw-controller-confirmed-at': 't+3100' },
    });
    expect(tab.updates).toEqual(['doc1']);
  });

  it('F21b the same without an install: the Apply without a worker', async () => {
    tab = createTab(PAGE_BUILD);
    await tab.open({ app: OUTSIDE, build: PAGE_BUILD });
    const port = await livePort();
    port.requestForcedAppUpdate(forcedRequest());
    await at(3_000);
    dialog(0).answer('ok');
    await at(3_000 + PAINT_MS);
    expect(tab.skipWaiting).toEqual([]);
    expect(tab.updates).toEqual(['doc1', 'doc1']);
    expect(tab.navigations()).toEqual(['doc1 reload']);
  });

  it('F22 a request while the logo reset holds the page: nothing is shown and the request is answered; the navigation commits, still nothing', async () => {
    tab = createTab(PAGE_BUILD);
    const page = await tab.open({ app: OUTSIDE, build: PAGE_BUILD });
    const port = await livePort();
    await at(1_000);
    page.logoReset();
    expect(page.owner.isSessionResetPending()).toBe(true);

    expect(port.requestForcedAppUpdate(forcedRequest())).toBe(true);
    expect(port.isForcedAppUpdatePending()).toBe(false);
    await at(1_000 + PAINT_MS);
    expect(tab.navigations()).toEqual(['doc1 replace /']);
    page.pagehide();
    await at(8_000);
    expect(mocks.dialogs).toHaveLength(0);
  });

  it('F22b the navigation releases the page in this document: the forced dialog once', async () => {
    tab = createTab(PAGE_BUILD);
    const page = await tab.open({ app: OUTSIDE, build: PAGE_BUILD });
    const port = await livePort();
    await at(1_000);
    page.logoReset();
    port.requestForcedAppUpdate(forcedRequest());
    await at(1_000 + PAINT_MS);
    expect(mocks.dialogs).toHaveLength(0);

    await at(1_000 + PAINT_MS + COMMIT_DEADLINE_MS + PAINT_MS);
    expect(page.owner.isSessionResetPending()).toBe(false);
    expect(dialogLog()).toEqual([`doc1 forced ${MSG_APPLY}`]);
    expect(port.isForcedAppUpdatePending()).toBe(true);
    await at(8_000);
    expect(mocks.dialogs).toHaveLength(1);
  });

  it('F23 the early handler latched and the machine takes over with nothing waiting: reg.update once', async () => {
    tab = createTab(PAGE_BUILD);
    const page = await tab.open({ app: OUTSIDE, build: PAGE_BUILD, loaded: false });
    const port = await livePort();
    port.requestForcedAppUpdate(forcedRequest());
    expect(tab.updates).toEqual([]);
    await page.load();
    expect(tab.updates).toEqual(['doc1']);
    await at(3_000);
    expect(tab.updates).toEqual(['doc1']);
    expect(mocks.dialogs).toHaveLength(1);
  });

  it('F24 a guest in a room was offered the update another tab applied: a forced request withdraws that offer; Apply makes one aligned reload to /CODE with no SKIP_WAITING and no update check', async () => {
    tab = createTab(PAGE_BUILD);
    await tab.open({ app: ROOM_GUEST, build: PAGE_BUILD });
    const port = await livePort();
    tab.replaceController('v786');
    await at(PROMPT_MS);
    expect(dialogLog()).toEqual([`doc1 later ${MSG_GUEST}`]);

    expect(port.requestForcedAppUpdate(forcedRequest({ admitted: true }))).toBe(true);
    expect(dialogLog()).toEqual([
      `doc1 later ${MSG_GUEST} -> superseded`,
      `doc1 forced ${MSG_GUEST}`,
    ]);
    expect(onScreen()).toBe(`doc1 forced ${MSG_GUEST}`);
    await at(2 * PROMPT_MS);
    dialog(1).answer('ok');
    await at(2 * PROMPT_MS + PAINT_MS);
    expect(observe(tab)).toEqual({
      skipWaiting: [],
      navigations: [`doc1 href /${ROOM_CODE}`],
      dialogs: [`doc1 ${MSG_GUEST}`, `doc1 ${MSG_GUEST}`],
      markers: {
        ...NO_MARKERS,
        'sw-updated-at': 't+200',
        'sw-controller-confirmed-at': 't+200',
        mxqr_reconnect_target: ROOM_CODE,
      },
    });
    expect(tab.updates).toEqual([]);
  });

  it('F24b the forced dialog without a worker is open in a room when another tab activates: no second dialog; Apply makes the aligned reload', async () => {
    tab = createTab(PAGE_BUILD);
    await tab.open({ app: ROOM_GUEST, build: PAGE_BUILD });
    const port = await livePort();
    port.requestForcedAppUpdate(forcedRequest({ admitted: true }));
    expect(tab.updates).toEqual(['doc1']);
    tab.replaceController('v786');
    await at(1_000);
    expect(dialogLog()).toEqual([`doc1 forced ${MSG_GUEST}`]);

    dialog(0).answer('ok');
    await at(1_000 + PAINT_MS);
    expect(tab.navigations()).toEqual([`doc1 href /${ROOM_CODE}`]);
    expect(tab.skipWaiting).toEqual([]);
    expect(tab.updates).toEqual(['doc1']);
    expect(readMarkers()['sw-controller-confirmed-at']).toBe('t+1000');
  });

  it("F24c the logo's promotion still withdraws only the prompt, not an open activated offer", async () => {
    tab = createTab(PAGE_BUILD);
    const page = await tab.open({ app: ROOM_GUEST, build: PAGE_BUILD });
    tab.replaceController('v786');
    await at(PROMPT_MS);
    tab.install('v787');
    await at(1_000);
    expect(dialogLog()).toEqual([`doc1 later ${MSG_GUEST}`, `doc1 later ${MSG_GUEST}`]);
    page.logoReset();
    await at(1_100);
    expect(dialogLog()).toEqual([
      `doc1 later ${MSG_GUEST}`,
      `doc1 later ${MSG_GUEST} -> superseded`,
    ]);
  });

  it('F24c the P3-10 absorb still withdraws only the prompt, not an open activated offer', async () => {
    sessionStorage.setItem('sw-updated-at', String(T0 - 1_000));
    tab = createTab(PAGE_BUILD);
    await tab.open({ app: ROOM_GUEST, build: 'v786' });
    tab.replaceController('v787');
    await at(PROMPT_MS);
    expect(dialogLog()).toEqual([`doc1 later ${MSG_GUEST}`]);
    tab.replaceController('v786');
    await at(2 * PROMPT_MS);
    expect(readMarkers()['sw-controller-confirmed-at']).toBe('t+100');
    expect(dialogLog()).toEqual([`doc1 later ${MSG_GUEST}`]);
  });

  describe('return-time dialogs (RO-51) on the real background resume guard and warning', () => {
    /** Wired as src/app.ts wires them (the warning, its yield, the guard). */
    async function wireReturnDialogs(port: typeof import('../app-build.ts')) {
      const { initBackgroundResumeGuard } = await import('../background-resume-guard.ts');
      const { createLongBackgroundWarning } = await import('../../ui/long-background-warning.ts');
      const warning = createLongBackgroundWarning({
        hasAudioRecoveryPrompt: () => false,
        isForcedUpdatePending: port.isForcedAppUpdatePending,
      });
      port.subscribeForcedAppUpdatePresentation(() => warning.yieldToForcedUpdate());
      const recoveries: number[] = [];
      let finishRecovery: (() => void) | null = null;
      const guard = initBackgroundResumeGuard({
        recover: () => {
          warning.beginIncident();
          recoveries.push(Date.now() - T0);
          return new Promise<void>((resolve) => {
            finishRecovery = resolve;
          });
        },
        warn: () => warning.warn(),
        shouldHandle: () => mocks.app.sessionStarted && mocks.app.role !== 'idle',
      });
      return { guard, recoveries, finishRecovery: () => finishRecovery?.() };
    }

    const WARNING = 'dialog.background_resume_title dialog.background_resume_message';

    /** The page is hidden from `from` until `to` (fake time after the row's start). */
    async function background(page: PageDocument, from: number, to: number): Promise<void> {
      await at(from);
      page.hidden();
      await at(to);
      page.visible();
      await at(to + 10);
    }

    it('F25 a room return of 61 s shows the warning; a forced request withdraws it, the forced dialog is on screen and the guard is free for the next return', async () => {
      tab = createTab(PAGE_BUILD);
      const page = await tab.open({ app: ROOM_GUEST, build: PAGE_BUILD });
      const port = await livePort();
      const returns = await wireReturnDialogs(port);

      await background(page, 0, 61_000);
      expect(returns.recoveries).toEqual([61_000]);
      returns.finishRecovery();
      await at(61_100);
      expect(onScreen()).toBe(`doc1 ${WARNING}`);

      expect(port.requestForcedAppUpdate(forcedRequest({ admitted: true }))).toBe(true);
      expect(dialogLog()).toEqual([`doc1 ${WARNING} -> superseded`, `doc1 forced ${MSG_GUEST}`]);
      expect(onScreen()).toBe(`doc1 forced ${MSG_GUEST}`);

      // The guard's flight ended with the withdrawn warning: the next return
      // recovers again, and its warning stays away (F26).
      await background(page, 70_000, 131_000);
      expect(returns.recoveries).toEqual([61_000, 131_000]);
      returns.finishRecovery();
      await at(131_100);
      expect(mocks.dialogs).toHaveLength(2);
      returns.guard.dispose();
    });

    it('F26 the forced dialog is pending: a 61 s return recovers, and its warning is never asked for', async () => {
      tab = createTab(PAGE_BUILD);
      const page = await tab.open({ app: ROOM_GUEST, build: PAGE_BUILD });
      const port = await livePort();
      const returns = await wireReturnDialogs(port);
      port.requestForcedAppUpdate(forcedRequest({ admitted: true }));

      await background(page, 0, 61_000);
      expect(returns.recoveries).toEqual([61_000]);
      returns.finishRecovery();
      await at(61_100);
      expect(dialogLog()).toEqual([`doc1 forced ${MSG_GUEST}`]);
      returns.guard.dispose();
    });

    it('F27 a forced request held by the logo reset withdraws nothing until it presents; then the warning goes', async () => {
      tab = createTab(PAGE_BUILD);
      const page = await tab.open({ app: ROOM_GUEST, build: PAGE_BUILD });
      const port = await livePort();
      const returns = await wireReturnDialogs(port);
      const presented = vi.fn();
      port.subscribeForcedAppUpdatePresentation(presented);
      await background(page, 0, 61_000);
      returns.finishRecovery();
      await at(61_100);
      expect(onScreen()).toBe(`doc1 ${WARNING}`);

      page.logoReset();
      expect(port.requestForcedAppUpdate(forcedRequest({ admitted: true }))).toBe(true);
      await at(61_100 + PAINT_MS);
      expect(presented).not.toHaveBeenCalled();
      expect(onScreen()).toBe(`doc1 ${WARNING}`);

      await at(61_100 + PAINT_MS + COMMIT_DEADLINE_MS + PAINT_MS);
      expect(presented).toHaveBeenCalledOnce();
      expect(dialogLog()).toEqual([`doc1 ${WARNING} -> superseded`, `doc1 forced ${MSG_GUEST}`]);
      expect(onScreen()).toBe(`doc1 forced ${MSG_GUEST}`);
      returns.guard.dispose();
    });

    it('F27 no presentation is announced for a loop-guard refusal or while an update reload is in flight', async () => {
      sessionStorage.setItem(FORCED_APPLY_KEY, '785:786');
      tab = createTab(PAGE_BUILD);
      await tab.open({ app: OUTSIDE, build: PAGE_BUILD });
      let port = await livePort();
      let presented = vi.fn();
      port.subscribeForcedAppUpdatePresentation(presented);
      expect(port.requestForcedAppUpdate(forcedRequest())).toBe(false);
      expect(presented).not.toHaveBeenCalled();

      sessionStorage.removeItem(FORCED_APPLY_KEY);
      await scheduleOutsideReload(tab);
      port = await livePort();
      presented = vi.fn();
      port.subscribeForcedAppUpdatePresentation(presented);
      expect(port.requestForcedAppUpdate(forcedRequest())).toBe(true);
      expect(presented).not.toHaveBeenCalled();
    });

    /**
     * The same return with the start and resume floor check (forced update
     * Inc 7): its visible listener and the guard's listen to the same
     * visibilitychange, and either the read or the recovery can finish first.
     */
    it('I5 a 61 s room return: recovery resolves before the floor read, so the warning is on screen; the read lands 786: the warning is withdrawn and the forced dialog is the one on screen', async () => {
      tab = createTab(PAGE_BUILD);
      const page = await tab.open({ app: ROOM_GUEST, build: PAGE_BUILD });
      const port = await livePort();
      const returns = await wireReturnDialogs(port);
      expect(tab.floor.reads()).toBe(1);
      tab.floor.hold();

      await background(page, 0, 61_000);
      expect(returns.recoveries).toEqual([61_000]);
      expect(tab.floor.reads()).toBe(2);
      returns.finishRecovery();
      await at(61_100);
      expect(onScreen()).toBe(`doc1 ${WARNING}`);

      tab.floor.release(786);
      await at(61_200);
      expect(dialogLog()).toEqual([`doc1 ${WARNING} -> superseded`, `doc1 forced ${MSG_GUEST}`]);
      expect(onScreen()).toBe(`doc1 forced ${MSG_GUEST}`);
      expect(port.isForcedAppUpdatePending()).toBe(true);
      returns.guard.dispose();
    });

    it('I6 the floor read lands before recovery resolves: the forced dialog is on screen, and the warning is never asked for', async () => {
      tab = createTab(PAGE_BUILD);
      const page = await tab.open({ app: ROOM_GUEST, build: PAGE_BUILD });
      const port = await livePort();
      const returns = await wireReturnDialogs(port);
      tab.floor.hold();

      await background(page, 0, 61_000);
      tab.floor.release(786);
      await at(61_100);
      expect(dialogLog()).toEqual([`doc1 forced ${MSG_GUEST}`]);
      returns.finishRecovery();
      await at(61_200);
      expect(dialogLog()).toEqual([`doc1 forced ${MSG_GUEST}`]);
      expect(onScreen()).toBe(`doc1 forced ${MSG_GUEST}`);
      returns.guard.dispose();
    });

    it('I7 a second return while the forced dialog is open: no floor read and no warning', async () => {
      tab = createTab(PAGE_BUILD);
      const page = await tab.open({ app: ROOM_GUEST, build: PAGE_BUILD });
      const port = await livePort();
      const returns = await wireReturnDialogs(port);
      tab.floor.answer(786);
      await background(page, 0, 61_000);
      returns.finishRecovery();
      await at(61_100);
      expect(dialogLog()).toEqual([`doc1 forced ${MSG_GUEST}`]);
      expect(tab.floor.reads()).toBe(2);

      await background(page, 70_000, 131_000);
      expect(returns.recoveries).toEqual([61_000, 131_000]);
      returns.finishRecovery();
      await at(131_100);
      expect(tab.floor.reads()).toBe(2);
      expect(dialogLog()).toEqual([`doc1 forced ${MSG_GUEST}`]);
      returns.guard.dispose();
    });
  });

  /**
   * The start and resume floor check (forced update Inc 7) against the real
   * navigation owner: a read is answered while something else already holds
   * or is leaving the page. The tab's floor read answers 0 by default; a row
   * holds the reads and answers 786 (above this build) when it says so.
   */
  describe('the start and resume floor check against the navigation owner (Inc 7)', () => {
    /** A return from the background that starts a floor read once the load's window has passed. */
    async function returnAfterWindow(page: PageDocument): Promise<void> {
      await at(61_000);
      page.hidden();
      page.visible();
    }

    it('C18 the harness default: a loaded, visible document with a build reads the floor once at load, gets 0 and shows nothing', async () => {
      tab = createTab(PAGE_BUILD);
      await tab.open({ app: OUTSIDE, build: PAGE_BUILD });
      expect(tab.floor.reads()).toBe(1);
      await at(8_000);
      expect(observe(tab)).toEqual({
        skipWaiting: [],
        navigations: [],
        dialogs: [],
        markers: NO_MARKERS,
      });
      expect(tab.updates).toEqual([]);
    });

    it('I1 a back-forward cache return in a room, visible first: the visible return starts one read before RO-23 asks for its bounded reload, and pageshow reads nothing more; the read lands 786 under that reload: no dialog, one navigation, nothing after it commits', async () => {
      tab = createTab(PAGE_BUILD);
      const page = await tab.open({ app: ROOM_GUEST, build: PAGE_BUILD });
      expect(tab.floor.reads()).toBe(1);
      await at(61_000);
      tab.floor.hold();

      page.pagehide(true);
      page.visible();
      expect(tab.floor.reads()).toBe(2);
      expect(page.owner.isSessionResetPending()).toBe(false);
      page.pageshow(true);
      expect(page.owner.isSessionResetPending()).toBe(true);
      expect(tab.floor.reads()).toBe(2);

      tab.floor.release(786);
      await at(61_000 + PAINT_MS);
      expect(mocks.dialogs).toHaveLength(0);
      expect(tab.navigations()).toEqual(['doc1 reload']);
      page.pagehide();
      await at(70_000);
      expect(mocks.dialogs).toHaveLength(0);
      expect(tab.navigations()).toEqual(['doc1 reload']);
      expect(tab.floor.reads()).toBe(2);
    });

    it("I2 a read lands inside the logo reset's prepare window that then commits: nothing", async () => {
      tab = createTab(PAGE_BUILD);
      const page = await tab.open({ app: OUTSIDE, build: PAGE_BUILD });
      tab.floor.hold();
      await returnAfterWindow(page);
      expect(tab.floor.reads()).toBe(2);
      page.logoReset();
      tab.floor.release(786);
      await at(61_000 + PAINT_MS);
      expect(mocks.dialogs).toHaveLength(0);
      expect(tab.navigations()).toEqual(['doc1 replace /']);
      page.pagehide();
      await at(70_000);
      expect(mocks.dialogs).toHaveLength(0);
    });

    it('I2 the same, and the navigation releases the page in this document: the forced dialog once', async () => {
      tab = createTab(PAGE_BUILD);
      const page = await tab.open({ app: OUTSIDE, build: PAGE_BUILD });
      const port = await livePort();
      tab.floor.hold();
      await returnAfterWindow(page);
      page.logoReset();
      tab.floor.release(786);
      await at(61_000 + PAINT_MS);
      expect(mocks.dialogs).toHaveLength(0);

      await at(61_000 + PAINT_MS + COMMIT_DEADLINE_MS + PAINT_MS);
      expect(page.owner.isSessionResetPending()).toBe(false);
      expect(dialogLog()).toEqual([`doc1 forced ${MSG_APPLY}`]);
      expect(port.isForcedAppUpdatePending()).toBe(true);
      await at(70_000);
      expect(mocks.dialogs).toHaveLength(1);
    });

    it("I3 a read lands after the machine's update reload was scheduled: nothing, and no update check", async () => {
      tab = createTab(PAGE_BUILD);
      const page = await tab.open({ app: OUTSIDE, build: PAGE_BUILD });
      tab.floor.hold();
      await returnAfterWindow(page);
      expect(tab.floor.reads()).toBe(2);
      tab.replaceController('v786');
      tab.floor.release(786);
      await at(61_000 + PAINT_MS);
      expect(tab.navigations()).toEqual(['doc1 reload']);
      page.pagehide();
      await at(70_000);
      expect(mocks.dialogs).toHaveLength(0);
      expect(tab.updates).toEqual([]);
    });

    it('I4 a read lands while another reset that leaves the room is pending (as the PRO runtime terminal reset does): dropped when it commits', async () => {
      tab = createTab(PAGE_BUILD);
      const page = await tab.open({ app: ROOM_GUEST, build: PAGE_BUILD });
      tab.floor.hold();
      await returnAfterWindow(page);
      expect(tab.floor.reads()).toBe(2);
      page.leave();
      tab.floor.release(786);
      await at(61_000 + PAINT_MS);
      expect(mocks.dialogs).toHaveLength(0);
      expect(tab.navigations()).toHaveLength(1);
      page.pagehide();
      await at(70_000);
      expect(mocks.dialogs).toHaveLength(0);
      expect(tab.navigations()).toHaveLength(1);
    });
  });

  /**
   * The floor read when the page finds a new version (App 9.0.852, owner
   * decision 2026-12-02): a page that stayed on screen after the floor rose
   * showed the ordinary dialog with Later, because it read the floor only at
   * load and on returns. Before the ordinary offer of a waiting worker the
   * page now learns the floor once: it waits for the read in flight, else
   * starts one if the check's own gate allows it, else goes by the last
   * read's floor; below the floor the first dialog is the forced one. The
   * load read answers 0 (the floor before a release) unless a row says
   * otherwise. T1 to T8 failed on main 49e8ad8b (App 9.0.851). After the
   * review of 1694a2ea: the slow-read T1 row and the two T4 rows on a
   * replacement and a refusal during the read pin that change as it was
   * (they passed on it); T10 (a read the page abandons on hide or loses
   * offline) and T11 (the activated-elsewhere offer during the read) failed
   * on it. Owner decision 2026-12-02 (second, about 22:1x KST): a page
   * hidden or offline when its offer reaches the floor shows nothing and
   * takes no prompt lease until its next return, and then goes by the floor
   * that return gives. T9 (rewritten: it pinned the dialog with Later while
   * away) and T12 to T16 failed on 5fa82c08. After the review of cf372ecf:
   * the T10 row whose read still answers after the page went offline failed
   * on it; the offline T11 and T16 rows, the T13 rows at 786 and T17 passed
   * on it and pin what code mutations showed unpinned.
   */
  describe('the floor read when the page finds a new version (App 9.0.852)', () => {
    /** Past the load read's window, so the gate allows the next read. */
    const AFTER_WINDOW = APP_BUILD_FLOOR_CHECK_MIN_INTERVAL_MS + 1_000;
    const PROMPT_LEASE_KEY = 'mxqr-sw-update-prompt-lease-v1';

    function setOnline(online: boolean): void {
      Object.defineProperty(navigator, 'onLine', { configurable: true, value: online });
    }

    afterEach(() => {
      Reflect.deleteProperty(navigator, 'onLine');
    });

    /**
     * Every prompt lease this page writes from now on, leaving out the other
     * tab's (`foreignPromptLease`); the file's afterEach restores it.
     */
    function recordPromptLeaseWrites(): Array<{ identity?: unknown }> {
      const leases: Array<{ identity?: unknown }> = [];
      const setItem = Storage.prototype.setItem;
      vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (
        this: Storage,
        key: string,
        value: string,
      ) {
        if (key === PROMPT_LEASE_KEY) {
          const lease = JSON.parse(value) as { identity?: unknown; owner?: unknown };
          if (lease.owner !== 'client:another-tab') leases.push(lease);
        }
        setItem.call(this, key, value);
      });
      return leases;
    }

    it('T1 below the floor, visible, no read in the last minute: the offer reads once and the first dialog is the forced one (no Later, Back keeps it); the ordinary dialog never renders, and Apply returns to the room', async () => {
      tab = createTab(PAGE_BUILD);
      await tab.open({ app: ROOM_GUEST, build: PAGE_BUILD });
      expect(tab.floor.reads()).toBe(1);
      await at(AFTER_WINDOW);
      tab.floor.answer(786);
      tab.install('v786');
      await at(AFTER_WINDOW + PROMPT_MS);
      expect(tab.floor.reads()).toBe(2);
      expect(dialogLog()).toEqual([`doc1 forced ${MSG_GUEST}`]);
      expect(dialog(0)).toMatchObject({ later: false, closeOnBack: false });
      expect((await livePort()).isForcedAppUpdatePending()).toBe(true);
      await at(AFTER_WINDOW + 10_000);
      expect(dialogLog()).toEqual([`doc1 forced ${MSG_GUEST}`]);

      dialog(0).answer('ok');
      await at(AFTER_WINDOW + 10_000 + PROMPT_MS);
      expect(tab.skipWaiting).toEqual(['doc1 → v786']);
      expect(sessionStorage.getItem(FORCED_APPLY_KEY)).toBe('785:786');
      tab.activate();
      await at(AFTER_WINDOW + 10_000 + PROMPT_MS + PAINT_MS);
      expect(tab.navigations()).toEqual([`doc1 href /${ROOM_CODE}`]);
      expect(tab.updates).toEqual([]);
      expect(tab.floor.reads()).toBe(2);
    });

    it.each([785, 0])(
      'T2 a floor of %i (this build, or none): the offer reads once and shows the ordinary dialog with Later, holding the prompt lease until it is answered, as before',
      async (floor) => {
        tab = createTab(PAGE_BUILD);
        await tab.open({ app: OUTSIDE, build: PAGE_BUILD });
        await at(AFTER_WINDOW);
        tab.floor.answer(floor);
        tab.install('v786');
        await at(AFTER_WINDOW + PROMPT_MS);
        expect(tab.floor.reads()).toBe(2);
        expect(dialogLog()).toEqual([`doc1 later ${MSG_APPLY}`]);
        expect(dialog(0)).toMatchObject({ later: true, closeOnBack: undefined });
        const lease = JSON.parse(localStorage.getItem(PROMPT_LEASE_KEY) ?? 'null') as {
          identity?: unknown;
          owner?: unknown;
        } | null;
        expect(lease?.identity).toBe('v786');
        expect(lease?.owner).toEqual(expect.stringMatching(/^client:/u));

        dialog(0).answer('secondary');
        await at(AFTER_WINDOW + 2 * PROMPT_MS);
        expect(localStorage.getItem(PROMPT_LEASE_KEY)).toBeNull();
        expect((await livePort()).isForcedAppUpdatePending()).toBe(false);
        expect(tab.skipWaiting).toEqual([]);
        expect(tab.updates).toEqual([]);
      },
    );

    it.each([
      { name: 'a 500', answer: { status: 500, body: '{}' } },
      { name: 'a malformed body', answer: { status: 200, body: 'not json' } },
      { name: 'a network error', answer: 'network-error' as const },
    ])(
      'T3 the offer read fails ($name): the ordinary dialog at once, without a further wait',
      async ({ answer }) => {
        tab = createTab(PAGE_BUILD);
        await tab.open({ app: OUTSIDE, build: PAGE_BUILD });
        await at(AFTER_WINDOW);
        tab.floor.answer(answer);
        tab.install('v786');
        await at(AFTER_WINDOW + PROMPT_MS);
        expect(tab.floor.reads()).toBe(2);
        expect(dialogLog()).toEqual([`doc1 later ${MSG_APPLY}`]);
      },
    );

    it('T3 the offer read gets no answer: the offer waits for it no longer than its deadline, then shows the ordinary dialog', async () => {
      tab = createTab(PAGE_BUILD);
      await tab.open({ app: OUTSIDE, build: PAGE_BUILD });
      await at(AFTER_WINDOW);
      tab.floor.answer('no-answer');
      tab.install('v786');
      await at(AFTER_WINDOW + APP_BUILD_FLOOR_READ_TIMEOUT_MS - 1);
      expect(tab.floor.reads()).toBe(2);
      expect(mocks.dialogs).toHaveLength(0);
      await at(AFTER_WINDOW + APP_BUILD_FLOOR_READ_TIMEOUT_MS + PROMPT_MS);
      expect(dialogLog()).toEqual([`doc1 later ${MSG_APPLY}`]);
      expect(tab.floor.reads()).toBe(2);
    });

    it.each([
      { floor: 786, first: `doc1 forced ${MSG_APPLY}` },
      { floor: 0, first: `doc1 later ${MSG_APPLY}` },
    ])(
      'T4 a return read is in flight when the worker installs: no second read; the offer waits for that read, and its floor of $floor decides the first dialog',
      async ({ floor, first }) => {
        tab = createTab(PAGE_BUILD);
        const page = await tab.open({ app: OUTSIDE, build: PAGE_BUILD });
        await at(AFTER_WINDOW);
        tab.floor.hold();
        page.hidden();
        page.visible();
        expect(tab.floor.reads()).toBe(2);
        tab.install('v786');
        await at(AFTER_WINDOW + 2_000);
        expect(tab.floor.reads()).toBe(2);
        expect(mocks.dialogs).toHaveLength(0);

        tab.floor.release(floor);
        await at(AFTER_WINDOW + 2_000 + PROMPT_MS);
        expect(dialogLog()).toEqual([first]);
        await at(AFTER_WINDOW + 10_000);
        expect(dialogLog()).toEqual([first]);
        expect(tab.floor.reads()).toBe(2);
      },
    );

    it('T5 the load read answered 786 and its forced request still waits for quiet loads when a worker installs: no new read; that floor decides at once, and the end of the start wait shows nothing more', async () => {
      tab = createTab(PAGE_BUILD);
      tab.floor.answer(786);
      await tab.open({ app: OUTSIDE, build: PAGE_BUILD });
      expect(tab.floor.reads()).toBe(1);
      await at(300);
      expect(mocks.dialogs).toHaveLength(0);
      tab.install('v786');
      await at(300 + PROMPT_MS);
      expect(dialogLog()).toEqual([`doc1 forced ${MSG_APPLY}`]);
      await at(8_000);
      expect(dialogLog()).toEqual([`doc1 forced ${MSG_APPLY}`]);
      expect(tab.floor.reads()).toBe(1);
      expect(tab.updates).toEqual([]);
    });

    it('T5 the offer read spent the window: a newer worker within that minute starts no read (the gate), and gets the ordinary dialog although the floor has risen since (the first T5 row and the T6 rows pin that the last floor decides)', async () => {
      tab = createTab(PAGE_BUILD);
      await tab.open({ app: OUTSIDE, build: PAGE_BUILD });
      await at(AFTER_WINDOW);
      tab.floor.answer(785);
      tab.install('v786');
      await at(AFTER_WINDOW + PROMPT_MS);
      expect(tab.floor.reads()).toBe(2);
      dialog(0).answer('secondary');

      await at(AFTER_WINDOW + 10_000);
      tab.floor.answer(786);
      tab.install('v787');
      await at(AFTER_WINDOW + 10_000 + PROMPT_MS);
      expect(tab.floor.reads()).toBe(2);
      expect(dialogLog()).toEqual([
        `doc1 later ${MSG_APPLY} -> secondary`,
        `doc1 later ${MSG_APPLY}`,
      ]);
    });

    it('T6 the startup race: a worker waits when the page opens, and the load read lands 786 while both wait for quiet loads: the forced dialog is the first and only one', async () => {
      tab = createTab(PAGE_BUILD);
      tab.install('v786');
      tab.floor.hold();
      await tab.open({ app: OUTSIDE, build: PAGE_BUILD });
      expect(tab.floor.reads()).toBe(1);
      await at(900);
      tab.floor.release(786);
      await at(1_000 + PROMPT_MS);
      expect(dialogLog()).toEqual([`doc1 forced ${MSG_APPLY}`]);
      await at(8_000);
      expect(dialogLog()).toEqual([`doc1 forced ${MSG_APPLY}`]);
      expect(tab.floor.reads()).toBe(1);
      expect(tab.updates).toEqual([]);
    });

    it('T6 the load read is still in flight when the startup offer has waited for quiet loads: the offer waits for it, and when it lands 786 the forced dialog is the first and only one', async () => {
      tab = createTab(PAGE_BUILD);
      tab.install('v786');
      tab.floor.hold();
      await tab.open({ app: OUTSIDE, build: PAGE_BUILD });
      await at(2_000);
      expect(mocks.dialogs).toHaveLength(0);
      tab.floor.release(786);
      await at(2_000 + PROMPT_MS);
      expect(dialogLog()).toEqual([`doc1 forced ${MSG_APPLY}`]);
      await at(8_000);
      expect(dialogLog()).toEqual([`doc1 forced ${MSG_APPLY}`]);
      expect(tab.floor.reads()).toBe(1);
    });

    it('T7 the loop guard holds this build at that floor: the offer reads 786, the forced entry declines, and the ordinary dialog shows as before', async () => {
      sessionStorage.setItem(FORCED_APPLY_KEY, '785:786');
      tab = createTab(PAGE_BUILD);
      await tab.open({ app: OUTSIDE, build: PAGE_BUILD });
      await at(AFTER_WINDOW);
      tab.floor.answer(786);
      tab.install('v786');
      await at(AFTER_WINDOW + PROMPT_MS);
      expect(tab.floor.reads()).toBe(2);
      expect(dialogLog()).toEqual([`doc1 later ${MSG_APPLY}`]);
      expect((await livePort()).isForcedAppUpdatePending()).toBe(false);
      expect(sessionStorage.getItem(FORCED_APPLY_KEY)).toBe('785:786');
      expect(tab.updates).toEqual([]);
    });

    it('T8 another tab holds the prompt lease for the worker, at a floor of 0: the offer reads once and this tab shows nothing, as before', async () => {
      tab = createTab(PAGE_BUILD);
      await tab.open({ app: OUTSIDE, build: PAGE_BUILD });
      await at(AFTER_WINDOW);
      foreignPromptLease('v786');
      tab.install('v786');
      await at(AFTER_WINDOW + 2_000);
      expect(tab.floor.reads()).toBe(2);
      expect(mocks.dialogs).toHaveLength(0);
    });

    it('T8 another tab holds the prompt lease for the worker, at a floor of 786: the forced entry shows its dialog in this tab too, as the forced flow does (F10)', async () => {
      tab = createTab(PAGE_BUILD);
      await tab.open({ app: OUTSIDE, build: PAGE_BUILD });
      await at(AFTER_WINDOW);
      tab.floor.answer(786);
      foreignPromptLease('v786');
      tab.install('v786');
      await at(AFTER_WINDOW + 2_000);
      expect(tab.floor.reads()).toBe(2);
      expect(dialogLog()).toEqual([`doc1 forced ${MSG_APPLY}`]);
      dialog(0).answer('ok');
      await at(AFTER_WINDOW + 2_000 + PROMPT_MS);
      expect(tab.skipWaiting).toEqual(['doc1 → v786']);
    });

    it.each([
      {
        name: 'hidden',
        away: (page: PageDocument) => page.hidden(),
        back: (page: PageDocument) => page.visible(),
      },
      {
        name: 'offline',
        away: () => setOnline(false),
        back: () => {
          setOnline(true);
          actualWindow.dispatchEvent(new Event('online'));
        },
      },
    ])(
      'T9 the page is $name when the worker installs: no read, no dialog and no prompt lease while away; the return reads once, and below the floor the forced dialog is the first and only one',
      async ({ away, back }) => {
        tab = createTab(PAGE_BUILD);
        const page = await tab.open({ app: OUTSIDE, build: PAGE_BUILD });
        await at(AFTER_WINDOW);
        tab.floor.answer(786);
        away(page);
        const leases = recordPromptLeaseWrites();
        tab.install('v786');
        await at(AFTER_WINDOW + 10_000);
        expect(tab.floor.reads()).toBe(1);
        expect(mocks.dialogs).toHaveLength(0);
        expect(leases).toEqual([]);

        back(page);
        expect(tab.floor.reads()).toBe(2);
        await at(AFTER_WINDOW + 10_000 + PROMPT_MS);
        expect(dialogLog()).toEqual([`doc1 forced ${MSG_APPLY}`]);
        expect(dialog(0)).toMatchObject({ later: false, closeOnBack: false });
        await at(AFTER_WINDOW + 20_000);
        expect(dialogLog()).toEqual([`doc1 forced ${MSG_APPLY}`]);
        expect(onScreen()).toBe(`doc1 forced ${MSG_APPLY}`);
        expect(tab.floor.reads()).toBe(2);
        expect(leases).toEqual([]);
      },
    );

    it.each([785, 0])(
      'T12 the page is hidden when the worker installs, at a floor of %i (this build, or none): no dialog and no prompt lease while hidden; the return reads once, then the ordinary dialog with Later, and only then the lease',
      async (floor) => {
        tab = createTab(PAGE_BUILD);
        const page = await tab.open({ app: OUTSIDE, build: PAGE_BUILD });
        await at(AFTER_WINDOW);
        tab.floor.answer(floor);
        page.hidden();
        const leases = recordPromptLeaseWrites();
        tab.install('v786');
        await at(AFTER_WINDOW + 10_000);
        expect(mocks.dialogs).toHaveLength(0);
        expect(leases).toEqual([]);
        expect(localStorage.getItem(PROMPT_LEASE_KEY)).toBeNull();

        page.visible();
        expect(tab.floor.reads()).toBe(2);
        await at(AFTER_WINDOW + 10_000 + PROMPT_MS);
        expect(dialogLog()).toEqual([`doc1 later ${MSG_APPLY}`]);
        expect(dialog(0)).toMatchObject({ later: true, closeOnBack: undefined });
        expect(leases.length).toBeGreaterThan(0);
        expect(leases.every((lease) => lease.identity === 'v786')).toBe(true);
        await at(AFTER_WINDOW + 20_000);
        expect(dialogLog()).toEqual([`doc1 later ${MSG_APPLY}`]);
        expect(tab.floor.reads()).toBe(2);
      },
    );

    it('T13 the page is hidden when the worker installs, inside the minute of a spent read (the load read, 785): nothing while hidden; the gate refuses the return read, so that last floor decides: the ordinary dialog after the return, with no further read although the floor has risen since', async () => {
      tab = createTab(PAGE_BUILD);
      tab.floor.answer(785);
      const page = await tab.open({ app: OUTSIDE, build: PAGE_BUILD });
      expect(tab.floor.reads()).toBe(1);
      await at(1_000);
      page.hidden();
      tab.install('v786');
      await at(10_000);
      expect(mocks.dialogs).toHaveLength(0);
      expect(localStorage.getItem(PROMPT_LEASE_KEY)).toBeNull();

      tab.floor.answer(786);
      page.visible();
      await at(10_000 + PROMPT_MS);
      expect(tab.floor.reads()).toBe(1);
      expect(dialogLog()).toEqual([`doc1 later ${MSG_APPLY}`]);
      expect((await livePort()).isForcedAppUpdatePending()).toBe(false);
      await at(20_000);
      expect(dialogLog()).toEqual([`doc1 later ${MSG_APPLY}`]);
      expect(tab.floor.reads()).toBe(1);
    });

    it('T13 the page is hidden when the worker installs, inside the start wait of a load read of 786: nothing while hidden; the gate refuses the return read, so that 786 decides: the forced dialog is the first and only one, with no further read', async () => {
      tab = createTab(PAGE_BUILD);
      tab.floor.answer(786);
      const page = await tab.open({ app: OUTSIDE, build: PAGE_BUILD });
      expect(tab.floor.reads()).toBe(1);
      await at(100);
      page.hidden();
      const leases = recordPromptLeaseWrites();
      tab.install('v786');
      await at(200);
      expect(mocks.dialogs).toHaveLength(0);

      page.visible();
      await at(200 + PROMPT_MS);
      expect(tab.floor.reads()).toBe(1);
      expect(dialogLog()).toEqual([`doc1 forced ${MSG_APPLY}`]);
      await at(8_000);
      expect(dialogLog()).toEqual([`doc1 forced ${MSG_APPLY}`]);
      expect(tab.floor.reads()).toBe(1);
      expect(leases).toEqual([]);
    });

    it('T13 in a room, the same with another tab applying the worker while this page is hidden: the activated-elsewhere offer goes by that 786 on return, and the forced dialog is the first and only one', async () => {
      tab = createTab(PAGE_BUILD);
      tab.floor.answer(786);
      const page = await tab.open({ app: ROOM_GUEST, build: PAGE_BUILD });
      expect(tab.floor.reads()).toBe(1);
      await at(100);
      page.hidden();
      tab.install('v786');
      await at(150);
      tab.activate();
      await at(200);
      expect(mocks.dialogs).toHaveLength(0);

      page.visible();
      await at(200 + PROMPT_MS);
      expect(tab.floor.reads()).toBe(1);
      expect(dialogLog()).toEqual([`doc1 forced ${MSG_GUEST}`]);
      await at(8_000);
      expect(dialogLog()).toEqual([`doc1 forced ${MSG_GUEST}`]);
      expect(tab.floor.reads()).toBe(1);
      expect(tab.navigations()).toEqual([]);
    });

    it('T14 the page is hidden when the worker installs and never returns: no read, no dialog and no prompt lease, however long it stays away', async () => {
      tab = createTab(PAGE_BUILD);
      const page = await tab.open({ app: OUTSIDE, build: PAGE_BUILD });
      await at(AFTER_WINDOW);
      page.hidden();
      const leases = recordPromptLeaseWrites();
      tab.install('v786');
      await at(AFTER_WINDOW + 10 * APP_BUILD_FLOOR_CHECK_MIN_INTERVAL_MS);
      expect(tab.floor.reads()).toBe(1);
      expect(mocks.dialogs).toHaveLength(0);
      expect(leases).toEqual([]);
      expect(localStorage.getItem(PROMPT_LEASE_KEY)).toBeNull();
      expect(tab.skipWaiting).toEqual([]);
    });

    it('T15 another, visible tab takes the prompt lease after its own read while this tab is hidden, at a floor of 0: this tab writes no lease and shows nothing while hidden, and nothing after its return while that tab holds the lease', async () => {
      tab = createTab(PAGE_BUILD);
      const page = await tab.open({ app: OUTSIDE, build: PAGE_BUILD });
      await at(AFTER_WINDOW);
      page.hidden();
      const leases = recordPromptLeaseWrites();
      tab.install('v786');
      await at(AFTER_WINDOW + PROMPT_MS);
      expect(mocks.dialogs).toHaveLength(0);
      expect(leases).toEqual([]);
      // The visible tab's own floor read landed: it holds the lease and its dialog is open.
      await at(AFTER_WINDOW + 500);
      foreignPromptLease('v786');
      await at(AFTER_WINDOW + 10_000);
      expect(mocks.dialogs).toHaveLength(0);

      page.visible();
      expect(tab.floor.reads()).toBe(2);
      await at(AFTER_WINDOW + 20_000);
      expect(mocks.dialogs).toHaveLength(0);
      expect(leases).toEqual([]);
      expect(JSON.parse(localStorage.getItem(PROMPT_LEASE_KEY) ?? 'null')).toMatchObject({
        identity: 'v786',
        owner: 'client:another-tab',
      });
    });

    it.each(
      [786, 0].flatMap((floor) => [
        {
          name: 'hidden',
          floor,
          away: (page: PageDocument) => page.hidden(),
          back: (page: PageDocument) => page.visible(),
        },
        {
          name: 'offline',
          floor,
          away: () => setOnline(false),
          back: () => {
            setOnline(true);
            actualWindow.dispatchEvent(new Event('online'));
          },
        },
      ]),
    )(
      'T16 in a room, the page is $name when the worker installs and another tab applies it: the activated-elsewhere offer shows nothing while away; the return reads once, and its floor of $floor decides the first dialog',
      async ({ floor, away, back }) => {
        const first = floor === 786 ? `doc1 forced ${MSG_GUEST}` : `doc1 later ${MSG_GUEST}`;
        tab = createTab(PAGE_BUILD);
        const page = await tab.open({ app: ROOM_GUEST, build: PAGE_BUILD });
        await at(AFTER_WINDOW);
        tab.floor.answer(floor);
        away(page);
        tab.install('v786');
        await at(AFTER_WINDOW + 200);
        tab.activate();
        await at(AFTER_WINDOW + 10_000);
        expect(mocks.dialogs).toHaveLength(0);
        expect(tab.floor.reads()).toBe(1);

        back(page);
        expect(tab.floor.reads()).toBe(2);
        await at(AFTER_WINDOW + 10_000 + PROMPT_MS);
        expect(dialogLog()).toEqual([first]);
        await at(AFTER_WINDOW + 20_000);
        expect(dialogLog()).toEqual([first]);
        expect(tab.floor.reads()).toBe(2);
        expect(tab.navigations()).toEqual([]);
      },
    );

    it('T17 in a room, visible and online, another tab holds the prompt lease and applies the worker in a fresh read window with no read in flight: the activated-elsewhere offer starts no read and shows the ordinary dialog, as before (owner question 2 stays open)', async () => {
      tab = createTab(PAGE_BUILD);
      await tab.open({ app: ROOM_GUEST, build: PAGE_BUILD });
      await at(AFTER_WINDOW);
      tab.floor.answer(0);
      foreignPromptLease('v786');
      tab.install('v786');
      await at(AFTER_WINDOW + 10_000);
      expect(tab.floor.reads()).toBe(2);
      expect(mocks.dialogs).toHaveLength(0);

      await at(2 * AFTER_WINDOW + 10_000);
      tab.activate();
      await at(2 * AFTER_WINDOW + 10_000 + PROMPT_MS);
      expect(dialogLog()).toEqual([`doc1 later ${MSG_GUEST}`]);
      await at(2 * AFTER_WINDOW + 20_000);
      expect(tab.floor.reads()).toBe(2);
      expect(dialogLog()).toEqual([`doc1 later ${MSG_GUEST}`]);
      expect(tab.navigations()).toEqual([]);
    });

    it('T1 with a slow read: the offer waits for its own read, and when it lands 786 400 ms later the forced dialog is the first and only one', async () => {
      tab = createTab(PAGE_BUILD);
      await tab.open({ app: ROOM_GUEST, build: PAGE_BUILD });
      await at(AFTER_WINDOW);
      tab.floor.hold();
      tab.install('v786');
      await at(AFTER_WINDOW + 400);
      expect(tab.floor.reads()).toBe(2);
      expect(mocks.dialogs).toHaveLength(0);
      tab.floor.release(786);
      await at(AFTER_WINDOW + 400 + PROMPT_MS);
      expect(dialogLog()).toEqual([`doc1 forced ${MSG_GUEST}`]);
      await at(AFTER_WINDOW + 10_000);
      expect(dialogLog()).toEqual([`doc1 forced ${MSG_GUEST}`]);
    });

    it('T4 a newer worker replaces the waiting one while the offer waits for its read: the stale offer takes no prompt lease, and the newer worker gets the ordinary dialog', async () => {
      tab = createTab(PAGE_BUILD);
      await tab.open({ app: OUTSIDE, build: PAGE_BUILD });
      await at(AFTER_WINDOW);
      tab.floor.hold();
      tab.install('v786');
      await at(AFTER_WINDOW + 500);
      const leases = recordPromptLeaseWrites();
      tab.install('v787');
      await at(AFTER_WINDOW + 1_000);
      tab.floor.release(0);
      await at(AFTER_WINDOW + 1_000 + PROMPT_MS);
      expect(tab.floor.reads()).toBe(2);
      expect(dialogLog()).toEqual([`doc1 later ${MSG_APPLY}`]);
      expect(leases.length).toBeGreaterThan(0);
      expect(leases.every((lease) => lease.identity === 'v787')).toBe(true);
      await at(AFTER_WINDOW + 10_000);
      expect(dialogLog()).toEqual([`doc1 later ${MSG_APPLY}`]);
    });

    it('T4 a refusal latches the forced update while the offer waits for its read: the offer takes no prompt lease, and the forced dialog is the only one', async () => {
      tab = createTab(PAGE_BUILD);
      await tab.open({ app: OUTSIDE, build: PAGE_BUILD });
      await at(AFTER_WINDOW);
      tab.floor.hold();
      tab.install('v786');
      await at(AFTER_WINDOW + 500);
      const leases = recordPromptLeaseWrites();
      expect((await livePort()).requestForcedAppUpdate(forcedRequest({ admitted: true }))).toBe(
        true,
      );
      tab.floor.release(0);
      await at(AFTER_WINDOW + 500 + PROMPT_MS);
      expect(dialogLog()).toEqual([`doc1 forced ${MSG_APPLY}`]);
      expect(leases).toEqual([]);
      expect(localStorage.getItem(PROMPT_LEASE_KEY)).toBeNull();
    });

    it.each([
      { floor: 786, first: `doc1 forced ${MSG_APPLY}` },
      { floor: 0, first: `doc1 later ${MSG_APPLY}` },
    ])(
      'T10 the page hides while the offer waits for its own read: the abandoned read shows nothing and takes no lease while away, and the return read decides the first dialog (floor $floor)',
      async ({ floor, first }) => {
        tab = createTab(PAGE_BUILD);
        const page = await tab.open({ app: OUTSIDE, build: PAGE_BUILD });
        await at(AFTER_WINDOW);
        tab.floor.hold();
        tab.install('v786');
        await at(AFTER_WINDOW + 200);
        expect(tab.floor.reads()).toBe(2);
        expect(mocks.dialogs).toHaveLength(0);
        page.hidden();
        await at(AFTER_WINDOW + 10_000);
        expect(mocks.dialogs).toHaveLength(0);
        expect(localStorage.getItem(PROMPT_LEASE_KEY)).toBeNull();

        page.visible();
        expect(tab.floor.reads()).toBe(3);
        await at(AFTER_WINDOW + 11_000);
        expect(mocks.dialogs).toHaveLength(0);
        tab.floor.release(floor);
        await at(AFTER_WINDOW + 11_000 + PROMPT_MS);
        expect(dialogLog()).toEqual([first]);
        await at(AFTER_WINDOW + 20_000);
        expect(dialogLog()).toEqual([first]);
        expect(tab.floor.reads()).toBe(3);
      },
    );

    it('T10 the page goes offline while the offer waits for its own read: the failed read shows nothing while offline, and the read when it is back online decides (786: forced only)', async () => {
      tab = createTab(PAGE_BUILD);
      await tab.open({ app: OUTSIDE, build: PAGE_BUILD });
      await at(AFTER_WINDOW);
      tab.floor.hold();
      tab.install('v786');
      await at(AFTER_WINDOW + 200);
      expect(tab.floor.reads()).toBe(2);
      setOnline(false);
      tab.floor.release('network-error');
      await at(AFTER_WINDOW + 10_000);
      expect(mocks.dialogs).toHaveLength(0);
      expect(localStorage.getItem(PROMPT_LEASE_KEY)).toBeNull();

      tab.floor.answer(786);
      setOnline(true);
      actualWindow.dispatchEvent(new Event('online'));
      await at(AFTER_WINDOW + 10_000 + PROMPT_MS);
      expect(tab.floor.reads()).toBe(3);
      expect(dialogLog()).toEqual([`doc1 forced ${MSG_APPLY}`]);
    });

    it('T10 the page goes offline while the offer waits for its own read, and that read still answers 0: no dialog and no prompt lease while offline; back online, the gate refuses a new read, and that 0 gives the ordinary dialog and only then the lease', async () => {
      tab = createTab(PAGE_BUILD);
      await tab.open({ app: OUTSIDE, build: PAGE_BUILD });
      await at(AFTER_WINDOW);
      tab.floor.hold();
      tab.install('v786');
      await at(AFTER_WINDOW + 200);
      expect(tab.floor.reads()).toBe(2);
      setOnline(false);
      const leases = recordPromptLeaseWrites();
      tab.floor.release(0);
      await at(AFTER_WINDOW + 10_000);
      expect(mocks.dialogs).toHaveLength(0);
      expect(leases).toEqual([]);

      setOnline(true);
      actualWindow.dispatchEvent(new Event('online'));
      await at(AFTER_WINDOW + 10_000 + PROMPT_MS);
      expect(tab.floor.reads()).toBe(2);
      expect(dialogLog()).toEqual([`doc1 later ${MSG_APPLY}`]);
      expect(leases.length).toBeGreaterThan(0);
      expect(leases.every((lease) => lease.identity === 'v786')).toBe(true);
    });

    it.each([
      { floor: 786, first: `doc1 forced ${MSG_GUEST}` },
      { floor: 0, first: `doc1 later ${MSG_GUEST}` },
    ])(
      'T11 in a room, another tab applies the worker while the offer waits for its read: the activated-elsewhere offer waits for that read too, and its floor of $floor decides the first dialog',
      async ({ floor, first }) => {
        tab = createTab(PAGE_BUILD);
        await tab.open({ app: ROOM_GUEST, build: PAGE_BUILD });
        await at(AFTER_WINDOW);
        tab.floor.hold();
        tab.install('v786');
        await at(AFTER_WINDOW + 200);
        expect(tab.floor.reads()).toBe(2);
        tab.activate();
        await at(AFTER_WINDOW + 2_000);
        expect(mocks.dialogs).toHaveLength(0);
        tab.floor.release(floor);
        await at(AFTER_WINDOW + 2_000 + PROMPT_MS);
        expect(dialogLog()).toEqual([first]);
        await at(AFTER_WINDOW + 10_000);
        expect(dialogLog()).toEqual([first]);
        expect(tab.floor.reads()).toBe(2);
        expect(tab.navigations()).toEqual([]);
      },
    );

    it('T11 in a room, another tab applies the worker while the offer waits for its read, and the page goes offline before that read answers 0: nothing while offline; back online, that 0 gives the ordinary dialog', async () => {
      tab = createTab(PAGE_BUILD);
      await tab.open({ app: ROOM_GUEST, build: PAGE_BUILD });
      await at(AFTER_WINDOW);
      tab.floor.hold();
      tab.install('v786');
      await at(AFTER_WINDOW + 200);
      tab.activate();
      await at(AFTER_WINDOW + 400);
      setOnline(false);
      tab.floor.release(0);
      await at(AFTER_WINDOW + 10_000);
      expect(mocks.dialogs).toHaveLength(0);

      setOnline(true);
      actualWindow.dispatchEvent(new Event('online'));
      await at(AFTER_WINDOW + 10_000 + PROMPT_MS);
      expect(tab.floor.reads()).toBe(2);
      expect(dialogLog()).toEqual([`doc1 later ${MSG_GUEST}`]);
      expect(tab.navigations()).toEqual([]);
    });

    it('T11 in a room, another tab applies the worker while the offer waits for its read, and the page hides before it lands: nothing while away; the return read of 786 gives the forced dialog only', async () => {
      tab = createTab(PAGE_BUILD);
      const page = await tab.open({ app: ROOM_GUEST, build: PAGE_BUILD });
      await at(AFTER_WINDOW);
      tab.floor.hold();
      tab.install('v786');
      await at(AFTER_WINDOW + 200);
      tab.activate();
      await at(AFTER_WINDOW + 400);
      page.hidden();
      await at(AFTER_WINDOW + 10_000);
      expect(mocks.dialogs).toHaveLength(0);

      page.visible();
      expect(tab.floor.reads()).toBe(3);
      await at(AFTER_WINDOW + 11_000);
      expect(mocks.dialogs).toHaveLength(0);
      tab.floor.release(786);
      await at(AFTER_WINDOW + 11_000 + PROMPT_MS);
      expect(dialogLog()).toEqual([`doc1 forced ${MSG_GUEST}`]);
      await at(AFTER_WINDOW + 20_000);
      expect(dialogLog()).toEqual([`doc1 forced ${MSG_GUEST}`]);
      expect(tab.navigations()).toEqual([]);
    });
  });

  /**
   * The build this page already runs (App 9.0.854, owner decision
   * 2026-12-03). Navigation is network-first (browser/service-worker.ts), so
   * a page can run v786's code under the v785 worker while the v786 worker
   * waits; activating it changes nothing for this page. Where the offer would
   * take the prompt lease and show the dialog with Later, after every earlier
   * step (the quiet promotions, Later, the presentation-failure check, the
   * startup wait and the floor), the page asks that worker how many other
   * windows of the origin it sees. With none, it waits for its loads to be
   * quiet, asks again right before the send, and sends SKIP_WAITING; the
   * controller change is absorbed with no reload, no dialog and no marker.
   * Any other answer leaves the offer as it was. Q1 to Q3b and Q7 to Q14,
   * with F2c above, failed on main 5d4b92f1 (App 9.0.853): Q3, Q7, the null
   * Q8 and Q12 only because the page asked nothing. Q4 to Q6c passed on it
   * and pin the paths that stay as they were. After the review of 71a56891:
   * a page that left (hidden or offline) during the questions or the quiet
   * wait is held back as at the floor step (9.0.852) when that path
   * declines. Q15, Q15b and Q15c failed on 71a56891, which took the prompt
   * lease and showed the dialog with Later while the page was away. Q15d and
   * the newer-code Q4 row passed on it: Q15d pins that the hold leaves a page
   * that stays alone to the quiet send, and the Q4 row that only an equal
   * build asks.
   */
  describe('the build this page already runs (App 9.0.854, owner decision 2026-12-03)', () => {
    const PROMPT_LEASE_KEY = 'mxqr-sw-update-prompt-lease-v1';
    /** Past the load read's window, so the gate allows the next read. */
    const AFTER_WINDOW = APP_BUILD_FLOOR_CHECK_MIN_INTERVAL_MS + 1_000;

    function setOnline(online: boolean): void {
      Object.defineProperty(navigator, 'onLine', { configurable: true, value: online });
    }

    afterEach(() => {
      Reflect.deleteProperty(navigator, 'onLine');
    });

    function leaseIdentity(): unknown {
      const lease = JSON.parse(localStorage.getItem(PROMPT_LEASE_KEY) ?? 'null') as {
        identity?: unknown;
      } | null;
      return lease?.identity;
    }

    it('Q1 the reported case: the page loaded v786 from the network under the v785 worker and finds v786 waiting; it asks the worker after the startup wait and the floor, and again once its loads are quiet, then takes it without a dialog; the activation is absorbed with no reload, no dialog, no marker and no prompt lease', async () => {
      tab = createTab(PAGE_BUILD);
      tab.install('v786');
      await tab.open({ app: OUTSIDE, build: 'v786' });
      await at(1_000 + PROMPT_MS);
      // Until App 9.0.854 the dialog with Later was open here.
      expect(mocks.dialogs).toEqual([]);
      expect(tab.skipWaiting).toEqual([]);
      expect(tab.windowQuestions).toEqual(['doc1 → v786']);
      await at(2_000 + PROMPT_MS);
      expect(tab.skipWaiting).toEqual(['doc1 → v786']);
      expect(tab.windowQuestions).toEqual(['doc1 → v786', 'doc1 → v786']);
      tab.activate();
      await at(3_000);
      expect(tab.requestCacheStatus()).toMatchObject({ cacheVersion: 'v786', ready: true });
      await at(3_000 + PAINT_MS + COMMIT_DEADLINE_MS);
      expect(observe(tab)).toEqual({
        skipWaiting: ['doc1 → v786'],
        navigations: [],
        dialogs: [],
        markers: NO_MARKERS,
      });
      expect(localStorage.getItem(PROMPT_LEASE_KEY)).toBeNull();
      expect(tab.floor.reads()).toBe(1);
    });

    it.each([
      { name: 'a Standard room guest', app: ROOM_GUEST },
      { name: 'a Standard room host', app: ROOM_HOST },
    ])(
      'Q2 $name: v786 installs while the page that runs it is open; no room dialog, the page takes it once its loads are quiet and stays in its room when it activates',
      async ({ app }) => {
        tab = createTab(PAGE_BUILD);
        await tab.open({ app, build: 'v786' });
        await at(40_000);
        tab.install('v786');
        await at(40_000 + PROMPT_MS);
        expect(mocks.dialogs).toEqual([]);
        await at(41_000 + PROMPT_MS);
        expect(tab.skipWaiting).toEqual(['doc1 → v786']);
        tab.activate();
        await at(41_000 + PROMPT_MS + PAINT_MS + COMMIT_DEADLINE_MS);
        expect(observe(tab)).toEqual({
          skipWaiting: ['doc1 → v786'],
          navigations: [],
          dialogs: [],
          markers: NO_MARKERS,
        });
      },
    );

    it('Q3 another window of the origin is open: the page asks once and offers the update as before, the dialog with Later when the startup wait ends, under the prompt lease; Apply sends one SKIP_WAITING, then the aligned reload', async () => {
      tab = createTab(PAGE_BUILD);
      tab.setOtherWindows(1);
      tab.install('v786');
      await tab.open({ app: OUTSIDE, build: 'v786' });
      await at(1_000 + PROMPT_MS);
      expect(tab.windowQuestions).toEqual(['doc1 → v786']);
      expect(dialogLog()).toEqual([`doc1 later ${MSG_APPLY}`]);
      expect(leaseIdentity()).toBe('v786');
      expect(tab.skipWaiting).toEqual([]);
      dialog(0).answer('ok');
      await at(1_000 + 2 * PROMPT_MS);
      expect(tab.skipWaiting).toEqual(['doc1 → v786']);
      tab.activate();
      await at(1_000 + 2 * PROMPT_MS + PAINT_MS);
      expect(observe(tab)).toEqual({
        skipWaiting: ['doc1 → v786'],
        navigations: ['doc1 reload'],
        dialogs: [`doc1 ${MSG_APPLY}`],
        markers: {
          ...NO_MARKERS,
          'sw-updated-at': 't+1200',
          'sw-controller-confirmed-at': 't+1200',
        },
      });
    });

    it('Q3b another window opens during the quiet wait: the second question counts it, nothing is sent, and the dialog with Later shows then, as it would have', async () => {
      tab = createTab(PAGE_BUILD);
      tab.install('v786');
      await tab.open({ app: OUTSIDE, build: 'v786' });
      await at(1_000 + PROMPT_MS);
      expect(mocks.dialogs).toEqual([]);
      await at(1_500);
      tab.setOtherWindows(1);
      await at(2_000 + PROMPT_MS);
      expect(dialogLog()).toEqual([`doc1 later ${MSG_APPLY}`]);
      expect(tab.skipWaiting).toEqual([]);
      expect(tab.windowQuestions).toEqual(['doc1 → v786', 'doc1 → v786']);
    });

    it.each([
      {
        name: 'older code (a cache fallback, the navigation deadline, offline)',
        build: PAGE_BUILD,
      },
      { name: 'newer code (a worker left waiting by an earlier release)', build: 'v787' },
      { name: 'no known build', build: undefined },
    ])(
      'Q4 a page that runs $name never asks: the dialog with Later as before [added: App 9.0.854, passes before and after]',
      async ({ build }) => {
        tab = createTab(PAGE_BUILD);
        tab.install('v786');
        await tab.open({ app: OUTSIDE, build });
        await at(1_000 + PROMPT_MS);
        expect(tab.windowQuestions).toEqual([]);
        expect(dialogLog()).toEqual([`doc1 later ${MSG_APPLY}`]);
        expect(tab.skipWaiting).toEqual([]);
      },
    );

    it('Q5 the waiting worker reuses the active generation: the same-generation promotion as before, with no question [added: App 9.0.854, passes before and after]', async () => {
      tab = createTab('v786');
      tab.install('v786');
      await tab.open({ app: OUTSIDE, build: 'v786' });
      await at(1_000 + PROMPT_MS);
      expect(tab.windowQuestions).toEqual([]);
      expect(tab.skipWaiting).toEqual(['doc1 → v786']);
      tab.activate();
      await at(1_000 + PROMPT_MS + PAINT_MS);
      // As before: that activation's controller change reserves the aligned
      // reload outside a room before its generation is known.
      expect(observe(tab)).toEqual({
        skipWaiting: ['doc1 → v786'],
        navigations: ['doc1 reload'],
        dialogs: [],
        markers: {
          ...NO_MARKERS,
          'sw-updated-at': 't+1100',
          'sw-controller-confirmed-at': 't+1100',
        },
      });
    });

    it('Q6 below the floor with older code: the forced dialog is the first and only one, with no question [added: App 9.0.854, passes before and after]', async () => {
      tab = createTab(PAGE_BUILD);
      tab.floor.answer(786);
      tab.install('v786');
      await tab.open({ app: OUTSIDE, build: PAGE_BUILD });
      await at(2_000);
      expect(tab.windowQuestions).toEqual([]);
      expect(dialogLog()).toEqual([`doc1 forced ${MSG_APPLY}`]);
    });

    it('Q6b the start read finds a floor above the build this page runs, and the waiting worker is that build: the forced dialog offers it as before; no question and no quiet send [added: App 9.0.854, passes before and after]', async () => {
      tab = createTab(PAGE_BUILD);
      tab.floor.answer(787);
      tab.install('v786');
      await tab.open({ app: OUTSIDE, build: 'v786' });
      await at(3_000);
      expect(tab.windowQuestions).toEqual([]);
      expect(dialogLog()).toEqual([`doc1 forced ${MSG_APPLY}`]);
      expect(tab.skipWaiting).toEqual([]);
      dialog(0).answer('ok');
      await at(3_000 + PROMPT_MS);
      expect(tab.skipWaiting).toEqual(['doc1 → v786']);
      tab.activate();
      await at(3_000 + PROMPT_MS + PAINT_MS);
      expect(tab.navigations()).toEqual(['doc1 reload']);
    });

    it('Q6c the floor rose past the build this page runs after it loaded: the offer reads it and the forced dialog offers the worker as before; no question and no quiet send [added: App 9.0.854, passes before and after]', async () => {
      tab = createTab(PAGE_BUILD);
      await tab.open({ app: OUTSIDE, build: 'v786' });
      await at(AFTER_WINDOW);
      tab.floor.answer(787);
      tab.install('v786');
      await at(AFTER_WINDOW + 3_000);
      expect(tab.floor.reads()).toBe(2);
      expect(tab.windowQuestions).toEqual([]);
      expect(dialogLog()).toEqual([`doc1 forced ${MSG_APPLY}`]);
      expect(tab.skipWaiting).toEqual([]);
    });

    it('Q7 put off with Later in this page while another window was open: a new worker of that generation is neither asked about nor taken once the page is alone', async () => {
      tab = createTab(PAGE_BUILD);
      tab.setOtherWindows(1);
      tab.install('v786');
      await tab.open({ app: OUTSIDE, build: 'v786' });
      await at(1_000 + PROMPT_MS);
      dialog(0).answer('secondary');
      await at(1_000 + 2 * PROMPT_MS);
      tab.setOtherWindows(0);
      tab.install('v786');
      await at(5_000);
      expect(tab.windowQuestions).toEqual(['doc1 → v786']);
      expect(tab.skipWaiting).toEqual([]);
      expect(mocks.dialogs).toHaveLength(1);
    });

    it('Q7b put off with Later in one document; the next open, alone, takes the update without a dialog (Later lasts for its page only)', async () => {
      tab = createTab(PAGE_BUILD);
      tab.setOtherWindows(1);
      tab.install('v786');
      const page = await tab.open({ app: OUTSIDE, build: 'v786' });
      await at(1_000 + PROMPT_MS);
      dialog(0).answer('secondary');
      await at(1_000 + 2 * PROMPT_MS);
      page.pagehide();
      tab.setOtherWindows(0);
      await at(10_000);
      await tab.open({ app: OUTSIDE, build: 'v786' });
      await at(12_000 + PROMPT_MS);
      expect(observe(tab)).toEqual({
        skipWaiting: ['doc2 → v786'],
        navigations: [],
        dialogs: [`doc1 ${MSG_APPLY}`],
        markers: NO_MARKERS,
      });
      expect(tab.windowQuestions).toEqual(['doc1 → v786', 'doc2 → v786', 'doc2 → v786']);
    });

    it.each([
      { name: 'gives no answer', answer: 'silent' as const },
      { name: 'cannot tell (null)', answer: null },
    ])(
      'Q8 the waiting worker $name: the dialog with Later as before, once the question is settled, and no SKIP_WAITING',
      async ({ answer }) => {
        tab = createTab(PAGE_BUILD);
        tab.setOtherWindows(answer);
        tab.install('v786');
        await tab.open({ app: OUTSIDE, build: 'v786' });
        await at(1_000 + PROMPT_MS);
        // No answer: the dialog waits for the generation deadline.
        expect(mocks.dialogs).toHaveLength(answer === null ? 1 : 0);
        await at(3_000);
        expect(tab.windowQuestions).toEqual(['doc1 → v786']);
        expect(dialogLog()).toEqual([`doc1 later ${MSG_APPLY}`]);
        expect(tab.skipWaiting).toEqual([]);
      },
    );

    it('Q9 the logo reset during the quiet wait takes the worker: its promotion is the only SKIP_WAITING, no second question and no dialog, and it goes home after the activation as before', async () => {
      tab = createTab(PAGE_BUILD);
      tab.install('v786');
      const page = await tab.open({ app: OUTSIDE, build: 'v786' });
      await at(1_500);
      expect(mocks.dialogs).toEqual([]);
      page.logoReset();
      await at(1_500 + PAINT_MS);
      expect(tab.skipWaiting).toEqual(['doc1 → v786']);
      tab.activate();
      await at(1_500 + 2 * PAINT_MS);
      expect(tab.navigations()).toEqual(['doc1 replace /']);
      page.pagehide();
      await at(4_000);
      expect(observe(tab)).toEqual({
        skipWaiting: ['doc1 → v786'],
        navigations: ['doc1 replace /'],
        dialogs: [],
        markers: {
          ...NO_MARKERS,
          'sw-updated-at': 't+1600',
          'sw-controller-confirmed-at': 't+1600',
          'mxqr-swu': 'Update applied',
        },
      });
      expect(tab.windowQuestions).toEqual(['doc1 → v786']);
    });

    it('Q9b the logo reset after the quiet send, the activation still pending: the logo sends once more and waits for that activation, which this page absorbs and confirms for the logo; home as before', async () => {
      tab = createTab(PAGE_BUILD);
      tab.install('v786');
      const page = await tab.open({ app: OUTSIDE, build: 'v786' });
      await at(2_000 + PROMPT_MS);
      expect(tab.skipWaiting).toEqual(['doc1 → v786']);
      await at(2_500);
      page.logoReset();
      await at(2_500 + PAINT_MS);
      expect(tab.skipWaiting).toEqual(['doc1 → v786', 'doc1 → v786']);
      tab.activate();
      await at(2_500 + 2 * PAINT_MS);
      expect(tab.navigations()).toEqual(['doc1 replace /']);
      page.pagehide();
      await at(6_000);
      expect(observe(tab)).toEqual({
        skipWaiting: ['doc1 → v786', 'doc1 → v786'],
        navigations: ['doc1 replace /'],
        dialogs: [],
        markers: {
          ...NO_MARKERS,
          'sw-updated-at': 't+2600',
          'sw-controller-confirmed-at': 't+2600',
          'mxqr-swu': 'Update applied',
        },
      });
    });

    it('Q10 the page is hidden when v786 installs: nothing while away (no question, no send, no dialog); after its return read it takes the worker without a dialog', async () => {
      tab = createTab(PAGE_BUILD);
      const page = await tab.open({ app: OUTSIDE, build: 'v786' });
      await at(AFTER_WINDOW);
      page.hidden();
      tab.install('v786');
      await at(AFTER_WINDOW + 5_000);
      expect(tab.windowQuestions).toEqual([]);
      expect(tab.skipWaiting).toEqual([]);
      expect(mocks.dialogs).toEqual([]);
      page.visible();
      await at(AFTER_WINDOW + 6_000 + PROMPT_MS);
      expect(tab.floor.reads()).toBe(2);
      expect(tab.skipWaiting).toEqual(['doc1 → v786']);
      tab.activate();
      await at(AFTER_WINDOW + 6_000 + PROMPT_MS + PAINT_MS + COMMIT_DEADLINE_MS);
      expect(observe(tab)).toEqual({
        skipWaiting: ['doc1 → v786'],
        navigations: [],
        dialogs: [],
        markers: NO_MARKERS,
      });
    });

    it('Q11 a refusal below the floor latches during the quiet wait: no second question and no quiet send; the forced dialog with this worker is the only one, and its Apply sends one SKIP_WAITING, then the aligned reload', async () => {
      tab = createTab(PAGE_BUILD);
      tab.install('v786');
      await tab.open({ app: OUTSIDE, build: 'v786' });
      await at(1_500);
      expect((await livePort()).requestForcedAppUpdate(forcedRequest({ minAppBuild: 787 }))).toBe(
        true,
      );
      await at(2_000 + PROMPT_MS);
      expect(dialogLog()).toEqual([`doc1 forced ${MSG_APPLY}`]);
      expect(tab.skipWaiting).toEqual([]);
      expect(tab.windowQuestions).toEqual(['doc1 → v786']);
      dialog(0).answer('ok');
      await at(2_000 + 2 * PROMPT_MS);
      expect(tab.skipWaiting).toEqual(['doc1 → v786']);
      tab.activate();
      await at(2_000 + 2 * PROMPT_MS + PAINT_MS);
      expect(tab.navigations()).toEqual(['doc1 reload']);
    });

    it('Q12 a navigation holds the page when the quiet wait ends: no second question and no quiet send; the offer goes on to the dialog with Later as before, and the next document decides if the navigation commits', async () => {
      tab = createTab(PAGE_BUILD);
      tab.install('v786');
      const page = await tab.open({ app: OUTSIDE, build: 'v786' });
      await at(1_900);
      page.leave();
      await at(2_000 + PROMPT_MS);
      expect(tab.skipWaiting).toEqual([]);
      expect(dialogLog()).toEqual([`doc1 later ${MSG_APPLY}`]);
      expect(tab.windowQuestions).toEqual(['doc1 → v786']);
    });

    it('Q13 a newer worker replaces the waiting one during the quiet wait: nothing is sent for the replaced worker, and the newer one is offered with the dialog as before', async () => {
      tab = createTab(PAGE_BUILD);
      await tab.open({ app: OUTSIDE, build: 'v786' });
      await at(40_000);
      tab.install('v786');
      await at(40_500);
      tab.install('v787');
      await at(41_000 + PROMPT_MS);
      expect(leaseIdentity()).toBe('v787');
      expect(dialogLog()).toEqual([`doc1 later ${MSG_APPLY}`]);
      expect(tab.skipWaiting).toEqual([]);
      expect(tab.windowQuestions).toEqual(['doc1 → v786']);
      dialog(0).answer('ok');
      await at(41_000 + 2 * PROMPT_MS);
      expect(tab.skipWaiting).toEqual(['doc1 → v787']);
    });

    it('Q14 the page reloads before its quiet activation lands: the new document has no request of its own, so that activation is handled as another tab would have caused it (outside a room, the aligned reload) [known limit: the quiet send records no request]', async () => {
      tab = createTab(PAGE_BUILD);
      tab.install('v786');
      const page = await tab.open({ app: OUTSIDE, build: 'v786' });
      await at(2_000 + PROMPT_MS);
      expect(tab.skipWaiting).toEqual(['doc1 → v786']);
      page.pagehide();
      await tab.open({ app: OUTSIDE, navigation: 'reload', build: 'v786' });
      await at(2_500);
      tab.activate();
      await at(2_500 + PAINT_MS);
      expect(observe(tab)).toEqual({
        skipWaiting: ['doc1 → v786'],
        navigations: ['doc2 reload'],
        dialogs: [],
        markers: {
          ...NO_MARKERS,
          'sw-updated-at': 't+2500',
          'sw-controller-confirmed-at': 't+2500',
        },
      });
    });

    it.each([
      {
        name: 'hidden',
        away: (page: PageDocument) => page.hidden(),
        back: (page: PageDocument) => page.visible(),
      },
      {
        name: 'offline',
        away: () => setOnline(false),
        back: () => {
          setOnline(true);
          actualWindow.dispatchEvent(new Event('online'));
        },
      },
    ])(
      'Q15 the page goes $name during the quiet wait and another window opens: the second question counts it, and the page waits for its return as at the floor step (9.0.852), with no dialog and no prompt lease while away; the return goes by the last floor (the gate refuses its read) and shows the dialog with Later, and only then takes the lease',
      async ({ away, back }) => {
        tab = createTab(PAGE_BUILD);
        tab.install('v786');
        const page = await tab.open({ app: OUTSIDE, build: 'v786' });
        await at(1_500);
        expect(tab.windowQuestions).toEqual(['doc1 → v786']);
        away(page);
        tab.setOtherWindows(1);
        await at(10_000);
        expect(tab.windowQuestions).toEqual(['doc1 → v786', 'doc1 → v786']);
        // On 71a56891 the dialog with Later was open here and this page held
        // the prompt lease, while away.
        expect(mocks.dialogs).toEqual([]);
        expect(localStorage.getItem(PROMPT_LEASE_KEY)).toBeNull();
        expect(tab.skipWaiting).toEqual([]);

        back(page);
        await at(10_000 + PROMPT_MS);
        expect(dialogLog()).toEqual([`doc1 later ${MSG_APPLY}`]);
        expect(leaseIdentity()).toBe('v786');
        expect(tab.floor.reads()).toBe(1);
        expect(tab.windowQuestions).toEqual(['doc1 → v786', 'doc1 → v786']);
        expect(tab.skipWaiting).toEqual([]);
      },
    );

    it('Q15b the waiting worker does not answer the first question, and the page hides before its deadline: no dialog and no prompt lease while hidden; after the return, the dialog with Later as before, with no further question', async () => {
      tab = createTab(PAGE_BUILD);
      tab.setOtherWindows('silent');
      tab.install('v786');
      const page = await tab.open({ app: OUTSIDE, build: 'v786' });
      await at(1_000 + PROMPT_MS);
      expect(tab.windowQuestions).toEqual(['doc1 → v786']);
      page.hidden();
      await at(10_000);
      expect(mocks.dialogs).toEqual([]);
      expect(localStorage.getItem(PROMPT_LEASE_KEY)).toBeNull();

      page.visible();
      await at(10_000 + PROMPT_MS);
      expect(dialogLog()).toEqual([`doc1 later ${MSG_APPLY}`]);
      expect(leaseIdentity()).toBe('v786');
      expect(tab.windowQuestions).toEqual(['doc1 → v786']);
      expect(tab.skipWaiting).toEqual([]);
    });

    it("Q15c the page hides during the quiet wait while another window opens, and returns after the load read's minute with the floor above the build it runs: nothing while hidden; the return read gives the forced dialog as the first and only one, with no prompt lease", async () => {
      tab = createTab(PAGE_BUILD);
      tab.install('v786');
      const page = await tab.open({ app: OUTSIDE, build: 'v786' });
      // Every prompt lease this page writes, as the T rows record them: none,
      // also none taken and released again after the return.
      const leaseWrites: unknown[] = [];
      const setItem = Storage.prototype.setItem;
      vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (
        this: Storage,
        key: string,
        value: string,
      ) {
        if (key === PROMPT_LEASE_KEY) leaseWrites.push(JSON.parse(value));
        setItem.call(this, key, value);
      });
      await at(1_500);
      page.hidden();
      tab.setOtherWindows(1);
      await at(AFTER_WINDOW);
      expect(mocks.dialogs).toEqual([]);
      expect(localStorage.getItem(PROMPT_LEASE_KEY)).toBeNull();

      tab.floor.answer(787);
      page.visible();
      await at(AFTER_WINDOW + PROMPT_MS);
      expect(tab.floor.reads()).toBe(2);
      expect(dialogLog()).toEqual([`doc1 forced ${MSG_APPLY}`]);
      expect(localStorage.getItem(PROMPT_LEASE_KEY)).toBeNull();
      expect(leaseWrites).toEqual([]);
      expect(tab.skipWaiting).toEqual([]);
    });

    it('Q15d the page hides during the quiet wait and stays alone: the quiet send as before, and the activation is absorbed while it is hidden; nothing is shown, so nothing waits for the return [added: review of 71a56891, passes on it]', async () => {
      tab = createTab(PAGE_BUILD);
      tab.install('v786');
      const page = await tab.open({ app: OUTSIDE, build: 'v786' });
      await at(1_500);
      page.hidden();
      await at(2_000 + PROMPT_MS);
      expect(tab.skipWaiting).toEqual(['doc1 → v786']);
      expect(tab.windowQuestions).toEqual(['doc1 → v786', 'doc1 → v786']);
      tab.activate();
      await at(3_000);
      page.visible();
      await at(3_000 + PAINT_MS + COMMIT_DEADLINE_MS);
      expect(observe(tab)).toEqual({
        skipWaiting: ['doc1 → v786'],
        navigations: [],
        dialogs: [],
        markers: NO_MARKERS,
      });
      expect(localStorage.getItem(PROMPT_LEASE_KEY)).toBeNull();
    });
  });
});
