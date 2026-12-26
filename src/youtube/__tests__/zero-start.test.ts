import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { YouTubeZeroStartPlatform } from '../../types/index.ts';
import {
  YouTubeZeroStartControllerForTests as YouTubeZeroStartController,
  getYouTubeZeroStartRelativeLeadForTests as getYouTubeZeroStartRelativeLead,
  type YouTubeZeroStartDependenciesForTests as YouTubeZeroStartDependencies,
  type YouTubeZeroStartPlayer,
  type YouTubeZeroStartWireMessage,
} from '../zero-start.ts';

type YouTubeZeroStartMediaAction = 'replace-media' | 'resident-reposition';
import { makeFakeYtPlayer, type FakeYtPlayer } from './__helpers__/fake-yt-player.ts';

const HOST_ID = '11111111-1111-4111-8111-111111111111';
const GUEST_ID = '22222222-2222-4222-8222-222222222222';
const SECOND_GUEST_ID = '44444444-4444-4444-8444-444444444444';
const QUEUE_ITEM_ID = '33333333-3333-4333-8333-333333333333';
const VIDEO_ID = 'M7lc1UVf-VE';

type Harness = {
  host: YouTubeZeroStartController;
  guest: YouTubeZeroStartController;
  hostPlayer: FakeYtPlayer;
  guestPlayer: FakeYtPlayer;
  hostOutbound: YouTubeZeroStartWireMessage[];
  guestOutbound: YouTubeZeroStartWireMessage[];
};

function dispatchToHost(
  controller: YouTubeZeroStartController,
  message: YouTubeZeroStartWireMessage,
): void {
  switch (message.type) {
    case 'youtube-zero-start-capability':
      controller.handleCapability(GUEST_ID, message);
      break;
    case 'youtube-zero-start-armed':
      controller.handleArmed(GUEST_ID, message);
      break;
    default:
      break;
  }
}

function dispatchToGuest(
  controller: YouTubeZeroStartController,
  message: YouTubeZeroStartWireMessage,
): void {
  switch (message.type) {
    case 'youtube-zero-start-prepare':
      controller.handlePrepare(HOST_ID, message);
      break;
    case 'youtube-zero-start-commit':
      controller.handleCommit(HOST_ID, message);
      break;
    case 'youtube-zero-start-abort':
      controller.handleAbort(HOST_ID, message);
      break;
    case 'youtube-zero-start-timeline':
      controller.handleTimeline(HOST_ID, message);
      break;
    default:
      break;
  }
}

function makeHarness(options?: {
  hostPlatform?: YouTubeZeroStartPlatform;
  guestPlatform?: YouTubeZeroStartPlatform;
  hostOffsetSec?: number;
  guestOffsetSec?: number;
  hostVolume?: number;
  guestVolume?: number;
  guestMuted?: boolean;
  hostVideoId?: string;
  guestVideoId?: string;
  hostMediaAction?: YouTubeZeroStartMediaAction | false;
  guestMediaAction?: YouTubeZeroStartMediaAction | false;
  advanceClock?: boolean;
  dropTimelineMessages?: boolean;
  guestArmedDelayMs?: number;
  guestPrepareDelayMs?: number;
  hostCommitDelayMs?: number;
  hostReleaseLatenessMs?: number;
  isGuestClockCalibrated?: () => boolean;
  getLiveGuestPeerIds?: () => string[];
  hostCanonicalTransform?: (position: number) => number;
  guestCanonicalTransform?: (position: number) => number;
  failHostCommitSend?: boolean;
  onHostFallbackRequired?: YouTubeZeroStartDependencies['onHostFallbackRequired'];
  onGuestFallbackRequired?: YouTubeZeroStartDependencies['onFallbackRequired'];
  getGuestPlayer?: (preparedPlayer: FakeYtPlayer) => FakeYtPlayer;
  onGuestLearnedTimelineLeadMs?: YouTubeZeroStartDependencies['onLearnedTimelineLeadMs'];
  onHostPhaseChange?: YouTubeZeroStartDependencies['onPhaseChange'];
  onHostPlaybackStarted?: YouTubeZeroStartDependencies['onPlaybackStarted'];
  onGuestPhaseChange?: YouTubeZeroStartDependencies['onPhaseChange'];
  guestDesiredAudioState?: { muted: boolean; volume?: number };
}): Harness {
  const hostOutbound: YouTubeZeroStartWireMessage[] = [];
  const guestOutbound: YouTubeZeroStartWireMessage[] = [];
  let host!: YouTubeZeroStartController;
  let guest!: YouTubeZeroStartController;

  const hostPlayer = makeFakeYtPlayer({
    __autoPlayOnLoad: true,
    __advanceClock: options?.advanceClock,
    __videoId: options?.hostVideoId,
    __volume: options?.hostVolume ?? 37,
    __muted: false,
  });
  const guestPlayer = makeFakeYtPlayer({
    __autoPlayOnLoad: true,
    __advanceClock: options?.advanceClock,
    __videoId: options?.guestVideoId,
    __volume: options?.guestVolume ?? 0,
    __muted: options?.guestMuted ?? true,
  });
  hostPlayer.__onStateChange = ({ data }) => host.handlePlayerStateChange(data);
  guestPlayer.__onStateChange = ({ data }) => guest.handlePlayerStateChange(data);

  const common = {
    isPlayerReady: () => true,
    isAudioUnlocked: () => true,
    isClockCalibrated: () => true,
    getHostNow: () => Date.now(),
    getClockOffsetMs: () => 0,
    createRunId: (sequence: number) => `run-${sequence}`,
  } satisfies Partial<YouTubeZeroStartDependencies>;

  // Mirror the player integration's boundary handling: preparation can only
  // seek within the media, while release later commits the offset that is
  // physically achievable at its canonical position.
  let hostAppliedOffsetSec = 0;
  let guestAppliedOffsetSec = 0;
  const localTarget = (canonical: number, offset: number): number =>
    Math.max(0, Math.min(300, canonical + offset));

  host = new YouTubeZeroStartController({
    ...common,
    scheduler: {
      set: (callback, delay) =>
        setTimeout(
          callback,
          delay +
            (host.getSnapshot().phase === 'scheduled' ? (options?.hostReleaseLatenessMs ?? 0) : 0),
        ),
      clear: (timer) => clearTimeout(timer),
    },
    getRole: () => 'host',
    getLocalPeerId: () => HOST_ID,
    getHostPeerId: () => null,
    getLiveGuestPeerIds: options?.getLiveGuestPeerIds ?? (() => [GUEST_ID]),
    getPlayer: () => hostPlayer as YouTubeZeroStartPlayer,
    getLocalPlatform: () => options?.hostPlatform ?? 'other',
    sendToPeer: (_peerId, message) => {
      hostOutbound.push(message);
      if (options?.failHostCommitSend && message.type === 'youtube-zero-start-commit') {
        return false;
      }
      if (options?.dropTimelineMessages && message.type === 'youtube-zero-start-timeline') {
        return true;
      }
      if (options?.guestPrepareDelayMs && message.type === 'youtube-zero-start-prepare') {
        setTimeout(() => dispatchToGuest(guest, message), options.guestPrepareDelayMs);
        return true;
      }
      if (options?.hostCommitDelayMs && message.type === 'youtube-zero-start-commit') {
        setTimeout(() => dispatchToGuest(guest, message), options.hostCommitDelayMs);
        return true;
      }
      dispatchToGuest(guest, message);
      return true;
    },
    sendToHost: () => false,
    onPrepareSelection: () => options?.hostMediaAction,
    onHostFallbackRequired: options?.onHostFallbackRequired,
    onPhaseChange: options?.onHostPhaseChange,
    onPlaybackStarted: (event) => {
      hostAppliedOffsetSec =
        event.localPositionSec !== null
          ? event.localPositionSec - event.canonicalPositionSec
          : hostAppliedOffsetSec + (options?.hostPlatform === 'android' ? 0.25 : 0);
      options?.onHostPlaybackStarted?.(event);
    },
    getLocalStartDelayMs: (canonical) =>
      Math.max(0, -(canonical + (options?.hostOffsetSec ?? 0))) * 1_000,
    resolveLocalTargetSec: (canonical) => {
      const target = localTarget(canonical, options?.hostOffsetSec ?? 0);
      hostAppliedOffsetSec = target - canonical;
      return target;
    },
    toCanonicalPositionSec:
      options?.hostCanonicalTransform ?? ((local) => Math.max(0, local - hostAppliedOffsetSec)),
  } as YouTubeZeroStartDependencies);

  guest = new YouTubeZeroStartController({
    ...common,
    getRole: () => 'guest',
    isClockCalibrated: options?.isGuestClockCalibrated ?? common.isClockCalibrated,
    getLocalPeerId: () => GUEST_ID,
    getHostPeerId: () => HOST_ID,
    getLiveGuestPeerIds: () => [],
    getPlayer: () =>
      (options?.getGuestPlayer?.(guestPlayer) ?? guestPlayer) as YouTubeZeroStartPlayer,
    getLocalPlatform: () => options?.guestPlatform ?? 'other',
    sendToPeer: () => false,
    sendToHost: (message) => {
      guestOutbound.push(message);
      if (options?.guestArmedDelayMs && message.type === 'youtube-zero-start-armed') {
        setTimeout(() => dispatchToHost(host, message), options.guestArmedDelayMs);
        return true;
      }
      dispatchToHost(host, message);
      return true;
    },
    onPrepareSelection: () => options?.guestMediaAction,
    onFallbackRequired: options?.onGuestFallbackRequired,
    onLearnedTimelineLeadMs: options?.onGuestLearnedTimelineLeadMs,
    onPhaseChange: options?.onGuestPhaseChange,
    getDesiredAudioState: options?.guestDesiredAudioState
      ? () => options.guestDesiredAudioState
      : undefined,
    getLocalStartDelayMs: (canonical) =>
      Math.max(0, -(canonical + (options?.guestOffsetSec ?? 0))) * 1_000,
    resolveLocalTargetSec: (canonical) => {
      const target = localTarget(canonical, options?.guestOffsetSec ?? 0);
      guestAppliedOffsetSec = target - canonical;
      return target;
    },
    toCanonicalPositionSec:
      options?.guestCanonicalTransform ?? ((local) => Math.max(0, local - guestAppliedOffsetSec)),
  } as YouTubeZeroStartDependencies);

  return { host, guest, hostPlayer, guestPlayer, hostOutbound, guestOutbound };
}

function latestTimeline(harness: Harness) {
  const message = [...harness.hostOutbound]
    .reverse()
    .find((frame) => frame.type === 'youtube-zero-start-timeline');
  if (!message) throw new Error('Expected a host timeline sample');
  return message;
}

