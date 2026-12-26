/**
 * @vitest-environment jsdom
 *
 * A Standard room in which one device loads the video more slowly than the
 * room plays it: the real guest wiring on a scripted iframe that has to load
 * every place it is sent to. The loading was read off the real player on a
 * network of 400 kbit/s, where the heartbeats' seeks alone never let a guest
 * catch up.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MSG } from '../../core/constants.ts';
import { bus } from '../../core/events.ts';
import { getState, resetState } from '../../core/state.ts';
import { clearAllManagedTimers } from '../../core/timers.ts';
import { broadcast, safeSend, sendToHost } from '../../network/peer.ts';
import type { QueueItemId } from '../../types/index.ts';
import { SLOW_LOAD_MARGIN_MAX_SEC } from '../constants.ts';
import { cancelYouTubeAuthorityPreparation } from '../iframe.ts';
import { initYouTubeNativeControlAuthority } from '../native-control-authority.ts';
import { stopYouTubeMode } from '../player.ts';
import { instrumentYouTubeStableControls } from '../native-control-origin.ts';
import { resetYouTubeModuleState, type YouTubePlayerInstance } from '../_state.ts';
import { guestRendezvousSync, resetYouTubeSyncState } from '../sync.ts';
import type { FakeYtPlayer } from './__helpers__/fake-yt-player.ts';
import { makeIframeLive } from './__helpers__/live-iframe.ts';
import {
  createFakeClockStarter,
  opNames,
  setUpStandardRig,
  type StandardRig,
} from './__helpers__/standard-start-harness.ts';

const platform = vi.hoisted(() => ({ android: false, ios: false }));
vi.mock('../../core/platform.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../core/platform.ts')>()),
  get IS_ANDROID() {
    return platform.android;
  },
  get IS_IOS() {
    return platform.ios;
  },
}));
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
  getClockCorrectionQuality: () => ({
    eligible: true,
    epoch: 0,
    offsetMs: 0,
    rttMs: 0,
    uncertaintyMs: 5,
    precisionMs: 5,
  }),
}));

const FIRST = '90000000-0000-4000-8000-000000000031' as QueueItemId;
const VIDEO = 'slowTrack01';
const startFakeClock = createFakeClockStarter(Date.UTC(2026, 11, 27, 0, 0, 0));
let rig: StandardRig;

beforeEach(async () => {
  startFakeClock();
  clearAllManagedTimers();
  resetState();
  bus.clear();
  vi.clearAllMocks();
  resetYouTubeModuleState();
  resetYouTubeSyncState();
  platform.android = false;
  platform.ios = false;
  document.body.innerHTML =
    '<div class="video-wrapper"><div id="youtube-player-container"><div id="youtube-player"></div></div></div>';
  rig = await setUpStandardRig({
    role: 'guest',
    sends: {
      broadcast: vi.mocked(broadcast),
      safeSend: vi.mocked(safeSend),
      sendToHost: vi.mocked(sendToHost),
    },
    roomCode: '100003',
    queueItemId: FIRST,
    videoId: VIDEO,
    nextQueueItemId: '90000000-0000-4000-8000-000000000032' as QueueItemId,
    nextVideoId: 'nextTrack01',
    hostPeerId: 'host-1',
    guestPeerId: 'guest-1',
  });
  rig.iframe().__duration = 600;
});

afterEach(() => {
  rig.dispose();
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

/** An iframe loads whole parts of this length, and lands at the start of one. */
const PART_SEC = 2;

/**
 * Every place the iframe does not hold has to load for `loadMs` before it plays,
 * and another such seek starts that over. Loading goes on while paused, and an
 * iframe that is paused in the middle of it stays BUFFERING. From a part it
 * holds, the iframe loads on as fast as it plays.
 */
