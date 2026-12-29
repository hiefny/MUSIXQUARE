/**
 * @vitest-environment jsdom
 *
 * Standard-room start pause and teardown pins (pinned 2026-10-30): what a
 * local pause, a headset or Media Session pause, and leaving the room do to
 * the YouTube start owners today, while each owner still holds the iframe.
 *
 * Real: initYouTube's wiring, youtube/iframe.ts behind a scripted IFrame API,
 * core/timers, the protocol dispatcher, the zero-start controller and
 * network/peer.ts's leaveSession (a partial mock spies on the sends only, so
 * leaveSession's own order runs as in production; core/wake-lock.ts is
 * mocked as in peer.test.ts). The remote participant is the real zero-start
 * controller on its own fake iframe (standard-start-harness.ts).
 *
 * A pause reaches the App two ways, and the rows keep them apart: the page's
 * Media Session handler (media-session.ts, which calls togglePlay), and the
 * iframe's own PAUSE (a headset or lock-screen control that iOS routes to the
 * iframe, or the iframe's own pause button), which the native-control
 * authority classifies and promotes. Those rows start the authority with the
 * Media Session stub before the iframe handshake, as the App does at boot, so
 * the handshake instruments the iframe the way it instruments a real one.
 *
 * A row marked "Looks like a defect" pins today's behaviour, not claimed right.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MSG } from '../../core/constants.ts';
import { bus } from '../../core/events.ts';
import { getState, resetState, setState } from '../../core/state.ts';
import { clearAllManagedTimers } from '../../core/timers.ts';
import { broadcast, leaveSession, safeSend, sendToHost } from '../../network/peer.ts';
import { initMediaSession } from '../../player/media-session.ts';
import type { QueueItemId } from '../../types/index.ts';
import { cancelYouTubeAuthorityPreparation } from '../iframe.ts';
import { isStandardHostYouTubeLocalStartPending } from '../local-offset.ts';
import { setPendingAutoSyncOnReady, stopYouTubeMode } from '../player.ts';
import {
  HEARTBEAT_INTERVAL_MS,
  STAGE2_RENDEZVOUS_BROADCAST_MS,
  STANDARD_ZERO_START_PREPARE_BUDGET_MS,
  UNAVAILABLE_STUCK_THRESHOLD_MS,
  YOUTUBE_RECOVERY_BRIDGE_MS,
} from '../constants.ts';
import {
  isStandardHostYouTubePausing,
  isYouTubeAutoSyncPending,
  isYouTubeStartUnderWay,
} from '../player-runtime-bridge.ts';
import {
  isStandardHostManualOffsetTransactionPending,
  prepareStandardHostManualOffsetRuntimeForTests,
} from '../standard-host-manual-offset-gate.ts';
import { instrumentYouTubeStableControls } from '../native-control-origin.ts';
import { resetYouTubeModuleState, type YouTubePlayerInstance } from '../_state.ts';
import { resetYouTubeSyncState } from '../sync.ts';
import { getYouTubeZeroStartPendingCanonicalPosition } from '../zero-start.ts';
import {
  createFakeClockStarter,
  frameRoutes,
  makeMediaCommandsSlow,
  makeReleaseStall,
  opNames,
  opTrace,
  predicateFlags,
  runStandardScenario,
  setUpStandardRig,
  standardScenarios,
  syntheticConnection,
  type StandardRig,
  type StandardRigOptions,
} from './__helpers__/standard-start-harness.ts';
import { administratorCapabilities } from '../../network/__tests__/__helpers__/administrator-capabilities.ts';

const wakeLock = vi.hoisted(() => ({ deactivateNoSleep: vi.fn() }));
vi.mock('../../core/wake-lock.ts', () => ({ deactivateNoSleep: wakeLock.deactivateNoSleep }));
vi.mock('../../core/log.ts', () => ({
  log: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));
vi.mock('../../ui/toast.ts', () => ({
  showToast: vi.fn(),
  showLoader: vi.fn(),
  updateLoader: vi.fn(),
}));
vi.mock('../../network/peer.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../network/peer.ts')>()),
  broadcast: vi.fn(),
  safeSend: vi.fn(),
  sendToHost: vi.fn(),
}));
vi.mock('../../network/shared-clock.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../network/shared-clock.ts')>()),
  getHostNow: () => Date.now(),
  getClockOffset: () => 0,
  isClockCalibrated: () => true,
}));

const IDENTITY = {
  queueItemId: '90000000-0000-4000-8000-000000000001' as QueueItemId,
  videoId: 'pauseTeard1',
  nextQueueItemId: '90000000-0000-4000-8000-000000000002' as QueueItemId,
  nextVideoId: 'pauseTeard2',
};
const SCENARIOS = standardScenarios(IDENTITY);
const startFakeClock = createFakeClockStarter(Date.UTC(2026, 9, 30, 0, 0, 0));
let rig: StandardRig | null = null;
let restoreMediaSession: (() => void) | null = null;

beforeEach(() => {
  startFakeClock();
  clearAllManagedTimers();
  resetState();
  bus.clear();
  vi.clearAllMocks();
  resetYouTubeModuleState();
  resetYouTubeSyncState();
  document.body.innerHTML =
    '<div class="video-wrapper"><div id="youtube-player-container"><div id="youtube-player"></div></div></div>';
});

afterEach(() => {
  rig?.dispose();
  rig = null;
  restoreMediaSession?.();
  restoreMediaSession = null;
  cancelYouTubeAuthorityPreparation();
  stopYouTubeMode({ silent: true });
  clearAllManagedTimers();
  resetYouTubeModuleState();
  vi.clearAllTimers();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  bus.clear();
  resetState();
  document.body.innerHTML = '';
  document
    .querySelectorAll('script[src*="youtube.com/iframe_api"]')
    .forEach((script) => script.remove());
  delete window.onYouTubeIframeAPIReady;
});

async function startRig(
  role: 'host' | 'guest',
  extra: Partial<StandardRigOptions> = {},
): Promise<StandardRig> {
  rig = await setUpStandardRig({
    role,
    sends: {
      broadcast: vi.mocked(broadcast),
      safeSend: vi.mocked(safeSend),
      sendToHost: vi.mocked(sendToHost),
    },
    roomCode: '100001',
    ...IDENTITY,
    hostPeerId: 'host-1',
    guestPeerId: 'guest-1',
    ...extra,
  });
  return rig;
}

function after(current: StandardRig, opIndex: number, frameIndex: number) {
  return {
    ops: opTrace(current.iframe(), current.t0, opIndex),
    routes: frameRoutes(current.sent.slice(frameIndex)).map((route, index) => {
      const state = current.sent[frameIndex + index]!.frame.state;
      return typeof state === 'number' ? `${route} state ${state}` : route;
    }),
    flags: predicateFlags(),
  };
}

/**
 * A Media Session stub whose action handlers the App registers. initMediaSession
 * also starts the native-control authority; call this before startRig, as the
 * App's boot does, so the iframe handshake instruments the iframe. afterEach
 * restores navigator.mediaSession.
 */
function installMediaSession() {
  vi.stubGlobal(
    'MediaMetadata',
    class {
      constructor(init: Record<string, unknown> = {}) {
        Object.assign(this, init);
      }
    },
  );
  const actions = new Map<MediaSessionAction, MediaSessionActionHandler | null>();
  const descriptor = Object.getOwnPropertyDescriptor(navigator, 'mediaSession');
  Object.defineProperty(navigator, 'mediaSession', {
    configurable: true,
    value: {
      metadata: null,
      playbackState: 'none',
      setActionHandler: (action: MediaSessionAction, handler: MediaSessionActionHandler | null) =>
        actions.set(action, handler),
    },
  });
  restoreMediaSession = () => {
    if (descriptor) Object.defineProperty(navigator, 'mediaSession', descriptor);
    else Reflect.deleteProperty(navigator, 'mediaSession');
  };
  initMediaSession();
  return {
    trigger(action: MediaSessionAction) {
      expect(actions.has(action)).toBe(true);
      actions.get(action)?.({ action });
    },
  };
}

/** '+<ms> <route>[ state <n> at <s> s]' for every frame sent from frameIndex on. */
function framesAt(current: StandardRig, frameIndex: number): string[] {
  return current.sent.slice(frameIndex).map((sent) => {
    const [route] = frameRoutes([sent]);
    const { state, time } = sent.frame;
    const detail =
      typeof state === 'number' && typeof time === 'number'
        ? ` state ${state} at ${Math.round(time * 1_000) / 1_000} s`
        : '';
    return `+${sent.at} ${route}${detail}`;
  });
}

