import { describe, expect, it, vi } from 'vitest';

import type { YouTubePlayerInstance } from '../_state.ts';
import { YOUTUBE_PAUSE_REPORT_MS } from '../constants.ts';
import {
  classifyYouTubeStableStateOrigin,
  consumeYouTubeStartOwnedState,
  expectYouTubeStableActivity,
  forgetUnreportedYouTubePause,
  instrumentYouTubeStableControls,
  isYouTubeBufferingForRestingSeek,
  isYouTubePauseUnreported,
  observeYouTubeProgrammaticSeekState,
} from '../native-control-origin.ts';

function createPlayer(initialState: number): YouTubePlayerInstance & { state: number } {
  let state = initialState;
  const player = {
    get state() {
      return state;
    },
    set state(value: number) {
      state = value;
    },
    playVideo: () => {
      state = 1;
    },
    pauseVideo: () => {
      state = 2;
    },
    loadVideoById: () => {
      state = 1;
    },
    loadPlaylist: () => {
      state = 1;
    },
    cueVideoById: () => {
      state = 2;
    },
    cuePlaylist: () => {
      state = 2;
    },
    getPlayerState: () => state,
  } as unknown as YouTubePlayerInstance & { state: number };
  return player;
}

describe('YouTube stable-control origin tracking', () => {
  it('classifies application play and pause calls as programmatic', () => {
    const player = createPlayer(2);
    expect(instrumentYouTubeStableControls(player)).toBe(true);

    player.playVideo();
    expect(classifyYouTubeStableStateOrigin(player, 'playing')).toBe('programmatic');

    player.pauseVideo();
    expect(classifyYouTubeStableStateOrigin(player, 'paused')).toBe('programmatic');
  });

  it('classifies application load and cue calls as programmatic', () => {
    const player = createPlayer(2);
    expect(instrumentYouTubeStableControls(player)).toBe(true);

    player.loadVideoById('video');
    expect(classifyYouTubeStableStateOrigin(player, 'playing')).toBe('programmatic');

    player.cueVideoById?.('video');
    expect(classifyYouTubeStableStateOrigin(player, 'paused')).toBe('programmatic');
  });

  it('arms load commands even when the outgoing iframe is already playing', () => {
    const player = createPlayer(1);
    expect(instrumentYouTubeStableControls(player)).toBe(true);

    player.loadVideoById('next-video');
    expect(classifyYouTubeStableStateOrigin(player, 'playing')).toBe('programmatic');
  });

  it('classifies an iframe-only stable transition as native', () => {
    const player = createPlayer(1);
    expect(instrumentYouTubeStableControls(player)).toBe(true);

    player.state = 2; // OS/iframe changed state without invoking pauseVideo().
    expect(classifyYouTubeStableStateOrigin(player, 'paused')).toBe('native');
  });

  it('arms the initial state expected from a newly-ready iframe', () => {
    const player = createPlayer(-1);
    expect(expectYouTubeStableActivity(player, 'playing')).toBe(true);

    player.state = 1;
    expect(classifyYouTubeStableStateOrigin(player, 'playing')).toBe('programmatic');
  });

  it('drops superseded cue expectations when a later play is observed', () => {
    const player = createPlayer(1);
    expect(instrumentYouTubeStableControls(player)).toBe(true);

    player.cueVideoById?.('video');
    player.playVideo();
    expect(classifyYouTubeStableStateOrigin(player, 'playing')).toBe('programmatic');

    player.state = 2;
    expect(classifyYouTubeStableStateOrigin(player, 'paused')).toBe('native');
  });

  it.each([
    { from: 1, state: 'playing', commands: ['pauseVideo', 'playVideo'] },
    { from: 2, state: 'paused', commands: ['playVideo', 'pauseVideo'] },
  ] as const)(
    'expects $commands issued back to back while the player still reports $state',
    ({ from, state, commands }) => {
      const player = createPlayer(from);
      // Neither command has reached the player's own report yet.
      Object.assign(player, { playVideo: () => undefined, pauseVideo: () => undefined });
      expect(instrumentYouTubeStableControls(player)).toBe(true);

      for (const command of commands) player[command]();

      const between = state === 'playing' ? 'paused' : 'playing';
      expect(classifyYouTubeStableStateOrigin(player, between)).toBe('programmatic');
      expect(classifyYouTubeStableStateOrigin(player, state)).toBe('programmatic');
      // Both answers have come: whatever changes next is a press.
      expect(classifyYouTubeStableStateOrigin(player, between)).toBe('native');
      expect(classifyYouTubeStableStateOrigin(player, state)).toBe('native');

      // A command for what the player already does leaves nothing waiting.
      player[commands[1]]();
      expect(classifyYouTubeStableStateOrigin(player, state)).toBe('native');
    },
  );

  it('keeps what a start publishes its own until a callback no start took arrives', () => {
    const player = createPlayer(1);
    expect(instrumentYouTubeStableControls(player)).toBe(true);

    player.pauseVideo();
    consumeYouTubeStartOwnedState(player, 2);
    expect(classifyYouTubeStableStateOrigin(player, 'paused')).toBe('programmatic');

    // The start plays; the pause after it is a press, however soon it comes.
    player.playVideo();
    observeYouTubeProgrammaticSeekState(player, 1);
    expect(classifyYouTubeStableStateOrigin(player, 'playing')).toBe('programmatic');
    observeYouTubeProgrammaticSeekState(player, 2);
    expect(classifyYouTubeStableStateOrigin(player, 'paused')).toBe('native');
  });

  it('does not leave an expectation behind when a wrapped command throws', () => {
    const player = createPlayer(2);
    player.playVideo = () => {
      throw new Error('iframe unavailable');
    };
    expect(instrumentYouTubeStableControls(player)).toBe(true);

    expect(() => player.playVideo()).toThrow('iframe unavailable');
    player.state = 1;
    expect(classifyYouTubeStableStateOrigin(player, 'playing')).toBe('native');
  });

  it.each(['gets ready', 'is cued'])(
    'takes no video that %s for one the app has paused',
    (rest) => {
      const player = createPlayer(-1);
      expect(instrumentYouTubeStableControls(player)).toBe(true);
      if (rest === 'is cued') player.cueVideoById?.('video');
      else expectYouTubeStableActivity(player, 'paused');

      player.state = 1; // Somebody pressed the video itself.
      expect(isYouTubePauseUnreported(player)).toBe(false);
    },
  );

  it('counts a pause until the video reports it or a press inside the video plays it', () => {
    const player = createPlayer(1);
    // The iframe answers late: until its report the player reads as playing.
    Object.assign(player, { pauseVideo: () => undefined });
    expect(instrumentYouTubeStableControls(player)).toBe(true);

    player.pauseVideo();
    expect(isYouTubePauseUnreported(player)).toBe(true);
    expect(classifyYouTubeStableStateOrigin(player, 'paused')).toBe('programmatic');
    expect(isYouTubePauseUnreported(player)).toBe(false);

    player.pauseVideo();
    forgetUnreportedYouTubePause(player);
    expect(isYouTubePauseUnreported(player)).toBe(false);
    // A report that still comes is the app's all the same.
    expect(classifyYouTubeStableStateOrigin(player, 'paused')).toBe('programmatic');
  });

  it('counts no pause that the video has reported, whatever else it still owes', () => {
    const player = createPlayer(1);
    Object.assign(player, { playVideo: () => undefined, pauseVideo: () => undefined });
    expect(instrumentYouTubeStableControls(player)).toBe(true);
    player.state = 5;
    expectYouTubeStableActivity(player, 'paused'); // It got ready, which it never reports.
    player.playVideo();
    player.state = 1;
    player.pauseVideo();
    expect(isYouTubePauseUnreported(player)).toBe(true);

    consumeYouTubeStartOwnedState(player, 2);
    expect(isYouTubePauseUnreported(player)).toBe(false);
  });

  it('counts a pause no longer once the video plays on for longer than a report takes', () => {
    vi.useFakeTimers();
    try {
      const player = createPlayer(3);
      Object.assign(player, { pauseVideo: () => undefined });
      expect(instrumentYouTubeStableControls(player)).toBe(true);
      player.pauseVideo();
      player.state = 1;
      vi.advanceTimersByTime(YOUTUBE_PAUSE_REPORT_MS);
      expect(isYouTubePauseUnreported(player)).toBe(true);
      vi.advanceTimersByTime(1);
      expect(isYouTubePauseUnreported(player)).toBe(false);
      // One that buffers never reports it.
      player.state = 3;
      expect(isYouTubePauseUnreported(player)).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it.each([
    { video: 'a cued', from: 5, play: false, resting: true },
    { video: 'an unstarted', from: -1, play: false, resting: true },
    { video: 'a paused', from: 2, play: false, resting: false },
    { video: 'a cued and then played', from: 5, play: true, resting: false },
  ])('knows whether $video video buffers only for a seek', ({ from, play, resting }) => {
    const player = createPlayer(from);
    Object.assign(player, {
      playVideo: () => undefined,
      seekTo: () => undefined,
      getCurrentTime: () => 0,
      getVideoData: () => ({ video_id: 'video' }),
    });
    expect(instrumentYouTubeStableControls(player)).toBe(true);
    expect(isYouTubeBufferingForRestingSeek(player)).toBe(false);
    player.seekTo(42, true);
    if (play) player.playVideo();
    player.state = 3;
    observeYouTubeProgrammaticSeekState(player, 3);
    expect(isYouTubeBufferingForRestingSeek(player)).toBe(resting);
  });

  it.each([
    { video: 'a cued', from: 5, repeated: false, origin: 'programmatic' },
    { video: 'a cued and twice sought', from: 5, repeated: true, origin: 'programmatic' },
    { video: 'an unstarted', from: -1, repeated: false, origin: 'programmatic' },
    { video: 'a paused', from: 2, repeated: false, origin: 'native' },
  ])(
    'classifies the slow start after a seek of $video video as $origin',
    ({ from, repeated, origin }) => {
      vi.useFakeTimers();
      try {
        const player = createPlayer(from);
        let position = 0;
        Object.assign(player, {
          seekTo: (target: number) => (position = target),
          getCurrentTime: () => position,
          getVideoData: () => ({ video_id: 'video' }),
        });
        expect(instrumentYouTubeStableControls(player)).toBe(true);

        player.seekTo(42, true);
        player.state = 3;
        observeYouTubeProgrammaticSeekState(player, 3);
        if (repeated) {
          vi.advanceTimersByTime(1_000);
          player.seekTo(45, true);
        }
        vi.advanceTimersByTime(6_000);
        // It has already played past the target when the state arrives.
        position += 3;
        observeYouTubeProgrammaticSeekState(player, 1);
        expect(classifyYouTubeStableStateOrigin(player, 'playing')).toBe(origin);

        // The start ends the seek: the next change is a press on the iframe.
        observeYouTubeProgrammaticSeekState(player, 2);
        expect(classifyYouTubeStableStateOrigin(player, 'paused')).toBe('native');
      } finally {
        vi.useRealTimers();
      }
    },
  );

  // Steps are [ms after the first seek, reported state], or a repeated seek.
  const SEEK = 'seek';
  const CUED = 5;
  const UNSTARTED = -1;
  it.each<{
    order: string;
    from: number;
    steps: Array<[number, number | typeof SEEK]>;
    origin: 'programmatic' | 'native';
  }>([
    {
      order: 'a cued video that buffers past the deadline',
      from: CUED,
      steps: [
        [200, 3],
        [6_000, 1],
      ],
      origin: 'programmatic',
    },
    {
      order: 'a cued video that reports unstarted before it buffers',
      from: CUED,
      steps: [
        [100, UNSTARTED],
        [200, 3],
        [10_000, 1],
      ],
      origin: 'programmatic',
    },
    {
      order: 'a start given up as unstarted, then a late start',
      from: CUED,
      steps: [
        [200, 3],
        [500, UNSTARTED],
        [6_000, 3],
        [6_200, 1],
      ],
      origin: 'native',
    },
    {
      order: 'a start given up as cued, then a late start',
      from: CUED,
      steps: [
        [200, 3],
        [500, CUED],
        [6_000, 3],
        [6_200, 1],
      ],
      origin: 'native',
    },
    {
      order: 'a start given up after the deadline, then a later start',
      from: CUED,
      steps: [
        [200, 3],
        [5_000, UNSTARTED],
        [8_000, 3],
        [8_200, 1],
      ],
      origin: 'native',
    },
    {
      order: 'a start given up and resumed inside the deadline',
      from: CUED,
      steps: [
        [200, 3],
        [500, UNSTARTED],
        [2_000, 3],
        [9_000, 1],
      ],
      origin: 'programmatic',
    },
    {
      order: 'a start given up, then playing inside the deadline',
      from: CUED,
      steps: [
        [200, 3],
        [500, UNSTARTED],
        [2_000, 1],
      ],
      origin: 'programmatic',
    },
    {
      order: 'an unstarted video that buffers past the deadline',
      from: UNSTARTED,
      steps: [
        [200, 3],
        [6_000, 1],
      ],
      origin: 'programmatic',
    },
    {
      order: 'a paused video that buffers past the deadline',
      from: 2,
      steps: [
        [200, 3],
        [6_000, 1],
      ],
      origin: 'native',
    },
    {
      order: 'a cued video sought again while it buffers',
      from: CUED,
      steps: [
        [200, 3],
        [1_000, SEEK],
        [6_000, 1],
      ],
      origin: 'programmatic',
    },
    {
      order: 'a video sought again after its start was given up',
      from: CUED,
      steps: [
        [200, 3],
        [500, UNSTARTED],
        [1_000, SEEK],
        [7_000, 3],
        [7_200, 1],
      ],
      origin: 'native',
    },
    {
      order: 'a cued video that ignored it, played later and buffers again',
      from: CUED,
      steps: [
        [2_000, 1],
        [2_500, 3],
        [6_000, 1],
      ],
      origin: 'native',
    },
  ])('takes the start as $origin after a seek of $order', ({ from, steps, origin }) => {
    vi.useFakeTimers();
    try {
      const player = createPlayer(from);
      let position = 0;
      Object.assign(player, {
        seekTo: (target: number) => (position = target),
        getCurrentTime: () => position,
        getVideoData: () => ({ video_id: 'video' }),
      });
      expect(instrumentYouTubeStableControls(player)).toBe(true);

      player.seekTo(42, true);
      let elapsed = 0;
      for (const [at, step] of steps) {
        vi.advanceTimersByTime(at - elapsed);
        elapsed = at;
        if (step === SEEK) {
          player.seekTo(42, true);
          continue;
        }
        player.state = step;
        observeYouTubeProgrammaticSeekState(player, step);
      }
      expect(classifyYouTubeStableStateOrigin(player, 'playing')).toBe(origin);
    } finally {
      vi.useRealTimers();
    }
  });
});