function makeSlow(
  fake: FakeYtPlayer,
  loadMs: number,
  partSec = PART_SEC,
): { runDry: () => void; loads: () => number } {
  const { seekTo, playVideo, pauseVideo } = fake;
  let loading: ReturnType<typeof setTimeout> | undefined;
  let isWanted = fake.__state === 1;
  let held: { from: number; loadedAt: number } | null = null;
  let loads = 0;
  const heldEnd = () => (held ? held.from + partSec + (Date.now() - held.loadedAt) / 1000 : 0);
  const holds = (time: number) => held !== null && time >= held.from && time < heldEnd();
  // The real one answers null, too, while it holds nothing.
  fake.getVideoLoadedFraction = () => (held ? heldEnd() / fake.__duration : null);
  const answers = fake.playerInfo;
  if (answers) {
    // A live names a wrong end while it holds nothing.
    fake.playerInfo = {
      get progressState() {
        const offset = held?.from ?? fake.getCurrentTime();
        return { ...answers.progressState, offset, loaded: held ? heldEnd() - offset : offset };
      },
    };
  }
  const load = () => {
    clearTimeout(loading);
    loads++;
    held = null;
    loading = setTimeout(() => {
      loading = undefined;
      const from = Math.floor(fake.__currentTime / partSec) * partSec;
      held = { from, loadedAt: Date.now() };
      fake.__currentTime = from;
      if (isWanted) fake.__setState(1);
    }, loadMs);
  };
  fake.seekTo = (time, allowAhead) => {
    seekTo(time, allowAhead);
    if (holds(time)) return;
    if (fake.__state === 1) fake.__setState(3);
    load();
  };
  fake.playVideo = () => {
    isWanted = true;
    if (!loading) return playVideo();
    fake.__log.push({ op: 'playVideo', at: Date.now() });
    if (fake.__state !== 3) fake.__setState(3);
  };
  fake.pauseVideo = () => {
    isWanted = false;
    if (!loading || fake.__state !== 3) return pauseVideo();
    fake.__log.push({ op: 'pauseVideo', at: Date.now() });
  };
  return {
    runDry: () => {
      fake.__currentTime = fake.getCurrentTime();
      isWanted = true;
      fake.__setState(3);
      load();
    },
    loads: () => loads,
  };
}

/** Reports the host's position as its heartbeat does; `at(ms)` answers the state and position. */
function report(at: (atMs: number) => [state: number, time: number], isManual = false) {
  const [state, time] = at(rig.now());
  rig.deliver({
    type: MSG.YOUTUBE_SYNC,
    queueItemId: FIRST,
    time,
    state,
    subIndex: 0,
    videoId: VIDEO,
    hostClock: Date.now(),
    isManual,
  });
}

async function follow(untilMs: number, at: (atMs: number) => [state: number, time: number]) {
  while (rig.now() < untilMs) {
    report(at);
    await rig.advanceTo(rig.now() + 3_000);
  }
}

/** The host's command, as it sends one for a play, a pause or a seek. */
function command(state: number, time: number) {
  rig.deliver({
    type: MSG.YOUTUBE_STATE,
    queueItemId: FIRST,
    state,
    time,
    subIndex: 0,
    videoId: VIDEO,
    hostPlayAt: 0,
    hostClock: Date.now(),
  });
}

const START = 100;
const roomPlays = (atMs: number): [number, number] => [1, START + atMs / 1000];
/** How far this guest is from a room, in seconds. */
const behind = (at = roomPlays) => at(rig.now())[1] - rig.iframe().getCurrentTime();
/** The scripted iframe starts at once, earlier than the start delay the App expects of one. */
const EARLY_START_SEC = 0.5;
const isWithRoom = (at = roomPlays) =>
  rig.iframe().__state === 1 && Math.abs(behind(at)) < EARLY_START_SEC;

