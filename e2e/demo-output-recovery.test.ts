import { expect, test, type Page } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import {
  cleanupContexts,
  createHostGuestContexts,
  useAnonymousAccountSession,
} from './helpers/context-factory.ts';
import { injectPeerServer } from './helpers/peer-server.ts';
import { connectHostAndGuest, setupHostAndStart } from './helpers/setup-flow.ts';
import { installSyntheticSystemAudio } from './helpers/system-audio-source.ts';
import { navigateToTab, readState } from './helpers/wait.ts';

const DEMO_TRACK_PATH = fileURLToPath(new URL('./fixtures/demo-track.mp3', import.meta.url));

interface DemoOutputProbe {
  context: AudioContext | null;
  rejectResume: boolean;
  rejectedResumes: number;
  decodedBuffers: number;
  starts: number;
  liveSources: Set<AudioBufferSourceNode>;
  rejoins: string[];
  /** The source of every recovery dialog request since recordRejoins. */
  requests: string[];
  /** The source of the last request when the dialog's button was first clicked. */
  requestAtTap: string | null;
}

type ProbeWindow = Window & { __demoOutputProbe: DemoOutputProbe };

async function instrumentNativeOutput(page: Page): Promise<void> {
  await page.route('https://demo.musixquare.com/linelight/*.m4a', (route) =>
    route.fulfill({ path: DEMO_TRACK_PATH, contentType: 'audio/mpeg' }),
  );
  await page.addInitScript(() => {
    const probe: DemoOutputProbe = {
      context: null,
      rejectResume: false,
      rejectedResumes: 0,
      decodedBuffers: 0,
      starts: 0,
      liveSources: new Set(),
      rejoins: [],
      requests: [],
      requestAtTap: null,
    };
    (window as unknown as ProbeWindow).__demoOutputProbe = probe;
    // Which request the dialog served when its button was clicked: the
    // capture listener runs in the click's task, before the dialog's own.
    window.addEventListener(
      'click',
      (event) => {
        const target = event.target as Element | null;
        if (probe.requestAtTap === null && target?.closest?.('#btn-dialog-ok')) {
          probe.requestAtTap = probe.requests.at(-1) ?? 'none';
        }
      },
      true,
    );
    const contexts = new WeakSet<AudioContext>();
    function observe(context: AudioContext): void {
      probe.context = context;
      if (contexts.has(context)) return;
      contexts.add(context);
      const resume = context.resume.bind(context);
      context.resume = () => {
        if (!probe.rejectResume) return resume();
        probe.rejectedResumes += 1;
        return Promise.reject(new DOMException('Test: audio gesture required', 'NotAllowedError'));
      };
      const decode = context.decodeAudioData.bind(context);
      context.decodeAudioData = (bytes, success, failure) =>
        decode(bytes, success, failure).then((buffer) => {
          probe.decodedBuffers += 1;
          return buffer;
        });
    }
    const createGain = AudioContext.prototype.createGain;
    AudioContext.prototype.createGain = function () {
      observe(this);
      return createGain.call(this);
    };
    const createBufferSource = AudioContext.prototype.createBufferSource;
    AudioContext.prototype.createBufferSource = function () {
      observe(this);
      const source = createBufferSource.call(this);
      const start = source.start.bind(source);
      const stop = source.stop.bind(source);
      source.start = (...args) => {
        start(...args);
        // Ignore the engine's silent unlock/warmup buffers.
        if ((source.buffer?.duration ?? 0) > 1) {
          probe.starts += 1;
          probe.liveSources.add(source);
        }
      };
      source.stop = (...args) => {
        stop(...args);
        probe.liveSources.delete(source);
      };
      source.addEventListener('ended', () => probe.liveSources.delete(source));
      return source;
    };
  });
}

async function enterDemo(page: Page): Promise<void> {
  // Use the same entry seam as the existing connected-demo E2E fixture.
  await page.evaluate(() => {
    const bus = (window as unknown as { __MUSIXQUARE_BUS__: { emit: (name: string) => void } })
      .__MUSIXQUARE_BUS__;
    bus.emit('demo:enter');
  });
  await expect(page.locator('#demo-overlay')).toHaveClass(/active/);
}