/**
 * youtube:auto-play intents from now on: the room action the native-control
 * authority promotes an iframe PAUSE or PLAY to (native-control-authority.ts
 * routeNativeAction).
 */
function recordRoomActions(current: StandardRig): string[] {
  const actions: string[] = [];
  bus.on('youtube:auto-play', (intent) => {
    if (typeof intent !== 'object') {
      actions.push(`+${current.now()} ${String(intent)}`);
      return;
    }
    const target =
      intent.targetTime === undefined ? '-' : `${Math.round(intent.targetTime * 1_000) / 1_000} s`;
    actions.push(
      `+${current.now()} state ${intent.state ?? '-'} at ${target}` +
        `${intent.zeroStart ? ' zero-start' : ''}${intent.skipSeek ? ' skip-seek' : ''}`,
    );
  });
  return actions;
}

/** The two speaker holds now: the legacy slot and the zero-start hold. */
function holds(): string {
  const position = getYouTubeZeroStartPendingCanonicalPosition();
  return `legacy ${isStandardHostYouTubeLocalStartPending()} zero-start ${
    position === null ? 'null' : position.toFixed(3)
  }`;
}

describe('Standard host with a sync edit still waiting when a zero-start begins', () => {
  it('starts with the edit and never runs it again inside the start', async () => {
    const current = await startRig('host');
    await runStandardScenario(current, {
      ...SCENARIOS.hostAllReady,
      steps: [
        {
          at: 50,
          run: () => bus.emit('youtube:set-coordinator-manual-offset', 0.3, 'debounced'),
        },
        // The edit's own second would end inside the start.
        { at: 400, run: () => bus.emit('youtube:toggle-play') },
      ],
      endAt: 8_000,
    });
    expect(current.iframe().getPlayerState()).toBe(1);
    // The warm-up and the release; the waiting edit would pause and play a third time.
    expect(opNames(current.iframe()).filter((op) => op === 'playVideo')).toHaveLength(2);
    expect(getState('sync.youtubeLocalOffset')).toBe(0.3);
    expect(getState('sync.youtubeCoordinatorAppliedOffset')).toBeCloseTo(0.3, 2);
  });
});

describe('Standard host pausing the next track while its prepared iframe already rests', () => {
  it.each(['host button', 'operator'])('shows the room paused (%s)', async (by) => {
    // A real iframe reports changes only, and later: this one is silent when a
    // pause finds it paused.
    const current = await startRig('host', { iframeInit: { __stateNotifyDelayMs: 0 } });
    const fake = current.iframe();
    bus.emit('youtube:toggle-play');
    await current.advanceTo(6_000);
    expect(getState('playback.activity')).toBe('playing');

    // The start that follows Next, once its video is cued.
    bus.emit('youtube:auto-play', { isTrackTransition: true, zeroStart: true, targetTime: 0 });
    while (!(fake.__state === 2 && isYouTubeStartUnderWay()) && current.now() < 9_000) {
      await current.advanceTo(current.now() + 10);
    }
    await current.advanceTo(current.now() + 50);
    expect(fake.__state).toBe(2);
    expect(isYouTubeStartUnderWay()).toBe(true);
    expect(getState('playback.activity')).toBe('playing');

    const icon = vi.fn();
    bus.on('ui:update-play-state', icon);
    if (by === 'operator') {
      setState('network.connectedPeers', [
        {
          id: current.remotePeerId,
          isOp: true,
          roomCapabilities: administratorCapabilities(),
          conn: current.conn,
        },
      ] as never);
      current.deliver({
        type: MSG.REQUEST_YOUTUBE_PAUSE,
        queueItemId: getState('playlist.currentQueueItemId'),
      });
    } else bus.emit('youtube:toggle-play', false);
    await current.advanceTo(current.now() + 3_000);

    expect(fake.__state).toBe(2);
    expect(getState('playback.activity')).toBe('paused');
    expect(icon).toHaveBeenLastCalledWith(false);

    bus.emit('youtube:toggle-play');
    await current.advanceTo(current.now() + 5_000);
    expect(fake.__state).toBe(1);
    expect(getState('playback.activity')).toBe('playing');
  });
});

