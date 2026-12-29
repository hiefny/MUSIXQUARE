/**
 * @vitest-environment jsdom
 *
 * Where a Standard room starts a live broadcast: the host's real start wiring
 * on a scripted iframe that behaves like a live (live-iframe.ts).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MSG } from '../../core/constants.ts';
import { bus } from '../../core/events.ts';
import { getState, resetState, setState } from '../../core/state.ts';
import { clearAllManagedTimers } from '../../core/timers.ts';
import { broadcast, safeSend, sendToHost } from '../../network/peer.ts';
import type { QueueItemId } from '../../types/index.ts';
import { getCurrentTrackLength } from '../../player/transport.ts';
import { cancelYouTubeAuthorityPreparation, updateYouTubeUIForTests } from '../iframe.ts';
import { stopYouTubeMode } from '../player.ts';
import { resetYouTubeModuleState } from '../_state.ts';
import { resetYouTubeSyncState } from '../sync.ts';
import {
  isFreshYouTubeStart,
  readYouTubeLength,
  readYouTubeLiveTimeline,
  resolveYouTubeLiveStart,
} from '../live-start.ts';
import {
  YOUTUBE_LIVE_HEAD_TOLERANCE_SEC,
  YOUTUBE_LIVE_START_BEHIND_HEAD_SEC,
} from '../constants.ts';
import {
  isStandardHostManualOffsetTransactionPending,
  prepareStandardHostManualOffsetRuntimeForTests,
} from '../standard-host-manual-offset-gate.ts';
import { isYouTubeStartUnderWay } from '../player-runtime-bridge.ts';
import { makeIframeLive } from './__helpers__/live-iframe.ts';
import {
  createFakeClockStarter,
  setUpStandardRig,
  type StandardRig,
} from './__helpers__/standard-start-harness.ts';
import { administratorCapabilities } from '../../network/__tests__/__helpers__/administrator-capabilities.ts';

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

const HOUR = 3_600;
const startFakeClock = createFakeClockStarter(Date.UTC(2026, 11, 25, 0, 0, 0));
let rig: StandardRig | null = null;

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

/** `canShareStart` false: the guest cannot use the shared start, so the room starts in two stages. */
async function startHost(withGuest: boolean, canShareStart = true): Promise<StandardRig> {
  rig = await setUpStandardRig({
    role: 'host',
    sends: {
      broadcast: vi.mocked(broadcast),
      safeSend: vi.mocked(safeSend),
      sendToHost: vi.mocked(sendToHost),
    },
    roomCode: '100001',
    queueItemId: '90000000-0000-4000-8000-000000000011' as QueueItemId,
    videoId: 'liveStart01',
    hostPeerId: 'host-1',
    guestPeerId: 'guest-1',
    remoteGuestAdvertises: canShareStart,
  });
  if (!withGuest) setState('network.activeHostConnByPeerId', new Map());
  return rig;
}

function sentTimes(current: StandardRig, type: string): number[] {
  return current.sent
    .filter(({ frame }) => frame.type === type && frame.state === 1)
    .map(({ frame }) => frame.time as number);
}

function expectNow(position: number, head: number): void {
  expect(position).toBeLessThanOrEqual(head);
  expect(head - position).toBeLessThanOrEqual(YOUTUBE_LIVE_HEAD_TOLERANCE_SEC);
}

