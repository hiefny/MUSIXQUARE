import { describe, expect, it, vi } from 'vitest';

import type { YouTubePlayerInstance } from '../_state.ts';
import {
  classifyYouTubeStableStateOrigin,
  expectYouTubeStableActivity,
  instrumentYouTubeStableControls,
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
});