describe('Standard host pausing while an earlier press still settles', () => {
  /** A playing room whose iframe reports changes only, and later, as a real one does. */
  async function playingHost() {
    const session = installMediaSession();
    const current = await startRig('host', { iframeInit: { __stateNotifyDelayMs: 0 } });
    bus.emit('youtube:toggle-play');
    await current.advanceTo(8_000);
    expect(getState('playback.activity')).toBe('playing');
    return { session, current };
  }

  async function wait(current: StandardRig, ms: number): Promise<void> {
    await current.advanceTo(current.now() + ms);
  }

  /** Room states and alignments sent from frameIndex on, as '<type> <state>'. */
  function roomStates(current: StandardRig, frameIndex: number): string[] {
    return current.sent
      .slice(frameIndex)
      .filter(({ type }) => type === MSG.YOUTUBE_STATE || type === MSG.YOUTUBE_SYNC)
      .map(({ type, frame }) => `${type} ${String(frame.state)}`);
  }

  /** Play buffers for a while before the iframe plays, unless a pause comes first. */
  function makePlaySlow(current: StandardRig, ms: number): void {
    const fake = current.iframe();
    const play = fake.playVideo;
    fake.playVideo = () => {
      if (fake.__state === 1) return;
      fake.__setState(3);
      setTimeout(() => {
        if (fake.__state === 3) play();
      }, ms);
    };
  }

  /** The same below the App's own record of its commands, as in a real player. */
  function makeRealPlaySlow(current: StandardRig, ms: number): void {
    const fake = current.iframe();
    fake.playVideo = () => {
      if (fake.__state === 1) return;
      fake.__setState(3);
      setTimeout(() => {
        if (fake.__state === 3) fake.__setState(1);
      }, ms);
    };
    expect(instrumentYouTubeStableControls(fake as unknown as YouTubePlayerInstance)).toBe(true);
  }

  /** A pause below the App's own record of its commands: the iframe reads as playing until then. */
  function makeRealPauseSlow(current: StandardRig, ms: number): void {
    const fake = current.iframe();
    let commands = 0;
    const play = fake.playVideo;
    fake.playVideo = () => {
      commands += 1;
      play();
    };
    fake.pauseVideo = () => {
      const command = (commands += 1);
      setTimeout(() => {
        fake.__setState(2);
        if (commands !== command) fake.__setState(1);
      }, ms);
    };
    expect(instrumentYouTubeStableControls(fake as unknown as YouTubePlayerInstance)).toBe(true);
  }

  /** The iframe's own PAUSED, BUFFERING, PLAYING of a seek; a pauseVideo() ends it paused. */
  async function reportSeek(current: StandardRig, position?: number): Promise<void> {
    const fake = current.iframe();
    const commands = fake.__log.length;
    fake.__setState(2);
    if (position !== undefined) fake.__currentTime = position;
    for (const state of [3, 1]) {
      await wait(current, 60);
      if (fake.__log.slice(commands).some(({ op }) => op === 'pauseVideo')) return;
      fake.__setState(state);
    }
    await wait(current, 60);
  }

  /** The room played on from frameIndex, and its guests were aligned. */
  function expectRoomPlayedOn(current: StandardRig, frameIndex: number): void {
    expect(roomStates(current, frameIndex).filter((sent) => sent.endsWith(' 2'))).toEqual([]);
    expect(roomStates(current, frameIndex)).toContain(`${MSG.YOUTUBE_SYNC} 1`);
    expect(current.iframe().__state).toBe(1);
    expect(getState('playback.activity')).toBe('playing');
  }

  /** A sync edit under way that a Pause ends. */
  async function pauseDuringEdit(current: StandardRig): Promise<void> {
    await prepareStandardHostManualOffsetRuntimeForTests();
    bus.emit('youtube:set-coordinator-manual-offset', 0.3, 'committed');
    await wait(current, 100);
    expect(isStandardHostManualOffsetTransactionPending()).toBe(true);
    bus.emit('youtube:toggle-play', false);
    await wait(current, 800);
    expect(current.iframe().__state).toBe(2);
  }

  it('aligns the guests after a Play that follows a Pause made during a sync edit', async () => {
    const { current } = await playingHost();
    await pauseDuringEdit(current);

    const frameIndex = current.sent.length;
    bus.emit('youtube:toggle-play', true);
    await wait(current, STAGE2_RENDEZVOUS_BROADCAST_MS + 50);

    expect(roomStates(current, frameIndex)).toContain(`${MSG.YOUTUBE_SYNC} 1`);
  });

  it('plays the room on a Play inside the video soon after such a Pause', async () => {
    const { current } = await playingHost();
    await pauseDuringEdit(current);
    await wait(current, 400);

    const frameIndex = current.sent.length;
    current.iframe().__setState(1);
    await wait(current, 100);

    expect(roomStates(current, frameIndex)[0]).toBe(`${MSG.YOUTUBE_STATE} 1`);
    await wait(current, STAGE2_RENDEZVOUS_BROADCAST_MS);
    expect(roomStates(current, frameIndex)).toContain(`${MSG.YOUTUBE_SYNC} 1`);
    expect(current.iframe().__state).toBe(1);
  });

  it.each([
    ['Play', 100],
    ['Play', 1_700],
    ['a seek', 1_200],
  ])('pauses the room on a Pause inside the video after %s (%i ms)', async (press, gap) => {
    const { current } = await playingHost();
    if (press === 'Play') {
      bus.emit('youtube:toggle-play', false);
      await wait(current, 1_500);
      bus.emit('youtube:toggle-play', true);
    } else {
      current.iframe().__seekStateSequence = [3, 1];
      bus.emit('youtube:seek-to', 60);
      current.iframe().__seekStateSequence = [];
    }
    await wait(current, gap);
    expect(isYouTubeAutoSyncPending()).toBe(true);

    const frameIndex = current.sent.length;
    current.iframe().__setState(2);
    await wait(current, 100);
    expect(roomStates(current, frameIndex)).toContain(`${MSG.YOUTUBE_STATE} 2`);
    expect(isYouTubeAutoSyncPending()).toBe(false);

    await wait(current, 6_000);
    expect(roomStates(current, frameIndex).filter((sent) => sent.endsWith(' 1'))).toEqual([]);
    expect(getState('playback.activity')).toBe('paused');
  });

  it('keeps the room playing through a late pause that belongs to the seek', async () => {
    const { current } = await playingHost();
    bus.emit('youtube:seek-to', 60);
    await wait(current, 1_300);
    const frameIndex = current.sent.length;
    current.iframe().__setState(2);
    await wait(current, 100);
    current.iframe().__setState(1);
    await wait(current, 2_000);
    expect(roomStates(current, frameIndex)).not.toContain(`${MSG.YOUTUBE_STATE} 2`);
    expect(roomStates(current, frameIndex)).toContain(`${MSG.YOUTUBE_SYNC} 1`);
  });

  it.each([
    ['Play', 1_200],
    ['a track change', 3_000],
  ])('keeps the room playing through a seek inside the video after %s', async (start, gap) => {
    const { current } = await playingHost();
    if (start === 'Play') {
      bus.emit('youtube:toggle-play', false);
      await wait(current, 1_500);
      bus.emit('youtube:toggle-play', true);
    } else {
      bus.emit('youtube:auto-play', { isTrackTransition: true, zeroStart: false, targetTime: 0 });
    }
    await wait(current, gap);
    expect(isYouTubeAutoSyncPending()).toBe(true);

    const frameIndex = current.sent.length;
    await reportSeek(current, 90);
    await wait(current, 6_000);
    expectRoomPlayedOn(current, frameIndex);
    expect(current.iframe().getCurrentTime()).toBeGreaterThan(90);
  });

  it('pauses the room on a Pause inside the video after such a seek', async () => {
    const { current } = await playingHost();
    bus.emit('youtube:auto-play', { isTrackTransition: true, zeroStart: false, targetTime: 0 });
    await wait(current, 2_500);
    await reportSeek(current, 90);
    await wait(current, 300);
    expect(isYouTubeAutoSyncPending()).toBe(true);

    const frameIndex = current.sent.length;
    current.iframe().__setState(2);
    await wait(current, 100);
    expect(roomStates(current, frameIndex)).toContain(`${MSG.YOUTUBE_STATE} 2`);
    expect(getState('playback.activity')).toBe('paused');
  });

  it('pauses the room on a Pause inside the video after a Play that seeks again', async () => {
    const { current } = await playingHost();
    bus.emit('youtube:toggle-play', false);
    await wait(current, 500);
    bus.emit('youtube:seek-to', 60);
    await wait(current, 500);
    bus.emit('youtube:auto-play', { targetTime: 60, skipSeek: false, state: 1 });
    await wait(current, 1_200);
    expect(isYouTubeAutoSyncPending()).toBe(true);

    current.iframe().__setState(2);
    await wait(current, 100);
    expect(getState('playback.activity')).toBe('paused');
  });

  it('plays the room on a Play that follows a Pause the iframe has not reported', async () => {
    const { current } = await playingHost();
    makeRealPauseSlow(current, 200);
    const frameIndex = current.sent.length;
    bus.emit('youtube:toggle-play', false);
    expect(current.iframe().__state).toBe(1);
    expect(getState('playback.activity')).toBe('playing');
    expect(isStandardHostYouTubePausing()).toBe(true);
    bus.emit('youtube:toggle-play', true);
    expect(isStandardHostYouTubePausing()).toBe(false);
    expect(isYouTubeAutoSyncPending()).toBe(true);

    await wait(current, STAGE2_RENDEZVOUS_BROADCAST_MS + 50);
    expect(roomStates(current, frameIndex)).toEqual([
      `${MSG.YOUTUBE_STATE} 2`,
      `${MSG.YOUTUBE_STATE} 1`,
      `${MSG.YOUTUBE_SYNC} 1`,
    ]);
    expect(getState('playback.activity')).toBe('playing');
  });

  it('keeps such a Pause through a seek, and forgets it once the iframe reports it', async () => {
    const { current } = await playingHost();
    makeRealPauseSlow(current, 200);
    const frameIndex = current.sent.length;
    bus.emit('youtube:toggle-play', false);
    bus.emit('youtube:seek-to', 60);
    await wait(current, 1_000);
    expect(getState('playback.activity')).toBe('paused');
    expect(roomStates(current, frameIndex).filter((sent) => sent.endsWith(' 1'))).toEqual([]);

    current.iframe().__setState(1);
    await wait(current, 100);
    expect(getState('playback.activity')).toBe('playing');
    expect(isStandardHostYouTubePausing()).toBe(false);
  });

  it('pauses the room on a Pause inside the video after Play, Pause and Play in quick order', async () => {
    const { current } = await playingHost();
    bus.emit('youtube:toggle-play', false);
    await wait(current, 6_000);
    makeRealPlaySlow(current, 500);
    bus.emit('youtube:toggle-play', true);
    await wait(current, 300);
    // The room never read as playing, so this pause changes nothing it shows.
    expect(current.iframe().__state).toBe(3);
    bus.emit('youtube:toggle-play', false);
    await wait(current, 300);
    bus.emit('youtube:toggle-play', true);
    await wait(current, 1_700);
    expect(current.iframe().__state).toBe(1);
    expect(getState('playback.activity')).toBe('playing');

    const frameIndex = current.sent.length;
    current.iframe().__setState(2);
    await wait(current, 6_000);
    expect(roomStates(current, frameIndex)[0]).toBe(`${MSG.YOUTUBE_STATE} 2`);
    expect(roomStates(current, frameIndex).filter((sent) => sent.endsWith(' 1'))).toEqual([]);
    expect(current.iframe().__state).toBe(2);
    expect(getState('playback.activity')).toBe('paused');
  });

  it.each(['the button', 'an administrator', 'the video'])(
    'tells the guests once about the first pause after a load, from %s',
    async (by) => {
      const { current } = await playingHost();
      const frameIndex = current.sent.length;
      if (by === 'the button') bus.emit('youtube:toggle-play', false);
      else if (by === 'the video') current.iframe().__setState(2);
      else {
        setState('network.connectedPeers', [
          {
            id: current.remotePeerId,
            isOp: true,
            roomCapabilities: administratorCapabilities(),
            conn: current.conn,
          },
        ] as never);
        current.deliver({
          type: MSG.REQUEST_YOUTUBE_PAUSE,
          queueItemId: IDENTITY.queueItemId,
        });
      }
      await wait(current, 500);

      expect(current.iframe().__state).toBe(2);
      expect(getState('playback.activity')).toBe('paused');
      expect(roomStates(current, frameIndex)).toEqual([`${MSG.YOUTUBE_STATE} 2`]);
    },
  );

  it('tells the guests about a pause right after the play that followed another pause', async () => {
    // Without the native-control owner, only the iframe's own report reaches the room.
    const current = await startRig('host', { iframeInit: { __stateNotifyDelayMs: 0 } });
    bus.emit('youtube:toggle-play');
    await current.advanceTo(8_000);
    const frameIndex = current.sent.length;
    bus.emit('youtube:toggle-play', false);
    await wait(current, 100);
    bus.emit('youtube:toggle-play', true);
    await wait(current, STAGE2_RENDEZVOUS_BROADCAST_MS + 50);
    current.iframe().__setState(2);
    await wait(current, 100);

    expect(roomStates(current, frameIndex)).toEqual([
      `${MSG.YOUTUBE_STATE} 2`,
      `${MSG.YOUTUBE_STATE} 1`,
      `${MSG.YOUTUBE_SYNC} 1`,
      `${MSG.YOUTUBE_STATE} 2`,
    ]);
  });

  it('gives a guest that joins before the iframe reports the pause a paused video', async () => {
    const { current } = await playingHost();
    makeRealPauseSlow(current, 200);
    bus.emit('youtube:toggle-play', false);
    expect(current.iframe().__state).toBe(1);
    const newcomer = syntheticConnection('guest-2');
    setState(
      'network.activeHostConnByPeerId',
      new Map([
        [current.remotePeerId, current.conn],
        ['guest-2', newcomer],
      ]),
    );
    bus.emit('network:peer-connected', newcomer);
    await wait(current, 1_000);

    expect(
      current.sent
        .filter(({ to, type }) => to === 'guest-2' && type !== MSG.YOUTUBE_PLAY)
        .map(({ type, frame }) => `${type} ${String(frame.state)}`),
    ).toEqual([`${MSG.YOUTUBE_SYNC} 2`]);
  });

  it('does not start a new guest that the pause reached just before its follow-up alignment', async () => {
    const { current } = await playingHost();
    makeRealPauseSlow(current, 150);
    const newcomer = syntheticConnection('guest-2');
    setState(
      'network.activeHostConnByPeerId',
      new Map([
        [current.remotePeerId, current.conn],
        ['guest-2', newcomer],
      ]),
    );
    bus.emit('network:peer-connected', newcomer);
    await wait(current, STAGE2_RENDEZVOUS_BROADCAST_MS - 50);
    const frameIndex = current.sent.length;
    bus.emit('youtube:toggle-play', false);
    await wait(current, 100);
    expect(current.iframe().__state).toBe(1);
    await wait(current, 500);

    expect(current.iframe().__state).toBe(2);
    expect(roomStates(current, frameIndex)).toEqual([`${MSG.YOUTUBE_STATE} 2`]);
  });

  it.each(['the button', 'an administrator'])(
    'keeps the room paused in a heartbeat before the iframe reports the pause from %s',
    async (by) => {
      const { current } = await playingHost();
      makeRealPauseSlow(current, 150);
      const nextBeat = Math.ceil((current.now() + 100) / HEARTBEAT_INTERVAL_MS);
      await current.advanceTo(nextBeat * HEARTBEAT_INTERVAL_MS - 50);
      const frameIndex = current.sent.length;
      if (by === 'the button') bus.emit('youtube:toggle-play', false);
      else {
        setState('network.connectedPeers', [
          {
            id: current.remotePeerId,
            isOp: true,
            roomCapabilities: administratorCapabilities(),
            conn: current.conn,
          },
        ] as never);
        current.deliver({
          type: MSG.REQUEST_YOUTUBE_PAUSE,
          queueItemId: IDENTITY.queueItemId,
        });
      }
      await wait(current, 100);
      expect(current.iframe().__state).toBe(1);
      expect(roomStates(current, frameIndex)).toEqual([
        `${MSG.YOUTUBE_STATE} 2`,
        `${MSG.YOUTUBE_SYNC} 2`,
      ]);
    },
  );

  it('keeps the room paused in a heartbeat between a late report of playing and that of the pause', async () => {
    const { current } = await playingHost();
    const fake = current.iframe();
    fake.pauseVideo = () => undefined;
    expect(instrumentYouTubeStableControls(fake as unknown as YouTubePlayerInstance)).toBe(true);
    fake.__setState(3);
    const nextBeat = Math.ceil((current.now() + 200) / HEARTBEAT_INTERVAL_MS);
    await current.advanceTo(nextBeat * HEARTBEAT_INTERVAL_MS - 100);
    const frameIndex = current.sent.length;
    bus.emit('youtube:toggle-play', false);
    // The video had just begun to play when the pause was given.
    for (const state of [1, 2]) {
      await wait(current, 60);
      fake.__setState(state);
    }
    await wait(current, 60);
    expect(roomStates(current, frameIndex)).toEqual([
      `${MSG.YOUTUBE_STATE} 2`,
      `${MSG.YOUTUBE_STATE} 1`,
      `${MSG.YOUTUBE_SYNC} 2`,
      `${MSG.YOUTUBE_STATE} 2`,
    ]);
  });

  /**
   * A video that rests although nobody paused it. The App shows it as playing,
   * as it does every video that it loads.
   */
  const RESTS = {
    'waits for the first Play': () => Promise.resolve(),
    // An iPhone's prepared iframe gets the first video of a session like this.
    'was cued in a used iframe': async (current: StandardRig) => {
      const { nextQueueItemId, nextVideoId } = IDENTITY;
      await wait(current, 5_000);
      setState('playlist.currentQueueItemId', nextQueueItemId);
      bus.emit('youtube:load', nextVideoId, null, nextQueueItemId, false, 0);
    },
    // The shared start and its recovery give up on a video that still buffers.
    'failed to start': async (current: StandardRig) => {
      const fake = current.iframe();
      fake.playVideo = () => fake.__setState(3);
      fake.pauseVideo = () => undefined;
      expect(instrumentYouTubeStableControls(fake as unknown as YouTubePlayerInstance)).toBe(true);
      bus.emit('youtube:toggle-play', true);
      await wait(
        current,
        STANDARD_ZERO_START_PREPARE_BUDGET_MS + YOUTUBE_RECOVERY_BRIDGE_MS + 1_000,
      );
    },
  };
  const rests = Object.keys(RESTS) as Array<keyof typeof RESTS>;

  async function restingHost(
    rest: keyof typeof RESTS,
    { remoteGuestAdvertises = true }: { readonly remoteGuestAdvertises?: boolean } = {},
  ) {
    const session = installMediaSession();
    const current = await startRig('host', {
      iframeInit: { __stateNotifyDelayMs: 0 },
      remoteGuestAdvertises,
    });
    await RESTS[rest](current);
    await wait(current, 500);
    expect(isYouTubeStartUnderWay()).toBe(false);
    expect(getState('playback.activity')).toBe('playing');
    return { session, current };
  }

  /** The host presses the video itself, and it plays. */
  async function pressVideo(current: StandardRig): Promise<void> {
    for (const state of [3, 1]) {
      current.iframe().__setState(state);
      await wait(current, 60);
    }
  }

  /** A guest joins. Returns what it has been sent, as '<type> <state>'. */
  function joinRoom(current: StandardRig): () => string[] {
    const newcomer = syntheticConnection('guest-2');
    setState(
      'network.activeHostConnByPeerId',
      new Map([
        [current.remotePeerId, current.conn],
        ['guest-2', newcomer],
      ]),
    );
    bus.emit('network:peer-connected', newcomer);
    return () =>
      current.sent
        .filter(({ to }) => to === 'guest-2')
        .map(({ type, frame }) => `${type} ${String(frame.state ?? frame.autoplay)}`);
  }
  const STARTED_AND_ALIGNED = [
    `${MSG.YOUTUBE_PLAY} true`,
    `${MSG.YOUTUBE_STATE} 1`,
    `${MSG.YOUTUBE_SYNC} 1`,
  ];

  it.each(rests)(
    'keeps the room playing in the first heartbeat after a press on a video that %s',
    async (rest) => {
      const { current } = await restingHost(rest);
      const frameIndex = current.sent.length;
      await pressVideo(current);
      await wait(current, HEARTBEAT_INTERVAL_MS);
      expectRoomPlayedOn(current, frameIndex);
    },
  );

  it.each(rests)(
    'starts and aligns a guest that joins after a press on a video that %s',
    async (rest) => {
      const { current } = await restingHost(rest);
      await pressVideo(current);
      const sentToGuest = joinRoom(current);
      await wait(current, STAGE2_RENDEZVOUS_BROADCAST_MS + 50);
      expect(sentToGuest()).toEqual(STARTED_AND_ALIGNED);
    },
  );

  it('starts and aligns a guest that joins while the first video still buffers after such a press', async () => {
    const { current } = await restingHost('waits for the first Play');
    current.iframe().__setState(3);
    await wait(current, 60);
    const sentToGuest = joinRoom(current);
    await wait(current, 300);
    current.iframe().__setState(1);
    await wait(current, STAGE2_RENDEZVOUS_BROADCAST_MS);
    expect(sentToGuest()).toEqual(STARTED_AND_ALIGNED);
  });

  it.each(['the button', 'the media key'])(
    'pauses the room with %s right after a press on the first video',
    async (by) => {
      const { session, current } = await restingHost('waits for the first Play');
      await pressVideo(current);
      const frameIndex = current.sent.length;
      if (by === 'the media key') session.trigger('pause');
      else bus.emit('youtube:toggle-play', false);
      await wait(current, 100);
      expect(roomStates(current, frameIndex)).toEqual([`${MSG.YOUTUBE_STATE} 2`]);
      expect(current.iframe().__state).toBe(2);
      expect(getState('playback.activity')).toBe('paused');
    },
  );

  /** When the first heartbeat comes that is at least `ms` away. */
  const heartbeatAfter = (current: StandardRig, ms: number) =>
    Math.ceil((current.now() + ms) / HEARTBEAT_INTERVAL_MS) * HEARTBEAT_INTERVAL_MS;

  it.each([
    { rest: 'waits for the first Play', pausedFor: 600 },
    { rest: 'waits for the first Play', pausedFor: 1_600 },
    { rest: 'was cued in a used iframe', pausedFor: 600 },
    { rest: 'was cued in a used iframe', pausedFor: 1_600 },
  ] as const)(
    'keeps the room playing after a press on a video that $rest and was played and paused for $pausedFor ms by the button',
    async ({ rest, pausedFor }) => {
      // No shared start here: the button plays the video at once.
      const { current } = await restingHost(rest, { remoteGuestAdvertises: false });
      const beat = heartbeatAfter(current, pausedFor + 900);
      await current.advanceTo(beat - pausedFor - 900);
      bus.emit('youtube:toggle-play', true);
      await wait(current, 700);
      bus.emit('youtube:toggle-play', false);
      await wait(current, pausedFor);
      expect(current.iframe().__state).toBe(2);
      const frameIndex = current.sent.length;
      current.iframe().__setState(1);
      await wait(current, HEARTBEAT_INTERVAL_MS);
      expectRoomPlayedOn(current, frameIndex);
    },
  );

  it.each(['the button', 'an administrator'])(
    'keeps the room playing after a press on a video that %s paused while it buffered',
    async (by) => {
      const { current } = await playingHost();
      const fake = current.iframe();
      // Such a video never reports the pause.
      fake.pauseVideo = () => undefined;
      expect(instrumentYouTubeStableControls(fake as unknown as YouTubePlayerInstance)).toBe(true);
      // The next heartbeat comes long after the time a report can take.
      await current.advanceTo(heartbeatAfter(current, 0) + 100);
      fake.__setState(3);
      await wait(current, 60);
      if (by === 'the button') bus.emit('youtube:toggle-play', false);
      else {
        setState('network.connectedPeers', [
          {
            id: current.remotePeerId,
            isOp: true,
            roomCapabilities: administratorCapabilities(),
            conn: current.conn,
          },
        ] as never);
        current.deliver({ type: MSG.REQUEST_YOUTUBE_PAUSE, queueItemId: IDENTITY.queueItemId });
      }
      await wait(current, 600);
      const frameIndex = current.sent.length;
      fake.__setState(1);
      await wait(current, HEARTBEAT_INTERVAL_MS);
      expectRoomPlayedOn(current, frameIndex);
    },
  );

  /** The host moves the first video, which buffers for that as a real one does. */
  async function moveWaitingVideo(current: StandardRig, move: () => void): Promise<void> {
    move();
    current.iframe().__setState(3);
    await wait(current, 200);
  }

  it('leaves the first video waiting through two quick skips', async () => {
    const { current } = await restingHost('waits for the first Play');
    const frameIndex = current.sent.length;
    for (let skip = 0; skip < 2; skip += 1) {
      await moveWaitingVideo(current, () => bus.emit('youtube:skip-time', 10));
    }
    await wait(current, STAGE2_RENDEZVOUS_BROADCAST_MS + HEARTBEAT_INTERVAL_MS);
    expect(roomStates(current, frameIndex).filter((sent) => sent.endsWith(' 1'))).toEqual([]);
  });

  it('plays the room on a Play soon after the first video was moved', async () => {
    const { current } = await restingHost('waits for the first Play');
    await moveWaitingVideo(current, () => bus.emit('youtube:seek-to', 60));
    const frameIndex = current.sent.length;
    bus.emit('youtube:toggle-play', true);
    await wait(current, STAGE2_RENDEZVOUS_BROADCAST_MS + 50);
    expectRoomPlayedOn(current, frameIndex);
  });

  it('keeps the room playing through a seek right after a press on the first video', async () => {
    const { current } = await restingHost('waits for the first Play');
    await pressVideo(current);
    const frameIndex = current.sent.length;
    bus.emit('youtube:seek-to', 60);
    await wait(current, STAGE2_RENDEZVOUS_BROADCAST_MS + 50);
    expectRoomPlayedOn(current, frameIndex);
  });

  it.each([0, 200])(
    'keeps the room playing when the sync offset changes %i ms after a seek',
    async (gap) => {
      const { current } = await playingHost();
      await prepareStandardHostManualOffsetRuntimeForTests();
      const frameIndex = current.sent.length;
      bus.emit('youtube:seek-to', 60);
      await wait(current, gap);
      bus.emit('youtube:set-coordinator-manual-offset', 0.01, 'debounced');
      await wait(current, 50);
      await reportSeek(current);
      await wait(current, 6_000);
      expectRoomPlayedOn(current, frameIndex);
    },
  );

  it('keeps the room playing through two quick seeks to the same position', async () => {
    const { current } = await playingHost();
    const frameIndex = current.sent.length;
    bus.emit('youtube:skip-time', -10);
    await wait(current, 100);
    bus.emit('youtube:skip-time', -10);
    await reportSeek(current);
    await reportSeek(current);
    await wait(current, 6_000);
    expectRoomPlayedOn(current, frameIndex);
  });

  it('keeps the room playing through the pause a track change makes itself', async () => {
    const { current } = await playingHost();
    const frameIndex = current.sent.length;
    bus.emit('youtube:auto-play', { isTrackTransition: true, zeroStart: false, targetTime: 0 });
    await wait(current, 6_000);
    expect(roomStates(current, frameIndex).filter((sent) => sent.endsWith(' 2'))).toEqual([]);
    expect(current.iframe().__state).toBe(1);
  });

  /** Next to a video that rests in `state` while it loads, with Play stored for it. */
  async function loadNextVideo(current: StandardRig, state: -1 | 3): Promise<void> {
    const { nextQueueItemId, nextVideoId } = IDENTITY;
    const fake = current.iframe();
    fake.cueVideoById = (videoId: string) => {
      fake.__videoId = videoId;
      fake.__currentTime = 0;
      fake.__setState(state);
    };
    setState('playlist.currentQueueItemId', nextQueueItemId);
    bus.emit('youtube:load', nextVideoId, null, nextQueueItemId, false, 0);
    setPendingAutoSyncOnReady(true, {
      isTrackTransition: true,
      zeroStart: true,
      targetTime: 0,
      videoId: nextVideoId,
      skipSeek: true,
    });
    await wait(current, 600);
    expect(getState('playback.activity')).toBe('playing');
  }

  it('goes on without starting the next track from a refused video that was paused while it loaded', async () => {
    const { current } = await playingHost();
    const nextTrack = vi.fn();
    bus.on('playlist:next-track', nextTrack);
    await loadNextVideo(current, -1);
    bus.emit('youtube:toggle-play', false);
    await wait(current, 300);
    const fake = current.iframe();
    fake.__onError?.({ data: 150, target: fake });
    await wait(current, 25_000);
    expect(nextTrack).toHaveBeenCalledExactlyOnceWith({ startPaused: true });
    expect(getState('playback.activity')).toBe('paused');
  });

  it('does not start the next track when a video is refused before its iframe reports the pause', async () => {
    const { current } = await playingHost();
    const nextTrack = vi.fn();
    bus.on('playlist:next-track', nextTrack);
    const fake = current.iframe();
    fake.__setState(3);
    await wait(current, 300);
    makeRealPauseSlow(current, 200);
    bus.emit('youtube:toggle-play', false);
    await wait(current, 50);
    expect(fake.__state).toBe(3);
    fake.__onError?.({ data: 150, target: fake });
    await wait(current, 1_000);
    expect(nextTrack).toHaveBeenCalledExactlyOnceWith({ startPaused: true });
  });

  /** The ways to pause the room here. A press on the button names what it asks for. */
  const PAUSES = {
    'the button': () => bus.emit('youtube:toggle-play', false),
    'a permitted participant': (current: StandardRig) => {
      setState('network.connectedPeers', [
        {
          id: current.remotePeerId,
          isOp: true,
          roomCapabilities: administratorCapabilities(),
          conn: current.conn,
        },
      ] as never);
      current.deliver({ type: MSG.REQUEST_YOUTUBE_PAUSE, queueItemId: IDENTITY.queueItemId });
    },
  };
  const pauseWays = Object.keys(PAUSES) as Array<keyof typeof PAUSES>;

  /**
   * A video that has to load for a while before it plays. One that is paused
   * meanwhile stays BUFFERING and says nothing until the next Play.
   */
  function makeLoadsSlow(current: StandardRig, ms: number): void {
    const fake = current.iframe();
    let start: ReturnType<typeof setTimeout> | undefined;
    fake.playVideo = () => {
      if (fake.__state === 1) return;
      clearTimeout(start);
      fake.__setState(3);
      start = setTimeout(() => fake.__setState(1), ms);
    };
    fake.pauseVideo = () => {
      clearTimeout(start);
      if (fake.__state === 1) fake.__setState(2);
    };
    expect(instrumentYouTubeStableControls(fake as unknown as YouTubePlayerInstance)).toBe(true);
  }

  it.each(pauseWays)('pauses a video that buffers and plays it again, by %s', async (by) => {
    const { current } = await playingHost();
    const nextTrack = vi.fn();
    bus.on('playlist:next-track', nextTrack);
    const shown = vi.fn();
    bus.on('ui:update-play-state', shown);
    const fake = current.iframe();
    makeLoadsSlow(current, 300);
    fake.__setState(3);
    await wait(current, 300);

    PAUSES[by](current);
    await wait(current, 60_000);
    expect(fake.__state).toBe(3);
    expect(getState('playback.activity')).toBe('paused');
    expect(shown).toHaveBeenLastCalledWith(false);

    const frameIndex = current.sent.length;
    bus.emit('youtube:toggle-play', true);
    await wait(current, 6_000);
    expect(fake.__state).toBe(1);
    expect(getState('playback.activity')).toBe('playing');
    expect(roomStates(current, frameIndex).at(-1)).toMatch(/ 1$/);

    fake.__setState(3);
    await wait(current, 300);
    PAUSES[by](current);
    await wait(current, 10_000);
    fake.__onError?.({ data: 150, target: fake });
    await wait(current, 1_000);
    expect(nextTrack).toHaveBeenCalledExactlyOnceWith({ startPaused: true });
  });

  it.each(pauseWays.flatMap((by) => [130, 600].map((lateMs) => [by, lateMs] as const)))(
    'stays paused when the video had just begun to play, by %s, heard %i ms later',
    async (by, lateMs) => {
      const { current } = await playingHost();
      const fake = current.iframe();
      fake.pauseVideo = () => {
        // What the iframe did before the pause reached it arrives first.
        setTimeout(() => fake.__setState(1), lateMs - 30);
        setTimeout(() => fake.__setState(2), lateMs);
      };
      expect(instrumentYouTubeStableControls(fake as unknown as YouTubePlayerInstance)).toBe(true);
      fake.__setState(3);
      await wait(current, 300);

      const frameIndex = current.sent.length;
      PAUSES[by](current);
      await wait(current, 10_000);
      expect(fake.__state).toBe(2);
      expect(getState('playback.activity')).toBe('paused');
      expect(roomStates(current, frameIndex)).not.toContain(`${MSG.YOUTUBE_SYNC} 1`);
    },
  );

  it.each(pauseWays)('pauses a shared start whose video still buffers, by %s', async (by) => {
    const { current } = await playingHost();
    const fake = current.iframe();
    bus.emit('youtube:toggle-play', false);
    await wait(current, 1_000);
    makeLoadsSlow(current, 8_000);
    bus.emit('youtube:toggle-play', true);
    await wait(current, 600);
    expect(fake.__state).toBe(3);

    PAUSES[by](current);
    await wait(current, 20_000);
    expect(fake.__state).toBe(3);
    expect(getState('playback.activity')).toBe('paused');

    bus.emit('youtube:toggle-play', true);
    await wait(current, 20_000);
    expect(fake.__state).toBe(1);
    expect(getState('playback.activity')).toBe('playing');
  });

  it('stays on a video that was paused while it loaded, however long it buffers', async () => {
    const { current } = await playingHost();
    const nextTrack = vi.fn();
    bus.on('playlist:next-track', nextTrack);
    await loadNextVideo(current, 3);
    bus.emit('youtube:toggle-play', false);
    await wait(current, UNAVAILABLE_STUCK_THRESHOLD_MS + 5_000);
    expect(nextTrack).not.toHaveBeenCalled();
    expect(getState('playback.activity')).toBe('paused');

    bus.emit('youtube:toggle-play', true);
    await wait(current, 6_000);
    expect(current.iframe().__state).toBe(1);
    expect(getState('playback.activity')).toBe('playing');
  });

  it('passes over a video that never starts after a quick Pause and Play', async () => {
    const { current } = await playingHost();
    const nextTrack = vi.fn();
    bus.on('playlist:next-track', nextTrack);
    makeRealPauseSlow(current, 200);
    bus.emit('youtube:toggle-play', false);
    // The Play only buffers, and the report of the Pause arrives after it.
    const fake = current.iframe();
    fake.playVideo = () => {
      setTimeout(() => fake.__setState(3), 250);
    };
    expect(instrumentYouTubeStableControls(fake as unknown as YouTubePlayerInstance)).toBe(true);
    bus.emit('youtube:toggle-play', true);
    await wait(current, 300);
    expect(fake.__state).toBe(3);
    await wait(current, UNAVAILABLE_STUCK_THRESHOLD_MS + 1_000);
    expect(nextTrack).toHaveBeenCalledOnce();
  });

  it.each(['media key', 'explicit Pause'])(
    'ends a Play whose video still buffers (%s)',
    async (by) => {
      const { session, current } = await playingHost();
      bus.emit('youtube:toggle-play', false);
      await wait(current, 1_500);
      makePlaySlow(current, 1_500);
      bus.emit('youtube:toggle-play', true);
      await wait(current, 100);
      expect(current.iframe().__state).toBe(3);

      const frameIndex = current.sent.length;
      if (by === 'media key') session.trigger('pause');
      else bus.emit('youtube:toggle-play', false);
      await wait(current, 6_000);

      expect(roomStates(current, frameIndex)[0]).toBe(`${MSG.YOUTUBE_STATE} 2`);
      expect(roomStates(current, frameIndex).filter((sent) => sent.endsWith(' 1'))).toEqual([]);
      expect(current.iframe().__state).toBe(2);
      expect(getState('playback.activity')).toBe('paused');
    },
  );
});

