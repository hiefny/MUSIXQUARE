/**
 * @vitest-environment jsdom
 *
 * Where a PRO room starts a live broadcast, at the real YouTube endpoint and
 * the real playback controller, on a scripted iframe that behaves like a live
 * (live-iframe.ts). The rows play the server: a routed `select` answers with
 * the next PREPARE, and a READY with its COMMIT.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bus } from '../../core/events.ts';
import { resetState, setState } from '../../core/state.ts';
import { clearAllManagedTimers } from '../../core/timers.ts';
import { initPlayback } from '../../player/playback.ts';
import { initPlaylist } from '../../player/playlist.ts';
import {
  registerProPlaybackCommandHandler,
  registerProPlaybackMediaEndpoint,
  resetProPlaybackAuthorityHooks,
  type ProPlaybackUserIntent,
} from '../../pro-room/playback-authority-hooks.ts';
import type { QueueItemId } from '../../types/index.ts';
import { cancelYouTubeAuthorityPreparation } from '../iframe.ts';
import { initYouTube, stopYouTubeMode } from '../player.ts';
import { resetYouTubeModuleState } from '../_state.ts';
import { resetYouTubeSyncState } from '../sync.ts';
import { YOUTUBE_LIVE_HEAD_TOLERANCE_SEC } from '../constants.ts';
import type { FakeYtPlayer } from './__helpers__/fake-yt-player.ts';
import { makeIframeLive } from './__helpers__/live-iframe.ts';
import {
  createProEndpointFixture,
  type ProTimingMode,
} from './__helpers__/pro-endpoint-harness.ts';
import { installScriptedIframeApi, loadResidentIframe } from './__helpers__/scripted-iframe-api.ts';
import { createFakeClockStarter } from './__helpers__/standard-start-harness.ts';

vi.mock('../../core/log.ts', () => ({
  log: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));
vi.mock('../../ui/toast.ts', () => ({
  showToast: vi.fn(),
  showLoader: vi.fn(),
  updateLoader: vi.fn(),
}));
vi.mock('../../network/peer.ts', () => ({
  broadcast: vi.fn(),
  safeSend: vi.fn(),
  sendToHost: vi.fn(),
}));
vi.mock('../../pro-room/network-bridge.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../pro-room/network-bridge.ts')>();
  const snapshot = () => ({
    generation: 1,
    sampleId: 1,
    offsetMs: 0,
    rttMs: 10,
    sampledAtMs: performance.now(),
    roundId: 1,
    source: 'ready' as const,
  });
  return {
    ...actual,
    getProRoomServerNow: () => Date.now(),
    isProRoomServerClockCalibrated: () => true,
    captureProRoomServerClockSnapshot: () => snapshot(),
    isProRoomClockSnapshotCurrent: () => true,
    acquireProRoomServerClock: async (options: {
      serverDeadlineAtMs?: number;
      signal?: AbortSignal;
    }) =>
      !options.signal?.aborted && Date.now() <= (options.serverDeadlineAtMs ?? Infinity)
        ? snapshot()
        : null,
  };
});

const HOUR = 3_600;
const PRO = createProEndpointFixture({
  roomCode: '000001',
  roomEpoch: 700,
  queueItemId: '67000000-0000-4000-8000-000000000021' as QueueItemId,
  videoId: 'proLiveSt01',
  transitionId: `transition_${'l'.repeat(22)}`,
});
const startFakeClock = createFakeClockStarter(Date.UTC(2026, 11, 25, 0, 0, 0));

beforeEach(() => {
  startFakeClock();
  clearAllManagedTimers();
  resetState();
  bus.clear();
  vi.clearAllMocks();
  resetYouTubeModuleState();
  resetYouTubeSyncState();
  resetProPlaybackAuthorityHooks();
  registerProPlaybackMediaEndpoint(null);
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => Response.json({ title: 'Synthetic live' })),
  );
  document.body.innerHTML =
    '<div class="video-wrapper"><div id="youtube-player-container"><div id="youtube-player"></div></div></div>';
});

afterEach(() => {
  PRO.resetControllers();
  resetProPlaybackAuthorityHooks();
  registerProPlaybackMediaEndpoint(null);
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
  delete window.onYouTubeIframeAPIReady;
});

interface ProLiveRoom {
  readonly fake: FakeYtPlayer;
  readonly commands: ProPlaybackUserIntent[];
  /** The positions the room committed, in order. */
  readonly committed: number[];
  /** The server prepares playing media at `positionSeconds`, then runs for `ms`. */
  play(positionSeconds: number, timingMode: ProTimingMode, ms: number): Promise<void>;
}