async function waitForDemoAudio(page: Page): Promise<void> {
  await expect.poll(() => readState(page, 'demo.active')).toBe(true);
  await expect.poll(() => readState(page, 'playback.activity')).toBe('playing');
  await expect
    .poll(() =>
      page.evaluate(() => {
        const probe = (window as unknown as ProbeWindow).__demoOutputProbe;
        return probe.context?.state === 'running' && probe.liveSources.size > 0;
      }),
    )
    .toBe(true);
}

/**
 * Ping replies start nothing while a scheduled start is still ahead on this
 * context's clock, which a suspend would freeze: let the start pass first.
 */
async function waitForStartedTrack(page: Page): Promise<void> {
  await page.waitForTimeout(1_500);
  await waitForDemoAudio(page);
}

/** Record every local output rejoin and recovery dialog request the page publishes from now on. */
async function recordRejoins(page: Page): Promise<void> {
  await page.evaluate(() => {
    const w = window as unknown as ProbeWindow & Record<string, unknown>;
    const bus = w.__MUSIXQUARE_BUS__ as
      { on: (type: string, callback: (payload?: unknown) => void) => void } | undefined;
    if (!bus) throw new Error('E2E bus hook unavailable');
    const probe = w.__demoOutputProbe;
    bus.on('playback:local-output-rejoin', (payload) => {
      probe.rejoins.push(String((payload as { reason?: unknown } | undefined)?.reason));
    });
    bus.on('audio:output-recovery-needed', (payload) => {
      probe.requests.push(String((payload as { source?: unknown } | undefined)?.source));
    });
  });
}

async function readRejoins(page: Page): Promise<string[]> {
  return page.evaluate(() => [...(window as unknown as ProbeWindow).__demoOutputProbe.rejoins]);
}

async function readRequestAtTap(page: Page): Promise<string | null> {
  return page.evaluate(() => (window as unknown as ProbeWindow).__demoOutputProbe.requestAtTap);
}

async function suspendAndRejectResume(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const probe = (window as unknown as ProbeWindow).__demoOutputProbe;
    if (!probe.context) throw new Error('App has not initialized its native AudioContext');
    probe.rejectResume = true;
    await probe.context.suspend();
  });
}

async function setPageVisibility(page: Page, visibility: 'hidden' | 'visible'): Promise<void> {
  await page.evaluate((next) => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => next });
    Object.defineProperty(document, 'hidden', {
      configurable: true,
      get: () => next === 'hidden',
    });
    document.dispatchEvent(new Event('visibilitychange'));
  }, visibility);
}

async function foregroundPage(page: Page): Promise<void> {
  await page.evaluate(async () => {
    // Exercise the real visibility listeners; Chromium automation does not
    // reproduce a physical iOS background interruption by itself.
    for (const visibility of ['hidden', 'visible']) {
      Object.defineProperty(document, 'visibilityState', {
        configurable: true,
        get: () => visibility,
      });
      Object.defineProperty(document, 'hidden', {
        configurable: true,
        get: () => visibility === 'hidden',
      });
      document.dispatchEvent(new Event('visibilitychange'));
      if (visibility === 'hidden') await new Promise((resolve) => setTimeout(resolve, 1_100));
    }
  });
}

async function expectRecoveryPrompt(page: Page): Promise<void> {
  await expect(page.locator('#dialog-overlay.show')).toBeVisible();
  await expect(page.locator('#dialog-title')).toHaveText('Audio paused unexpectedly');
  await expect(page.locator('#btn-dialog-ok')).toHaveText('Restore audio');
  const output = await page.evaluate(() => {
    const probe = (window as unknown as ProbeWindow).__demoOutputProbe;
    return { state: probe.context?.state, rejected: probe.rejectedResumes };
  });
  expect(output.state).toBe('suspended');
  expect(output.rejected).toBeGreaterThan(0);
  expect(await readState(page, 'files.current')).toBeNull();
}

async function allowNativeResume(page: Page): Promise<void> {
  await page.evaluate(() => {
    (window as unknown as ProbeWindow).__demoOutputProbe.rejectResume = false;
  });
}

