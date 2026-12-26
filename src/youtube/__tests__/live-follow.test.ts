/**
 * @vitest-environment jsdom
 *
 * How a Standard room follows a running live: the real host and guest wiring
 * on a scripted iframe that plays past every length it reports (live-iframe.ts).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MSG } from '../../core/constants.ts';
import { bus } from '../../core/events.ts';
import { getState, resetState, setState } from '../../core/state.ts';
import { clearAllManagedTimers } from '../../core/timers.ts';
import { getStandardStartObservations } from '../../diagnostics/standard-start-observations.ts';
import { t } from '../../i18n/index.ts';
import { broadcast, safeSend, sendToHost } from '../../network/peer.ts';
import { seekTo } from '../../player/transport.ts';
import type { QueueItemId } from '../../types/index.ts';
import { showToast } from '../../ui/toast.ts';
import { cancelYouTubeAuthorityPreparation } from '../iframe.ts';
import { stopYouTubeMode } from '../player.ts';
import { resetYouTubeModuleState } from '../_state.ts';
import { guestRendezvousSync, resetYouTubeSyncState } from '../sync.ts';
import {
  YOUTUBE_LIVE_PRESENT_TOLERANCE_SEC,
  YOUTUBE_LIVE_SEGMENT_SEC,
  YOUTUBE_LIVE_START_BEHIND_HEAD_SEC,
} from '../constants.ts';
import {
  knowsYouTubeTimeline,
  limitYouTubeSeek,
  reachYouTubePosition,
  readYouTubeLiveTimeline,
  resolveYouTubeLiveStart,
} from '../live-start.ts';
import { makeIframeLive, type LiveIframeOptions } from './__helpers__/live-iframe.ts';
import {
  createFakeClockStarter,
  setUpStandardRig,
  type StandardRig,
} from './__helpers__/standard-start-harness.ts';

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
const RIGHT_LENGTH: LiveIframeOptions = { ageSec: 30 * HOUR, rewindSec: 4 * HOUR };
let LIVE = RIGHT_LENGTH;
const FIRST = '90000000-0000-4000-8000-000000000021' as QueueItemId;
const NEXT = '90000000-0000-4000-8000-000000000022' as QueueItemId;
const VIDEO = 'liveTrack01';
/** The furthest behind the broadcast that a room at its present stays, its newest part unheard of. */
const AT_PRESENT_SEC =
  YOUTUBE_LIVE_START_BEHIND_HEAD_SEC +
  YOUTUBE_LIVE_PRESENT_TOLERANCE_SEC +
  YOUTUBE_LIVE_SEGMENT_SEC;
const startFakeClock = createFakeClockStarter(Date.UTC(2026, 11, 26, 0, 0, 0));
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

async function setUp(role: 'host' | 'guest'): Promise<StandardRig> {
  rig = await setUpStandardRig({
    role,
    sends: {
      broadcast: vi.mocked(broadcast),
      safeSend: vi.mocked(safeSend),
      sendToHost: vi.mocked(sendToHost),
    },
    roomCode: '100002',
    queueItemId: FIRST,
    videoId: VIDEO,
    nextQueueItemId: NEXT,
    nextVideoId: 'nextTrack01',
    hostPeerId: 'host-1',
    guestPeerId: 'guest-1',
  });
  return rig;
}

const seeksSince = (current: StandardRig, from: number) =>
  current.iframe().__log.filter(({ op }) => op === 'seekTo').length - from;
const notices = () => vi.mocked(showToast).mock.calls.map(([message]) => message);

/** Real iframes name the live's length right, or an hour too long for as long as it plays. */
const LENGTHS = [
  ['a right length', RIGHT_LENGTH],
  ['a length an hour too long', { ...RIGHT_LENGTH, keepsWrongLength: true }],
] as const;