/** What the real player answered a few seconds into a broadcast of 1,262 hours. */
describe('what the iframe says about a live', () => {
  const answers = (current: number, length: number, seekableEnd: number, isLive = true) => ({
    getVideoData: () => ({ video_id: 'liveStart01', isLive }),
    getCurrentTime: () => current,
    getDuration: () => length,
    playerInfo: { progressState: { seekableStart: 4_500_730, seekableEnd } },
  });

  it.each([
    ['an hour too long just after the start', answers(4_543_777.8, 4_547_375.1, 4_543_777.8)],
    ['of some moment ago while it plays on', answers(4_543_912.2, 4_543_905, 4_543_912.2)],
  ])('is no length to stay inside, %s', (_case, player) => {
    expect(readYouTubeLength(player)).toBe(0);
    expect(readYouTubeLiveTimeline(player)).toEqual({
      start: 4_500_730,
      head: player.getCurrentTime(),
    });
  });

  it('gives the present apart from a position behind it', () => {
    expect(readYouTubeLiveTimeline(answers(4_543_312.8, 4_543_925, 4_543_925))).toEqual({
      start: 4_500_730,
      head: 4_543_925 - YOUTUBE_LIVE_START_BEHIND_HEAD_SEC,
    });
    // Paused at the head, the iframe reports the end of its newest part.
    expect(readYouTubeLiveTimeline(answers(4_544_176.7, 4_544_175, 4_544_175))?.head).toBe(
      4_544_176.7,
    );
  });

  it('waits until the iframe knows the head', () => {
    const player = answers(0, 0, 0);
    expect(readYouTubeLiveTimeline(player)).toBeNull();
    expect(resolveYouTubeLiveStart(player, 0)).toBeNull();
  });

  it('leaves every other video its length', () => {
    const recording = answers(12, 213.4, 213.4, false);
    expect(readYouTubeLength(recording)).toBe(213.4);
    expect(readYouTubeLiveTimeline(recording)).toBeNull();
    expect(readYouTubeLength({ ...recording, getDuration: () => Number.NaN })).toBe(0);
    expect(readYouTubeLength({})).toBe(0);
  });
});

describe('the timeline of a live', () => {
  it('has the ends the live plays between, and no length', async () => {
    const current = await startHost(false);
    const live = makeIframeLive(current.iframe(), { ageSec: 1_262 * HOUR, rewindSec: 12 * HOUR });
    bus.emit('youtube:toggle-play');
    await current.advanceTo(8_000);
    // The iframe's own number is an hour too long here.
    expect(current.iframe().getDuration()).toBeGreaterThan(live.head() + HOUR - 60);

    const update = vi.fn();
    bus.on('ui:time-update', update);
    updateYouTubeUIForTests();

    const now = current.iframe().getCurrentTime();
    expect(update).toHaveBeenLastCalledWith(expect.any(String), '0:00', now, 0, {
      start: 1_250 * HOUR + 5,
      head: now,
    });
    expect(getCurrentTrackLength()).toBe(0);
  });

  it('is a length again for the next video, and no other video’s live meanwhile', async () => {
    const current = await startHost(false);
    const fake = current.iframe();
    makeIframeLive(fake, { ageSec: 2 * HOUR, rewindSec: 12 * HOUR });
    bus.emit('youtube:toggle-play');
    await current.advanceTo(8_000);
    const update = vi.fn();
    bus.on('ui:time-update', update);

    // The iframe still answers for a live that is not the selected video.
    fake.getVideoData = () => ({ video_id: 'otherLive01', isLive: true });
    updateYouTubeUIForTests();
    expect(update.mock.lastCall?.slice(3)).toEqual([0, undefined]);

    fake.getVideoData = () => ({ video_id: 'liveStart01', isLive: false });
    fake.getDuration = () => 213.4;
    updateYouTubeUIForTests();
    expect(update.mock.lastCall?.slice(3)).toEqual([213.4, undefined]);
    expect(getCurrentTrackLength()).toBe(213.4);
  });
});