async function restoreThroughPrompt(page: Page): Promise<void> {
  await allowNativeResume(page);
  // Only the application's trusted click handler may resume the native context.
  await page.locator('#btn-dialog-ok').click();
  await expect(page.locator('#dialog-overlay.show')).toHaveCount(0);
  await waitForDemoAudio(page);
  const startedAt = await page.evaluate(
    () => (window as unknown as ProbeWindow).__demoOutputProbe.context!.currentTime,
  );
  await expect
    .poll(() =>
      page.evaluate(
        () => (window as unknown as ProbeWindow).__demoOutputProbe.context!.currentTime,
      ),
    )
    .toBeGreaterThan(startedAt + 0.1);
}

/** Count every time the recovery dialog opens or closes from now on. */
async function recordDialogChanges(page: Page): Promise<void> {
  await page.evaluate(() => {
    const w = window as unknown as { __dialogChanges: string[] };
    w.__dialogChanges = [];
    const overlay = document.querySelector('#dialog-overlay')!;
    let shown = overlay.classList.contains('show');
    new MutationObserver(() => {
      const next = overlay.classList.contains('show');
      if (next === shown) return;
      shown = next;
      w.__dialogChanges.push(next ? 'open' : 'close');
    }).observe(overlay, { attributes: true, attributeFilter: ['class'] });
  });
}

async function readDialogChanges(page: Page): Promise<string[]> {
  return page.evaluate(() => (window as unknown as { __dialogChanges: string[] }).__dialogChanges);
}

