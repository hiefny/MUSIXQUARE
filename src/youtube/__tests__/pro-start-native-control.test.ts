/**
 * @vitest-environment jsdom
 *
 * Whose pause it is around a PRO room's YouTube start: the real endpoint,
 * playback controller and native-control authority on a scripted iframe that
 * reports its states late, as a real one does. The start pauses the iframe
 * itself and publishes that pause only once it is ready, so none of its own
 * steps may reach the room as a command, while a press inside the video must.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bus } from '../../core/events.ts';
import { getState, resetState, setState } from '../../core/state.ts';
import { clearAllManagedTimers } from '../../core/timers.ts';
import { setPlaybackYouTubePlaying } from '../../player/ownership.ts';
import { initPlayback } from '../../player/playback.ts';
import { initPlaylist } from '../../player/playlist.ts';
import {
  registerProPlaybackCommandHandler,
  registerProPlaybackMediaEndpoint,
  resetProPlaybackAuthorityHooks,
  type ProPlaybackUserIntent,
} from '../../pro-room/playback-authority-hooks.ts';
import type { QueueItemId, RoomCapability } from '../../types/index.ts';
import { isLocalYouTubePaused, resetYouTubeModuleState, setLocalYouTubePaused } from '../_state.ts';
import { cancelYouTubeAuthorityPreparation } from '../iframe.ts';
import { initYouTubeNativeControlAuthority } from '../native-control-authority.ts';
import { initYouTube, stopYouTubeMode } from '../player.ts';
import { resetYouTubeSyncState } from '../sync.ts';
import type { FakeYtPlayer } from './__helpers__/fake-yt-player.ts';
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

const PRO = createProEndpointFixture({
  roomCode: '000001',
  roomEpoch: 701,
  queueItemId: '67000000-0000-4000-8000-000000000031' as QueueItemId,
  videoId: 'proNative01',
  transitionId: `transition_${'n'.repeat(22)}`,
});
const startFakeClock = createFakeClockStarter(Date.UTC(2026, 11, 26, 0, 0, 0));

beforeEach(() => {
  startFakeClock();
  clearAllManagedTimers();
  resetState();
  bus.clear();
  vi.clearAllMocks();
  resetYouTubeModuleState();
  resetYouTubeSyncState();
  setLocalYouTubePaused(false);
  resetProPlaybackAuthorityHooks();
  registerProPlaybackMediaEndpoint(null);
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => Response.json({ title: 'Synthetic video' })),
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

interface ProRoom {
  readonly fake: FakeYtPlayer;
  readonly commands: ProPlaybackUserIntent[];
  prepare(positionSeconds: number, timingMode: ProTimingMode): void;
  commit(): void;
  /** Somebody pauses the room: the start in preparation ends and the room rests. */
  pauseRoom(positionSeconds: number): void;
  /** The whole room starts at `positionSeconds`, then runs for `ms`. */
  start(positionSeconds: number, timingMode: ProTimingMode, ms: number): Promise<void>;
}

/** A participant whose room already plays while its own iframe still rests at 0:00. */
async function joinPlayingRoom(
  capabilities: RoomCapability[],
  iframeInit: Partial<FakeYtPlayer> = {},
): Promise<ProRoom> {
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
      name: 'Synthetic video',
      videoId: PRO.identity.videoId,
      playlistId: null,
    },
  ]);
  const fake = await loadResidentIframe(
    installScriptedIframeApi({ __stateNotifyDelayMs: 25, ...iframeInit }),
    {
      queueItemId: PRO.identity.queueItemId,
      videoId: PRO.identity.videoId,
      positionSeconds: 0,
    },
  );
  setPlaybackYouTubePlaying();
  // The authority observes from here on: loading is not this suite's subject.
  initYouTubeNativeControlAuthority();

  const participant = PRO.createParticipant();
  const commands: ProPlaybackUserIntent[] = [];
  registerProPlaybackCommandHandler((intent) => {
    commands.push(intent);
  });
  let revision = 1;
  let transition = 0;
  let pending: { positionSeconds: number; timingMode: ProTimingMode; id: string } | null = null;
  const prepare: ProRoom['prepare'] = (positionSeconds, timingMode) => {
    const id = `transition_${String(++transition).padStart(22, 'n')}`;
    pending = { positionSeconds, timingMode, id };
    participant.controller.acceptPrepare(
      PRO.prepareEvent(revision, positionSeconds, timingMode, id),
    );
  };
  const commit = (): void => {
    const { positionSeconds, timingMode, id } = pending!;
    revision += 1;
    participant.controller.acceptCommit(PRO.commitEvent(revision, positionSeconds, timingMode, id));
  };
  const pauseRoom = (positionSeconds: number): void => {
    if (pending) participant.controller.acceptCancel(pending.id);
    revision += 1;
    const event = PRO.commitEvent(revision, positionSeconds, 'scheduled-control', null);
    participant.controller.acceptCommit({
      ...event,
      playback: { ...event.playback, state: 'paused' },
    });
  };
  return {
    fake,
    commands,
    prepare,
    commit,
    pauseRoom,
    start: async (positionSeconds, timingMode, ms) => {
      prepare(positionSeconds, timingMode);
      await vi.advanceTimersByTimeAsync(1_000);
      commit();
      await vi.advanceTimersByTimeAsync(ms);
    },
  };
}

/** The iframe reports every start as a real one does: BUFFERING, then PLAYING `ms` later. */
function bufferBeforePlaying(fake: FakeYtPlayer, ms: number): void {
  const report = fake.__onStateChange!;
  fake.__onStateChange = (event) => {
    if (event.data !== 1) return report(event);
    report({ ...event, data: 3 });
    setTimeout(() => report(event), ms);
  };
}