describe('YouTubeZeroStartController', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-07-18T00:00:00.000Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('aborts the already-sent host PREPARE when local selection admission fails', () => {
    const harness = makeHarness({ hostMediaAction: false });
    harness.guest.advertiseCapability();
    expect(
      harness.host.beginHostTransition({
        queueItemId: QUEUE_ITEM_ID,
        videoId: VIDEO_ID,
        subIndex: null,
      }),
    ).toBe(false);
    expect(harness.hostOutbound.map((message) => message.type)).toEqual([
      'youtube-zero-start-prepare',
      'youtube-zero-start-abort',
    ]);
    expect(harness.host.getSnapshot().phase).toBe('idle');
    expect(harness.guest.getSnapshot().phase).toBe('idle');
    vi.advanceTimersByTime(1000);
    expect(harness.hostPlayer.__log.some((call) => call.op === 'loadVideoById')).toBe(false);
  });

  it('cleans the cancelled guest warm-up when its successor admission fails', () => {
    const options = {
      guestMediaAction: 'replace-media' as YouTubeZeroStartMediaAction | false,
      guestMuted: false,
      guestVolume: 62,
    };
    const harness = makeHarness(options);
    harness.guest.advertiseCapability();
    harness.host.beginHostTransition({
      queueItemId: QUEUE_ITEM_ID,
      videoId: VIDEO_ID,
      subIndex: null,
    });
    vi.advanceTimersByTime(1);
    expect(harness.guest.getSnapshot().phase).toBe('warming');
    expect(harness.guestPlayer.isMuted()).toBe(true);
    const prepare = harness.hostOutbound.find(
      (message) => message.type === 'youtube-zero-start-prepare',
    )!;
    options.guestMediaAction = false;
    expect(
      harness.guest.handlePrepare(HOST_ID, { ...prepare, sequence: 2, runId: 'rejected-2' }),
    ).toBe(false);
    expect(harness.guest.getSnapshot().phase).toBe('idle');
    expect(harness.guestPlayer.getPlayerState()).toBe(2);
    expect(harness.guestPlayer.isMuted()).toBe(false);
    expect(harness.guestPlayer.getVolume()).toBe(62);
    expect(harness.guest.handlePrepare(HOST_ID, prepare)).toBe(false);
  });

  it('requires runtime-aware v2 capability from every live guest', () => {
    const player = makeFakeYtPlayer();
    let liveGuests: string[] = [];
    const controller = new YouTubeZeroStartController({
      getRole: () => 'host',
      getLocalPeerId: () => HOST_ID,
      getHostPeerId: () => null,
      getLiveGuestPeerIds: () => liveGuests,
      getPlayer: () => player as YouTubeZeroStartPlayer,
      isPlayerReady: () => true,
      isAudioUnlocked: () => true,
      isClockCalibrated: () => true,
      getHostNow: () => Date.now(),
      getClockOffsetMs: () => 0,
      getLocalPlatform: () => 'other',
      sendToPeer: () => true,
      sendToHost: () => false,
    });

    expect(controller.canBeginHostTransition()).toBe(false);
    liveGuests = [GUEST_ID];
    expect(controller.canBeginHostTransition()).toBe(false);
    controller.handleCapability(GUEST_ID, {
      type: 'youtube-zero-start-capability',
      version: 2,
      platform: 'ios',
      ready: false,
    });
    expect(controller.canBeginHostTransition()).toBe(true);
    controller.handleCapability(GUEST_ID, {
      type: 'youtube-zero-start-capability',
      version: 2,
      platform: 'ios',
      ready: true,
    });
    expect(controller.canBeginHostTransition()).toBe(true);
  });

  it('arms the first PREPARE when a cold iOS guest becomes ready inside the bounded wait', () => {
    const player = makeFakeYtPlayer({ __autoPlayOnLoad: true, __muted: false, __volume: 71 });
    const outbound: YouTubeZeroStartWireMessage[] = [];
    let runtimeReady = false;
    let controller!: YouTubeZeroStartController;
    controller = new YouTubeZeroStartController({
      getRole: () => 'guest',
      getLocalPeerId: () => GUEST_ID,
      getHostPeerId: () => HOST_ID,
      getLiveGuestPeerIds: () => [],
      getPlayer: () => (runtimeReady ? (player as YouTubeZeroStartPlayer) : null),
      isPlayerReady: () => runtimeReady,
      isAudioUnlocked: () => runtimeReady,
      isClockCalibrated: () => runtimeReady,
      getHostNow: () => Date.now(),
      getClockOffsetMs: () => 0,
      getLocalPlatform: () => 'ios',
      sendToPeer: () => false,
      sendToHost: (message) => {
        outbound.push(message);
        return true;
      },
    });
    player.__onStateChange = ({ data }) => controller.handlePlayerStateChange(data);
    const prepareAtHost = Date.now();

    expect(
      controller.handlePrepare(HOST_ID, {
        type: 'youtube-zero-start-prepare',
        version: 1,
        runId: 'cold-first-run',
        sequence: 1,
        queueItemId: QUEUE_ITEM_ID,
        videoId: VIDEO_ID,
        subIndex: null,
        prepareAtHost,
        decisionAtHost: prepareAtHost + 2_300,
        startDeadlineAtHost: prepareAtHost + 3_000,
        hostPlatform: 'other',
      }),
    ).toBe(true);
    expect(controller.getSnapshot()).toMatchObject({ phase: 'waiting-ready' });

    vi.advanceTimersByTime(350);
    expect(outbound).toHaveLength(0);
    runtimeReady = true;
    vi.advanceTimersByTime(750);

    expect(outbound.find((message) => message.type === 'youtube-zero-start-armed')).toMatchObject({
      runId: 'cold-first-run',
      audioUnlocked: true,
      platform: 'ios',
    });
    expect(controller.getSnapshot()).toMatchObject({ phase: 'armed' });
    expect(player.isMuted()).toBe(false);
    expect(player.getVolume()).toBe(71);
  });

  // An iframe that takes every seekTo but never reaches the target: the
  // settle loop polls every 80 ms, and every sixth unsettled poll pauses and,
  // one pause-seek gap later, seeks again.
  it('pauses and seeks again on every sixth unsettled settle poll', () => {
    const player = makeFakeYtPlayer({ __autoPlayOnLoad: true, __advanceClock: true });
    player.seekTo = (seconds, allowSeekAhead) => {
      player.__log.push({ op: 'seekTo', args: [seconds, allowSeekAhead], at: Date.now() });
    };
    let controller!: YouTubeZeroStartController;
    controller = new YouTubeZeroStartController({
      getRole: () => 'guest',
      getLocalPeerId: () => GUEST_ID,
      getHostPeerId: () => HOST_ID,
      getLiveGuestPeerIds: () => [],
      getPlayer: () => player as YouTubeZeroStartPlayer,
      isPlayerReady: () => true,
      isAudioUnlocked: () => true,
      isClockCalibrated: () => true,
      getHostNow: () => Date.now(),
      getClockOffsetMs: () => 0,
      getLocalPlatform: () => 'other',
      sendToPeer: () => false,
      sendToHost: () => true,
    });
    player.__onStateChange = ({ data }) => controller.handlePlayerStateChange(data);
    const prepareAtHost = Date.now();
    expect(
      controller.handlePrepare(HOST_ID, {
        type: 'youtube-zero-start-prepare',
        version: 1,
        runId: 'unsettled-run',
        sequence: 1,
        queueItemId: QUEUE_ITEM_ID,
        videoId: VIDEO_ID,
        subIndex: null,
        prepareAtHost,
        decisionAtHost: prepareAtHost + 2_300,
        startDeadlineAtHost: prepareAtHost + 3_000,
        hostPlatform: 'other',
      }),
    ).toBe(true);

    vi.advanceTimersByTime(2_500);

    const at = (op: string): number[] =>
      player.__log.filter((call) => call.op === op).map((call) => call.at - prepareAtHost);
    // The warm-up pause at +260, then polls from +420: the 6th, 12th, 18th
    // and 24th pause and seek 80 ms later.
    expect(at('pauseVideo')).toEqual([260, 820, 1300, 1780, 2260]);
    expect(at('seekTo')).toEqual([340, 900, 1380, 1860, 2340]);
    expect(controller.getSnapshot().phase).toBe('settling');
  });

  it('does not adopt transient player hard mute when desired audio state is unmuted', () => {
    const harness = makeHarness({
      guestVolume: 65,
      guestMuted: true,
      guestDesiredAudioState: { muted: false, volume: 80 },
    });
    expect(harness.guest.advertiseCapability()).toBe(true);
    expect(harness.host.canBeginHostTransition()).toBe(true);

    expect(
      harness.host.beginHostTransition({
        queueItemId: QUEUE_ITEM_ID,
        videoId: VIDEO_ID,
        subIndex: null,
      }),
    ).toBe(true);

    vi.advanceTimersByTime(620);

    const commit = harness.hostOutbound.find(
      (message) => message.type === 'youtube-zero-start-commit',
    );
    expect(commit).toMatchObject({
      reason: 'all-ready',
      cohort: [HOST_ID, GUEST_ID],
    });
    expect(harness.guestPlayer.getVolume()).toBe(80);
    expect(harness.guestPlayer.isMuted()).toBe(false);

    vi.advanceTimersByTime(700);
    expect(harness.guestPlayer.isMuted()).toBe(false);
  });

  it('starts at the app volume, not at the one the iframe still reports', () => {
    const harness = makeHarness({
      guestVolume: 100,
      guestMuted: false,
      guestDesiredAudioState: { muted: false, volume: 30 },
    });
    harness.guest.advertiseCapability();
    expect(
      harness.host.beginHostTransition({
        queueItemId: QUEUE_ITEM_ID,
        videoId: VIDEO_ID,
        subIndex: null,
      }),
    ).toBe(true);

    vi.advanceTimersByTime(1_320);

    expect(harness.guestPlayer.getVolume()).toBe(30);
    expect(harness.guestPlayer.isMuted()).toBe(false);
  });

  it('respects desired audio state when explicitly muted', () => {
    const harness = makeHarness({
      guestVolume: 65,
      guestMuted: false,
      guestDesiredAudioState: { muted: true, volume: 0 },
    });
    expect(harness.guest.advertiseCapability()).toBe(true);
    expect(harness.host.canBeginHostTransition()).toBe(true);

    expect(
      harness.host.beginHostTransition({
        queueItemId: QUEUE_ITEM_ID,
        videoId: VIDEO_ID,
        subIndex: null,
      }),
    ).toBe(true);

    vi.advanceTimersByTime(620);

    const commit = harness.hostOutbound.find(
      (message) => message.type === 'youtube-zero-start-commit',
    );
    expect(commit).toMatchObject({
      reason: 'all-ready',
      cohort: [HOST_ID, GUEST_ID],
    });
    expect(harness.guestPlayer.isMuted()).toBe(true);

    vi.advanceTimersByTime(700);
    expect(harness.guestPlayer.isMuted()).toBe(true);
  });

  it('unmutes on release when Sequence 2 supersedes Sequence 1 while warming under hard mute', () => {
    const harness = makeHarness({
      guestVolume: 65,
      guestMuted: false,
      guestDesiredAudioState: { muted: false, volume: 80 },
    });
    expect(harness.guest.advertiseCapability()).toBe(true);

    const prepareAtHost1 = Date.now();
    expect(
      harness.guest.handlePrepare(HOST_ID, {
        type: 'youtube-zero-start-prepare',
        version: 1,
        runId: 'run-seq-1',
        sequence: 1,
        queueItemId: QUEUE_ITEM_ID,
        videoId: VIDEO_ID,
        subIndex: null,
        prepareAtHost: prepareAtHost1,
        decisionAtHost: prepareAtHost1 + 2_300,
        startDeadlineAtHost: prepareAtHost1 + 3_000,
        hostPlatform: 'other',
      }),
    ).toBe(true);

    // Run 1 enters muting/warming -> player is hard muted
    vi.advanceTimersByTime(20);
    expect(harness.guestPlayer.isMuted()).toBe(true);
    expect(harness.guest.getSnapshot()?.phase).toBe('warming');

    // While Run 1 is still warming under hard mute, Sequence 2 PREPARE arrives!
    const prepareAtHost2 = Date.now() + 50;
    expect(
      harness.guest.handlePrepare(HOST_ID, {
        type: 'youtube-zero-start-prepare',
        version: 1,
        runId: 'run-seq-2',
        sequence: 2,
        queueItemId: QUEUE_ITEM_ID,
        videoId: 'SECOND_VIDEO_ID',
        subIndex: null,
        prepareAtHost: prepareAtHost2,
        decisionAtHost: prepareAtHost2 + 2_300,
        startDeadlineAtHost: prepareAtHost2 + 3_000,
        hostPlatform: 'other',
      }),
    ).toBe(true);

    // Run 2 takes over player state, warms and arms
    vi.advanceTimersByTime(620);
    expect(harness.guest.getSnapshot()).toMatchObject({
      runId: 'run-seq-2',
      phase: 'armed',
    });
    expect(harness.guestPlayer.getVolume()).toBe(80);
    expect(harness.guestPlayer.isMuted()).toBe(false);

    // Host commits Sequence 2
    harness.guest.handleCommit(HOST_ID, {
      type: 'youtube-zero-start-commit',
      version: 1,
      runId: 'run-seq-2',
      sequence: 2,
      queueItemId: QUEUE_ITEM_ID,
      videoId: 'SECOND_VIDEO_ID',
      startAtHost: prepareAtHost2 + 2_500,
      reason: 'all-ready',
      cohort: [HOST_ID, GUEST_ID],
    });

    vi.advanceTimersByTime(2_500);
    harness.guestPlayer.__state = 1;
    harness.guest.handlePlayerStateChange(1);
    expect(harness.guest.getSnapshot()?.phase).toBe('playing');
    expect(harness.guestPlayer.isMuted()).toBe(false);
  });

  it('does not re-unmute during 80ms verification if user intentionally muted after entering playing', () => {
    const guestDesiredAudioState = { muted: false, volume: 80 };
    const harness = makeHarness({
      guestVolume: 80,
      guestMuted: false,
      guestDesiredAudioState,
    });
    expect(harness.guest.advertiseCapability()).toBe(true);

    const prepareAtHost = Date.now();
    expect(
      harness.guest.handlePrepare(HOST_ID, {
        type: 'youtube-zero-start-prepare',
        version: 1,
        runId: 'run-user-mute-race',
        sequence: 1,
        queueItemId: QUEUE_ITEM_ID,
        videoId: VIDEO_ID,
        subIndex: null,
        prepareAtHost,
        decisionAtHost: prepareAtHost + 2_300,
        startDeadlineAtHost: prepareAtHost + 3_000,
        hostPlatform: 'other',
      }),
    ).toBe(true);

    vi.advanceTimersByTime(620);
    expect(harness.guest.getSnapshot()?.phase).toBe('armed');

    harness.guest.handleCommit(HOST_ID, {
      type: 'youtube-zero-start-commit',
      version: 1,
      runId: 'run-user-mute-race',
      sequence: 1,
      queueItemId: QUEUE_ITEM_ID,
      videoId: VIDEO_ID,
      startAtHost: prepareAtHost + 2_500,
      reason: 'all-ready',
      cohort: [HOST_ID, GUEST_ID],
    });

    vi.advanceTimersByTime(2_500);
    harness.guestPlayer.__state = 1;
    harness.guest.handlePlayerStateChange(1);
    expect(harness.guest.getSnapshot()?.phase).toBe('playing');
    expect(harness.guestPlayer.isMuted()).toBe(false);

    // At t = 30ms after entering playing, user deliberately mutes the player
    vi.advanceTimersByTime(30);
    guestDesiredAudioState.muted = true;
    harness.guestPlayer.mute();
    expect(harness.guestPlayer.isMuted()).toBe(true);

    // Advance past the 80ms post-release verification window
    vi.advanceTimersByTime(60);

    // The player must remain muted and NOT be forcibly unmuted by the 80ms verification
    expect(harness.guestPlayer.isMuted()).toBe(true);
  });

  it('propagates desired audio intent to fallback when runtime readiness is unready', () => {
    const player = makeFakeYtPlayer({ __muted: true, __volume: 23 });
    const fallback = vi.fn();
    const controller = new YouTubeZeroStartController({
      getRole: () => 'guest',
      getLocalPeerId: () => GUEST_ID,
      getHostPeerId: () => HOST_ID,
      getLiveGuestPeerIds: () => [],
      getPlayer: () => player as YouTubeZeroStartPlayer,
      isPlayerReady: () => false,
      isAudioUnlocked: () => false,
      isClockCalibrated: () => true,
      getHostNow: () => Date.now(),
      getClockOffsetMs: () => 0,
      getLocalPlatform: () => 'other',
      getDesiredAudioState: () => ({ muted: false, volume: 77 }),
      sendToPeer: () => false,
      sendToHost: () => true,
      onFallbackRequired: fallback,
    });
    const prepareAtHost = Date.now();

    expect(
      controller.handlePrepare(HOST_ID, {
        type: 'youtube-zero-start-prepare',
        version: 1,
        runId: 'cold-unready-run',
        sequence: 1,
        queueItemId: QUEUE_ITEM_ID,
        videoId: VIDEO_ID,
        subIndex: null,
        prepareAtHost,
        decisionAtHost: prepareAtHost + 2_300,
        startDeadlineAtHost: prepareAtHost + 3_000,
        hostPlatform: 'other',
      }),
    ).toBe(true);
    expect(controller.getSnapshot()).toMatchObject({ phase: 'waiting-ready' });

    controller.handleCommit(HOST_ID, {
      type: 'youtube-zero-start-commit',
      version: 1,
      runId: 'cold-unready-run',
      sequence: 1,
      queueItemId: QUEUE_ITEM_ID,
      videoId: VIDEO_ID,
      startAtHost: prepareAtHost + 2_500,
      reason: 'guest-timeout',
      cohort: [HOST_ID],
    });

    expect(fallback).toHaveBeenCalledWith(
      expect.objectContaining({
        runId: 'cold-unready-run',
        desiredMuted: false,
        desiredVolume: 77,
      }),
    );
  });

  it('does not mutate a late player when a waiting-ready guest falls back', () => {
    const player = makeFakeYtPlayer({ __muted: true, __volume: 23 });
    const fallback = vi.fn();
    let playerVisible = false;
    const controller = new YouTubeZeroStartController({
      getRole: () => 'guest',
      getLocalPeerId: () => GUEST_ID,
      getHostPeerId: () => HOST_ID,
      getLiveGuestPeerIds: () => [],
      getPlayer: () => (playerVisible ? (player as YouTubeZeroStartPlayer) : null),
      isPlayerReady: () => playerVisible,
      isAudioUnlocked: () => false,
      isClockCalibrated: () => true,
      getHostNow: () => Date.now(),
      getClockOffsetMs: () => 0,
      getLocalPlatform: () => 'ios',
      sendToPeer: () => false,
      sendToHost: () => true,
      onFallbackRequired: fallback,
    });
    const prepareAtHost = Date.now();

    expect(
      controller.handlePrepare(HOST_ID, {
        type: 'youtube-zero-start-prepare',
        version: 1,
        runId: 'cold-late-player-run',
        sequence: 1,
        queueItemId: QUEUE_ITEM_ID,
        videoId: VIDEO_ID,
        subIndex: null,
        prepareAtHost,
        decisionAtHost: prepareAtHost + 2_300,
        startDeadlineAtHost: prepareAtHost + 3_000,
        hostPlatform: 'other',
      }),
    ).toBe(true);
    expect(controller.getSnapshot()).toMatchObject({ phase: 'waiting-ready' });

    // WebKit may expose the persistent iframe before its gesture gate opens.
    // The waiting run has not captured or controlled it, so cohort exclusion
    // must hand off without pausing it or rewriting the user's audio state.
    playerVisible = true;
    vi.advanceTimersByTime(100);
    expect(
      controller.handleCommit(HOST_ID, {
        type: 'youtube-zero-start-commit',
        version: 1,
        runId: 'cold-late-player-run',
        sequence: 1,
        queueItemId: QUEUE_ITEM_ID,
        videoId: VIDEO_ID,
        startAtHost: prepareAtHost + 3_000,
        reason: 'guest-timeout',
        cohort: [HOST_ID],
      }),
    ).toBe(true);

    expect(fallback).toHaveBeenCalledOnce();
    expect(fallback).toHaveBeenCalledWith(
      expect.objectContaining({
        desiredMuted: null,
        desiredVolume: null,
        targetLoadIssued: false,
      }),
    );
    expect(player.__log).toEqual([]);
    expect(player.isMuted()).toBe(true);
    expect(player.getVolume()).toBe(23);
  });

  it('advertises and deduplicates runtime readiness across cold and ready states', () => {
    const player = makeFakeYtPlayer();
    const outbound: YouTubeZeroStartWireMessage[] = [];
    let playerReady = false;
    let audioUnlocked = false;
    let clockCalibrated = false;
    const controller = new YouTubeZeroStartController({
      getRole: () => 'guest',
      getLocalPeerId: () => GUEST_ID,
      getHostPeerId: () => HOST_ID,
      getLiveGuestPeerIds: () => [],
      getPlayer: () => (playerReady ? (player as YouTubeZeroStartPlayer) : null),
      isPlayerReady: () => playerReady,
      isAudioUnlocked: () => audioUnlocked,
      isClockCalibrated: () => clockCalibrated,
      getHostNow: () => Date.now(),
      getClockOffsetMs: () => 0,
      getLocalPlatform: () => 'ios',
      sendToPeer: () => false,
      sendToHost: (message) => {
        outbound.push(message);
        return true;
      },
    });

    expect(controller.advertiseCapability()).toBe(true);
    expect(outbound).toEqual([
      {
        type: 'youtube-zero-start-capability',
        version: 2,
        platform: 'ios',
        ready: false,
      },
    ]);

    playerReady = true;
    audioUnlocked = true;
    expect(controller.advertiseCapability()).toBe(true);
    expect(outbound).toHaveLength(1);

    clockCalibrated = true;
    expect(controller.advertiseCapability()).toBe(true);
    expect(controller.advertiseCapability()).toBe(true);
    expect(outbound.at(-1)).toMatchObject({ version: 2, ready: true });
    expect(outbound).toHaveLength(2);

    playerReady = false;
    expect(controller.advertiseCapability()).toBe(true);
    expect(outbound.at(-1)).toMatchObject({ version: 2, ready: false });
    expect(outbound).toHaveLength(3);
  });

  it('hard-mutes before load, restores intentional audio state, and releases an all-ready cohort together', () => {
    const onHostPhaseChange = vi.fn();
    const onGuestPhaseChange = vi.fn();
    const harness = makeHarness({
      guestOffsetSec: 0.25,
      guestVolume: 0,
      guestMuted: true,
      onHostPhaseChange,
      onGuestPhaseChange,
    });
    expect(harness.guest.advertiseCapability()).toBe(true);
    expect(harness.host.canBeginHostTransition()).toBe(true);

    expect(
      harness.host.beginHostTransition({
        queueItemId: QUEUE_ITEM_ID,
        videoId: VIDEO_ID,
        subIndex: null,
      }),
    ).toBe(true);

    vi.advanceTimersByTime(620);

    const commit = harness.hostOutbound.find(
      (message) => message.type === 'youtube-zero-start-commit',
    );
    expect(commit).toMatchObject({
      reason: 'all-ready',
      cohort: [HOST_ID, GUEST_ID],
      startAtHost: Date.now() + 700,
    });
    expect(harness.hostPlayer.getVolume()).toBe(37);
    expect(harness.hostPlayer.isMuted()).toBe(false);
    expect(harness.guestPlayer.getVolume()).toBe(0);
    expect(harness.guestPlayer.isMuted()).toBe(true);
    expect(harness.guestPlayer.__log.find((call) => call.op === 'loadVideoById')?.args).toEqual([
      VIDEO_ID,
      0.25,
    ]);
    expect(harness.guestPlayer.__log.find((call) => call.op === 'seekTo')?.args).toEqual([
      0.25,
      true,
    ]);

    vi.advanceTimersByTime(700);
    const hostPlay = [...harness.hostPlayer.__log]
      .reverse()
      .find((call) => call.op === 'playVideo');
    const guestPlay = [...harness.guestPlayer.__log]
      .reverse()
      .find((call) => call.op === 'playVideo');
    expect(hostPlay?.at).toBe(guestPlay?.at);
    expect(harness.host.getSnapshot().phase).toBe('playing');
    expect(harness.guest.getSnapshot().phase).toBe('playing');
    expect(harness.host.isInFlight()).toBe(false);
    expect(harness.guest.isInFlight()).toBe(false);
    expect(harness.host.isProtocolActive()).toBe(true);
    expect(harness.guest.isProtocolActive()).toBe(true);
    expect(onHostPhaseChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ phase: 'playing', inFlight: false }),
    );
    expect(onGuestPhaseChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ phase: 'playing', inFlight: false }),
    );

    vi.advanceTimersByTime(2_750);
    expect(harness.host.isProtocolActive()).toBe(false);
    expect(harness.guest.isProtocolActive()).toBe(false);
    expect(harness.host.getSnapshot().phase).toBe('idle');
    expect(harness.guest.getSnapshot().phase).toBe('idle');
    expect(onHostPhaseChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ phase: 'idle', inFlight: false }),
    );
    expect(onGuestPhaseChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ phase: 'idle', inFlight: false }),
    );
  });

  it('repositions resident host and guest media without loading or cueing the iframe again', () => {
    const harness = makeHarness({
      hostVideoId: VIDEO_ID,
      guestVideoId: VIDEO_ID,
      hostMediaAction: 'resident-reposition',
      guestMediaAction: 'resident-reposition',
    });
    expect(harness.guest.advertiseCapability()).toBe(true);

    expect(
      harness.host.beginHostTransition({
        queueItemId: QUEUE_ITEM_ID,
        videoId: VIDEO_ID,
        subIndex: null,
      }),
    ).toBe(true);
    vi.advanceTimersByTime(620);

    for (const [controller, player] of [
      [harness.host, harness.hostPlayer],
      [harness.guest, harness.guestPlayer],
    ] as const) {
      expect(controller.getSnapshot()).toMatchObject({
        phase: 'scheduled',
        mediaAction: 'resident-reposition',
      });
      expect(player.__log.filter((call) => call.op === 'loadVideoById')).toHaveLength(0);
      expect(player.__log.filter((call) => call.op === 'cueVideoById')).toHaveLength(0);
      expect(player.__log.some((call) => call.op === 'playVideo')).toBe(true);
      expect(player.__log.some((call) => call.op === 'pauseVideo')).toBe(true);
      expect(player.__log.some((call) => call.op === 'seekTo')).toBe(true);
    }

    vi.advanceTimersByTime(700);
    expect(harness.host.getSnapshot().phase).toBe('playing');
    expect(harness.guest.getSnapshot().phase).toBe('playing');
  });

  it('repositions resident host and guest media when already in ended state', () => {
    const harness = makeHarness({
      hostVideoId: VIDEO_ID,
      guestVideoId: VIDEO_ID,
      hostMediaAction: 'resident-reposition',
      guestMediaAction: 'resident-reposition',
    });
    // Simulate both players naturally reaching the end of the previous track
    harness.hostPlayer.__state = 0;
    harness.hostPlayer.__currentTime = 300;
    harness.hostPlayer.__duration = 300;
    harness.guestPlayer.__state = 0;
    harness.guestPlayer.__currentTime = 300;
    harness.guestPlayer.__duration = 300;

    expect(harness.guest.advertiseCapability()).toBe(true);

    expect(
      harness.host.beginHostTransition({
        queueItemId: QUEUE_ITEM_ID,
        videoId: VIDEO_ID,
        subIndex: null,
      }),
    ).toBe(true);
    vi.advanceTimersByTime(620);

    for (const [controller, player] of [
      [harness.host, harness.hostPlayer],
      [harness.guest, harness.guestPlayer],
    ] as const) {
      expect(controller.getSnapshot()).toMatchObject({
        phase: 'scheduled',
        mediaAction: 'resident-reposition',
      });
      expect(player.__log.filter((call) => call.op === 'loadVideoById')).toHaveLength(0);
      expect(player.__log.filter((call) => call.op === 'cueVideoById')).toHaveLength(0);
      expect(player.__log.some((call) => call.op === 'playVideo')).toBe(true);
      expect(player.__log.some((call) => call.op === 'pauseVideo')).toBe(true);
      expect(player.__log.some((call) => call.op === 'seekTo')).toBe(true);
      const firstSeekIdx = player.__log.findIndex((call) => call.op === 'seekTo');
      const firstPlayIdx = player.__log.findIndex((call) => call.op === 'playVideo');
      expect(firstSeekIdx).toBeGreaterThanOrEqual(0);
      expect(firstPlayIdx).toBeGreaterThan(firstSeekIdx);
    }

    vi.advanceTimersByTime(700);
    expect(harness.host.getSnapshot().phase).toBe('playing');
    expect(harness.guest.getSnapshot().phase).toBe('playing');
  });

  it('degrades to replace-media loadVideoById when seekTo fails on ended resident player', () => {
    const harness = makeHarness({
      hostVideoId: VIDEO_ID,
      guestVideoId: VIDEO_ID,
      hostMediaAction: 'resident-reposition',
      guestMediaAction: 'resident-reposition',
    });
    harness.hostPlayer.__state = 0;
    harness.hostPlayer.__currentTime = 300;
    let seekAttempts = 0;
    const origSeekTo = harness.hostPlayer.seekTo.bind(harness.hostPlayer);
    harness.hostPlayer.seekTo = (...args) => {
      seekAttempts += 1;
      if (seekAttempts === 1) {
        throw new Error('seekTo failed');
      }
      origSeekTo(...args);
    };

    expect(harness.guest.advertiseCapability()).toBe(true);

    expect(
      harness.host.beginHostTransition({
        queueItemId: QUEUE_ITEM_ID,
        videoId: VIDEO_ID,
        subIndex: null,
      }),
    ).toBe(true);
    vi.advanceTimersByTime(620);

    expect(harness.hostPlayer.__log.filter((call) => call.op === 'loadVideoById')).toHaveLength(1);
    expect(harness.host.getSnapshot()).toMatchObject({
      phase: 'scheduled',
      mediaAction: 'replace-media',
    });

    vi.advanceTimersByTime(700);
    expect(harness.host.getSnapshot().phase).toBe('playing');
  });

  it('degrades a stale resident decision to exactly one media replacement on that participant', () => {
    const harness = makeHarness({
      hostVideoId: VIDEO_ID,
      guestVideoId: 'DIFFERENT_VIDEO',
      hostMediaAction: 'resident-reposition',
      guestMediaAction: 'resident-reposition',
    });
    expect(harness.guest.advertiseCapability()).toBe(true);

    expect(
      harness.host.beginHostTransition({
        queueItemId: QUEUE_ITEM_ID,
        videoId: VIDEO_ID,
        subIndex: null,
      }),
    ).toBe(true);
    vi.advanceTimersByTime(620);

    expect(harness.hostPlayer.__log.filter((call) => call.op === 'loadVideoById')).toHaveLength(0);
    expect(harness.guestPlayer.__log.filter((call) => call.op === 'loadVideoById')).toHaveLength(1);
    expect(harness.guestPlayer.__log.filter((call) => call.op === 'cueVideoById')).toHaveLength(0);
    expect(harness.guest.getSnapshot()).toMatchObject({
      phase: 'scheduled',
      mediaAction: 'replace-media',
    });
  });

  it('keeps the default fresh-media path at exactly one load per participant', () => {
    const harness = makeHarness();
    expect(harness.guest.advertiseCapability()).toBe(true);

    expect(
      harness.host.beginHostTransition({
        queueItemId: QUEUE_ITEM_ID,
        videoId: VIDEO_ID,
        subIndex: null,
      }),
    ).toBe(true);
    vi.advanceTimersByTime(620);

    for (const player of [harness.hostPlayer, harness.guestPlayer]) {
      expect(player.__log.filter((call) => call.op === 'loadVideoById')).toHaveLength(1);
      expect(player.__log.filter((call) => call.op === 'cueVideoById')).toHaveLength(0);
    }
    expect(harness.host.getSnapshot().mediaAction).toBe('replace-media');
    expect(harness.guest.getSnapshot().mediaAction).toBe('replace-media');
  });

  it('hands resident ownership to fallback without claiming that a media load was issued', () => {
    const fallback = vi.fn();
    const harness = makeHarness({
      hostVideoId: VIDEO_ID,
      guestVideoId: VIDEO_ID,
      hostMediaAction: 'resident-reposition',
      guestMediaAction: 'resident-reposition',
      onHostFallbackRequired: fallback,
    });
    harness.hostPlayer.playVideo = () => {
      // Model a resident iframe that accepts the warm command but never emits
      // PLAYING; the application fallback must be told to adopt, not reload.
      harness.hostPlayer.__log.push({ op: 'playVideo', at: Date.now() });
    };
    expect(harness.guest.advertiseCapability()).toBe(true);

    expect(
      harness.host.beginHostTransition({
        queueItemId: QUEUE_ITEM_ID,
        videoId: VIDEO_ID,
        subIndex: null,
      }),
    ).toBe(true);
    vi.advanceTimersByTime(10_001);

    expect(fallback).toHaveBeenCalledOnce();
    expect(fallback).toHaveBeenCalledWith(
      expect.objectContaining({
        mediaAction: 'resident-reposition',
        targetLoadIssued: false,
        handedOffPlayer: harness.hostPlayer,
      }),
    );
    expect(harness.hostPlayer.__log.filter((call) => call.op === 'loadVideoById')).toHaveLength(0);
  });

  it('retries active audio restoration until the iframe reports the desired state', () => {
    const player = makeFakeYtPlayer({
      __autoPlayOnLoad: true,
      __muted: false,
      __volume: 71,
    });
    const outbound: YouTubeZeroStartWireMessage[] = [];
    let unmuteCalls = 0;
    const immediateUnmute = player.unMute.bind(player);
    player.unMute = () => {
      unmuteCalls += 1;
      // Model a low-end iframe that accepts but has not reflected the first
      // postMessage command by the time isMuted() is queried.
      if (unmuteCalls >= 2) immediateUnmute();
    };
    let controller!: YouTubeZeroStartController;
    controller = new YouTubeZeroStartController({
      getRole: () => 'guest',
      getLocalPeerId: () => GUEST_ID,
      getHostPeerId: () => HOST_ID,
      getLiveGuestPeerIds: () => [],
      getPlayer: () => player as YouTubeZeroStartPlayer,
      isPlayerReady: () => true,
      isAudioUnlocked: () => true,
      isClockCalibrated: () => true,
      getHostNow: () => Date.now(),
      getClockOffsetMs: () => 0,
      getLocalPlatform: () => 'other',
      sendToPeer: () => false,
      sendToHost: (message) => {
        outbound.push(message);
        return true;
      },
    });
    player.__onStateChange = ({ data }) => controller.handlePlayerStateChange(data);
    const prepareAtHost = Date.now();

    expect(
      controller.handlePrepare(HOST_ID, {
        type: 'youtube-zero-start-prepare',
        version: 1,
        runId: 'audio-restore-retry',
        sequence: 1,
        queueItemId: QUEUE_ITEM_ID,
        videoId: VIDEO_ID,
        subIndex: null,
        prepareAtHost,
        decisionAtHost: prepareAtHost + 2_300,
        startDeadlineAtHost: prepareAtHost + 3_000,
        hostPlatform: 'other',
      }),
    ).toBe(true);

    vi.advanceTimersByTime(1_000);

    expect(unmuteCalls).toBe(2);
    expect(player.isMuted()).toBe(false);
    expect(player.getVolume()).toBe(71);
    expect(controller.getSnapshot().phase).toBe('armed');
    expect(outbound.some((message) => message.type === 'youtube-zero-start-armed')).toBe(true);
  });

  it('retries detached audio cleanup after cancellation without reviving the run', () => {
    const player = makeFakeYtPlayer({
      __autoPlayOnLoad: false,
      __muted: false,
      __volume: 64,
    });
    let unmuteCalls = 0;
    const immediateUnmute = player.unMute.bind(player);
    player.unMute = () => {
      unmuteCalls += 1;
      if (unmuteCalls >= 2) immediateUnmute();
    };
    let controller!: YouTubeZeroStartController;
    controller = new YouTubeZeroStartController({
      getRole: () => 'guest',
      getLocalPeerId: () => GUEST_ID,
      getHostPeerId: () => HOST_ID,
      getLiveGuestPeerIds: () => [],
      getPlayer: () => player as YouTubeZeroStartPlayer,
      isPlayerReady: () => true,
      isAudioUnlocked: () => true,
      isClockCalibrated: () => true,
      getHostNow: () => Date.now(),
      getClockOffsetMs: () => 0,
      getLocalPlatform: () => 'other',
      sendToPeer: () => false,
      sendToHost: () => true,
    });
    const prepareAtHost = Date.now();
    controller.handlePrepare(HOST_ID, {
      type: 'youtube-zero-start-prepare',
      version: 1,
      runId: 'detached-audio-restore-retry',
      sequence: 1,
      queueItemId: QUEUE_ITEM_ID,
      videoId: VIDEO_ID,
      subIndex: null,
      prepareAtHost,
      decisionAtHost: prepareAtHost + 2_300,
      startDeadlineAtHost: prepareAtHost + 3_000,
      hostPlatform: 'other',
    });
    vi.advanceTimersByTime(1);
    expect(player.isMuted()).toBe(true);

    controller.cancel('cancelled', false);
    expect(controller.getSnapshot().phase).toBe('idle');
    vi.advanceTimersByTime(300);

    expect(unmuteCalls).toBe(2);
    expect(player.isMuted()).toBe(false);
    expect(player.getVolume()).toBe(64);
    expect(controller.getSnapshot().phase).toBe('idle');
  });

  it.each(
    (['reset', 'cancel', 'abort'] as const).flatMap((operation) =>
      [
        { elapsed: 0, owner: 'player' },
        { elapsed: 620, owner: 'player' },
        { elapsed: 620, owner: 'video' },
      ].map(({ elapsed, owner }) => ({ operation, elapsed, owner })),
    ),
  )(
    'does not clean up a replaced $owner on $operation after $elapsed ms',
    ({ operation, elapsed, owner }) => {
      let replacement: FakeYtPlayer | null = null;
      const harness = makeHarness({
        guestMuted: false,
        guestVolume: 37,
        getGuestPlayer: (preparedPlayer) => replacement ?? preparedPlayer,
      });
      harness.guest.advertiseCapability();
      harness.host.beginHostTransition({
        queueItemId: QUEUE_ITEM_ID,
        videoId: VIDEO_ID,
        subIndex: null,
      });
      // At zero elapsed the target load has not run; cleanup must still belong
      // to the exact iframe whose audio state was captured before hard mute.
      if (elapsed) vi.advanceTimersByTime(elapsed);
      expect(harness.guest.getSnapshot().phase).toBe(elapsed ? 'scheduled' : 'muting');
      replacement = makeFakeYtPlayer({
        __state: 1,
        __videoId: VIDEO_ID,
        __currentTime: 80,
        __muted: true,
        __volume: 61,
      });
      if (owner === 'video') {
        replacement = harness.guestPlayer;
        replacement.__videoId = 'OTHER_VIDEO';
        replacement.__muted = true;
        replacement.__volume = 61;
        replacement.__log.length = 0;
      }
      if (operation === 'reset') harness.guest.reset();
      if (operation === 'cancel') harness.guest.cancel('authority-changed', false);
      if (operation === 'abort') {
        const prepare = harness.hostOutbound.find(
          (message) => message.type === 'youtube-zero-start-prepare',
        );
        if (!prepare || prepare.type !== 'youtube-zero-start-prepare')
          throw new Error('Missing PREPARE');
        harness.guest.handleAbort(HOST_ID, {
          type: 'youtube-zero-start-abort',
          version: 1,
          runId: prepare.runId,
          sequence: prepare.sequence,
          queueItemId: QUEUE_ITEM_ID,
          reason: 'cancelled',
        });
      }
      vi.advanceTimersByTime(300);
      expect(replacement.__log).toEqual([]);
      expect(replacement.isMuted()).toBe(true);
      expect(replacement.getVolume()).toBe(61);
      expect(harness.guest.getSnapshot().phase).toBe('idle');
    },
  );

  it('retires detached cleanup retries when a prepared iframe changes video after cancellation', () => {
    const harness = makeHarness({ guestMuted: false, guestVolume: 37 });
    harness.guest.advertiseCapability();
    harness.host.beginHostTransition({
      queueItemId: QUEUE_ITEM_ID,
      videoId: VIDEO_ID,
      subIndex: null,
    });
    vi.advanceTimersByTime(620);
    expect(harness.guest.getSnapshot().phase).toBe('scheduled');
    harness.guestPlayer.__muted = true;
    harness.guestPlayer.unMute = () => undefined;
    harness.guest.cancel('cancelled', false);
    harness.guestPlayer.__videoId = 'OTHER_VIDEO';
    harness.guestPlayer.__volume = 61;
    harness.guestPlayer.__log.length = 0;
    vi.advanceTimersByTime(300);
    expect(harness.guestPlayer.__log).toEqual([]);
    expect(harness.guestPlayer.getVolume()).toBe(61);
  });

  it('restores the original hard-muted iframe when cancellation precedes the target load', () => {
    const harness = makeHarness({ guestMuted: false, guestVolume: 37 });
    harness.guest.advertiseCapability();
    harness.host.beginHostTransition({
      queueItemId: QUEUE_ITEM_ID,
      videoId: VIDEO_ID,
      subIndex: null,
    });
    expect(harness.guest.getSnapshot().phase).toBe('muting');
    expect(harness.guestPlayer.isMuted()).toBe(true);
    expect(harness.guestPlayer.__log.some((call) => call.op === 'loadVideoById')).toBe(false);
    harness.guestPlayer.__log.length = 0;
    harness.guest.cancel('cancelled', false);
    expect(harness.guestPlayer.__log.map((call) => call.op)).toEqual([
      'pauseVideo',
      'setVolume',
      'unMute',
    ]);
    expect(harness.guestPlayer.isMuted()).toBe(false);
    expect(harness.guestPlayer.getVolume()).toBe(37);
    expect(harness.guest.getSnapshot().phase).toBe('idle');
  });

  it('transfers hard-mute ownership during teardown without a detached unmute', () => {
    const harness = makeHarness({ hostVolume: 64 });
    expect(harness.guest.advertiseCapability()).toBe(true);
    expect(
      harness.host.beginHostTransition({
        queueItemId: QUEUE_ITEM_ID,
        videoId: VIDEO_ID,
        subIndex: null,
      }),
    ).toBe(true);

    vi.advanceTimersByTime(1);
    expect(harness.hostPlayer.isMuted()).toBe(true);

    harness.host.cancel('cancelled', false, true);
    vi.advanceTimersByTime(300);

    expect(harness.host.getSnapshot().phase).toBe('idle');
    expect(harness.hostPlayer.isMuted()).toBe(true);
    expect(harness.hostPlayer.getVolume()).toBe(64);
  });

  it('revokes a pre-existing detached audio restore when teardown transfers ownership', () => {
    const player = makeFakeYtPlayer({
      __autoPlayOnLoad: false,
      __muted: false,
      __volume: 64,
    });
    let unmuteCalls = 0;
    player.unMute = () => {
      unmuteCalls += 1;
      // Keep the first ordinary-cancel restore unresolved so its detached
      // verification timer is still armed when teardown takes ownership.
    };
    const controller = new YouTubeZeroStartController({
      getRole: () => 'guest',
      getLocalPeerId: () => GUEST_ID,
      getHostPeerId: () => HOST_ID,
      getLiveGuestPeerIds: () => [],
      getPlayer: () => player as YouTubeZeroStartPlayer,
      isPlayerReady: () => true,
      isAudioUnlocked: () => true,
      isClockCalibrated: () => true,
      getHostNow: () => Date.now(),
      getClockOffsetMs: () => 0,
      getLocalPlatform: () => 'other',
      sendToPeer: () => false,
      sendToHost: () => true,
    });
    const prepareAtHost = Date.now();
    controller.handlePrepare(HOST_ID, {
      type: 'youtube-zero-start-prepare',
      version: 1,
      runId: 'detached-restore-transfer',
      sequence: 1,
      queueItemId: QUEUE_ITEM_ID,
      videoId: VIDEO_ID,
      subIndex: null,
      prepareAtHost,
      decisionAtHost: prepareAtHost + 2_300,
      startDeadlineAtHost: prepareAtHost + 3_000,
      hostPlatform: 'other',
    });
    vi.advanceTimersByTime(1);
    expect(player.isMuted()).toBe(true);

    controller.cancel('cancelled', false);
    expect(unmuteCalls).toBe(1);
    const callsBeforeTransfer = unmuteCalls;
    controller.cancel('cancelled', false, true);
    vi.advanceTimersByTime(300);

    expect(unmuteCalls).toBe(callsBeforeTransfer);
    expect(player.isMuted()).toBe(true);
    expect(controller.getSnapshot().phase).toBe('idle');
  });

  it('restores a mute choice made while the next track is warming', () => {
    const harness = makeHarness({ hostVolume: 72 });
    expect(harness.guest.advertiseCapability()).toBe(true);
    expect(
      harness.host.beginHostTransition({
        queueItemId: QUEUE_ITEM_ID,
        videoId: VIDEO_ID,
        subIndex: null,
      }),
    ).toBe(true);

    vi.advanceTimersByTime(1);
    expect(harness.host.getSnapshot().phase).toBe('warming');
    harness.host.updateDesiredAudioState({ muted: true, volume: 0 });

    vi.advanceTimersByTime(619);
    expect(harness.hostPlayer.getVolume()).toBe(0);
    expect(harness.hostPlayer.isMuted()).toBe(true);
  });

  // The active restore reads the run's captured audio as each attempt runs,
  // so a volume change between two attempts is what the next attempt writes
  // and checks. WebKit ignores the first unMute here, so a second attempt runs.
  it('writes a volume changed during the active audio restore on its next attempt', () => {
    let restoreAt: number | null = null;
    const timeline: string[] = [];
    const harness = makeHarness({
      guestMuted: false,
      onGuestPhaseChange: (snapshot) => {
        if (snapshot.phase === 'restoring-audio' && restoreAt === null) {
          restoreAt = Date.now();
          harness.guestPlayer.__unMuteIgnoreCount = 1;
          harness.guestPlayer.__log.length = 0;
          setTimeout(() => harness.guest.updateDesiredAudioState({ volume: 55 }), 60);
        }
        if (restoreAt !== null) timeline.push(`+${Date.now() - restoreAt} ${snapshot.phase}`);
      },
    });
    harness.guest.advertiseCapability();
    harness.host.beginHostTransition({
      queueItemId: QUEUE_ITEM_ID,
      videoId: VIDEO_ID,
      subIndex: null,
    });
    vi.advanceTimersByTime(2_000);

    const origin = restoreAt ?? Number.NaN;
    expect(
      harness.guestPlayer.__log
        .filter(({ at }) => at - origin <= 240)
        .map(({ op, args, at }) => `+${at - origin} ${op}(${(args ?? []).join(',')})`),
    ).toEqual(['+0 setVolume(0)', '+0 unMute()', '+120 setVolume(55)', '+120 unMute()']);
    expect(timeline.slice(0, 2)).toEqual(['+0 restoring-audio', '+240 armed']);
    expect(
      harness.guestOutbound.filter((message) => message.type === 'youtube-zero-start-armed'),
    ).toEqual([expect.objectContaining({ muted: false, volume: 55 })]);
    expect(harness.guestPlayer.isMuted()).toBe(false);
    expect(harness.guestPlayer.getVolume()).toBe(55);
  });

  it('pauses a hard-muted warm-up before restoring audio on cancellation', () => {
    const harness = makeHarness({ hostVolume: 64 });
    expect(harness.guest.advertiseCapability()).toBe(true);
    expect(
      harness.host.beginHostTransition({
        queueItemId: QUEUE_ITEM_ID,
        videoId: VIDEO_ID,
        subIndex: null,
      }),
    ).toBe(true);

    vi.advanceTimersByTime(1);
    expect(harness.host.getSnapshot().phase).toBe('warming');
    harness.hostPlayer.__log.length = 0;
    harness.host.cancel('authority-changed', true);

    const operations = harness.hostPlayer.__log.map((call) => call.op);
    expect(operations.indexOf('pauseVideo')).toBeGreaterThanOrEqual(0);
    expect(operations.indexOf('pauseVideo')).toBeLessThan(operations.indexOf('unMute'));
    expect(harness.hostPlayer.getPlayerState()).toBe(2);
    expect(harness.hostPlayer.isMuted()).toBe(false);
    expect(harness.hostPlayer.getVolume()).toBe(64);
  });

  it('does not stop established playback when only post-release calibration is cancelled', () => {
    const harness = makeHarness();
    expect(harness.guest.advertiseCapability()).toBe(true);
    expect(
      harness.host.beginHostTransition({
        queueItemId: QUEUE_ITEM_ID,
        videoId: VIDEO_ID,
        subIndex: null,
      }),
    ).toBe(true);
    vi.advanceTimersByTime(1_400);
    expect(harness.host.getSnapshot().phase).toBe('playing');

    harness.hostPlayer.__log.length = 0;
    harness.host.cancel('superseded', true);

    expect(harness.hostPlayer.__log.some((call) => call.op === 'pauseVideo')).toBe(false);
    expect(harness.hostPlayer.getPlayerState()).toBe(1);
  });

  it.each([
    [0, 'muting'],
    [1, 'warming'],
    [620, 'scheduled'],
    [1_400, 'playing'],
  ] as const)(
    'preserves the frozen cohort when an outsider connection is replaced during %s ms / %s',
    (elapsedMs, phase) => {
      const liveGuests = [GUEST_ID];
      const harness = makeHarness({ getLiveGuestPeerIds: () => liveGuests });
      expect(harness.guest.advertiseCapability()).toBe(true);
      expect(
        harness.host.beginHostTransition({
          queueItemId: QUEUE_ITEM_ID,
          videoId: VIDEO_ID,
          subIndex: null,
        }),
      ).toBe(true);
      if (elapsedMs > 0) vi.advanceTimersByTime(elapsedMs);
      liveGuests.push(SECOND_GUEST_ID);
      harness.host.handleCapability(SECOND_GUEST_ID, {
        type: 'youtube-zero-start-capability',
        version: 2,
        platform: 'other',
        ready: true,
      });
      const before = harness.host.getSnapshot();
      expect(before).toMatchObject({ phase, expectedGuestIds: [GUEST_ID] });
      expect(harness.host.canBeginHostTransition()).toBe(true);
      harness.hostOutbound.length = 0;
      harness.hostPlayer.__log.length = 0;

      harness.host.handlePeerConnectionReplaced(SECOND_GUEST_ID);

      expect(harness.host.getSnapshot()).toEqual(before);
      expect(harness.hostOutbound).toEqual([]);
      expect(harness.hostPlayer.__log).toEqual([]);
      // The new connection still has to advertise its own capability for the
      // next run, even though it cannot invalidate this run's frozen cohort.
      expect(harness.host.canBeginHostTransition()).toBe(false);
      vi.advanceTimersByTime(5_000);
      expect(harness.hostPlayer.getPlayerState()).toBe(1);
      expect(harness.guestPlayer.getPlayerState()).toBe(1);
    },
  );

  it('does not ABORT healthy guests when a connection is replaced during calibration', () => {
    const harness = makeHarness();
    expect(harness.guest.advertiseCapability()).toBe(true);
    expect(
      harness.host.beginHostTransition({
        queueItemId: QUEUE_ITEM_ID,
        videoId: VIDEO_ID,
        subIndex: null,
      }),
    ).toBe(true);
    vi.advanceTimersByTime(1_400);
    expect(harness.host.getSnapshot().phase).toBe('playing');
    expect(harness.guest.getSnapshot().phase).toBe('playing');

    harness.hostOutbound.length = 0;
    harness.host.handlePeerConnectionReplaced(GUEST_ID);

    expect(
      harness.hostOutbound.some((message) => message.type === 'youtube-zero-start-abort'),
    ).toBe(false);
    expect(harness.host.getSnapshot().phase).toBe('idle');
    expect(harness.hostPlayer.getPlayerState()).toBe(1);
    expect(harness.guestPlayer.getPlayerState()).toBe(1);
  });

  it('returns to idle within a bounded window when release play never reports PLAYING', () => {
    const harness = makeHarness();
    harness.hostPlayer.playVideo = () => {
      // Model an iframe that accepts playVideo() but never emits PLAYING.
      // Keep the call visible without mutating the fake player's state.
      harness.hostPlayer.__log.push({ op: 'playVideo', at: Date.now() });
    };

    expect(harness.guest.advertiseCapability()).toBe(true);
    expect(
      harness.host.beginHostTransition({
        queueItemId: QUEUE_ITEM_ID,
        videoId: VIDEO_ID,
        subIndex: null,
      }),
    ).toBe(true);

    vi.advanceTimersByTime(620);
    vi.advanceTimersByTime(700);
    expect(harness.host.getSnapshot().phase).toBe('starting');
    expect(harness.hostPlayer.__log.some((call) => call.op === 'playVideo')).toBe(true);

    vi.advanceTimersByTime(10_000);

    expect(harness.host.isProtocolActive()).toBe(false);
    expect(harness.host.getSnapshot()).toMatchObject({
      phase: 'idle',
      runId: null,
    });
  });

  it('aborts the frozen cohort and hands off once when a COMMIT send fails', () => {
    const fallback = vi.fn();
    const harness = makeHarness({
      failHostCommitSend: true,
      onHostFallbackRequired: fallback,
    });
    expect(harness.guest.advertiseCapability()).toBe(true);
    expect(
      harness.host.beginHostTransition({
        queueItemId: QUEUE_ITEM_ID,
        videoId: VIDEO_ID,
        subIndex: null,
      }),
    ).toBe(true);

    vi.advanceTimersByTime(620);

    const releaseMessages = harness.hostOutbound.filter(
      (message) =>
        message.type === 'youtube-zero-start-commit' || message.type === 'youtube-zero-start-abort',
    );
    expect(releaseMessages.map((message) => message.type)).toEqual([
      'youtube-zero-start-commit',
      'youtube-zero-start-abort',
    ]);
    expect(fallback).toHaveBeenCalledTimes(1);
    expect(fallback).toHaveBeenCalledWith(
      expect.objectContaining({
        queueItemId: QUEUE_ITEM_ID,
        videoId: VIDEO_ID,
        reason: 'commit-send-failed',
      }),
    );
    expect(harness.host.isInFlight()).toBe(false);
    expect(harness.guest.isInFlight()).toBe(false);
    expect(harness.host.getSnapshot().phase).toBe('idle');
    expect(harness.guest.getSnapshot().phase).toBe('idle');
    expect(harness.hostPlayer.getPlayerState()).toBe(2);
    expect(harness.guestPlayer.getPlayerState()).toBe(2);

    vi.advanceTimersByTime(5_000);
    expect(fallback).toHaveBeenCalledTimes(1);
  });

  it('cancels a peer that accepted COMMIT when a later cohort COMMIT send fails', () => {
    const fallback = vi.fn();
    const hostPlayer = makeFakeYtPlayer({ __autoPlayOnLoad: true });
    const firstGuestPlayer = makeFakeYtPlayer({ __autoPlayOnLoad: true });
    const secondGuestPlayer = makeFakeYtPlayer({ __autoPlayOnLoad: true });
    const delivered: Array<{ peerId: string; message: YouTubeZeroStartWireMessage }> = [];
    let host!: YouTubeZeroStartController;
    let firstGuest!: YouTubeZeroStartController;
    let secondGuest!: YouTubeZeroStartController;

    const common = {
      isPlayerReady: () => true,
      isAudioUnlocked: () => true,
      isClockCalibrated: () => true,
      getHostNow: () => Date.now(),
      getClockOffsetMs: () => 0,
      getLocalPlatform: () => 'other' as const,
      createRunId: (sequence: number) => `partial-commit-${sequence}`,
    } satisfies Partial<YouTubeZeroStartDependencies>;

    host = new YouTubeZeroStartController({
      ...common,
      getRole: () => 'host',
      getLocalPeerId: () => HOST_ID,
      getHostPeerId: () => null,
      getLiveGuestPeerIds: () => [GUEST_ID, SECOND_GUEST_ID],
      getPlayer: () => hostPlayer as YouTubeZeroStartPlayer,
      sendToPeer: (peerId, message) => {
        delivered.push({ peerId, message });
        if (peerId === SECOND_GUEST_ID && message.type === 'youtube-zero-start-commit') {
          return false;
        }
        dispatchToGuest(peerId === GUEST_ID ? firstGuest : secondGuest, message);
        return true;
      },
      sendToHost: () => false,
      onHostFallbackRequired: fallback,
    } as YouTubeZeroStartDependencies);

    const makeGuest = (peerId: string, player: FakeYtPlayer) =>
      new YouTubeZeroStartController({
        ...common,
        getRole: () => 'guest',
        getLocalPeerId: () => peerId,
        getHostPeerId: () => HOST_ID,
        getLiveGuestPeerIds: () => [],
        getPlayer: () => player as YouTubeZeroStartPlayer,
        sendToPeer: () => false,
        sendToHost: (message) => {
          if (message.type === 'youtube-zero-start-capability') {
            host.handleCapability(peerId, message);
          } else if (message.type === 'youtube-zero-start-armed') {
            host.handleArmed(peerId, message);
          }
          return true;
        },
      } as YouTubeZeroStartDependencies);

    firstGuest = makeGuest(GUEST_ID, firstGuestPlayer);
    secondGuest = makeGuest(SECOND_GUEST_ID, secondGuestPlayer);
    hostPlayer.__onStateChange = ({ data }) => host.handlePlayerStateChange(data);
    firstGuestPlayer.__onStateChange = ({ data }) => firstGuest.handlePlayerStateChange(data);
    secondGuestPlayer.__onStateChange = ({ data }) => secondGuest.handlePlayerStateChange(data);

    expect(firstGuest.advertiseCapability()).toBe(true);
    expect(secondGuest.advertiseCapability()).toBe(true);
    expect(
      host.beginHostTransition({
        queueItemId: QUEUE_ITEM_ID,
        videoId: VIDEO_ID,
        subIndex: null,
      }),
    ).toBe(true);

    vi.advanceTimersByTime(620);

    expect(
      delivered
        .filter(
          ({ peerId, message }) =>
            peerId === GUEST_ID &&
            (message.type === 'youtube-zero-start-commit' ||
              message.type === 'youtube-zero-start-abort'),
        )
        .map(({ message }) => message.type),
    ).toEqual(['youtube-zero-start-commit', 'youtube-zero-start-abort']);
    expect(firstGuest.getSnapshot().phase).toBe('idle');
    expect(secondGuest.getSnapshot().phase).toBe('idle');
    expect(fallback).toHaveBeenCalledTimes(1);

    firstGuestPlayer.__log.length = 0;
    vi.advanceTimersByTime(2_000);
    expect(firstGuestPlayer.__log.some((call) => call.op === 'playVideo')).toBe(false);
    expect(firstGuestPlayer.getPlayerState()).toBe(2);
  });

  it('fails a host warm-up finitely when load never reports PLAYING', () => {
    const fallback = vi.fn();
    const harness = makeHarness({ onHostFallbackRequired: fallback });
    harness.hostPlayer.__autoPlayOnLoad = false;
    expect(harness.guest.advertiseCapability()).toBe(true);
    expect(
      harness.host.beginHostTransition({
        queueItemId: QUEUE_ITEM_ID,
        videoId: VIDEO_ID,
        subIndex: null,
      }),
    ).toBe(true);

    vi.advanceTimersByTime(1);
    expect(harness.host.getSnapshot().phase).toBe('warming');
    vi.advanceTimersByTime(10_000);

    expect(harness.host.isProtocolActive()).toBe(false);
    expect(harness.host.isInFlight()).toBe(false);
    expect(harness.host.getSnapshot().phase).toBe('idle');
    expect(harness.guest.getSnapshot().phase).toBe('idle');
    expect(fallback).toHaveBeenCalledTimes(1);
    expect(fallback).toHaveBeenCalledWith(
      expect.objectContaining({
        reason: 'prepare-timeout',
        desiredMuted: false,
        desiredVolume: 37,
        targetLoadIssued: true,
      }),
    );
  });

  it('bounds a guest warm-up and retains identity for COMMIT recovery', () => {
    const fallback = vi.fn();
    const outbound: YouTubeZeroStartWireMessage[] = [];
    let controller!: YouTubeZeroStartController;
    const player = makeFakeYtPlayer({ __autoPlayOnLoad: false });
    player.__onStateChange = ({ data }) => controller.handlePlayerStateChange(data);
    controller = new YouTubeZeroStartController({
      getRole: () => 'guest',
      getLocalPeerId: () => GUEST_ID,
      getHostPeerId: () => HOST_ID,
      getLiveGuestPeerIds: () => [],
      getPlayer: () => player as YouTubeZeroStartPlayer,
      isPlayerReady: () => true,
      isAudioUnlocked: () => true,
      isClockCalibrated: () => true,
      getHostNow: () => Date.now(),
      getClockOffsetMs: () => 0,
      getLocalPlatform: () => 'other',
      sendToPeer: () => false,
      sendToHost: (message) => {
        outbound.push(message);
        return true;
      },
      onFallbackRequired: fallback,
    });
    const prepareAtHost = Date.now();
    expect(
      controller.handlePrepare(HOST_ID, {
        type: 'youtube-zero-start-prepare',
        version: 1,
        runId: 'guest-warm-timeout',
        sequence: 1,
        queueItemId: QUEUE_ITEM_ID,
        videoId: VIDEO_ID,
        subIndex: null,
        prepareAtHost,
        decisionAtHost: prepareAtHost + 2_300,
        startDeadlineAtHost: prepareAtHost + 3_000,
        hostPlatform: 'other',
      }),
    ).toBe(true);

    vi.advanceTimersByTime(10_001);
    expect(controller.isInFlight()).toBe(false);
    expect(controller.isProtocolActive()).toBe(false);
    expect(controller.getSnapshot()).toMatchObject({
      runId: 'guest-warm-timeout',
      phase: 'error',
    });
    expect(outbound.some((message) => message.type === 'youtube-zero-start-armed')).toBe(false);

    expect(
      controller.handleCommit(HOST_ID, {
        type: 'youtube-zero-start-commit',
        version: 1,
        runId: 'guest-warm-timeout',
        sequence: 1,
        queueItemId: QUEUE_ITEM_ID,
        videoId: VIDEO_ID,
        startAtHost: prepareAtHost + 10_500,
        reason: 'guest-timeout',
        cohort: [HOST_ID],
      }),
    ).toBe(true);
    expect(fallback).toHaveBeenCalledTimes(1);
    expect(fallback).toHaveBeenCalledWith(
      expect.objectContaining({
        runId: 'guest-warm-timeout',
        reason: 'prepare-failed',
      }),
    );
  });

  it('hands an unarmed excluded guest to bounded fallback at the host decision', () => {
    const fallback = vi.fn();
    let controller!: YouTubeZeroStartController;
    const player = makeFakeYtPlayer({ __autoPlayOnLoad: false });
    player.__onStateChange = ({ data }) => controller.handlePlayerStateChange(data);
    controller = new YouTubeZeroStartController({
      getRole: () => 'guest',
      getLocalPeerId: () => GUEST_ID,
      getHostPeerId: () => HOST_ID,
      getLiveGuestPeerIds: () => [],
      getPlayer: () => player as YouTubeZeroStartPlayer,
      isPlayerReady: () => true,
      isAudioUnlocked: () => true,
      isClockCalibrated: () => true,
      getHostNow: () => Date.now(),
      getClockOffsetMs: () => 0,
      getLocalPlatform: () => 'other',
      sendToPeer: () => false,
      sendToHost: () => true,
      onFallbackRequired: fallback,
    });
    const prepareAtHost = Date.now();
    controller.handlePrepare(HOST_ID, {
      type: 'youtube-zero-start-prepare',
      version: 1,
      runId: 'excluded-unarmed-run',
      sequence: 1,
      queueItemId: QUEUE_ITEM_ID,
      videoId: VIDEO_ID,
      subIndex: null,
      prepareAtHost,
      decisionAtHost: prepareAtHost + 2_300,
      startDeadlineAtHost: prepareAtHost + 3_000,
      hostPlatform: 'other',
    });
    vi.advanceTimersByTime(2_300);

    expect(controller.getSnapshot().phase).toBe('warming');
    expect(
      controller.handleCommit(HOST_ID, {
        type: 'youtube-zero-start-commit',
        version: 1,
        runId: 'excluded-unarmed-run',
        sequence: 1,
        queueItemId: QUEUE_ITEM_ID,
        videoId: VIDEO_ID,
        startAtHost: prepareAtHost + 3_000,
        reason: 'guest-timeout',
        cohort: [HOST_ID],
      }),
    ).toBe(true);

    expect(controller.isInFlight()).toBe(false);
    expect(controller.isProtocolActive()).toBe(false);
    expect(controller.getSnapshot()).toMatchObject({
      runId: 'excluded-unarmed-run',
      phase: 'error',
    });
    expect(fallback).toHaveBeenCalledTimes(1);
    expect(fallback).toHaveBeenCalledWith(
      expect.objectContaining({
        runId: 'excluded-unarmed-run',
        reason: 'cohort-excluded',
        startAtHost: prepareAtHost + 3_000,
        targetPositionSec: 0,
        desiredMuted: false,
        desiredVolume: 100,
        targetLoadIssued: true,
      }),
    );
    // Ownership transfers while the target load remains hard-muted. The
    // application fallback must use the event's desired state instead of
    // recapturing this transient iframe value.
    expect(player.isMuted()).toBe(true);

    vi.advanceTimersByTime(10_000);
    expect(fallback).toHaveBeenCalledTimes(1);
  });

  it('does not advertise an adoptable target load when hard mute failed first', () => {
    const fallback = vi.fn();
    const player = makeFakeYtPlayer({
      __autoPlayOnLoad: true,
      __hardMuteFails: true,
      __muted: false,
      __volume: 58,
    });
    const controller = new YouTubeZeroStartController({
      getRole: () => 'guest',
      getLocalPeerId: () => GUEST_ID,
      getHostPeerId: () => HOST_ID,
      getLiveGuestPeerIds: () => [],
      getPlayer: () => player as YouTubeZeroStartPlayer,
      isPlayerReady: () => true,
      isAudioUnlocked: () => true,
      isClockCalibrated: () => true,
      getHostNow: () => Date.now(),
      getClockOffsetMs: () => 0,
      getLocalPlatform: () => 'other',
      sendToPeer: () => false,
      sendToHost: () => true,
      onFallbackRequired: fallback,
    });
    const prepareAtHost = Date.now();
    controller.handlePrepare(HOST_ID, {
      type: 'youtube-zero-start-prepare',
      version: 1,
      runId: 'hard-mute-before-load-failed',
      sequence: 1,
      queueItemId: QUEUE_ITEM_ID,
      videoId: VIDEO_ID,
      subIndex: null,
      prepareAtHost,
      decisionAtHost: prepareAtHost + 2_300,
      startDeadlineAtHost: prepareAtHost + 3_000,
      hostPlatform: 'other',
    });
    vi.advanceTimersByTime(400);
    expect(controller.getSnapshot().phase).toBe('error');
    expect(player.__log.some((call) => call.op === 'loadVideoById')).toBe(false);

    controller.handleCommit(HOST_ID, {
      type: 'youtube-zero-start-commit',
      version: 1,
      runId: 'hard-mute-before-load-failed',
      sequence: 1,
      queueItemId: QUEUE_ITEM_ID,
      videoId: VIDEO_ID,
      startAtHost: prepareAtHost + 3_000,
      reason: 'guest-timeout',
      cohort: [HOST_ID],
    });

    expect(fallback).toHaveBeenCalledWith(
      expect.objectContaining({
        desiredMuted: false,
        desiredVolume: 58,
        targetLoadIssued: false,
      }),
    );
  });

  it('does not leave an armed guest busy forever when COMMIT is missing', () => {
    const fallback = vi.fn();
    const busy = vi.fn();
    let controller!: YouTubeZeroStartController;
    const player = makeFakeYtPlayer({ __autoPlayOnLoad: true });
    player.__onStateChange = ({ data }) => controller.handlePlayerStateChange(data);
    controller = new YouTubeZeroStartController({
      getRole: () => 'guest',
      getLocalPeerId: () => GUEST_ID,
      getHostPeerId: () => HOST_ID,
      getLiveGuestPeerIds: () => [],
      getPlayer: () => player as YouTubeZeroStartPlayer,
      isPlayerReady: () => true,
      isAudioUnlocked: () => true,
      isClockCalibrated: () => true,
      getHostNow: () => Date.now(),
      getClockOffsetMs: () => 0,
      getLocalPlatform: () => 'other',
      sendToPeer: () => false,
      sendToHost: () => true,
      onFallbackRequired: fallback,
      onBusyChange: busy,
    });
    const prepareAtHost = Date.now();
    expect(
      controller.handlePrepare(HOST_ID, {
        type: 'youtube-zero-start-prepare',
        version: 1,
        runId: 'missing-commit-run',
        sequence: 1,
        queueItemId: QUEUE_ITEM_ID,
        videoId: VIDEO_ID,
        subIndex: null,
        prepareAtHost,
        decisionAtHost: prepareAtHost + 2_300,
        startDeadlineAtHost: prepareAtHost + 3_000,
        hostPlatform: 'other',
      }),
    ).toBe(true);

    vi.advanceTimersByTime(700);
    expect(controller.getSnapshot().phase).toBe('armed');
    vi.advanceTimersByTime(2_301);

    expect(controller.isInFlight()).toBe(false);
    expect(controller.isProtocolActive()).toBe(false);
    expect(controller.getSnapshot()).toMatchObject({
      runId: 'missing-commit-run',
      phase: 'error',
    });
    expect(player.getPlayerState()).toBe(2);
    expect(fallback).not.toHaveBeenCalled();
    // The host may only be slow, so the loading mark stays until it answers.
    expect(controller.isAwaitingCommit()).toBe(true);
    expect(busy.mock.calls).toEqual([[true]]);

    // A delayed exact COMMIT remains authoritative and is the only event that
    // may release this failed run. Recovery recomputes the live canonical
    // target instead of replaying a stale 0-second deadline from the past.
    expect(
      controller.handleCommit(HOST_ID, {
        type: 'youtube-zero-start-commit',
        version: 1,
        runId: 'missing-commit-run',
        sequence: 1,
        queueItemId: QUEUE_ITEM_ID,
        videoId: VIDEO_ID,
        startAtHost: prepareAtHost + 3_500,
        reason: 'host-delayed',
        cohort: [HOST_ID],
      }),
    ).toBe(true);
    expect(fallback).toHaveBeenCalledTimes(1);
    expect(fallback).toHaveBeenCalledWith(
      expect.objectContaining({
        runId: 'missing-commit-run',
        reason: 'prepare-failed',
        startAtHost: prepareAtHost + 3_500,
      }),
    );
    expect(controller.isInFlight()).toBe(false);
    expect(controller.isProtocolActive()).toBe(false);
    expect(controller.isAwaitingCommit()).toBe(false);
    expect(busy.mock.calls).toEqual([[true], [false]]);
  });

  it('commits at the three-second deadline without an unarmed guest', () => {
    const outbound: YouTubeZeroStartWireMessage[] = [];
    let controller!: YouTubeZeroStartController;
    const player = makeFakeYtPlayer({ __autoPlayOnLoad: true });
    player.__onStateChange = ({ data }) => controller.handlePlayerStateChange(data);
    controller = new YouTubeZeroStartController({
      getRole: () => 'host',
      getLocalPeerId: () => HOST_ID,
      getHostPeerId: () => null,
      getLiveGuestPeerIds: () => [GUEST_ID],
      getPlayer: () => player as YouTubeZeroStartPlayer,
      isPlayerReady: () => true,
      isAudioUnlocked: () => true,
      isClockCalibrated: () => true,
      getHostNow: () => Date.now(),
      getClockOffsetMs: () => 0,
      getLocalPlatform: () => 'other',
      sendToPeer: (_peerId, message) => {
        outbound.push(message);
        return true;
      },
      sendToHost: () => false,
      createRunId: () => 'timeout-run',
    });
    controller.handleCapability(GUEST_ID, {
      type: 'youtube-zero-start-capability',
      version: 2,
      platform: 'other',
      ready: true,
    });
    const beganAt = Date.now();
    expect(
      controller.beginHostTransition({
        queueItemId: QUEUE_ITEM_ID,
        videoId: VIDEO_ID,
        subIndex: null,
      }),
    ).toBe(true);

    vi.advanceTimersByTime(2_300);

    expect(outbound.find((message) => message.type === 'youtube-zero-start-commit')).toMatchObject({
      reason: 'guest-timeout',
      cohort: [HOST_ID],
      startAtHost: beganAt + 3_000,
    });
  });

  it('keeps PREPARE identity when the player is unavailable and requests fallback on COMMIT', () => {
    const fallback = vi.fn();
    const controller = new YouTubeZeroStartController({
      getRole: () => 'guest',
      getLocalPeerId: () => GUEST_ID,
      getHostPeerId: () => HOST_ID,
      getLiveGuestPeerIds: () => [],
      getPlayer: () => null,
      isPlayerReady: () => false,
      isAudioUnlocked: () => false,
      isClockCalibrated: () => true,
      getHostNow: () => Date.now(),
      getClockOffsetMs: () => 0,
      getLocalPlatform: () => 'ios',
      sendToPeer: () => false,
      sendToHost: () => false,
      onFallbackRequired: fallback,
    });
    const prepareAtHost = Date.now();

    expect(
      controller.handlePrepare(HOST_ID, {
        type: 'youtube-zero-start-prepare',
        version: 1,
        runId: 'missing-player-run',
        sequence: 1,
        queueItemId: QUEUE_ITEM_ID,
        videoId: VIDEO_ID,
        subIndex: null,
        prepareAtHost,
        decisionAtHost: prepareAtHost + 2_300,
        startDeadlineAtHost: prepareAtHost + 3_000,
        hostPlatform: 'other',
      }),
    ).toBe(true);
    expect(controller.getSnapshot()).toMatchObject({
      runId: 'missing-player-run',
      phase: 'waiting-ready',
    });

    expect(
      controller.handleCommit(HOST_ID, {
        type: 'youtube-zero-start-commit',
        version: 1,
        runId: 'missing-player-run',
        sequence: 1,
        queueItemId: QUEUE_ITEM_ID,
        videoId: VIDEO_ID,
        startAtHost: prepareAtHost + 3_000,
        reason: 'guest-timeout',
        cohort: [HOST_ID],
      }),
    ).toBe(true);
    expect(fallback).toHaveBeenCalledWith(
      expect.objectContaining({
        runId: 'missing-player-run',
        reason: 'cohort-excluded',
        startAtHost: prepareAtHost + 3_000,
      }),
    );
  });

  it('hands an armed uncalibrated guest to external fallback without leaving busy active', () => {
    const fallback = vi.fn();
    const busy = vi.fn();
    const outbound: YouTubeZeroStartWireMessage[] = [];
    let clockCalibrated = true;
    let controller!: YouTubeZeroStartController;
    const player = makeFakeYtPlayer({ __autoPlayOnLoad: true });
    player.__onStateChange = ({ data }) => controller.handlePlayerStateChange(data);
    controller = new YouTubeZeroStartController({
      getRole: () => 'guest',
      getLocalPeerId: () => GUEST_ID,
      getHostPeerId: () => HOST_ID,
      getLiveGuestPeerIds: () => [],
      getPlayer: () => player as YouTubeZeroStartPlayer,
      isPlayerReady: () => true,
      isAudioUnlocked: () => true,
      isClockCalibrated: () => clockCalibrated,
      getHostNow: () => Date.now(),
      getClockOffsetMs: () => 0,
      getLocalPlatform: () => 'other',
      sendToPeer: () => false,
      sendToHost: (message) => {
        outbound.push(message);
        return true;
      },
      onFallbackRequired: fallback,
      onBusyChange: busy,
    });
    const prepareAtHost = Date.now();

    expect(
      controller.handlePrepare(HOST_ID, {
        type: 'youtube-zero-start-prepare',
        version: 1,
        runId: 'uncalibrated-guest-run',
        sequence: 1,
        queueItemId: QUEUE_ITEM_ID,
        videoId: VIDEO_ID,
        subIndex: null,
        prepareAtHost,
        decisionAtHost: prepareAtHost + 2_300,
        startDeadlineAtHost: prepareAtHost + 3_000,
        hostPlatform: 'other',
      }),
    ).toBe(true);
    vi.advanceTimersByTime(620);
    expect(outbound.some((message) => message.type === 'youtube-zero-start-armed')).toBe(true);
    expect(controller.getSnapshot().phase).toBe('armed');
    clockCalibrated = false;

    expect(
      controller.handleCommit(HOST_ID, {
        type: 'youtube-zero-start-commit',
        version: 1,
        runId: 'uncalibrated-guest-run',
        sequence: 1,
        queueItemId: QUEUE_ITEM_ID,
        videoId: VIDEO_ID,
        startAtHost: prepareAtHost + 3_000,
        reason: 'all-ready',
        cohort: [HOST_ID, GUEST_ID],
      }),
    ).toBe(true);

    expect(fallback).toHaveBeenCalledWith(
      expect.objectContaining({
        runId: 'uncalibrated-guest-run',
        reason: 'clock-uncalibrated',
      }),
    );
    expect(busy).toHaveBeenLastCalledWith(false);
    expect(controller.isInFlight()).toBe(false);
    expect(controller.isProtocolActive()).toBe(false);
  });

  it('keeps fixed audible output delay separate from YouTube timeline bias', () => {
    expect(getYouTubeZeroStartRelativeLead('android', 'other')).toEqual({
      audibleBaseLeadMs: 250,
      timelineLeadMs: 0,
      totalLeadMs: 250,
    });
    expect(getYouTubeZeroStartRelativeLead('ios', 'other')).toEqual({
      audibleBaseLeadMs: 0,
      timelineLeadMs: 0,
      totalLeadMs: 0,
    });
    expect(getYouTubeZeroStartRelativeLead('other', 'ios')).toEqual({
      audibleBaseLeadMs: 0,
      timelineLeadMs: 0,
      totalLeadMs: 0,
    });
    expect(getYouTubeZeroStartRelativeLead('ios', 'android')).toEqual({
      audibleBaseLeadMs: 0,
      timelineLeadMs: 0,
      totalLeadMs: 0,
    });
    expect(getYouTubeZeroStartRelativeLead('ios', 'other', 85)).toEqual({
      audibleBaseLeadMs: 0,
      timelineLeadMs: 85,
      totalLeadMs: 85,
    });
    expect(getYouTubeZeroStartRelativeLead('other', 'ios', -85)).toEqual({
      audibleBaseLeadMs: 0,
      timelineLeadMs: -85,
      totalLeadMs: -85,
    });
    expect(getYouTubeZeroStartRelativeLead('ios', 'android', 10_000)).toEqual({
      audibleBaseLeadMs: 0,
      timelineLeadMs: 600,
      totalLeadMs: 600,
    });
  });

  it.each([
    'same-video-player',
    'different-video-player',
    'same-player-video',
    'release-hook-player',
    'clock-lost',
  ] as const)('revalidates a scheduled zero-start release after %s', (change) => {
    const fallback = vi.fn();
    let clockCalibrated = true;
    let replacement: FakeYtPlayer | null = null;
    const harness = makeHarness({
      isGuestClockCalibrated: () => clockCalibrated,
      getGuestPlayer: (preparedPlayer) => replacement ?? preparedPlayer,
      onGuestFallbackRequired: fallback,
      onGuestPhaseChange: (snapshot) => {
        if (change === 'release-hook-player' && snapshot.phase === 'starting') {
          replacement = makeFakeYtPlayer({ __state: 2, __videoId: VIDEO_ID, __currentTime: 80 });
        }
      },
    });
    harness.guest.advertiseCapability();
    harness.host.beginHostTransition({
      queueItemId: QUEUE_ITEM_ID,
      videoId: VIDEO_ID,
      subIndex: null,
    });
    vi.advanceTimersByTime(620);
    expect(harness.guest.getSnapshot().phase).toBe('scheduled');
    const commit = harness.hostOutbound.find(
      (message) => message.type === 'youtube-zero-start-commit',
    );
    if (!commit || commit.type !== 'youtube-zero-start-commit') throw new Error('Missing COMMIT');
    if (change === 'clock-lost') clockCalibrated = false;
    else if (change === 'same-player-video') harness.guestPlayer.__videoId = 'OTHER_VIDEO';
    else if (change !== 'release-hook-player')
      replacement = makeFakeYtPlayer({
        __state: 2,
        __videoId: change === 'same-video-player' ? VIDEO_ID : 'OTHER_VIDEO',
        __currentTime: 80,
        __volume: 61,
      });
    harness.guestPlayer.__log.length = 0;
    vi.advanceTimersByTime(commit.startAtHost - Date.now() + 1);

    expect(harness.guestPlayer.__log.filter((call) => call.op === 'playVideo')).toHaveLength(0);
    expect(replacement?.__log ?? []).toEqual([]);
    expect(fallback).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        handedOffPlayer: harness.guestPlayer,
        reason: change === 'clock-lost' ? 'clock-uncalibrated' : 'prepare-failed',
      }),
    );
    expect(harness.guest.isInFlight()).toBe(false);
  });

  it('does not restore audio or report ARMED for an iframe replaced during audio settlement', () => {
    let replacement: FakeYtPlayer | null = null;
    const harness = makeHarness({
      getGuestPlayer: (preparedPlayer) => replacement ?? preparedPlayer,
      onGuestPhaseChange: (snapshot) => {
        if (snapshot.phase === 'restoring-audio') {
          replacement = makeFakeYtPlayer({ __state: 2, __videoId: VIDEO_ID, __volume: 61 });
        }
      },
    });
    harness.guest.advertiseCapability();
    harness.host.beginHostTransition({
      queueItemId: QUEUE_ITEM_ID,
      videoId: VIDEO_ID,
      subIndex: null,
    });
    vi.advanceTimersByTime(620);
    expect(replacement).not.toBeNull();
    expect((replacement as FakeYtPlayer | null)?.__log).toEqual([]);
    expect(
      harness.guestOutbound.filter((message) => message.type === 'youtube-zero-start-armed'),
    ).toEqual([]);
    expect(harness.guest.getSnapshot().phase).toBe('error');
  });

  it('does not restore audio after the prepared iframe changes video during audio settlement', () => {
    const harness = makeHarness({
      onGuestPhaseChange: (snapshot) => {
        if (snapshot.phase === 'restoring-audio') {
          harness.guestPlayer.__videoId = 'OTHER_VIDEO';
          harness.guestPlayer.__log.length = 0;
        }
      },
    });
    harness.guest.advertiseCapability();
    harness.host.beginHostTransition({
      queueItemId: QUEUE_ITEM_ID,
      videoId: VIDEO_ID,
      subIndex: null,
    });
    vi.advanceTimersByTime(620);
    expect(harness.guestPlayer.__log).toEqual([]);
    expect(
      harness.guestOutbound.filter((message) => message.type === 'youtube-zero-start-armed'),
    ).toEqual([]);
    expect(harness.guest.getSnapshot().phase).toBe('error');
  });

  // The two rows above change the iframe before the restore's first write.
  // These change it in the wait between that write and its check: the check
  // reads only the prepared iframe, so the run fails there instead of
  // reporting ARMED for an iframe that cannot start.
  it.each(['is replaced', 'changes video'] as const)(
    'does not report ARMED when the prepared iframe %s between a restore write and its check',
    (change) => {
      let replacement: FakeYtPlayer | null = null;
      let restoreAt: number | null = null;
      const timeline: string[] = [];
      const harness = makeHarness({
        getGuestPlayer: (preparedPlayer) => replacement ?? preparedPlayer,
        onGuestPhaseChange: (snapshot) => {
          if (snapshot.phase === 'restoring-audio' && restoreAt === null) {
            restoreAt = Date.now();
            setTimeout(() => {
              harness.guestPlayer.__log.length = 0;
              if (change === 'is replaced') {
                replacement = makeFakeYtPlayer({ __state: 2, __videoId: VIDEO_ID, __volume: 61 });
              } else {
                harness.guestPlayer.__videoId = 'OTHER_VIDEO';
              }
            }, 60);
          }
          if (restoreAt !== null) timeline.push(`+${Date.now() - restoreAt} ${snapshot.phase}`);
        },
      });
      harness.guest.advertiseCapability();
      harness.host.beginHostTransition({
        queueItemId: QUEUE_ITEM_ID,
        videoId: VIDEO_ID,
        subIndex: null,
      });
      vi.advanceTimersByTime(1_000);

      expect(timeline).toEqual(['+0 restoring-audio', '+120 error']);
      expect(
        harness.guestOutbound.filter((message) => message.type === 'youtube-zero-start-armed'),
      ).toEqual([]);
      expect(harness.guestPlayer.__log).toEqual([]);
      expect((replacement as FakeYtPlayer | null)?.__log ?? []).toEqual([]);
    },
  );

  it('does not accept a replacement iframe PLAYING callback as the prepared release acknowledgement', () => {
    const fallback = vi.fn();
    let replacement: FakeYtPlayer | null = null;
    const harness = makeHarness({
      guestMuted: false,
      getGuestPlayer: (preparedPlayer) => replacement ?? preparedPlayer,
      onGuestFallbackRequired: fallback,
    });
    harness.guest.advertiseCapability();
    harness.host.beginHostTransition({
      queueItemId: QUEUE_ITEM_ID,
      videoId: VIDEO_ID,
      subIndex: null,
    });
    vi.advanceTimersByTime(620);
    harness.guestPlayer.__onStateChange = undefined;
    vi.advanceTimersByTime(700);
    expect(harness.guest.getSnapshot().phase).toBe('starting');
    replacement = makeFakeYtPlayer({
      __state: 1,
      __videoId: VIDEO_ID,
      __currentTime: 80,
      __muted: true,
    });
    harness.guest.handlePlayerStateChange(1);
    expect(replacement.__log).toEqual([]);
    expect(harness.guest.getSnapshot().phase).toBe('error');
    expect(fallback).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ reason: 'prepare-failed' }),
    );
  });

  it('does not reposition the retired iframe during an excluded-cohort fallback', () => {
    const fallback = vi.fn();
    let replacement: FakeYtPlayer | null = null;
    const harness = makeHarness({
      guestArmedDelayMs: 1_800,
      getGuestPlayer: (preparedPlayer) => replacement ?? preparedPlayer,
      onGuestFallbackRequired: fallback,
    });
    harness.guest.advertiseCapability();
    harness.host.beginHostTransition({
      queueItemId: QUEUE_ITEM_ID,
      videoId: VIDEO_ID,
      subIndex: null,
    });
    vi.advanceTimersByTime(2_300);
    expect(harness.guest.getSnapshot()).toMatchObject({ phase: 'scheduled', fallback: true });
    replacement = makeFakeYtPlayer({ __state: 2, __videoId: VIDEO_ID, __currentTime: 80 });
    harness.guestPlayer.__log.length = 0;
    vi.advanceTimersByTime(180);
    expect(harness.guestPlayer.__log).toEqual([]);
    expect(replacement.__log).toEqual([]);
    expect(fallback).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ reason: 'prepare-failed' }),
    );
  });

  it.each([
    { commitDelay: 0, offset: 0, target: 0.1 },
    { commitDelay: 0, offset: 0.05, target: 0.1 },
    { commitDelay: 0, offset: -0.05, target: 0.1 },
    { commitDelay: 900, offset: 0, target: 1 },
  ])(
    'projects an excluded guest onto the canonical fallback deadline ($commitDelay ms, offset $offset)',
    ({ commitDelay, offset, target }) => {
      const onLearnedTimelineLeadMs = vi.fn();
      const harness = makeHarness({
        advanceClock: true,
        guestArmedDelayMs: commitDelay ? 2_300 : 1_800,
        guestPrepareDelayMs: commitDelay ? 500 : 0,
        hostCommitDelayMs: commitDelay,
        guestOffsetSec: offset,
        onGuestLearnedTimelineLeadMs: onLearnedTimelineLeadMs,
      });
      harness.guest.advertiseCapability();
      harness.host.beginHostTransition({
        queueItemId: QUEUE_ITEM_ID,
        videoId: VIDEO_ID,
        subIndex: null,
      });

      vi.advanceTimersByTime(4_000);

      expect(
        harness.hostOutbound.find((message) => message.type === 'youtube-zero-start-commit'),
      ).toMatchObject({ cohort: [HOST_ID] });
      const fallbackSeek = harness.guestPlayer.__log.filter((call) => call.op === 'seekTo').at(-1);
      expect(fallbackSeek?.args?.[0]).toBeCloseTo(target + offset);
      expect(harness.guestPlayer.getCurrentTime() - offset).toBeCloseTo(
        harness.hostPlayer.getCurrentTime(),
      );
      expect(onLearnedTimelineLeadMs).not.toHaveBeenCalled();
    },
  );

  it('does not learn an early next start from one transient, delayed timeline observation', () => {
    const onLearnedTimelineLeadMs = vi.fn();
    const harness = makeHarness({
      advanceClock: true,
      dropTimelineMessages: true,
      onGuestLearnedTimelineLeadMs: onLearnedTimelineLeadMs,
    });
    harness.guest.advertiseCapability();
    harness.host.beginHostTransition({
      queueItemId: QUEUE_ITEM_ID,
      videoId: VIDEO_ID,
      subIndex: null,
    });
    vi.advanceTimersByTime(620 + 700 + 2_250);

    const readGuestTime = harness.guestPlayer.getCurrentTime;
    harness.guestPlayer.getCurrentTime = () => readGuestTime() - 0.4;
    dispatchToGuest(harness.guest, latestTimeline(harness));
    harness.guestPlayer.getCurrentTime = readGuestTime;

    // A single late observation must not manufacture both stability samples.
    expect(onLearnedTimelineLeadMs).not.toHaveBeenCalled();
    harness.host.beginHostTransition({
      queueItemId: QUEUE_ITEM_ID,
      videoId: VIDEO_ID,
      subIndex: null,
    });
    vi.advanceTimersByTime(620 + 700);
    expect(harness.guestPlayer.getCurrentTime()).toBeCloseTo(harness.hostPlayer.getCurrentTime());
  });

  it.each(['raw-NaN', 'raw-infinity', 'converted-NaN'] as const)(
    'skips a nonfinite host position (%s) without stopping timeline polling',
    (invalid) => {
      let invalidTransform = invalid === 'converted-NaN';
      const harness = makeHarness({
        advanceClock: true,
        // A canonical projection may otherwise normalize an invalid raw read to zero.
        hostCanonicalTransform: (position) =>
          invalidTransform ? NaN : Number.isFinite(position) ? position : 0,
      });
      harness.guest.advertiseCapability();
      harness.host.beginHostTransition({
        queueItemId: QUEUE_ITEM_ID,
        videoId: VIDEO_ID,
        subIndex: null,
      });
      vi.advanceTimersByTime(620 + 700);
      const readHostTime = harness.hostPlayer.getCurrentTime;
      if (invalid === 'raw-NaN') harness.hostPlayer.getCurrentTime = () => NaN;
      if (invalid === 'raw-infinity') harness.hostPlayer.getCurrentTime = () => Infinity;
      vi.advanceTimersByTime(1_000);
      expect(
        harness.hostOutbound.filter((frame) => frame.type === 'youtube-zero-start-timeline'),
      ).toHaveLength(0);

      harness.hostPlayer.getCurrentTime = readHostTime;
      invalidTransform = false;
      vi.advanceTimersByTime(250);
      expect(latestTimeline(harness).positionSec).toBeCloseTo(1.25);
    },
  );

  it.each(['duplicate', 'out-of-order', 'queued burst', 'too-close source frames'] as const)(
    'does not treat %s as independent calibration observations',
    (delivery) => {
      const onLearnedTimelineLeadMs = vi.fn();
      const harness = makeHarness({
        advanceClock: true,
        dropTimelineMessages: true,
        onGuestLearnedTimelineLeadMs: onLearnedTimelineLeadMs,
      });
      harness.guest.advertiseCapability();
      harness.host.beginHostTransition({
        queueItemId: QUEUE_ITEM_ID,
        videoId: VIDEO_ID,
        subIndex: null,
      });
      vi.advanceTimersByTime(620 + 700 + 1_000);
      const first = latestTimeline(harness);
      vi.advanceTimersByTime(250);
      const adjacent = latestTimeline(harness);
      const readGuestTime = harness.guestPlayer.getCurrentTime;
      harness.guestPlayer.getCurrentTime = () => readGuestTime() - 0.4;

      if (delivery === 'queued burst') {
        vi.advanceTimersByTime(1_000);
        dispatchToGuest(harness.guest, first);
        dispatchToGuest(harness.guest, latestTimeline(harness));
      } else if (delivery === 'too-close source frames') {
        dispatchToGuest(harness.guest, adjacent);
        vi.advanceTimersByTime(750);
        const second = latestTimeline(harness);
        vi.advanceTimersByTime(250);
        dispatchToGuest(harness.guest, second);
      } else {
        dispatchToGuest(harness.guest, delivery === 'out-of-order' ? adjacent : first);
        vi.advanceTimersByTime(1_000);
        dispatchToGuest(harness.guest, first);
      }
      expect(onLearnedTimelineLeadMs).not.toHaveBeenCalled();
    },
  );

  it.each([
    'local-paused',
    'local-buffering',
    'host-paused',
    'host-buffering',
    'raw-NaN',
    'raw-infinity',
    'host-NaN',
    'host-time-infinity',
    'uncalibrated',
    'converted-NaN',
    'future-host-time',
    'stale-run',
  ] as const)('does not learn from %s observations', (invalid) => {
    const onLearnedTimelineLeadMs = vi.fn();
    let calibrated = true;
    const harness = makeHarness({
      advanceClock: true,
      dropTimelineMessages: true,
      isGuestClockCalibrated: () => calibrated,
      guestCanonicalTransform: (position) =>
        invalid === 'converted-NaN' ? NaN : Number.isFinite(position) ? position : 0,
      onGuestLearnedTimelineLeadMs: onLearnedTimelineLeadMs,
    });
    harness.guest.advertiseCapability();
    harness.host.beginHostTransition({
      queueItemId: QUEUE_ITEM_ID,
      videoId: VIDEO_ID,
      subIndex: null,
    });
    vi.advanceTimersByTime(620 + 700);
    const readGuestTime = harness.guestPlayer.getCurrentTime;
    const readGuestState = harness.guestPlayer.getPlayerState;
    for (let sample = 0; sample < 2; sample++) {
      vi.advanceTimersByTime(1_000);
      const frame = { ...latestTimeline(harness) };
      if (invalid === 'local-paused') harness.guestPlayer.getPlayerState = () => 2;
      if (invalid === 'local-buffering') harness.guestPlayer.getPlayerState = () => 3;
      if (invalid === 'host-paused') frame.playerState = 2;
      if (invalid === 'host-buffering') frame.playerState = 3;
      if (invalid === 'raw-NaN') harness.guestPlayer.getCurrentTime = () => NaN;
      if (invalid === 'raw-infinity') harness.guestPlayer.getCurrentTime = () => Infinity;
      if (invalid === 'host-NaN') frame.positionSec = NaN;
      if (invalid === 'host-time-infinity') frame.hostTime = Infinity;
      if (invalid === 'future-host-time') frame.hostTime += 1_000;
      if (invalid === 'stale-run') frame.runId = 'retired-run';
      if (invalid === 'uncalibrated') calibrated = false;
      dispatchToGuest(harness.guest, frame);
    }
    harness.guestPlayer.getCurrentTime = readGuestTime;
    harness.guestPlayer.getPlayerState = readGuestState;
    expect(onLearnedTimelineLeadMs).not.toHaveBeenCalled();
  });

  it('learns a stable iOS timeline residual and applies it to the next run', () => {
    const onLearnedTimelineLeadMs = vi.fn();
    const harness = makeHarness({
      hostPlatform: 'other',
      guestPlatform: 'ios',
      advanceClock: true,
      onGuestLearnedTimelineLeadMs: onLearnedTimelineLeadMs,
    });
    const readGuestTime = harness.guestPlayer.getCurrentTime;
    harness.guestPlayer.getCurrentTime = () => readGuestTime() + 0.085;

    expect(harness.guest.advertiseCapability()).toBe(true);
    expect(
      harness.host.beginHostTransition({
        queueItemId: QUEUE_ITEM_ID,
        videoId: VIDEO_ID,
        subIndex: null,
      }),
    ).toBe(true);
    vi.advanceTimersByTime(620 + 700 + 2_250);

    expect(onLearnedTimelineLeadMs).toHaveBeenLastCalledWith(
      expect.objectContaining({
        guestPlatform: 'ios',
        hostPlatform: 'other',
        previousTimelineLeadMs: 0,
        timelineLeadMs: -85,
        totalLeadMs: -85,
      }),
    );

    harness.guestOutbound.length = 0;
    expect(
      harness.host.beginHostTransition({
        queueItemId: QUEUE_ITEM_ID,
        videoId: VIDEO_ID,
        subIndex: null,
      }),
    ).toBe(true);
    vi.advanceTimersByTime(620);

    expect(
      [...harness.guestOutbound]
        .reverse()
        .find((message) => message.type === 'youtube-zero-start-armed'),
    ).toMatchObject({
      startLeadMs: -85,
      audibleBaseLeadMs: 0,
      timelineLeadMs: -85,
    });

    harness.host.reset();
    harness.guest.reset();
    harness.guestOutbound.length = 0;
    expect(harness.guest.advertiseCapability()).toBe(true);
    expect(
      harness.host.beginHostTransition({
        queueItemId: QUEUE_ITEM_ID,
        videoId: VIDEO_ID,
        subIndex: null,
      }),
    ).toBe(true);
    vi.advanceTimersByTime(620);

    expect(
      [...harness.guestOutbound]
        .reverse()
        .find((message) => message.type === 'youtube-zero-start-armed'),
    ).toMatchObject({
      startLeadMs: 0,
      audibleBaseLeadMs: 0,
      timelineLeadMs: 0,
    });
  });

  describe('signed participant offsets at the beginning of a track', () => {
    function begin(harness: Harness): number {
      expect(harness.guest.advertiseCapability()).toBe(true);
      expect(
        harness.host.beginHostTransition({
          queueItemId: QUEUE_ITEM_ID,
          videoId: VIDEO_ID,
          subIndex: null,
        }),
      ).toBe(true);
      vi.advanceTimersByTime(620);
      const commit = [...harness.hostOutbound]
        .reverse()
        .find((message) => message.type === 'youtube-zero-start-commit');
      if (!commit || commit.type !== 'youtube-zero-start-commit') {
        throw new Error('Expected a committed zero-start');
      }
      return commit.startAtHost;
    }

    it.each(
      (['android', 'ios', 'other'] as const).flatMap((hostPlatform) =>
        (['android', 'ios', 'other'] as const).flatMap((guestPlatform) =>
          [
            { hostOffset: 0, guestOffset: 0 },
            { hostOffset: 0.4, guestOffset: -0.4 },
            { hostOffset: -9.999, guestOffset: 9.999 },
          ].map((offsets) => ({ hostPlatform, guestPlatform, ...offsets })),
        ),
      ),
    )(
      'keeps one canonical timeline with own output delay: $hostPlatform/$guestPlatform manual $hostOffset/$guestOffset',
      ({ hostPlatform, guestPlatform, hostOffset, guestOffset }) => {
        const harness = makeHarness({
          advanceClock: true,
          hostPlatform,
          guestPlatform,
          hostOffsetSec: hostOffset,
          guestOffsetSec: guestOffset,
        });
        const startAt = begin(harness);
        vi.advanceTimersByTime(startAt - Date.now() + 12_000);
        const hostFixed = hostPlatform === 'android' ? 0.25 : 0;
        const guestFixed = guestPlatform === 'android' ? 0.25 : 0;
        expect(harness.hostPlayer.getCurrentTime() - hostFixed - hostOffset).toBeCloseTo(12, 5);
        expect(harness.guestPlayer.getCurrentTime() - guestFixed - guestOffset).toBeCloseTo(12, 5);
        const timeline = latestTimeline(harness);
        expect(timeline.positionSec).toBeCloseTo((timeline.hostTime - startAt) / 1_000, 5);
        expect(harness.hostPlayer.__log.filter((entry) => entry.op === 'playVideo')).toHaveLength(
          1,
        );
        expect(harness.guestPlayer.__log.filter((entry) => entry.op === 'playVideo')).toHaveLength(
          1,
        );
      },
    );

    it.each(
      [0, 0.4, -9.999].flatMap((manual) =>
        [
          { late: 30, ack: 0, media: 0 },
          { late: 30, ack: 80, media: 0 },
          { late: 150, ack: 80, media: 60 },
          { late: 0, ack: 80, media: 60 },
        ].map((timing) => ({ manual, ...timing })),
      ),
    )(
      'keeps the host canonical anchor through release $late / acknowledgement $ack / media $media ms, manual $manual',
      ({ late, ack, media, manual }) => {
        const started = vi.fn();
        const harness = makeHarness({
          advanceClock: true,
          hostPlatform: 'android',
          hostOffsetSec: manual,
          hostReleaseLatenessMs: late,
          onHostPlaybackStarted: started,
        });
        const startAt = begin(harness);
        harness.hostPlayer.__onStateChange = ({ data }) => {
          if (data === 1 && harness.host.getSnapshot().phase === 'starting') {
            if (ack > 0) setTimeout(() => harness.host.handlePlayerStateChange(data), ack);
            else harness.host.handlePlayerStateChange(data);
          } else harness.host.handlePlayerStateChange(data);
        };
        harness.hostPlayer.playVideo = () => {
          harness.hostPlayer.__log.push({ op: 'playVideo', at: Date.now() });
          if (media > 0) setTimeout(() => harness.hostPlayer.__setState(1), media);
          else harness.hostPlayer.__setState(1);
        };
        vi.advanceTimersByTime(startAt - Date.now() + Math.max(0, -manual * 1000) + 1_000);
        expect(started).toHaveBeenCalledOnce();
        const observation = started.mock.calls[0]![0];
        const applied = observation.localPositionSec - observation.canonicalPositionSec;
        expect(applied - manual).toBeCloseTo(
          0.25 - (late <= 40 ? late : 0) / 1000 - media / 1000,
          5,
        );
        const timeline = latestTimeline(harness);
        expect(timeline.positionSec).toBeCloseTo((timeline.hostTime - startAt) / 1000, 5);
        expect(harness.hostPlayer.__log.filter((entry) => entry.op === 'playVideo')).toHaveLength(
          1,
        );
      },
    );

    const negativeOffsets = [-0.1, -0.25, -1, -5, -9.999];
    it.each(
      (['host', 'guest'] as const).flatMap((role) =>
        negativeOffsets.map((offset) => ({ role, offset })),
      ),
    )('preserves $role offset $offset without skipping the beginning', ({ role, offset }) => {
      const harness = makeHarness({
        advanceClock: true,
        hostOffsetSec: role === 'host' ? offset : 0,
        guestOffsetSec: role === 'guest' ? offset : 0,
      });
      const startAt = begin(harness);
      const delayed = role === 'host' ? harness.host : harness.guest;
      const delayedPlayer = role === 'host' ? harness.hostPlayer : harness.guestPlayer;
      const otherPlayer = role === 'host' ? harness.guestPlayer : harness.hostPlayer;
      vi.advanceTimersByTime(startAt - Date.now());
      expect(delayed.getSnapshot().phase).toBe('scheduled');
      expect(delayedPlayer.getCurrentTime()).toBe(0);
      expect(delayedPlayer.__log.filter((call) => call.op === 'playVideo')).toHaveLength(0);
      expect(otherPlayer.__log.filter((call) => call.op === 'playVideo')).toHaveLength(1);

      vi.advanceTimersByTime(-offset * 1_000 - 1);
      expect(delayed.getSnapshot().phase).toBe('scheduled');
      expect(delayedPlayer.__log.filter((call) => call.op === 'playVideo')).toHaveLength(0);
      vi.advanceTimersByTime(1);
      expect(delayed.getSnapshot().phase).toBe('playing');
      expect(delayedPlayer.getCurrentTime()).toBe(0);
      expect(delayedPlayer.__log.filter((call) => call.op === 'playVideo')).toHaveLength(1);
      expect(delayedPlayer.__log.filter((call) => call.op === 'seekTo').at(-1)?.args?.[0]).toBe(0);
      expect(delayedPlayer.getCurrentTime() - otherPlayer.getCurrentTime()).toBeCloseTo(offset);
      vi.advanceTimersByTime(500);
      expect(delayedPlayer.getCurrentTime() - otherPlayer.getCurrentTime()).toBeCloseTo(offset);
    });

    it.each([
      { hostOffset: -1, guestOffset: -0.25 },
      { hostOffset: -0.25, guestOffset: -1 },
      { hostOffset: -5, guestOffset: -5 },
      { hostOffset: -0.25, guestOffset: 0.25 },
      { hostOffset: 0.25, guestOffset: -0.25 },
      { hostOffset: 0.25, guestOffset: 1 },
    ])(
      'keeps both offsets and the canonical deadline ($hostOffset / $guestOffset)',
      ({ hostOffset, guestOffset }) => {
        const learned = vi.fn();
        const harness = makeHarness({
          advanceClock: true,
          hostOffsetSec: hostOffset,
          guestOffsetSec: guestOffset,
          onGuestLearnedTimelineLeadMs: learned,
        });
        const startAt = begin(harness);
        vi.advanceTimersByTime(startAt - Date.now() + 6_000);
        expect(
          harness.guestPlayer.getCurrentTime() - harness.hostPlayer.getCurrentTime(),
        ).toBeCloseTo(guestOffset - hostOffset);
        const timeline = latestTimeline(harness);
        expect(timeline.positionSec).toBeCloseTo((timeline.hostTime - startAt) / 1_000);
        expect(
          harness.hostOutbound.filter((message) => message.type === 'youtube-zero-start-commit'),
        ).toHaveLength(1);
        for (const [update] of learned.mock.calls) {
          expect(update.timelineLeadMs).toBeCloseTo(0);
        }
      },
    );

    it('projects the host canonical position while its local speaker is still waiting', () => {
      const harness = makeHarness({ advanceClock: true, hostOffsetSec: -5 });
      const startAt = begin(harness);
      expect(harness.host.getPendingCanonicalPositionSec()).toBe(0);
      vi.advanceTimersByTime(startAt - Date.now() + 1_250);
      expect(harness.host.getSnapshot().phase).toBe('scheduled');
      expect(harness.hostPlayer.getCurrentTime()).toBe(0);
      expect(harness.host.getPendingCanonicalPositionSec()).toBeCloseTo(1.25);
      expect(harness.guestPlayer.getCurrentTime()).toBeCloseTo(1.25);
      vi.advanceTimersByTime(3_750);
      expect(harness.host.getPendingCanonicalPositionSec()).toBeNull();
      expect(harness.hostPlayer.getCurrentTime()).toBe(0);
      vi.advanceTimersByTime(250);
      expect(latestTimeline(harness).positionSec).toBeCloseTo(5.25);
    });

    it('keeps a delayed host release when a guest connection changes after the room has started', () => {
      const harness = makeHarness({ advanceClock: true, hostOffsetSec: -5 });
      const startAt = begin(harness);
      vi.advanceTimersByTime(startAt - Date.now() + 1_000);
      harness.guestPlayer.__log.length = 0;
      harness.host.handlePeerConnectionReplaced(GUEST_ID);
      expect(harness.host.getSnapshot().phase).toBe('scheduled');
      expect(harness.host.getPendingCanonicalPositionSec()).toBeCloseTo(1);
      expect(
        harness.hostOutbound.some((message) => message.type === 'youtube-zero-start-abort'),
      ).toBe(false);
      expect(harness.guestPlayer.__log.some((call) => call.op === 'pauseVideo')).toBe(false);
      vi.advanceTimersByTime(4_000);
      expect(harness.host.getSnapshot().phase).toBe('playing');
      expect(harness.hostPlayer.getCurrentTime()).toBe(0);
      expect(harness.guestPlayer.getCurrentTime()).toBeCloseTo(5);
    });

    it.each(['host', 'guest'] as const)(
      'starts the release acknowledgement timeout after the delayed %s play call',
      (role) => {
        const hostFallback = vi.fn();
        const guestFallback = vi.fn();
        const harness = makeHarness({
          advanceClock: true,
          hostOffsetSec: role === 'host' ? -5 : 0,
          guestOffsetSec: role === 'guest' ? -5 : 0,
          onHostFallbackRequired: hostFallback,
          onGuestFallbackRequired: guestFallback,
        });
        const startAt = begin(harness);
        const delayed = role === 'host' ? harness.host : harness.guest;
        const player = role === 'host' ? harness.hostPlayer : harness.guestPlayer;
        player.playVideo = vi.fn();
        vi.advanceTimersByTime(startAt - Date.now() + 4_999);
        expect(delayed.getSnapshot().phase).toBe('scheduled');
        expect(hostFallback).not.toHaveBeenCalled();
        expect(guestFallback).not.toHaveBeenCalled();
        vi.advanceTimersByTime(1);
        expect(player.playVideo).toHaveBeenCalledOnce();
        expect(delayed.getSnapshot().phase).toBe('starting');
        vi.advanceTimersByTime(1_799);
        expect(hostFallback).not.toHaveBeenCalled();
        expect(guestFallback).not.toHaveBeenCalled();
        vi.advanceTimersByTime(1);
        expect(delayed.isInFlight()).toBe(false);
        expect(role === 'host' ? hostFallback : guestFallback).toHaveBeenCalledOnce();
      },
    );

    it.each(['cancel', 'reset', 'successor'] as const)(
      'does not resurrect a delayed start after %s',
      (action) => {
        const options = { advanceClock: true, hostOffsetSec: -5, guestOffsetSec: -5 };
        const harness = makeHarness(options);
        const startAt = begin(harness);
        vi.advanceTimersByTime(startAt - Date.now() + 1_000);
        if (action === 'reset') {
          harness.host.reset();
          harness.guest.reset();
        } else if (action === 'cancel') {
          harness.host.cancel('superseded', true);
        } else {
          options.hostOffsetSec = 0;
          options.guestOffsetSec = 0;
          begin(harness);
          vi.advanceTimersByTime(700);
        }
        harness.hostPlayer.__log.length = 0;
        harness.guestPlayer.__log.length = 0;
        vi.advanceTimersByTime(10_000);
        for (const player of [harness.hostPlayer, harness.guestPlayer]) {
          expect(player.__log.filter((call) => call.op === 'playVideo')).toHaveLength(0);
        }
        expect(harness.host.getPendingCanonicalPositionSec()).toBeNull();
      },
    );

    it('preserves a negative correction across consecutive resident repeat starts', () => {
      const learned = vi.fn();
      const harness = makeHarness({
        advanceClock: true,
        guestOffsetSec: -0.25,
        hostVideoId: VIDEO_ID,
        guestVideoId: VIDEO_ID,
        hostMediaAction: 'resident-reposition',
        guestMediaAction: 'resident-reposition',
        onGuestLearnedTimelineLeadMs: learned,
      });
      for (let occurrence = 0; occurrence < 2; occurrence += 1) {
        const startAt = begin(harness);
        vi.advanceTimersByTime(startAt - Date.now() + 3_500);
        expect(
          harness.guestPlayer.getCurrentTime() - harness.hostPlayer.getCurrentTime(),
        ).toBeCloseTo(-0.25);
      }
      for (const [update] of learned.mock.calls) expect(update.timelineLeadMs).toBeCloseTo(0);
      for (const player of [harness.hostPlayer, harness.guestPlayer]) {
        expect(player.__log.some((call) => call.op === 'loadVideoById')).toBe(false);
      }
    });

    it('rebases a prepared negative-offset guest when its included COMMIT arrives after release', () => {
      const harness = makeHarness({
        advanceClock: true,
        guestOffsetSec: -0.25,
        hostCommitDelayMs: 1_200,
      });
      const startAt = begin(harness);
      vi.advanceTimersByTime(startAt - Date.now() + 499);
      expect(harness.guestPlayer.__log.filter((call) => call.op === 'playVideo')).toHaveLength(0);
      // Delivery schedules the already-late release for the next timer turn.
      vi.advanceTimersByTime(2);
      expect(harness.guestPlayer.getCurrentTime()).toBeCloseTo(0.25);
      expect(harness.hostPlayer.getCurrentTime()).toBeCloseTo(0.5);
      expect(
        harness.guestPlayer.getCurrentTime() - harness.hostPlayer.getCurrentTime(),
      ).toBeCloseTo(-0.25);
      expect(harness.guest.getSnapshot().fallback).toBe(false);
      vi.advanceTimersByTime(500);
      expect(
        harness.guestPlayer.getCurrentTime() - harness.hostPlayer.getCurrentTime(),
      ).toBeCloseTo(-0.25);
    });

    it('does not seek again when a prepared negative-offset guest releases on time', () => {
      const harness = makeHarness({ advanceClock: true, guestOffsetSec: -0.25 });
      const startAt = begin(harness);
      const seeks = harness.guestPlayer.__log.filter((call) => call.op === 'seekTo').length;
      vi.advanceTimersByTime(startAt - Date.now() + 250);
      expect(harness.guestPlayer.__log.filter((call) => call.op === 'seekTo')).toHaveLength(seeks);
      expect(harness.guestPlayer.getCurrentTime()).toBe(0);
      expect(harness.guest.getSnapshot().phase).toBe('playing');
    });

    it.each([-0.25, -1, -5])(
      'uses only the remaining negative offset in a late fallback (%s seconds)',
      (offset) => {
        const learned = vi.fn();
        const harness = makeHarness({
          advanceClock: true,
          guestOffsetSec: offset,
          guestArmedDelayMs: 1_800,
          onGuestLearnedTimelineLeadMs: learned,
        });
        expect(harness.guest.advertiseCapability()).toBe(true);
        harness.host.beginHostTransition({
          queueItemId: QUEUE_ITEM_ID,
          videoId: VIDEO_ID,
          subIndex: null,
        });
        vi.advanceTimersByTime(3_000 - offset * 1_000 - 1);
        expect(harness.guestPlayer.__log.filter((call) => call.op === 'playVideo')).toHaveLength(0);
        vi.advanceTimersByTime(1);
        expect(harness.guestPlayer.__log.filter((call) => call.op === 'playVideo')).toHaveLength(1);
        expect(harness.guestPlayer.getCurrentTime()).toBe(0);
        expect(
          harness.guestPlayer.getCurrentTime() - harness.hostPlayer.getCurrentTime(),
        ).toBeCloseTo(offset);
        expect(harness.guest.getSnapshot().fallback).toBe(true);
        expect(learned).not.toHaveBeenCalled();
      },
    );
  });
});