test.describe('Demo output recovery', () => {
  test('one recovery dialog waits for a guest through the ping replies, and its late tap restores the sound', async ({
    browser,
  }) => {
    const pair = await createHostGuestContexts(browser);
    try {
      await Promise.all([
        instrumentNativeOutput(pair.hostPage),
        instrumentNativeOutput(pair.guestPage),
      ]);
      await connectHostAndGuest(pair.hostPage, pair.guestPage);
      await enterDemo(pair.hostPage);
      await Promise.all([waitForDemoAudio(pair.hostPage), waitForDemoAudio(pair.guestPage)]);
      await waitForStartedTrack(pair.guestPage);
      await recordRejoins(pair.guestPage);
      await suspendAndRejectResume(pair.guestPage);
      await foregroundPage(pair.guestPage);
      await expectRecoveryPrompt(pair.guestPage);
      await recordDialogChanges(pair.guestPage);
      const requested = () =>
        pair.guestPage.evaluate(
          () => (window as unknown as ProbeWindow).__demoOutputProbe.requests.length,
        );
      const before = await requested();
      // Each ping reply starts the file again and fails while the browser
      // refuses the audio; a person needs longer than one of them to tap.
      await expect.poll(requested, { timeout: 20_000 }).toBeGreaterThan(before + 3);
      expect(await readDialogChanges(pair.guestPage)).toEqual([]);

      await restoreThroughPrompt(pair.guestPage);
      await pair.guestPage.waitForTimeout(2_000);
      expect(await readDialogChanges(pair.guestPage)).toEqual(['close']);
      await waitForDemoAudio(pair.guestPage);
      await waitForDemoAudio(pair.hostPage);
    } finally {
      await cleanupContexts(pair);
    }
  });

  test('the recovery dialog closes by itself when a ping reply brings the sound back', async ({
    browser,
  }) => {
    const pair = await createHostGuestContexts(browser);
    try {
      await Promise.all([
        instrumentNativeOutput(pair.hostPage),
        instrumentNativeOutput(pair.guestPage),
      ]);
      await connectHostAndGuest(pair.hostPage, pair.guestPage);
      await enterDemo(pair.hostPage);
      await Promise.all([waitForDemoAudio(pair.hostPage), waitForDemoAudio(pair.guestPage)]);
      await waitForStartedTrack(pair.guestPage);
      await recordRejoins(pair.guestPage);
      await suspendAndRejectResume(pair.guestPage);
      await foregroundPage(pair.guestPage);
      await expectRecoveryPrompt(pair.guestPage);
      await recordDialogChanges(pair.guestPage);
      await allowNativeResume(pair.guestPage);
      await expect(pair.guestPage.locator('#dialog-overlay.show')).toHaveCount(0);
      await waitForDemoAudio(pair.guestPage);
      await pair.guestPage.waitForTimeout(2_000);
      expect(await readDialogChanges(pair.guestPage)).toEqual(['close']);
    } finally {
      await cleanupContexts(pair);
    }
  });

  test('a room change while the page is hidden leaves the recovery dialog for the return', async ({
    page,
  }) => {
    await injectPeerServer(page);
    await instrumentNativeOutput(page);
    await setupHostAndStart(page);
    await enterDemo(page);
    await waitForDemoAudio(page);
    await suspendAndRejectResume(page);
    await foregroundPage(page);
    await expectRecoveryPrompt(page);
    await recordDialogChanges(page);

    await setPageVisibility(page, 'hidden');
    // What a changed room snapshot publishes, for the room this page is in.
    await page.evaluate(() => {
      const w = window as unknown as {
        __MUSIXQUARE_BUS__: { emit: (name: string, value: unknown) => void };
      };
      w.__MUSIXQUARE_BUS__.emit('state:room.context', { kind: 'standard' });
    });
    await setPageVisibility(page, 'visible');
    await page.waitForTimeout(1_500);
    expect(await readDialogChanges(page)).toEqual([]);
    await expectRecoveryPrompt(page);
    await restoreThroughPrompt(page);
  });

  test('a tap that the browser refuses shows the dialog again, and the next tap restores the sound', async ({
    page,
  }) => {
    await injectPeerServer(page);
    await instrumentNativeOutput(page);
    await setupHostAndStart(page);
    await enterDemo(page);
    await waitForDemoAudio(page);
    await suspendAndRejectResume(page);
    await foregroundPage(page);
    await expectRecoveryPrompt(page);
    await recordDialogChanges(page);

    await page.locator('#btn-dialog-ok').click();
    await expect.poll(() => readDialogChanges(page)).toEqual(['close', 'open']);
    // One dialog for one refused tap, not a loop.
    await page.waitForTimeout(1_500);
    expect(await readDialogChanges(page)).toEqual(['close', 'open']);
    await expectRecoveryPrompt(page);
    await restoreThroughPrompt(page);
  });

  test('a restart that ends while its request waits for another recovery dialog opens no dialog', async ({
    page,
  }) => {
    await injectPeerServer(page);
    await instrumentNativeOutput(page);
    await setupHostAndStart(page);
    await enterDemo(page);
    await waitForDemoAudio(page);
    await recordDialogChanges(page);
    await page.evaluate(async () => {
      const w = window as unknown as ProbeWindow & {
        __MUSIXQUARE_BUS__: { emit: (name: string, value: unknown) => void };
        __dialogChanges: string[];
      };
      const context = w.__demoOutputProbe.context!;
      const until = async (label: string, ready: () => boolean): Promise<void> => {
        const deadline = performance.now() + 5_000;
        while (!ready()) {
          if (performance.now() > deadline) throw new Error(`Timed out: ${label}`);
          await new Promise((resolve) => setTimeout(resolve, 10));
        }
      };
      const askForRecovery = (): void =>
        w.__MUSIXQUARE_BUS__.emit('audio:output-recovery-needed', {
          reason: 'context-not-running',
          source: 'background-resume',
          queueItemId: null,
        });
      const changes = (count: number) => () => w.__dialogChanges.length === count;
      const tapDialog = (): void =>
        document.querySelector<HTMLButtonElement>('#btn-dialog-ok')!.click();
      const suspend = context.suspend.bind(context);
      const resume = context.resume.bind(context);

      // The first dialog's tap finds the clock frozen, and the suspend of the
      // restart it prepares takes longer than its bounded wait.
      askForRecovery();
      await until('first dialog', changes(1));
      const frozenAt = context.currentTime;
      Object.defineProperty(context, 'currentTime', { configurable: true, get: () => frozenAt });
      let suspends = 0;
      let landSuspend = (): void => undefined;
      context.suspend = () => {
        suspends += 1;
        return new Promise<void>((resolve, reject) => {
          landSuspend = () => void suspend().then(resolve, reject);
        });
      };
      tapDialog();
      await until('restart preparation', () => suspends > 0);
      await new Promise((resolve) => setTimeout(resolve, 600));

      // A second dialog's tap waits for its own resume when that restart is
      // parked, so the restart's request queues behind it.
      askForRecovery();
      await until('second dialog', changes(3));
      context.resume = () => new Promise<void>(() => undefined);
      tapDialog();
      context.resume = resume;
      landSuspend();
      await until('parked restart', () => context.state === 'suspended');

      // The clock runs again, and a start proves it before that dialog ends.
      Reflect.deleteProperty(context, 'currentTime');
      w.__MUSIXQUARE_BUS__.emit('playback:refresh-current-position', 'background-resume');
    });
    await page.waitForTimeout(2_500);
    await waitForDemoAudio(page);
    expect(await readDialogChanges(page)).toEqual(['open', 'close', 'open', 'close']);
  });

  test('guest automatic resume failure offers a trusted local recovery without stopping the host', async ({
    browser,
  }) => {
    const pair = await createHostGuestContexts(browser);
    try {
      await Promise.all([
        instrumentNativeOutput(pair.hostPage),
        instrumentNativeOutput(pair.guestPage),
      ]);
      await connectHostAndGuest(pair.hostPage, pair.guestPage);
      await enterDemo(pair.hostPage);
      await Promise.all([waitForDemoAudio(pair.hostPage), waitForDemoAudio(pair.guestPage)]);
      await recordRejoins(pair.guestPage);
      await suspendAndRejectResume(pair.guestPage);
      await foregroundPage(pair.guestPage);
      await expectRecoveryPrompt(pair.guestPage);
      await waitForDemoAudio(pair.hostPage);
      await expect(pair.hostPage.locator('#dialog-overlay.show')).toHaveCount(0);
      expect(await readRejoins(pair.guestPage)).toEqual([]);

      await restoreThroughPrompt(pair.guestPage);
      const tapped = await readRequestAtTap(pair.guestPage);
      if (tapped === 'background-resume') {
        // The first rejoin of any reason ends this wait; the array is exact.
        await expect
          .poll(async () => (await readRejoins(pair.guestPage)).length)
          .toBeGreaterThan(0);
        // The page script's suspend is an interruption the context's own
        // recovery owns: the tap resumes that attempt, and its health
        // confirmation publishes the one rejoin. The dialog adds none of its
        // own ('audio-recovery-gesture').
        expect(await readRejoins(pair.guestPage)).toEqual(['audio-context-recovered']);
      }
      await expect.poll(() => readState(pair.guestPage, 'network.hostConn.open')).toBe(true);
      await waitForDemoAudio(pair.hostPage);
      if (tapped === 'background-resume') {
        expect(await readRejoins(pair.guestPage)).toEqual(['audio-context-recovered']);
      } else {
        // On a loaded machine the guest's room PLAY can run while its resume
        // is still refused: it fails and the open dialog serves it from then
        // on. That tap restores the output, or a newer room PLAY starts the
        // track first. The sound is back either way (above), with one rejoin
        // at most, from the owner or from the dialog.
        expect(tapped).toBe('play');
        await pair.guestPage.waitForTimeout(2_000);
        expect([[], ['audio-context-recovered'], ['audio-recovery-gesture']]).toContainEqual(
          await readRejoins(pair.guestPage),
        );
        await waitForDemoAudio(pair.guestPage);
      }
    } finally {
      await cleanupContexts(pair);
    }
  });

  test('host exit dismisses a guest recovery prompt and retired output cannot restart', async ({
    browser,
  }) => {
    const pair = await createHostGuestContexts(browser);
    try {
      await Promise.all([
        instrumentNativeOutput(pair.hostPage),
        instrumentNativeOutput(pair.guestPage),
      ]);
      await connectHostAndGuest(pair.hostPage, pair.guestPage);
      await enterDemo(pair.hostPage);
      await Promise.all([waitForDemoAudio(pair.hostPage), waitForDemoAudio(pair.guestPage)]);
      await recordRejoins(pair.guestPage);
      await suspendAndRejectResume(pair.guestPage);
      await foregroundPage(pair.guestPage);
      await expectRecoveryPrompt(pair.guestPage);

      await pair.hostPage.locator('[data-demo-step="3"]').click();
      await pair.hostPage.locator('[data-demo-next]').click();
      await pair.hostPage.locator('[data-demo-exit]').click();
      await expect.poll(() => readState(pair.guestPage, 'demo.active')).toBe(false);
      await expect(pair.guestPage.locator('#dialog-overlay.show')).toHaveCount(0);
      const startsAfterExit = await pair.guestPage.evaluate(
        () => (window as unknown as ProbeWindow).__demoOutputProbe.starts,
      );
      await allowNativeResume(pair.guestPage);
      await foregroundPage(pair.guestPage);
      // Covers the automatic resume/health check settlement after the old
      // demo's prompt and source have been retired by the host's exit.
      await pair.guestPage.waitForTimeout(1_000);
      expect(await readState(pair.guestPage, 'demo.active')).toBe(false);
      expect(await readState(pair.guestPage, 'playback.activity')).toBe('idle');
      expect(
        await pair.guestPage.evaluate(() => {
          const probe = (window as unknown as ProbeWindow).__demoOutputProbe;
          return { starts: probe.starts, live: probe.liveSources.size };
        }),
      ).toEqual({ starts: startsAfterExit, live: 0 });
      await expect(pair.guestPage.locator('#dialog-overlay.show')).toHaveCount(0);
      // The retired attempt's prompt never got its tap, and nothing else
      // realigned the retired output.
      expect(await readRejoins(pair.guestPage)).toEqual([]);
    } finally {
      await cleanupContexts(pair);
    }
  });

  test('initial demo decodes while output is locked and retries that decoded track on the user gesture', async ({
    page,
  }) => {
    await injectPeerServer(page);
    await instrumentNativeOutput(page);
    await setupHostAndStart(page);
    await suspendAndRejectResume(page);
    await enterDemo(page);
    await expectRecoveryPrompt(page);
    await expect.poll(() => readState(page, 'demo.loading')).toBe(false);
    const decodedBeforeRecovery = await page.evaluate(
      () => (window as unknown as ProbeWindow).__demoOutputProbe.decodedBuffers,
    );
    expect(decodedBeforeRecovery).toBeGreaterThan(0);
    expect(await readState(page, 'demo.active')).toBe(true);
    expect(
      await page.evaluate(() => (window as unknown as ProbeWindow).__demoOutputProbe.starts),
    ).toBe(0);

    await restoreThroughPrompt(page);
    expect(
      await page.evaluate(
        () => (window as unknown as ProbeWindow).__demoOutputProbe.decodedBuffers,
      ),
    ).toBe(decodedBeforeRecovery);
    expect(await readState(page, 'demo.currentTrackIndex')).toBe(0);
  });
});