describe('a guest on a slow network', () => {
  it.each([3_500, 5_000, 7_000])(
    'comes back to the room when a place loads %i ms',
    async (loadMs) => {
      const fake = rig.iframe();
      await follow(12_000, roomPlays);
      expect(isWithRoom()).toBe(true);
      const network = makeSlow(fake, loadMs);
      network.runDry();
      await follow(45_000, roomPlays);
      const loads = network.loads();

      let withRoom = 0;
      for (let i = 0; i < 10; i++) {
        await follow(rig.now() + 3_000, roomPlays);
        if (isWithRoom()) withRoom++;
      }

      expect(withRoom).toBe(10);
      expect(network.loads()).toBe(loads);
    },
  );

  it.each([2_200, 3_000])(
    "is with the room after a host's seek and one wait when a place loads %i ms",
    async (loadMs) => {
      const fake = rig.iframe();
      await follow(12_000, roomPlays);
      const network = makeSlow(fake, loadMs);
      const soughtAt = rig.now();
      const plays = (atMs: number): [number, number] => [1, 401.3 + (atMs - soughtAt) / 1000];

      command(...plays(soughtAt));
      await rig.advanceTo(soughtAt + 2_000);
      report(plays, true);
      await rig.advanceTo(soughtAt + 8_000);
      expect(isWithRoom(plays)).toBe(true);

      await follow(soughtAt + 60_000, plays);
      expect(isWithRoom(plays)).toBe(true);
      // The seek itself, and the place ahead of the room.
      expect(network.loads()).toBe(2);
    },
  );

  it.each([4_000, 6_500, 9_000])(
    "is with a live's room after a host's seek and one wait when a place loads %i ms",
    async (loadMs) => {
      const fake = rig.iframe();
      makeIframeLive(fake, { ageSec: 108_000, rewindSec: 14_400 });
      await follow(12_000, (atMs) => [1, 107_900 + atMs / 1000]);
      const network = makeSlow(fake, loadMs, 5);
      const soughtAt = rig.now();
      const plays = (atMs: number): [number, number] => [1, 107_850 + (atMs - soughtAt) / 1000];

      command(...plays(soughtAt));
      await rig.advanceTo(soughtAt + 2_000);
      report(plays, true);
      await follow(soughtAt + 14_000, plays);
      expect(isWithRoom(plays)).toBe(true);

      await follow(soughtAt + 60_000, plays);
      expect(isWithRoom(plays)).toBe(true);
      expect(network.loads()).toBe(2);
    },
  );

  it('is only sent on as before when it loads the next place in time', async () => {
    const fake = rig.iframe();
    await follow(12_000, roomPlays);
    fake.seekTo(fake.getCurrentTime() - 8);
    const from = fake.__log.length;
    makeSlow(fake, 600);

    await follow(15_000, roomPlays);

    expect(opNames(fake, from)).toEqual(['seekTo', 'playVideo']);
  });

  it('stays paused when the host pauses while it waits ahead of the room', async () => {
    const fake = rig.iframe();
    await follow(12_000, roomPlays);
    makeSlow(fake, 3_500).runDry();
    while (fake.__state !== 2) await follow(rig.now() + 3_000, roomPlays);
    expect(behind()).toBeLessThan(-1);

    command(2, roomPlays(rig.now())[1]);
    await rig.advanceTo(rig.now() + SLOW_LOAD_MARGIN_MAX_SEC * 1000 + 5_000);

    expect(fake.__state).toBe(2);
  });

  it.each(['this guest', 'the host'])(
    'waits no longer than usual after a pause by %s in the middle of a load',
    async (who) => {
      const fake = rig.iframe();
      await follow(12_000, roomPlays);
      makeSlow(fake, 600);
      const soughtAt = rig.now();
      const plays = (atMs: number): [number, number] => [1, 401.3 + (atMs - soughtAt) / 1000];
      command(...plays(soughtAt));
      await rig.advanceTo(soughtAt + 250);
      expect(fake.__state).toBe(3);
      if (who === 'the host') command(2, plays(rig.now())[1]);
      else bus.emit('youtube:set-local-paused', true);
      await rig.advanceTo(soughtAt + 60_000);
      expect(fake.__state).toBe(3);

      const pressedAt = rig.now();
      report(plays);
      guestRendezvousSync({ releaseLocalPause: true });
      await rig.advanceTo(pressedAt + 2_000);

      expect(isWithRoom(plays)).toBe(true);
    },
  );

  it.each([
    ['this guest', () => bus.emit('youtube:set-local-paused', true)],
    ['the host', () => command(2, roomPlays(rig.now())[1])],
    ["the host's heartbeat", () => report((atMs) => [2, roomPlays(atMs)[1]])],
  ])('offers Play after a pause by %s that its video never reports', async (_who, pause) => {
    const fake = rig.iframe();
    await follow(12_000, roomPlays);
    makeSlow(fake, 5_000).runDry();
    expect(instrumentYouTubeStableControls(fake as unknown as YouTubePlayerInstance)).toBe(true);
    const shown = vi.fn();
    bus.on('ui:update-play-state', shown);

    pause();
    await rig.advanceTo(rig.now() + 1_000);

    expect(fake.__state).toBe(3);
    expect(getState('playback.activity')).toBe('paused');
    expect(shown.mock.calls).toEqual([[false]]);
  });

  it('stays paused by this guest when the video had just begun to play', async () => {
    const fake = rig.iframe();
    await follow(12_000, roomPlays);
    fake.pauseVideo = () => {
      // A slow phone hears late what the iframe did before the pause reached it.
      setTimeout(() => fake.__setState(1), 600);
      setTimeout(() => fake.__setState(2), 630);
    };
    initYouTubeNativeControlAuthority();
    fake.__setState(3);
    const rejoin = vi.fn();
    bus.on('playback:local-output-rejoin', rejoin);

    bus.emit('youtube:set-local-paused', true);
    await follow(rig.now() + 9_000, roomPlays);

    expect(rejoin).not.toHaveBeenCalled();
    expect(fake.__state).toBe(2);
    expect(getState('playback.activity')).toBe('paused');
  });

  it('leaves the video with the room on an iPhone, which keeps the iframe', async () => {
    platform.ios = true;
    const fake = rig.iframe();
    await follow(12_000, roomPlays);
    makeSlow(fake, 5_000).runDry();
    const { cueVideoById } = fake;
    fake.cueVideoById = (...args) => setTimeout(() => cueVideoById(...args), 150);
    expect(instrumentYouTubeStableControls(fake as unknown as YouTubePlayerInstance)).toBe(true);
    command(2, roomPlays(rig.now())[1]);
    await rig.advanceTo(rig.now() + 900);

    rig.deliver({ type: MSG.YOUTUBE_STOP, queueItemId: FIRST });
    await rig.advanceTo(rig.now() + 3_000);

    expect(getState('playback.mode')).toBeNull();
  });

  it('does not take the end of an ad for a load', async () => {
    const fake = rig.iframe();
    await follow(12_000, roomPlays);
    makeSlow(fake, 300);
    const { seekTo, getCurrentTime } = fake;
    const heldAt = fake.getCurrentTime();
    fake.getCurrentTime = () => heldAt;
    fake.seekTo = vi.fn();
    fake.__setState(1);
    await follow(24_000, roomPlays);
    report(roomPlays);
    await rig.advanceTo(26_000);
    Object.assign(fake, { seekTo, getCurrentTime });
    fake.__setState(3);
    fake.__currentTime = heldAt;
    fake.__setState(1);
    await rig.advanceTo(27_000);
    const from = fake.__log.length;

    await follow(36_000, roomPlays);

    // Sent on as before, not held far ahead of the room.
    expect(opNames(fake, from).slice(0, 2)).toEqual(['seekTo', 'playVideo']);
    expect(isWithRoom()).toBe(true);
  });

  it('is not held up in an ad, which plays on and ignores a seek', async () => {
    const fake = rig.iframe();
    await follow(12_000, roomPlays);
    makeSlow(fake, 3_500).runDry();
    await follow(45_000, roomPlays);
    const heldAt = fake.getCurrentTime();
    fake.getCurrentTime = () => heldAt;
    fake.__setState(1);
    const from = fake.__log.length;

    await follow(75_000, roomPlays);

    expect(opNames(fake, from)).not.toContain('pauseVideo');
  });

  it('on an Android phone comes back to the room, too', async () => {
    platform.android = true;
    const fake = rig.iframe();
    await follow(12_000, roomPlays);
    const network = makeSlow(fake, 4_000);
    network.runDry();
    await follow(48_000, roomPlays);

    expect(isWithRoom()).toBe(true);
    const loads = network.loads();
    await follow(75_000, roomPlays);
    expect(network.loads()).toBe(loads);
  });

  it('waits less far ahead near the end of the video', async () => {
    const fake = rig.iframe();
    fake.__duration = 160;
    await follow(12_000, roomPlays);
    makeSlow(fake, 5_000).runDry();
    const from = fake.__log.length;
    await follow(57_000, roomPlays);

    const sentTo = fake.__log
      .slice(from)
      .flatMap(({ op, args }) => (op === 'seekTo' ? args![0] : []));
    expect(Math.max(...(sentTo as number[]))).toBeLessThan(160);
  });

  it('waits in a live only as far ahead as its iframe has heard of', async () => {
    const fake = rig.iframe();
    const live = makeIframeLive(fake, { ageSec: 108_000, rewindSec: 14_400 });
    const roomAtPresent = (atMs: number): [number, number] => [1, 108_000 - 12 + atMs / 1000];
    await follow(12_000, roomAtPresent);
    makeSlow(fake, 3_500, 5).runDry();
    const from = fake.__log.length;
    await follow(45_000, roomAtPresent);

    for (const { op, args, at } of fake.__log.slice(from)) {
      if (op === 'seekTo') expect(args![0]).toBeLessThan(live.head() - (Date.now() - at) / 1000);
    }
    expect(isWithRoom(roomAtPresent)).toBe(true);
  });
});