describe.each(LENGTHS)('a host whose iframe names %s plays past it', (_length, options) => {
  beforeEach(() => {
    LIVE = options;
  });

  it('goes on reporting where it plays, and stays on the track', async () => {
    const current = await setUp('host');
    const fake = current.iframe();
    makeIframeLive(fake, LIVE);
    bus.emit('youtube:toggle-play');
    await current.advanceTo(10_000);
    const seeks = seeksSince(current, 0);
    current.sent.length = 0;

    await current.advanceTo(70_000);

    const reports = current.sent.filter(({ frame }) => frame.type === MSG.YOUTUBE_SYNC);
    expect(reports.length).toBeGreaterThan(15);
    const [first, last] = [reports[0]!, reports.at(-1)!];
    expect((last.frame.time as number) - (first.frame.time as number)).toBeCloseTo(
      (last.at - first.at) / 1000,
      1,
    );
    expect(last.frame.time as number).toBeGreaterThan(fake.getDuration() - 4 * HOUR);
    expect(seeksSince(current, seeks)).toBe(0);
    expect(getState('playlist.currentQueueItemId')).toBe(FIRST);
    expect(fake.__state).toBe(1);
    expect(notices().filter((notice) => notice === t('youtube.live_sync_warning'))).toHaveLength(1);
  });

  it('goes to the next track when the broadcast ends', async () => {
    const current = await setUp('host');
    const fake = current.iframe();
    makeIframeLive(fake, LIVE);
    bus.emit('youtube:toggle-play');
    await current.advanceTo(30_000);
    const next = vi.fn();
    bus.on('playlist:next-track', next);
    await current.advanceTo(40_000);
    expect(next).not.toHaveBeenCalled();

    fake.__setState(0);
    await current.advanceTo(44_000);

    expect(next).toHaveBeenCalledOnce();
  });

  it('goes back and returns to the present from the right end of the bar', async () => {
    const current = await setUp('host');
    const fake = current.iframe();
    const live = makeIframeLive(fake, LIVE);
    bus.emit('youtube:toggle-play');
    await current.advanceTo(10_000);
    bus.emit('youtube:seek-to', live.head() - 300);
    await current.advanceTo(20_000);
    expect(live.head() - fake.getCurrentTime()).toBeGreaterThan(290);
    current.sent.length = 0;

    bus.emit('youtube:seek-to', live.head() + HOUR);
    await current.advanceTo(30_000);

    const behind = live.head() - fake.getCurrentTime();
    expect(behind).toBeGreaterThanOrEqual(YOUTUBE_LIVE_START_BEHIND_HEAD_SEC);
    expect(behind).toBeLessThan(AT_PRESENT_SEC);
    for (const { frame } of current.sent) {
      if (typeof frame.time === 'number') expect(frame.time).toBeLessThan(live.head());
    }
  });

  it.each([
    ['at the present after it was sent there', true, true],
    ['at the present after it was sent there, without a guest', true, false],
    ['where it was paused otherwise', false, true],
  ])('starts again %s, however long it rested', async (_case, sentToPresent, withGuest) => {
    const current = await setUp('host');
    if (!withGuest) setState('network.activeHostConnByPeerId', new Map());
    const fake = current.iframe();
    const live = makeIframeLive(fake, LIVE);
    bus.emit('youtube:toggle-play');
    await current.advanceTo(10_000);
    bus.emit('youtube:toggle-play');
    await current.advanceTo(70_000);
    const pausedAt = fake.getCurrentTime();
    // The iframe hears of nothing new, and the room's present goes on.
    expect(fake.playerInfo?.progressState?.seekableEnd).toBeLessThan(live.head() - 55);
    const present = readYouTubeLiveTimeline(fake)!.head;
    expect(live.head() - present).toBeGreaterThanOrEqual(YOUTUBE_LIVE_START_BEHIND_HEAD_SEC);
    expect(live.head() - present).toBeLessThan(AT_PRESENT_SEC);

    if (sentToPresent) bus.emit('youtube:seek-to', present);
    await current.advanceTo(90_000);
    expect(fake.__state).toBe(2);
    const barHeldAt = vi.fn();
    bus.on('ui:seek-reset', barHeldAt);
    bus.emit('youtube:toggle-play');
    // A shared start takes a moment. The bar waits for it at the present, not at its left end.
    const startsTogether = sentToPresent && withGuest;
    expect(barHeldAt).toHaveBeenCalledTimes(startsTogether ? 1 : 0);
    if (startsTogether) {
      expect(live.head() - barHeldAt.mock.lastCall![0]).toBeLessThan(AT_PRESENT_SEC);
    }
    await current.advanceTo(100_000);

    expect(fake.__state).toBe(1);
    const behind = live.head() - fake.getCurrentTime();
    if (sentToPresent) expect(behind).toBeLessThan(AT_PRESENT_SEC);
    else expect(fake.getCurrentTime()).toBeLessThan(pausedAt + 11);
    const said = current.sent.findLast(({ frame }) => frame.type === MSG.YOUTUBE_SYNC)!;
    expect(
      live.head() - (current.now() - said.at) / 1000 - (said.frame.time as number),
    ).toBeCloseTo(behind, 0);
  });

  it('keeps the right end of its bar at the present after a rest in which it went back', async () => {
    const current = await setUp('host');
    const live = makeIframeLive(current.iframe(), {
      ...LIVE,
      loadsAhead: true,
      hearsLateSec: 120,
    });
    bus.emit('youtube:toggle-play');
    await current.advanceTo(10_000);
    bus.emit('youtube:toggle-play');
    await current.advanceTo(20_000);
    bus.emit('youtube:seek-to', live.head() - 300);
    const bar = vi.fn();
    bus.on('ui:time-update', bar);
    await current.advanceTo(200_000);

    // The first part that the iframe names now is minutes old.
    bus.emit('youtube:toggle-play');
    await current.advanceTo(206_000);

    expect(current.iframe().__state).toBe(1);
    const { head } = bar.mock.lastCall![4] as { head: number };
    expect(live.head() - head).toBeLessThan(AT_PRESENT_SEC);
  });

  it.each([true, false])(
    'returns to the present from an old part that its iframe loaded long ago (guest: %s)',
    async (withGuest) => {
      const current = await setUp('host');
      if (!withGuest) setState('network.activeHostConnByPeerId', new Map());
      const fake = current.iframe();
      const live = makeIframeLive(fake, { ...LIVE, loadsAhead: true });
      bus.emit('youtube:toggle-play');
      await current.advanceTo(10_000);
      bus.emit('youtube:toggle-play');
      await current.advanceTo(70_000);
      bus.emit('youtube:toggle-play');
      await current.advanceTo(110_000);
      // The room goes on where it rested, and its iframe heard of nothing since.
      expect(live.head() - fake.getCurrentTime()).toBeGreaterThan(60);
      expect(fake.playerInfo?.progressState?.seekableEnd).toBeLessThan(live.head() - 35);
      const present = readYouTubeLiveTimeline(fake)!.head;
      expect(live.head() - present).toBeGreaterThanOrEqual(YOUTUBE_LIVE_START_BEHIND_HEAD_SEC);
      expect(live.head() - present).toBeLessThan(AT_PRESENT_SEC);

      bus.emit('youtube:seek-to', present);
      await current.advanceTo(122_000);

      expect(fake.__state).toBe(1);
      const behind = live.head() - fake.getCurrentTime();
      expect(behind).toBeGreaterThanOrEqual(YOUTUBE_LIVE_START_BEHIND_HEAD_SEC);
      expect(behind).toBeLessThan(AT_PRESENT_SEC);
      const said = current.sent.findLast(({ frame }) => frame.type === MSG.YOUTUBE_SYNC)!;
      expect(
        live.head() - (current.now() - said.at) / 1000 - (said.frame.time as number),
      ).toBeCloseTo(behind, 0);
      // It is there now: nothing sends the room anywhere else.
      const seeks = seeksSince(current, 0);
      await current.advanceTo(150_000);
      expect(seeksSince(current, seeks)).toBe(0);
    },
  );

  it.each([0.5, -0.5])(
    'keeps the room where it is at the present, with a speaker offset of %s s',
    async (offset) => {
      const current = await setUp('host');
      const fake = current.iframe();
      makeIframeLive(fake, LIVE);
      fake.getPlaylistIndex = () => -1;
      // The first edit of a session loads this; the scripted clock cannot wait for it.
      await import('../standard-host-manual-offset-runtime.ts');
      bus.emit('youtube:toggle-play');
      await current.advanceTo(10_000);
      bus.emit('youtube:set-coordinator-manual-offset', offset, 'committed');
      await current.advanceTo(16_000);
      const roomLead = () => fake.getCurrentTime() - offset - current.now() / 1000;
      const before = roomLead();

      for (const press of [1, 2, 3]) {
        bus.emit('youtube:seek-to', LIVE.ageSec + HOUR);
        await current.advanceTo(16_000 + press * 1_000);
      }
      await current.advanceTo(24_000);

      expect(getState('sync.youtubeCoordinatorAppliedOffset')).toBeCloseTo(offset, 1);
      expect(Math.abs(roomLead() - before)).toBeLessThan(0.3);
    },
  );

  /** Where the room and its guests were sent, in its own iframe and by a frame. */
  const placesAskedSince = (current: StandardRig, from: number) => [
    ...current
      .iframe()
      .__log.slice(from)
      .flatMap(({ op, args }) => (op === 'seekTo' ? [args![0] as number] : [])),
    ...current.sent.flatMap(({ frame }) => (typeof frame.time === 'number' ? [frame.time] : [])),
  ];

  it.each([
    ['rests', false],
    ['plays an old part that its iframe loaded long ago', true],
  ])(
    'goes to the present with Previous while it %s, never to its oldest part',
    async (_case, plays) => {
      const current = await setUp('host');
      const fake = current.iframe();
      const live = makeIframeLive(fake, { ...LIVE, loadsAhead: plays });
      bus.emit('youtube:toggle-play');
      await current.advanceTo(10_000);
      bus.emit('youtube:toggle-play');
      await current.advanceTo(45_000);
      if (plays) bus.emit('youtube:toggle-play');
      await current.advanceTo(65_000);
      const before = fake.getCurrentTime();
      const calls = fake.__log.length;
      current.sent.length = 0;

      const answered = vi.fn();
      bus.emit('youtube:try-prev-internal', answered);
      await current.advanceTo(77_000);

      expect(answered).toHaveBeenCalledExactlyOnceWith(true);
      expect(Math.min(...placesAskedSince(current, calls))).toBeGreaterThan(before - 1);
      expect(fake.__state).toBe(1);
      expect(live.head() - fake.getCurrentTime()).toBeLessThan(AT_PRESENT_SEC);
    },
  );

  it.each([0, 0.5, -0.5])(
    'names no old place to anybody when Play follows long after it was sent to the present (offset %s s)',
    async (offset) => {
      const current = await setUp('host');
      const fake = current.iframe();
      const live = makeIframeLive(fake, { ...LIVE, loadsAhead: true });
      fake.getPlaylistIndex = () => -1;
      await import('../standard-host-manual-offset-runtime.ts');
      bus.emit('youtube:toggle-play');
      await current.advanceTo(8_000);
      if (offset) bus.emit('youtube:set-coordinator-manual-offset', offset, 'committed');
      await current.advanceTo(16_000);
      bus.emit('youtube:toggle-play');
      await current.advanceTo(80_000);
      const before = fake.getCurrentTime();
      bus.emit('youtube:seek-to', readYouTubeLiveTimeline(fake)!.head);
      await current.advanceTo(100_000);
      const calls = fake.__log.length;
      current.sent.length = 0;

      bus.emit('youtube:toggle-play');
      await current.advanceTo(112_000);

      expect(Math.min(...placesAskedSince(current, calls))).toBeGreaterThan(before - 1);
      expect(fake.__state).toBe(1);
      expect(live.head() - fake.getCurrentTime()).toBeLessThan(AT_PRESENT_SEC);
    },
  );

  it('leaves a broadcast that does not rewind where its iframe plays it', async () => {
    const current = await setUp('host');
    const fake = current.iframe();
    makeIframeLive(fake, { ...LIVE, rewindSec: 0 });
    bus.emit('youtube:toggle-play');
    await current.advanceTo(10_000);
    const seeks = seeksSince(current, 0);

    await current.advanceTo(60_000);

    expect(seeksSince(current, seeks)).toBe(0);
    expect(fake.__state).toBe(1);
  });
});