describe('a Standard room starts a live at the broadcast’s current point', () => {
  it.each([
    ['one that no longer rewinds to 0:00', 30 * HOUR, 4 * HOUR],
    ['one that still rewinds to 0:00', 40 * 60, 12 * HOUR],
  ])('with a guest, for %s', async (_case, ageSec, rewindSec) => {
    const current = await startHost(true);
    const live = makeIframeLive(current.iframe(), { ageSec, rewindSec });

    bus.emit('youtube:toggle-play');
    await current.advanceTo(8_000);

    expect(current.iframe().__state).toBe(1);
    expect(current.iframe().__muted).toBe(false);
    expectNow(current.iframe().getCurrentTime(), live.head());
    const starts = sentTimes(current, MSG.YOUTUBE_STATE);
    const rendezvous = sentTimes(current, MSG.YOUTUBE_SYNC);
    expect(starts.length).toBeGreaterThan(0);
    expect(rendezvous.length).toBeGreaterThan(0);
    for (const time of [...starts, ...rendezvous]) expectNow(time, live.head());
  });

  it.each([500, 1_500, 3_000])(
    'with a guest, once the iframe names the live %i ms in',
    async (knownAfterMs) => {
      const current = await startHost(true);
      const live = makeIframeLive(current.iframe(), {
        ageSec: 40 * 60,
        rewindSec: 12 * HOUR,
        knownAfterMs,
      });

      bus.emit('youtube:toggle-play');
      await current.advanceTo(12_000);

      expect(current.iframe().__state).toBe(1);
      expectNow(current.iframe().getCurrentTime(), live.head());
      expectNow(sentTimes(current, MSG.YOUTUBE_STATE).at(-1) ?? 0, live.head());
      expectNow(sentTimes(current, MSG.YOUTUBE_SYNC).at(-1) ?? 0, live.head());
    },
  );

  it('replaces a start from the top once the iframe reports a live', async () => {
    const current = await startHost(false);
    const fake = current.iframe();
    const live = makeIframeLive(fake, {
      ageSec: 40 * 60,
      rewindSec: 12 * HOUR,
      knownAfterMs: 1_000,
    });

    bus.emit('youtube:toggle-play');
    await current.advanceTo(500);
    expect(fake.getCurrentTime()).toBeLessThan(1);
    await current.advanceTo(8_000);

    expectNow(fake.getCurrentTime(), live.head());
    expect(sentTimes(current, MSG.YOUTUBE_STATE).at(-1)).toBeGreaterThan(39 * 60);
  });

  it.each([
    ['alone', false],
    ['with a guest that cannot share the start', true],
  ])(
    'replaces it when the iframe names the live after the alignment, %s',
    async (_c, withGuest) => {
      const current = await startHost(withGuest, false);
      const fake = current.iframe();
      const live = makeIframeLive(fake, {
        ageSec: 2 * HOUR,
        rewindSec: 12 * HOUR,
        knownAfterMs: 3_000,
      });

      bus.emit('youtube:toggle-play');
      await current.advanceTo(2_900);
      fake.seekTo(2.9);
      await current.advanceTo(8_000);

      expect(fake.__state).toBe(1);
      expectNow(fake.getCurrentTime(), live.head());
      expectNow(sentTimes(current, MSG.YOUTUBE_STATE).at(-1) ?? 0, live.head());
    },
  );

  it('replaces it when the live buffers past the alignment', async () => {
    const current = await startHost(false);
    const fake = current.iframe();
    const live = makeIframeLive(fake, { ageSec: 2 * HOUR, rewindSec: 12 * HOUR });
    const { getVideoData, playVideo } = fake;
    let played = false;
    fake.getVideoData = () => ({ ...getVideoData(), isLive: played });
    fake.playVideo = () => {
      if (played) return playVideo();
      fake.__setState(3);
      setTimeout(() => {
        played = true;
        fake.seekTo(0);
        playVideo();
      }, 2_600);
    };

    bus.emit('youtube:toggle-play');
    await current.advanceTo(9_000);

    expect(fake.__state).toBe(1);
    expectNow(fake.getCurrentTime(), live.head());
  });

  it('keeps a position chosen before the iframe names the live late', async () => {
    const current = await startHost(false);
    const fake = current.iframe();
    makeIframeLive(fake, { ageSec: 2 * HOUR, rewindSec: 12 * HOUR, knownAfterMs: 5_000 });
    bus.emit('youtube:toggle-play');
    await current.advanceTo(2_500);
    bus.emit('youtube:seek-to', 600);
    await current.advanceTo(9_000);

    expect(fake.getCurrentTime()).toBeGreaterThanOrEqual(600);
    expect(fake.getCurrentTime()).toBeLessThan(620);
  });

  it('plays a live restored at a position from there after another video started', async () => {
    const current = await startHost(false);
    const fake = current.iframe();
    bus.emit('youtube:toggle-play');
    await current.advanceTo(3_000);

    const queueItemId = getState('playlist.currentQueueItemId')!;
    bus.emit('youtube:load', 'liveStart01', null, queueItemId, false, 0);
    makeIframeLive(fake, { ageSec: 2 * HOUR, rewindSec: 12 * HOUR });
    await current.advanceTo(3_500);
    bus.emit('youtube:auto-play', { targetTime: 600, skipSeek: false, state: 2 });
    await current.advanceTo(4_000);
    expect(fake.__state).toBe(2);
    bus.emit('youtube:toggle-play');
    await current.advanceTo(9_000);

    expect(fake.getCurrentTime()).toBeGreaterThanOrEqual(600);
    expect(fake.getCurrentTime()).toBeLessThan(620);
  });

  it('replaces it after a sync edit that runs at that moment', async () => {
    const current = await startHost(false);
    const fake = current.iframe();
    const live = makeIframeLive(fake, {
      ageSec: 40 * 60,
      rewindSec: 12 * HOUR,
      knownAfterMs: 1_000,
    });
    await prepareStandardHostManualOffsetRuntimeForTests();

    bus.emit('youtube:toggle-play');
    await current.advanceTo(950);
    bus.emit('youtube:set-coordinator-manual-offset', 0.3, 'debounced');
    await current.advanceTo(1_990);
    expect(isStandardHostManualOffsetTransactionPending()).toBe(true);
    await current.advanceTo(14_000);

    expect(isStandardHostManualOffsetTransactionPending()).toBe(false);
    expectNow(fake.getCurrentTime(), live.head());
  });

  it('keeps a live the user dragged to its beginning there', async () => {
    const current = await startHost(true);
    const fake = current.iframe();
    makeIframeLive(fake, { ageSec: 40 * 60, rewindSec: 12 * HOUR });
    bus.emit('youtube:toggle-play');
    await current.advanceTo(8_000);

    bus.emit('youtube:toggle-play');
    await current.advanceTo(8_500);
    bus.emit('youtube:seek-to', 0);
    await current.advanceTo(9_000);
    expect(fake.__state).toBe(2);
    bus.emit('youtube:toggle-play');
    await current.advanceTo(14_000);

    expect(fake.__state).toBe(1);
    expect(fake.getCurrentTime()).toBeLessThan(10);
  });

  describe('after a Pause pressed before the live plays', () => {
    /** PLAY buffers this long at the cued position before it joins the live. */
    const JOIN_MS = 700;
    function joinSlowly(fake: ReturnType<StandardRig['iframe']>): void {
      const join = fake.playVideo;
      fake.playVideo = () => {
        if (fake.__state === 1) return;
        fake.__setState(3);
        setTimeout(() => {
          if (fake.__state === 3) join();
        }, JOIN_MS);
      };
    }

    it.each([
      ['one that no longer rewinds to 0:00', 30 * HOUR, 4 * HOUR],
      ['one that still rewinds to 0:00', 40 * 60, 12 * HOUR],
    ])('while the devices prepare together, for %s', async (_case, ageSec, rewindSec) => {
      const current = await startHost(true);
      const fake = current.iframe();
      const live = makeIframeLive(fake, { ageSec, rewindSec });
      joinSlowly(fake);
      bus.emit('youtube:toggle-play');
      await current.advanceTo(300);
      expect(isYouTubeStartUnderWay()).toBe(true);

      bus.emit('youtube:toggle-play');
      await current.advanceTo(2_000);
      expect(fake.__state).toBe(2);
      bus.emit('youtube:toggle-play');
      await current.advanceTo(9_000);

      expect(fake.__state).toBe(1);
      expectNow(fake.getCurrentTime(), live.head());
    });

    /** The ways a person can pause a Standard room at its host's iframe. */
    const PAUSES = {
      'the host button': () => bus.emit('youtube:toggle-play'),
      'an operator': (current: StandardRig) => {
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
      },
      // What the native-control authority promotes the iframe's own PAUSE to.
      'the iframe itself': (current: StandardRig) => {
        const targetTime = current.iframe().getCurrentTime();
        current.iframe().__setState(2);
        bus.emit('youtube:auto-play', { targetTime, skipSeek: false, zeroStart: false, state: 2 });
      },
    };
    const pauseCases = Object.keys(PAUSES) as Array<keyof typeof PAUSES>;

    it.each(pauseCases)('while the iframe does not name the live yet, by %s', async (by) => {
      const current = await startHost(true, false);
      const fake = current.iframe();
      const live = makeIframeLive(fake, {
        ageSec: 40 * 60,
        rewindSec: 12 * HOUR,
        knownAfterMs: 1_000,
      });
      bus.emit('youtube:toggle-play');
      await current.advanceTo(500);
      PAUSES[by](current);
      await current.advanceTo(2_000);
      expect(fake.__state).toBe(2);
      bus.emit('youtube:toggle-play');
      await current.advanceTo(9_000);
      expectNow(fake.getCurrentTime(), live.head());
    });

    it.each(pauseCases)('just after a shared start released it at 0:00, by %s', async (by) => {
      const current = await startHost(true);
      const fake = current.iframe();
      const live = makeIframeLive(fake, {
        ageSec: 40 * 60,
        rewindSec: 12 * HOUR,
        knownAfterMs: 3_500,
      });
      bus.emit('youtube:toggle-play');
      await current.advanceTo(3_000);
      expect(isYouTubeStartUnderWay()).toBe(false);
      expect(fake.__state).toBe(1);

      PAUSES[by](current);
      await current.advanceTo(6_000);
      expect(fake.__state).toBe(2);
      expect(fake.getCurrentTime()).toBeLessThan(5);
      bus.emit('youtube:toggle-play');
      await current.advanceTo(14_000);
      expect(fake.__state).toBe(1);
      expectNow(fake.getCurrentTime(), live.head());
    });

    it('while the video loads', async () => {
      const current = await startHost(false);
      const fake = current.iframe();
      const live = makeIframeLive(fake, { ageSec: 40 * 60, rewindSec: 12 * HOUR });
      bus.emit('youtube:auto-play', { zeroStart: true, targetTime: 0, state: 2 });
      await current.advanceTo(500);
      expect(fake.__state).toBe(2);
      bus.emit('youtube:toggle-play');
      await current.advanceTo(6_000);
      expectNow(fake.getCurrentTime(), live.head());
    });

    it('but keeps a position chosen after that Pause', async () => {
      const current = await startHost(false);
      const fake = current.iframe();
      makeIframeLive(fake, { ageSec: 40 * 60, rewindSec: 12 * HOUR, knownAfterMs: 1_000 });
      bus.emit('youtube:toggle-play');
      await current.advanceTo(500);
      bus.emit('youtube:toggle-play');
      await current.advanceTo(2_000);
      bus.emit('youtube:seek-to', 600);
      await current.advanceTo(2_500);
      bus.emit('youtube:toggle-play');
      await current.advanceTo(9_000);
      expect(fake.getCurrentTime()).toBeGreaterThanOrEqual(600);
      expect(fake.getCurrentTime()).toBeLessThan(620);
    });
  });

  it('returns to the current point when the previous button restarts the live', async () => {
    const current = await startHost(false);
    const fake = current.iframe();
    const live = makeIframeLive(fake, { ageSec: 40 * 60, rewindSec: 12 * HOUR });
    bus.emit('youtube:toggle-play');
    await current.advanceTo(3_000);
    bus.emit('youtube:seek-to', 600);
    await current.advanceTo(6_000);

    bus.emit('youtube:try-prev-internal', vi.fn());
    await current.advanceTo(9_000);

    expectNow(fake.getCurrentTime(), live.head());
  });
});