describe('Standard host at a -5 s local offset in a zero-start run (pinned 2026-10-30)', () => {
  /** The host's release (+6422, after its 5 s speaker hold) buffers and never reports PLAYING. */
  async function heldReleaseHost(): Promise<StandardRig> {
    const current = await startRig('host', { localOffsetSeconds: -5 });
    makeReleaseStall(current.iframe(), 2);
    await runStandardScenario(current, { ...SCENARIOS.hostAllReady, endAt: 6_600 });
    return current;
  }

  it("lets BUFFERING during 'starting' through to the ordinary iframe path, which reads only the legacy hold", async () => {
    const current = await heldReleaseHost();
    // zero-start.ts:820 returns false for BUFFERING in 'starting', and
    // iframe.ts:3122 reads only the legacy slot, so nothing holds the event.
    expect({
      holds: holds(),
      flags: predicateFlags(),
      state: current.iframe().getPlayerState(),
    }).toEqual({
      holds: 'legacy false zero-start 5.178',
      flags: 'owned inFlight protocol -',
      state: 3,
    });
  });

  it("pauses the room at 5.178 s on a Media Session pause during 'starting'", async () => {
    const session = installMediaSession();
    const current = await heldReleaseHost();
    const opIndex = current.iframe().__log.length;
    const frameIndex = current.sent.length;
    session.trigger('pause');
    await current.advanceTo(14_000);
    // The zero-start hold counts as a playing room, so the Media Session
    // handler's path pauses it at the room position, like the iframe's own
    // PAUSE in the same window (the iframe rows below).
    expect({
      ops: opTrace(current.iframe(), current.t0, opIndex),
      frames: framesAt(current, frameIndex),
      flags: predicateFlags(),
    }).toEqual({
      ops: [
        '+6600 pauseVideo()',
        '+6600 setVolume(100)',
        '+6600 unMute()',
        '+6600 seekTo(0.178,true)',
        '+6600 pauseVideo()',
      ],
      frames: [
        '+6600 peer:guest-1 youtube-zero-start-abort',
        '+6600 broadcast:* youtube-state state 2 at 5.178 s',
        '+6600 broadcast:* youtube-state state 2 at 5.178 s',
        '+9000 broadcast:* youtube-sync state 2 at 5.178 s',
        '+12000 broadcast:* youtube-sync state 2 at 5.178 s',
      ],
      flags: '- - - -',
    });
  });
});