describe.each(LENGTHS)('a guest whose iframe names %s follows a live', (_length, options) => {
  beforeEach(() => {
    LIVE = options;
  });

  /** Reports the host's position as its heartbeat does, `positionAt(ms since the start)`. */
  async function follow(
    current: StandardRig,
    untilMs: number,
    positionAt: (atMs: number) => number,
  ): Promise<void> {
    while (current.now() < untilMs) {
      current.deliver({
        type: MSG.YOUTUBE_SYNC,
        queueItemId: FIRST,
        time: positionAt(current.now()),
        state: 1,
        subIndex: 0,
        videoId: VIDEO,
        hostClock: Date.now(),
      });
      await current.advanceTo(current.now() + 3_000);
    }
  }

  it('for longer than its first length, without taking the host for one in an ad', async () => {
    const current = await setUp('guest');
    const fake = current.iframe();
    makeIframeLive(fake, LIVE);
    const start = LIVE.ageSec - 12;
    const hostPosition = (atMs: number) => start + atMs / 1000;
    await follow(current, 12_000, hostPosition);
    const seeks = seeksSince(current, 0);

    await follow(current, 90_000, hostPosition);

    expect(fake.__state).toBe(1);
    expect(seeksSince(current, seeks)).toBeLessThanOrEqual(1);
    expect(Math.abs(fake.getCurrentTime() - hostPosition(current.now()))).toBeLessThan(0.2);
    expect(notices()).not.toContain(t('toast.host_ad'));
    expect(notices().filter((notice) => notice === t('youtube.live_sync_warning'))).toHaveLength(1);
  });

  it('without learning a start delay for other videos from one that waited for its parts', async () => {
    const current = await setUp('guest');
    const fake = current.iframe();
    makeIframeLive(fake, LIVE);
    const { playVideo } = fake;
    fake.playVideo = () => void setTimeout(playVideo, 600);
    const learned = getState('youtube.guestPlayLatency');
    const hostPosition = (atMs: number) => LIVE.ageSec - 12 + atMs / 1000;
    await follow(current, 6_000, hostPosition);

    guestRendezvousSync();
    await follow(current, 15_000, hostPosition);

    expect(notices()).toContain(t('toast.yt_rendezvous_done'));
    expect(getState('youtube.guestPlayLatency')).toBe(learned);
    const reasons = getStandardStartObservations().playback.map(({ detail }) => detail.reason);
    expect(reasons).toContain('live');
  });

  it('and an administrator asks for a position as it is, for the host to limit', async () => {
    const current = await setUp('guest');
    makeIframeLive(current.iframe(), LIVE);
    await follow(current, 9_000, (atMs) => LIVE.ageSec - 12 + atMs / 1000);
    setState('network.isOperator', true);
    setState('network.standardRoomCapabilities', ['playback.control']);

    seekTo(LIVE.ageSec + HOUR);

    expect(sendToHost).toHaveBeenCalledWith({
      type: MSG.REQUEST_SEEK,
      time: LIVE.ageSec + HOUR,
      queueItemId: FIRST,
    });
  });

  it('a host that went back in it', async () => {
    const current = await setUp('guest');
    const fake = current.iframe();
    makeIframeLive(fake, LIVE);
    const hostPosition = (atMs: number) =>
      LIVE.ageSec - 12 + atMs / 1000 - (atMs >= 15_000 ? 300 : 0);

    await follow(current, 40_000, hostPosition);

    expect(Math.abs(fake.getCurrentTime() - hostPosition(current.now()))).toBeLessThan(0.2);
  });

  it.each([
    ['goes on at the present', 0],
    ['goes on where it rested', 62],
  ])('after a long rest of the room, when it %s', async (_case, behindSec) => {
    const current = await setUp('guest');
    const fake = current.iframe();
    makeIframeLive(fake, LIVE);
    const say = (state: 1 | 2, time: number) =>
      current.deliver({
        type: MSG.YOUTUBE_STATE,
        queueItemId: FIRST,
        state,
        time,
        subIndex: 0,
        videoId: VIDEO,
        hostPlayAt: 0,
        hostClock: Date.now(),
      });
    const present = (atMs: number) => LIVE.ageSec - 12 + atMs / 1000;
    await follow(current, 12_000, present);
    say(2, present(current.now()));
    await current.advanceTo(74_000);
    expect(fake.__state).toBe(2);

    const hostPosition = (atMs: number) => present(atMs) - behindSec;
    say(1, hostPosition(current.now()));
    await follow(current, 95_000, hostPosition);

    expect(fake.__state).toBe(1);
    expect(Math.abs(fake.getCurrentTime() - hostPosition(current.now()))).toBeLessThan(0.2);
    expect(notices()).not.toContain(t('toast.host_ad'));
  });

  it('keeps its place instead of seeking again and again for a part it does not hold', async () => {
    const current = await setUp('guest');
    const fake = current.iframe();
    makeIframeLive(fake, LIVE);
    await follow(current, 6_000, (atMs) => LIVE.ageSec - 12 + atMs / 1000);
    // The host goes to the head in the player itself, and its iframe is ahead of this one.
    const hostPosition = (atMs: number) => LIVE.ageSec + 8 + atMs / 1000;
    await follow(current, 12_000, hostPosition);
    const seeks = seeksSince(current, 0);

    await follow(current, 66_000, hostPosition);

    expect(seeksSince(current, seeks)).toBe(0);
    expect(fake.__state).toBe(1);
  });

  it('plays its own head of a broadcast that does not rewind', async () => {
    const current = await setUp('guest');
    const fake = current.iframe();
    makeIframeLive(fake, { ...LIVE, rewindSec: 0 });
    await follow(current, 6_000, (atMs) => LIVE.ageSec - 12 + atMs / 1000);
    const seeks = seeksSince(current, 0);

    await follow(current, 60_000, (atMs) => LIVE.ageSec - 12 + atMs / 1000);

    expect(seeksSince(current, seeks)).toBe(0);
    expect(fake.__state).toBe(1);
  });
});