describe('resolveYouTubeLiveStart', () => {
  const player = (isLive: boolean | undefined, duration: number, state = 5) => ({
    getVideoData: () => ({ video_id: 'liveStart01', isLive }),
    getDuration: () => duration,
    getPlayerState: () => state,
  });

  it('answers only for a live whose length the iframe knows', () => {
    expect(resolveYouTubeLiveStart(player(undefined, 2_400), 0)).toBeNull();
    expect(resolveYouTubeLiveStart(player(false, 2_400), 0)).toBeNull();
    expect(resolveYouTubeLiveStart(player(true, 0), 0)).toBeNull();
    expect(resolveYouTubeLiveStart(player(true, 2_400), 0, 'liveStart02')).toBeNull();
    expect(resolveYouTubeLiveStart(player(true, 2_400), 0, 'liveStart01')).toBe(
      2_400 - YOUTUBE_LIVE_START_BEHIND_HEAD_SEC,
    );
    expect(resolveYouTubeLiveStart(player(true, 2_400), 2_385)).toBe(2_385);
  });

  it('takes a live paused at its beginning for a chosen position', () => {
    expect(isFreshYouTubeStart(player(true, 2_400), 0)).toBe(true);
    expect(isFreshYouTubeStart(player(true, 2_400, 2), 0)).toBe(false);
    expect(isFreshYouTubeStart(player(false, 240, 2), 0)).toBe(true);
    expect(isFreshYouTubeStart(player(false, 240), 12)).toBe(false);
  });
});