describe('Standard host at a -5 s local offset, Media Session pause during the zero-start speaker hold (pinned 2026-10-30)', () => {
  it("pauses the room at its position on a Media Session pause during 'scheduled'", async () => {
    const session = installMediaSession();
    const current = await startRig('host', { localOffsetSeconds: -5 });
    await runStandardScenario(current, { ...SCENARIOS.hostAllReady, endAt: 3_000 });
    const holdsBefore = holds();
    const opIndex = current.iframe().__log.length;
    const frameIndex = current.sent.length;
    session.trigger('pause');
    await current.advanceTo(6_000);
    // The guests already play from the room position (1.578 s) while this
    // speaker still waits for its offset.
    expect({
      holdsBefore,
      ops: opTrace(current.iframe(), current.t0, opIndex),
      frames: framesAt(current, frameIndex),
      flags: predicateFlags(),
    }).toEqual({
      holdsBefore: 'legacy false zero-start 1.578',
      ops: [
        '+3000 pauseVideo()',
        '+3000 setVolume(100)',
        '+3000 unMute()',
        '+3000 seekTo(0,true)',
        '+3000 pauseVideo()',
      ],
      frames: [
        '+3000 peer:guest-1 youtube-zero-start-abort',
        '+3000 broadcast:* youtube-state state 2 at 1.578 s',
        '+3000 broadcast:* youtube-state state 2 at 1.578 s',
        '+6000 broadcast:* youtube-sync state 2 at 1.578 s',
      ],
      flags: '- - - -',
    });
  });
});