test.describe('Received system audio output recovery', () => {
  test('a guest whose sound stays off gets the dialog, its tap restores the sound, and the end of the share closes it', async ({
    browser,
  }) => {
    const pair = await createHostGuestContexts(browser);
    const { hostPage: host, guestPage: guest } = pair;
    const outputState = () =>
      guest.evaluate(() => (window as unknown as ProbeWindow).__demoOutputProbe.context?.state);
    try {
      await Promise.all([installSyntheticSystemAudio(host), installSyntheticSystemAudio(guest)]);
      await instrumentNativeOutput(guest);
      await useAnonymousAccountSession(host, guest);
      await connectHostAndGuest(host, guest);
      await navigateToTab(host, 'play');
      await host.locator('#btn-media-source').click();
      await host.locator('#btn-system-audio').click();
      await expect.poll(() => readState(guest, 'systemAudio.isReceiving')).toBe(true);
      await expect.poll(outputState).toBe('running');
      await recordRejoins(guest);
      await recordDialogChanges(guest);

      await suspendAndRejectResume(guest);
      await foregroundPage(guest);
      await expectRecoveryPrompt(guest);
      await guest.waitForTimeout(3_000);
      expect(await readDialogChanges(guest)).toEqual(['open']);
      await allowNativeResume(guest);
      await guest.locator('#btn-dialog-ok').click();
      await expect.poll(outputState).toBe('running');
      await guest.waitForTimeout(1_000);
      expect(await readDialogChanges(guest)).toEqual(['open', 'close']);
      expect(await readState(guest, 'systemAudio.isReceiving')).toBe(true);
      expect(await readRejoins(guest)).toEqual(['audio-context-recovered']);

      await suspendAndRejectResume(guest);
      await expectRecoveryPrompt(guest);
      await host.locator('#btn-media-source').click();
      await expect.poll(() => readState(guest, 'systemAudio.isReceiving')).toBe(false);
      await expect(guest.locator('#dialog-overlay.show')).toHaveCount(0);
      expect(await readDialogChanges(guest)).toEqual(['open', 'close', 'open', 'close']);
      await expect(host.locator('#dialog-overlay.show')).toHaveCount(0);
    } finally {
      await cleanupContexts(pair);
    }
  });

  test('a guest that paused the share on its own device gets no dialog until it plays the share again', async ({
    browser,
  }) => {
    const pair = await createHostGuestContexts(browser);
    const { hostPage: host, guestPage: guest } = pair;
    const outputState = () =>
      guest.evaluate(() => (window as unknown as ProbeWindow).__demoOutputProbe.context?.state);
    const rejectedResumes = () =>
      guest.evaluate(() => (window as unknown as ProbeWindow).__demoOutputProbe.rejectedResumes);
    const pressPauseKey = () =>
      guest.evaluate(() => {
        const keys = (window as unknown as { __mediaKeys: Record<string, () => void> }).__mediaKeys;
        keys.pause!();
      });
    try {
      await guest.addInitScript(() => {
        const keys: Record<string, MediaSessionActionHandler | null> = {};
        (window as unknown as { __mediaKeys: typeof keys }).__mediaKeys = keys;
        const original = navigator.mediaSession.setActionHandler;
        navigator.mediaSession.setActionHandler = function (action, handler) {
          keys[action] = handler;
          original.call(this, action, handler);
        };
      });
      await Promise.all([installSyntheticSystemAudio(host), installSyntheticSystemAudio(guest)]);
      await instrumentNativeOutput(guest);
      await useAnonymousAccountSession(host, guest);
      await connectHostAndGuest(host, guest);
      await navigateToTab(host, 'play');
      await navigateToTab(guest, 'play');
      await host.locator('#btn-media-source').click();
      await host.locator('#btn-system-audio').click();
      await expect.poll(() => readState(guest, 'systemAudio.isReceiving')).toBe(true);
      await expect.poll(outputState).toBe('running');
      await recordDialogChanges(guest);

      // The headset key silences this device alone, and a call then stops its output.
      await pressPauseKey();
      expect(await readState(guest, 'systemAudio.isLocallyPaused')).toBe(true);
      await suspendAndRejectResume(guest);
      const refused = await rejectedResumes();
      await foregroundPage(guest);
      await expect.poll(rejectedResumes).toBeGreaterThan(refused);
      await guest.waitForTimeout(2_000);
      expect(await readDialogChanges(guest)).toEqual([]);

      // Play asks for the tap that the browser needs before it gives sound again.
      await guest.locator('#play-btn').click();
      await expectRecoveryPrompt(guest);
      expect(await readState(guest, 'systemAudio.isLocallyPaused')).toBe(false);
      // Sound that returns without that tap puts the question away.
      await allowNativeResume(guest);
      await guest.evaluate(() =>
        (window as unknown as ProbeWindow).__demoOutputProbe.context!.resume(),
      );
      await expect(guest.locator('#dialog-overlay.show')).toHaveCount(0);

      // The key also puts away a dialog that is already open, and Play asks again.
      await suspendAndRejectResume(guest);
      await expectRecoveryPrompt(guest);
      await pressPauseKey();
      await expect(guest.locator('#dialog-overlay.show')).toHaveCount(0);
      await guest.locator('#play-btn').click();
      await expectRecoveryPrompt(guest);
      await allowNativeResume(guest);
      await guest.locator('#btn-dialog-ok').click();
      await expect.poll(outputState).toBe('running');
      await expect(guest.locator('#dialog-overlay.show')).toHaveCount(0);
      expect(await readState(guest, 'systemAudio.isReceiving')).toBe(true);
      expect(await readDialogChanges(guest)).toEqual([
        'open',
        'close',
        'open',
        'close',
        'open',
        'close',
      ]);
    } finally {
      await cleanupContexts(pair);
    }
  });
});