/** getPlayerState answers what the iframe last reported, as the real API's cache does. */
function answerStateWhenReported(fake: FakeYtPlayer): void {
  let reported = fake.__state;
  const report = fake.__onStateChange!;
  fake.__onStateChange = (event) => {
    reported = event.data;
    report(event);
  };
  fake.getPlayerState = () => reported;
}

describe("a PRO start's own pause stays off the room", () => {
  it.each([
    ['at once', {}],
    ['late', { __stateNotifyDelayMs: 160 }],
    [
      'inside the command, with a pause in every seek',
      { __stateNotifyDelayMs: null, __seekStateSequence: [3, 2] },
    ],
  ] as const)('joins, then lines up again, on a player that answers %s', async (_when, init) => {
    const room = await joinPlayingRoom(['playback.control'], {
      ...init,
      __seekStateSequence: [...('__seekStateSequence' in init ? init.__seekStateSequence : [])],
    });

    room.prepare(0, 'zero-start');
    await vi.advanceTimersByTimeAsync(1_000);
    // READY rests the iframe, and only then is the pause published.
    expect(getState('playback.activity')).toBe('paused');
    expect(room.commands).toEqual([]);
    room.commit();
    await vi.advanceTimersByTimeAsync(3_000);
    expect(getState('playback.activity')).toBe('playing');

    await room.start(4, 'scheduled-control', 3_000);
    expect(getState('playback.activity')).toBe('playing');
    expect(room.fake.__state).toBe(1);
    expect(room.commands).toEqual([]);
  });

  it('keeps a listener who cannot control the room with it', async () => {
    const room = await joinPlayingRoom([]);

    room.prepare(0, 'zero-start');
    await vi.advanceTimersByTimeAsync(1_000);

    expect(getState('playback.activity')).toBe('paused');
    expect(isLocalYouTubePaused()).toBe(false);
  });

  it('reads nothing into a pause the player never reported', async () => {
    const room = await joinPlayingRoom(['playback.control']);
    const report = room.fake.__onStateChange;
    room.fake.__onStateChange = (event) => {
      if (event.data !== 2) report?.(event);
    };

    await room.start(0, 'zero-start', 3_000);

    expect(getState('playback.activity')).toBe('playing');
    expect(room.commands).toEqual([]);

    // Its record does not outlive the start either: the next pause is a press.
    room.fake.__onStateChange = report;
    room.fake.__setState(2);
    await vi.advanceTimersByTimeAsync(100);
    expect(room.commands).toMatchObject([{ kind: 'pause' }]);
  });

  it('reads nothing into a start that gives up and leaves the video paused', async () => {
    const room = await joinPlayingRoom(['playback.control']);

    room.prepare(0, 'zero-start');
    await vi.advanceTimersByTimeAsync(100);
    cancelYouTubeAuthorityPreparation();
    await vi.advanceTimersByTimeAsync(2_000);

    expect(getState('playback.activity')).toBe('paused');
    expect(room.commands).toEqual([]);
  });

  it.each([20, 60, 150])(
    'leaves the room paused when a pause overtakes a start the player answers %i ms late',
    async (delay) => {
      const room = await joinPlayingRoom(['playback.control'], { __stateNotifyDelayMs: delay });
      answerStateWhenReported(room.fake);
      let position = 0;
      for (let after = 0; after <= delay; after += 10) {
        // The start before it is long over, so none of its records is left.
        await room.start(position, position ? 'scheduled-control' : 'zero-start', 6_000);
        expect(getState('playback.activity')).toBe('playing');

        position += 20;
        room.prepare(position, 'scheduled-control');
        await vi.advanceTimersByTimeAsync(after);
        room.pauseRoom(position);
        await vi.advanceTimersByTimeAsync(3_000);

        expect(room.commands, `paused ${after} ms after the start`).toEqual([]);
        expect(getState('playback.activity')).toBe('paused');
      }

      // A press in the resting video still starts the room.
      room.fake.__setState(1);
      await vi.advanceTimersByTimeAsync(delay + 10);
      expect(room.commands).toMatchObject([{ kind: 'play' }]);
    },
  );

  it.each([
    ['the start, reported once', 25, 1, 1, 0],
    ['the start, reported twice', 25, 1, 2, 0],
    ['the start, reported late', 160, 1, 1, 0],
    ['lining up again', 25, 2, 1, 0],
    ['the start, on a player that buffers first', 25, 1, 1, 200],
    ['lining up again, on a player that buffers first', 25, 2, 1, 200],
  ] as const)(
    'pauses the room on a press in the video just after %s',
    async (_when, delay, starts, times, bufferingMs) => {
      const room = await joinPlayingRoom(['playback.control'], { __stateNotifyDelayMs: delay });
      if (bufferingMs) bufferBeforePlaying(room.fake, bufferingMs);
      if (starts === 2) await room.start(0, 'zero-start', 3_000);
      room.prepare(starts === 2 ? 4 : 0, starts === 2 ? 'scheduled-control' : 'zero-start');
      await vi.advanceTimersByTimeAsync(1_000);
      room.commit();
      // Fake time moves with real time here, and this start needs most of a second.
      await vi.waitFor(() => expect(room.fake.__state).toBe(1), { timeout: 10_000 });
      await vi.advanceTimersByTimeAsync(delay + bufferingMs + 100);

      room.fake.__setState(2);
      if (times === 2) room.fake.__onStateChange?.({ data: 2, target: room.fake });
      await vi.advanceTimersByTimeAsync(delay + 10);

      expect(room.commands).toMatchObject([
        { kind: 'pause', queueItemId: PRO.identity.queueItemId },
      ]);
    },
  );
});