describe("Standard host, the iframe's own PAUSE while a zero-start start holds the iframe (pinned 2026-10-31)", () => {
  // The iframe's own PAUSE is a PAUSED state change that no App command
  // caused (fake __setState(2)). The native-control authority classifies it
  // (native-control-origin.ts) and a Standard host promotes it to a room
  // pause: youtube:auto-play with state 2 (native-control-authority.ts:466).

  it("-5 s host: the iframe's own PAUSE during 'starting' is respected and pauses the room at 5.178 s", async () => {
    installMediaSession();
    const current = await startRig('host', { localOffsetSeconds: -5 });
    // The release (+6422) buffers and never reports PLAYING; BUFFERING
    // reaches the ordinary path, as the row above pins.
    makeReleaseStall(current.iframe(), 2);
    await runStandardScenario(current, { ...SCENARIOS.hostAllReady, endAt: 6_600 });
    const roomActions = recordRoomActions(current);
    const holdsBefore = holds();
    const opIndex = current.iframe().__log.length;
    const frameIndex = current.sent.length;
    current.iframe().__setState(2);
    await current.advanceTo(14_000);
    expect({
      holdsBefore,
      roomActions,
      ops: opTrace(current.iframe(), current.t0, opIndex),
      frames: framesAt(current, frameIndex),
      flags: predicateFlags(),
    }).toEqual({
      holdsBefore: 'legacy false zero-start 5.178',
      roomActions: ['+6600 state 2 at 5.178 s'],
      // The room pause cancels the run (its abort restores the audio), then
      // holds the host's iframe at its own offset position (5.178 - 5 s).
      ops: [
        '+6600 pauseVideo()',
        '+6600 setVolume(100)',
        '+6600 unMute()',
        '+6600 seekTo(0.178,true)',
        '+6600 pauseVideo()',
      ],
      frames: [
        '+6600 peer:guest-1 youtube-zero-start-abort',
        '+6600 broadcast:* youtube-state state 2 at 5.178 s',
        '+6600 broadcast:* youtube-state state 2 at 5.178 s',
        '+9000 broadcast:* youtube-sync state 2 at 5.178 s',
        '+12000 broadcast:* youtube-sync state 2 at 5.178 s',
      ],
      flags: '- - - -',
    });
  });

  // A 0 s host: the release PLAYING at +1422 starts the run's 2.75 s
  // calibration window, which ends at +4172. The warm-up's own pauseVideo
  // (+360) left a 'paused' record (native-control-origin.ts), which the start
  // owner consumes together with that PAUSED callback. A later PAUSE is the
  // person's at any time, and the authority promotes it to a room pause.
  const ZERO_OFFSET_ROWS: Record<number, unknown> = {
    2_422: {
      flagsBefore: 'owned - protocol -',
      roomActions: ['+2422 state 2 at 1 s'],
      ops: ['+2422 seekTo(1,true)', '+2422 pauseVideo()'],
      frames: [
        '+2422 peer:guest-1 youtube-zero-start-abort',
        '+2422 broadcast:* youtube-state state 2 at 1 s',
        '+2422 broadcast:* youtube-state state 2 at 1 s',
        '+3000 broadcast:* youtube-sync state 2 at 1 s',
        '+6000 broadcast:* youtube-sync state 2 at 1 s',
        '+9000 broadcast:* youtube-sync state 2 at 1 s',
      ],
    },
    4_300: {
      flagsBefore: '- - - -',
      roomActions: ['+4300 state 2 at 2.878 s'],
      ops: ['+4300 seekTo(2.878,true)', '+4300 pauseVideo()'],
      frames: [
        '+4300 broadcast:* youtube-state state 2 at 2.878 s',
        '+4300 broadcast:* youtube-state state 2 at 2.878 s',
        '+6000 broadcast:* youtube-sync state 2 at 2.878 s',
        '+9000 broadcast:* youtube-sync state 2 at 2.878 s',
      ],
    },
    5_000: {
      flagsBefore: '- - - -',
      roomActions: ['+5000 state 2 at 3.578 s'],
      ops: ['+5000 seekTo(3.578,true)', '+5000 pauseVideo()'],
      frames: [
        '+5000 broadcast:* youtube-state state 2 at 3.578 s',
        '+5000 broadcast:* youtube-state state 2 at 3.578 s',
        '+6000 broadcast:* youtube-sync state 2 at 3.578 s',
        '+9000 broadcast:* youtube-sync state 2 at 3.578 s',
      ],
    },
  };

  it.each([
    [2_422, 'inside the calibration window (1 s after the release)'],
    [4_300, 'just after the window'],
    [5_000, 'well after the window'],
  ] as const)("0 s host: the iframe's own PAUSE at +%i, %s", async (at, _when) => {
    installMediaSession();
    const current = await startRig('host');
    await runStandardScenario(current, { ...SCENARIOS.hostAllReady, endAt: at });
    const roomActions = recordRoomActions(current);
    const flagsBefore = predicateFlags();
    const opIndex = current.iframe().__log.length;
    const frameIndex = current.sent.length;
    current.iframe().__setState(2);
    await current.advanceTo(10_000);
    expect({
      flagsBefore,
      roomActions,
      ops: opTrace(current.iframe(), current.t0, opIndex),
      frames: framesAt(current, frameIndex),
    }).toEqual(ZERO_OFFSET_ROWS[at]);
    expect(predicateFlags()).toBe('- - - -');
  });
});