describe('an alignment of a guest', () => {
  it.each(['a video', 'a live'])(
    'lands on its target in %s although a part loads from its start',
    async (kind) => {
      const fake = rig.iframe();
      const isLive = kind === 'a live';
      if (isLive) makeIframeLive(fake, { ageSec: 108_000, rewindSec: 14_400 });
      const start = isLive ? 107_900 : START;
      await follow(12_000, (atMs) => [1, start + atMs / 1000]);
      const network = makeSlow(fake, 600, isLive ? 5 : PART_SEC);
      const soughtAt = rig.now();
      const plays = (atMs: number): [number, number] => [
        1,
        start + 47.3 + (atMs - soughtAt) / 1000,
      ];
      const from = fake.__log.length;

      report(plays, true);
      await rig.advanceTo(soughtAt + 3_000);

      expect(opNames(fake, from)).toEqual(['pauseVideo', 'seekTo', 'seekTo', 'playVideo']);
      expect(network.loads()).toBe(1);
      expect(isWithRoom(plays)).toBe(true);
    },
  );

  it('leaves a small difference alone on a slow network until it holds enough', async () => {
    const fake = rig.iframe();
    await follow(12_000, roomPlays);
    makeSlow(fake, 3_500).runDry();
    await follow(45_000, roomPlays);
    expect(isWithRoom()).toBe(true);
    let heldSec = 2;
    fake.getVideoLoadedFraction = () => (fake.getCurrentTime() + heldSec) / fake.__duration;
    const later = (atMs: number): [number, number] => [1, START + 1 + atMs / 1000];
    const from = fake.__log.length;

    await follow(75_000, later);
    expect(opNames(fake, from)).toEqual([]);

    heldSec = 10;
    await follow(90_000, later);
    expect(opNames(fake, from)).toEqual(['pauseVideo', 'seekTo', 'playVideo']);
    expect(isWithRoom(later)).toBe(true);
  });

  it('waits only the usual margin of a slow network when it holds the place', async () => {
    const fake = rig.iframe();
    await follow(12_000, roomPlays);
    const network = makeSlow(fake, 3_500);
    network.runDry();
    await follow(45_000, roomPlays);
    expect(isWithRoom()).toBe(true);
    fake.getVideoLoadedFraction = () => (fake.getCurrentTime() + 20) / fake.__duration;
    const pressedAt = rig.now();
    const from = fake.__log.length;

    report(roomPlays, true);
    await rig.advanceTo(pressedAt + 1_600);

    expect(opNames(fake, from)).toEqual(['pauseVideo', 'seekTo', 'playVideo']);
  });
});

describe('a host that waits for data', () => {
  const STALLS_AT = 18_000;
  const STALLS_FOR = 14_000;
  const hostWaits = (atMs: number): [number, number] =>
    atMs < STALLS_AT || atMs >= STALLS_AT + STALLS_FOR
      ? [1, START + (atMs < STALLS_AT ? atMs : atMs - STALLS_FOR) / 1000]
      : [3, START + STALLS_AT / 1000];

  it('does not make its guests repeat the same seconds until it plays on', async () => {
    const fake = rig.iframe();
    await follow(STALLS_AT, hostWaits);
    const from = fake.__log.length;

    await follow(STALLS_AT + STALLS_FOR, hostWaits);
    expect(opNames(fake, from)).toEqual([]);
    expect(fake.__state).toBe(1);

    await follow(STALLS_AT + STALLS_FOR + 6_000, hostWaits);
    expect(opNames(fake, from)).toEqual(['seekTo']);
    expect(fake.getCurrentTime()).toBeCloseTo(hostWaits(rig.now())[1], 1);
  });
});