async function setUpProRoom(capabilities: 'playback.control'[]): Promise<ProLiveRoom> {
  initPlayback();
  initYouTube();
  initPlaylist();
  setState('room.context', {
    kind: 'pro',
    roomId: PRO.identity.roomCode,
    role: 'member',
    coordinatorId: null,
    epoch: PRO.identity.roomEpoch,
    snapshotRevision: 1,
    capabilities,
  });
  setState('setup.sessionStarted', true);
  setState('audio.masterVolume', 1);
  setState('playlist.items', [
    {
      queueItemId: PRO.identity.queueItemId,
      type: 'youtube',
      name: 'Synthetic live',
      videoId: PRO.identity.videoId,
      playlistId: null,
    },
  ]);
  const fake = await loadResidentIframe(installScriptedIframeApi(), {
    queueItemId: PRO.identity.queueItemId,
    videoId: PRO.identity.videoId,
    positionSeconds: 0,
  });
  const participant = PRO.createParticipant();
  const commands: ProPlaybackUserIntent[] = [];
  const committed: number[] = [];
  let revision = 1;
  let transition = 0;
  let pending: { id: string; positionSeconds: number; timingMode: ProTimingMode } | null = null;
  const prepare = (positionSeconds: number, timingMode: ProTimingMode): void => {
    transition += 1;
    pending = {
      id: `transition_${String(transition).padStart(22, 'l')}`,
      positionSeconds,
      timingMode,
    };
    participant.controller.acceptPrepare(
      PRO.prepareEvent(revision, positionSeconds, timingMode, pending.id),
    );
  };
  registerProPlaybackCommandHandler((intent) => {
    commands.push(intent);
    if (intent.kind === 'select')
      setTimeout(() => prepare(intent.positionSeconds, 'zero-start'), 50);
  });
  participant.reportReady.mockImplementation(async (report: { transitionId: string }) => {
    const ready = pending;
    if (!ready || report.transitionId !== ready.id) return 'waiting';
    pending = null;
    revision += 1;
    committed.push(ready.positionSeconds);
    const commit = PRO.commitEvent(revision, ready.positionSeconds, ready.timingMode, ready.id);
    setTimeout(() => participant.controller.acceptCommit(commit), 0);
    return 'waiting';
  });
  return {
    fake,
    commands,
    committed,
    play: async (positionSeconds, timingMode, ms) => {
      prepare(positionSeconds, timingMode);
      await vi.advanceTimersByTimeAsync(ms);
    },
  };
}

function expectNow(position: number, head: number): void {
  expect(position).toBeLessThanOrEqual(head);
  expect(head - position).toBeLessThanOrEqual(YOUTUBE_LIVE_HEAD_TOLERANCE_SEC);
}

describe('a PRO room starts a live at one shared position', () => {
  it.each([
    ['one that no longer rewinds to 0:00', 30 * HOUR, 4 * HOUR],
    ['one that still rewinds to 0:00', 40 * 60, 12 * HOUR],
  ])('moves a fresh start to the current point, for %s', async (_case, ageSec, rewindSec) => {
    const room = await setUpProRoom(['playback.control']);
    const live = makeIframeLive(room.fake, { ageSec, rewindSec });

    await room.play(0, 'zero-start', 8_000);

    expect(room.commands).toHaveLength(1);
    expect(room.commands[0]).toMatchObject({
      kind: 'select',
      queueItemId: PRO.identity.queueItemId,
      youtubeVideoId: PRO.identity.videoId,
      youtubeSubIndex: 0,
    });
    // The old 0:00 is never committed; the room's one start is.
    expect(room.committed).toEqual([room.commands[0]!.positionSeconds]);
    expect(room.fake.__state).toBe(1);
    expect(room.fake.__muted).toBe(false);
    expectNow(room.fake.getCurrentTime(), live.head());
  });

  it('keeps a seek to the beginning of a live that still holds it', async () => {
    const room = await setUpProRoom(['playback.control']);
    makeIframeLive(room.fake, { ageSec: 40 * 60, rewindSec: 12 * HOUR });

    await room.play(0, 'scheduled-control', 6_000);

    expect(room.commands).toEqual([]);
    expect(room.committed).toEqual([0]);
    expect(room.fake.__state).toBe(1);
    expect(room.fake.getCurrentTime()).toBeLessThan(10);
  });

  it('moves a seek the live no longer holds to where the live starts', async () => {
    const room = await setUpProRoom(['playback.control']);
    const live = makeIframeLive(room.fake, { ageSec: 30 * HOUR, rewindSec: 4 * HOUR });

    await room.play(0, 'scheduled-control', 8_000);

    expect(room.commands).toHaveLength(1);
    const oldest = live.head() - 4 * HOUR;
    expect(room.fake.__state).toBe(1);
    expect(Math.abs(room.fake.getCurrentTime() - oldest)).toBeLessThan(30);
  });

  it('plays the live on a listener that cannot move the room', async () => {
    const room = await setUpProRoom([]);
    makeIframeLive(room.fake, { ageSec: 30 * HOUR, rewindSec: 4 * HOUR });

    await room.play(0, 'zero-start', 8_000);

    expect(room.commands).toEqual([]);
    expect(room.fake.__state).toBe(1);
    expect(room.fake.__muted).toBe(false);
  });

  it('leaves an ordinary video’s common start at 0:00', async () => {
    const room = await setUpProRoom(['playback.control']);

    await room.play(0, 'zero-start', 5_000);

    expect(room.commands).toEqual([]);
    expect(room.committed).toEqual([0]);
    expect(room.fake.__state).toBe(1);
    expect(room.fake.getCurrentTime()).toBeLessThan(5);
  });

  it('reports a live’s end without a length', async () => {
    const room = await setUpProRoom(['playback.control']);
    makeIframeLive(room.fake, { ageSec: 40 * 60, rewindSec: 12 * HOUR });
    await room.play(0, 'zero-start', 8_000);
    room.commands.length = 0;

    room.fake.__setState(0);
    await vi.advanceTimersByTimeAsync(1_000);

    expect(room.commands[0]).toMatchObject({ kind: 'ended', durationSeconds: null });
  });
});