describe('the legacy hold and the zero-start hold never coexist (pinned 2026-10-30)', () => {
  it('retires a pending legacy hold when zero-start begins, and cancels zero-start when a legacy start follows', async () => {
    const current = await startRig('host', { localOffsetSeconds: -5 });
    const samples: string[] = [`${current.now()} ${holds()}`];
    await current.advanceTo(100);
    // A legacy start at 0:00: the speaker waits 5 s (player.ts scheduleYtAutoSync).
    scheduleYtAutoSyncFromApp();
    samples.push(`${current.now()} ${holds()}`);
    await current.advanceTo(1_000);
    // A fresh 0:00 start asks for zero-start (player.ts:650 retires the hold).
    bus.emit('youtube:auto-play', {
      zeroStart: true,
      targetTime: 0,
      state: 1,
      videoId: IDENTITY.videoId,
    });
    samples.push(`${current.now()} ${holds()}`);
    await current.advanceTo(2_000);
    samples.push(`${current.now()} ${holds()}`);
    // A seek is a legacy start: it cancels the zero-start run (player.ts:704).
    bus.emit('youtube:seek-to', 0);
    samples.push(`${current.now()} ${holds()}`);
    await current.advanceTo(3_000);
    samples.push(`${current.now()} ${holds()}`);
    expect(samples).toEqual([
      '0 legacy false zero-start null',
      '100 legacy true zero-start null',
      '1000 legacy false zero-start null',
      '2000 legacy false zero-start 0.000',
      '2000 legacy true zero-start null',
      '3000 legacy true zero-start null',
    ]);
  });

  function scheduleYtAutoSyncFromApp(): void {
    bus.emit('youtube:auto-play', { targetTime: 0, state: 1, videoId: IDENTITY.videoId });
  }
});