/** What the real player answered on a public broadcast that had run for weeks. */
describe('a position in a live', () => {
  const player = (
    current: number,
    progress: { seekableEnd: number; duration?: number; allowSeeking?: boolean },
    isLive = true,
  ) => ({
    getVideoData: () => ({ video_id: VIDEO, isLive }),
    getCurrentTime: () => current,
    getDuration: () => 3_000,
    getPlayerState: () => 1,
    playerInfo: { progressState: { seekableStart: 1_000, ...progress } },
  });
  const atHead = player(4_998, { seekableEnd: 4_998, duration: 5_000 });
  const behind = player(4_700, { seekableEnd: 5_000, duration: 5_000 });
  const firstMoments = player(5_001, { seekableEnd: 5_001, duration: 8_600 });
  const fixed = player(5_001, { seekableEnd: 5_001, duration: 5_000, allowSeeking: false });

  it('starts ten seconds behind the newest part, or where it already is about there', () => {
    expect(resolveYouTubeLiveStart(atHead, 4_998)).toBe(4_990);
    expect(resolveYouTubeLiveStart(atHead, 4_994)).toBe(4_994);
    expect(resolveYouTubeLiveStart(atHead, 4_981)).toBe(4_981);
    expect(resolveYouTubeLiveStart(atHead, 4_979)).toBe(4_990);
    expect(resolveYouTubeLiveStart(atHead, 0)).toBe(4_990);
    expect(resolveYouTubeLiveStart(firstMoments, 5_001)).toBe(4_991);
    expect(resolveYouTubeLiveStart(fixed, 5_001)).toBe(5_001);
  });

  it('that somebody chooses stays inside what every device can play', () => {
    expect(limitYouTubeSeek(behind, 9_999)).toBe(4_990);
    expect(limitYouTubeSeek(behind, 4_800)).toBe(4_800);
    expect(limitYouTubeSeek(behind, 0)).toBe(1_000);
    expect(limitYouTubeSeek(atHead, 9_999)).toBe(4_998);
    expect(limitYouTubeSeek(fixed, 1_200)).toBe(5_001);
    const recording = player(100, { seekableEnd: 3_000 }, false);
    expect(limitYouTubeSeek(recording, 9_999)).toBe(2_999.9);
    expect(limitYouTubeSeek(recording, 3_000)).toBe(3_000);
  });

  it('that the room asks for is taken only when this iframe holds it', () => {
    expect(reachYouTubePosition(behind, 4_990)).toBe(4_990);
    expect(reachYouTubePosition(behind, 5_004)).toBe(5_000);
    expect(reachYouTubePosition(atHead, 5_004)).toBe(4_998);
    expect(reachYouTubePosition(fixed, 4_900)).toBe(5_001);
    // It does not say where its newest part ends, so the seek itself answers.
    expect(reachYouTubePosition(firstMoments, 5_010)).toBe(5_010);
    // Nor does this one, but it named one twelve seconds ago: two more can have come.
    const late = player(4_900, { seekableEnd: 5_000, duration: 8_600 });
    readYouTubeLiveTimeline(late);
    vi.setSystemTime(Date.now() + 12_000);
    late.getCurrentTime = () => 5_006;
    Object.assign(late.playerInfo.progressState, { seekableEnd: 5_006 });
    expect(reachYouTubePosition(late, 5_009)).toBe(5_009);
    expect(reachYouTubePosition(late, 5_011)).toBe(5_006);
  });

  it('is at the right end of the bar up to ten seconds late, and no later', () => {
    // As late as the real player got there: it heard of the newest part late, and landed early.
    expect(readYouTubeLiveTimeline(player(4_981, { seekableEnd: 5_000 }))).toEqual({
      start: 1_000,
      head: 4_981,
    });
    // Ten seconds back from there.
    expect(readYouTubeLiveTimeline(player(4_979, { seekableEnd: 5_000 }))?.head).toBe(4_990);
    // One that began seconds ago offers no other place yet.
    const young = player(1_007, { seekableEnd: 1_008 });
    expect(readYouTubeLiveTimeline(young)).toEqual({ start: 1_007, head: 1_007 });
  });

  it('goes on with the clock while the iframe hears of no new part', () => {
    const resting = player(4_900, { seekableEnd: 5_000, duration: 5_000 });
    const headAfter = (sec: number) => {
      vi.setSystemTime(Date.now() + sec * 1000);
      return readYouTubeLiveTimeline(resting)?.head;
    };
    expect(headAfter(0)).toBe(4_990);
    expect(headAfter(60)).toBe(5_050);
    expect(resolveYouTubeLiveStart(resting, 4_900)).toBeNull();
    // What the iframe names next counts, also when the broadcast had stood still.
    Object.assign(resting.playerInfo.progressState, { seekableEnd: 5_020, duration: 5_020 });
    expect(headAfter(0)).toBe(5_010);
    expect(resolveYouTubeLiveStart(resting, 4_900)).toBe(5_010);
    expect(headAfter(4)).toBe(5_014);
    // Unless it rested: the first part it names then can be an older one.
    resting.getPlayerState = () => 2;
    expect(headAfter(30)).toBe(5_044);
    resting.getPlayerState = () => 1;
    Object.assign(resting.playerInfo.progressState, { seekableEnd: 5_025, duration: 5_025 });
    expect(headAfter(0)).toBe(5_044);
    expect(resolveYouTubeLiveStart(resting, 4_900)).toBeNull();
    expect(headAfter(2)).toBe(5_046);
    Object.assign(resting.playerInfo.progressState, { seekableEnd: 5_040, duration: 5_040 });
    expect(headAfter(0)).toBe(5_030);
    // Another live in the same iframe has a head of its own.
    resting.getVideoData = () => ({ video_id: 'otherLive01', isLive: true });
    Object.assign(resting.playerInfo.progressState, { seekableEnd: 4_950, duration: 4_950 });
    expect(headAfter(0)).toBe(4_940);
    // One that plays at its head has named no part of its own yet.
    resting.getVideoData = () => ({ video_id: 'otherLive02', isLive: true });
    resting.getCurrentTime = () => 3_001;
    Object.assign(resting.playerInfo.progressState, { seekableEnd: 3_001, duration: 3_000 });
    expect(headAfter(0)).toBe(3_001);
  });

  it('can be placed as soon as the iframe knows its window', () => {
    expect(knowsYouTubeTimeline(atHead)).toBe(true);
    expect(knowsYouTubeTimeline(player(0, { seekableEnd: 0 }))).toBe(false);
  });
});