describe('the two managed-timer cleanup loops stop on a local pause or leaveSession (pinned 2026-10-30)', () => {
  /**
   * Host: the iframe ignores every unMute, so the run's audio restore times
   * out, the legacy recovery times out after 3 s, and its verified cleanup
   * ('yt-zero-start-host-fallback') retries every 120 ms from +4561.
   */
  async function hostCleanupLoop(): Promise<StandardRig> {
    const current = await startRig('host', { iframeInit: { __unMuteIgnoreCount: 1_000 } });
    await runStandardScenario(current, { ...SCENARIOS.hostAllReady, endAt: 4_700 });
    return current;
  }

  /**
   * Guest: a cohort-excluded guest whose load never completes abandons at
   * its 7.7 s deadline; its verified cleanup ('yt-zero-start-external-fallback')
   * retries every 120 ms from +10102 because the iframe ignores every unMute.
   */
  async function guestCleanupLoop(): Promise<StandardRig> {
    const current = await startRig('guest', { iframeInit: { __unMuteIgnoreCount: 1_000 } });
    await runStandardScenario(current, { ...SCENARIOS.guestCohortExcluded(60_000), endAt: 10_300 });
    return current;
  }

  const CLEANUP_LOOP_STOPS: Record<string, unknown> = {
    'host a local pause': {
      flagsBefore: 'owned - - fallback',
      ops: [],
      // The ownership flag is down, so the next heartbeat goes out.
      routes: ['broadcast:* youtube-sync state 2'],
      flags: '- - - -',
    },
    'host leaveSession': {
      flagsBefore: 'owned - - fallback',
      ops: ['+4700 mute()', '+4700 pauseVideo()', '+4700 stopVideo()', '+4700 destroy()'],
      routes: ['broadcast:* youtube-stop', 'broadcast:* pause'],
      flags: '- - - -',
    },
    // Looks like a defect: the pause stops the fallback's cleanup loop, but
    // cancelling the zero-start run starts its own detached audio restore
    // (zero-start.ts:1979-2052), which keeps writing setVolume and unMute
    // every 120 ms, eight times, after the user paused.
    'guest a local pause': {
      flagsBefore: 'owned - - fallback',
      ops: [10_300, 10_420, 10_540, 10_660, 10_780, 10_900, 11_020, 11_140].flatMap((at) => [
        `+${at} setVolume(100)`,
        `+${at} unMute()`,
      ]),
      routes: [],
      flags: '- - - -',
    },
    'guest leaveSession': {
      flagsBefore: 'owned - - fallback',
      ops: ['+10300 mute()', '+10300 pauseVideo()', '+10300 stopVideo()', '+10300 destroy()'],
      routes: ['peer:host-1 youtube-zero-start-capability'],
      flags: '- - - -',
    },
  };

  const stops = {
    'a local pause': () => bus.emit('youtube:set-local-paused', true),
    leaveSession: () => leaveSession(),
  } as const;

  it.each([
    ['host', 'a local pause'],
    ['host', 'leaveSession'],
    ['guest', 'a local pause'],
    ['guest', 'leaveSession'],
  ] as const)(
    '%s cleanup loop: %s stops every later pause, seek, unMute and setVolume',
    async (role, stop) => {
      const current = role === 'host' ? await hostCleanupLoop() : await guestCleanupLoop();
      const flagsBefore = predicateFlags();
      const opIndex = current.iframe().__log.length;
      const frameIndex = current.sent.length;
      stops[stop]();
      await current.advanceTo(current.now() + 3_000);
      expect({ flagsBefore, ...after(current, opIndex, frameIndex) }).toEqual(
        CLEANUP_LOOP_STOPS[`${role} ${stop}`],
      );
    },
  );
});

describe('leaveSession while a start recovery is in flight (pinned 2026-10-30)', () => {
  it('ends the guest local recovery: no later op or frame, predicates false', async () => {
    const current = await startRig('guest');
    await runStandardScenario(current, { ...SCENARIOS.guestCohortExcluded(60_000), endAt: 3_000 });
    const flagsBefore = predicateFlags();
    const opIndex = current.iframe().__log.length;
    const frameIndex = current.sent.length;
    leaveSession();
    await current.advanceTo(15_000);
    expect({ flagsBefore, ...after(current, opIndex, frameIndex) }).toEqual({
      flagsBefore: 'owned - - fallback',
      // Only the teardown's own destroy; the recovery issues nothing later.
      ops: ['+3000 mute()', '+3000 pauseVideo()', '+3000 stopVideo()', '+3000 destroy()'],
      // stopYouTubeMode re-advertises readiness while hostConn is still set.
      routes: ['peer:host-1 youtube-zero-start-capability'],
      flags: '- - - -',
    });
  });

  it('ends the host legacy recovery: no later op or frame, predicates false', async () => {
    const current = await startRig('host', { iframeInit: { __hardMuteFails: true } });
    // The recovery's reload never reports a cueable target: UNSTARTED until it lands.
    const fake = current.iframe();
    makeMediaCommandsSlow(fake, 60_000);
    const slowLoad = fake.loadVideoById;
    fake.loadVideoById = (videoId: string, startSeconds?: number) => {
      slowLoad(videoId, startSeconds);
      fake.__setState(-1, false);
    };
    await runStandardScenario(current, { ...SCENARIOS.hostPrepareFailure, endAt: 1_000 });
    const flagsBefore = predicateFlags();
    const opIndex = current.iframe().__log.length;
    const frameIndex = current.sent.length;
    leaveSession();
    await current.advanceTo(9_000);
    expect({ flagsBefore, ...after(current, opIndex, frameIndex) }).toEqual({
      flagsBefore: 'owned - - fallback',
      ops: ['+1000 mute()', '+1000 pauseVideo()', '+1000 stopVideo()', '+1000 destroy()'],
      routes: ['broadcast:* youtube-stop', 'broadcast:* pause'],
      flags: '- - - -',
    });
  });
});
