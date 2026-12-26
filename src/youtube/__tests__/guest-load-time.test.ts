import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RENDEZVOUS_MARGIN_SEC, SLOW_LOAD_MARGIN_MAX_SEC } from '../constants.ts';
import {
  forgetGuestSeek,
  getGuestMarginSec,
  hasGuestLoaded,
  hasGuestPlayedOn,
  noteGuestRelease,
  noteGuestSeek,
  noteGuestYouTubeState,
  resetGuestLoadTime,
} from '../guest-load-time.ts';
import type { YouTubePlayerInstance } from '../_state.ts';

const PLACE = 300;

/** What an iframe answers. `holds` is where its loaded part ends, or null with nothing loaded. */
function makePlayer(state: { holds: number | null; isLive?: boolean; time?: number }) {
  return {
    getCurrentTime: () => state.time ?? PLACE,
    getDuration: () => 600,
    getVideoData: () => ({ video_id: 'loadTime001', isLive: state.isLive }),
    getVideoLoadedFraction: () => (state.holds === null ? null : state.holds / 600),
    get playerInfo() {
      // With nothing loaded, a live names its own position as the loaded length.
      const loaded = state.holds ?? (state.isLive ? 2 * PLACE : PLACE);
      return { progressState: { offset: 0, loaded } };
    },
  } as unknown as YouTubePlayerInstance;
}

const wait = (ms: number) => vi.advanceTimersByTime(ms);
/** Asks every 50 ms for as long as the place is missing, as the hold does. */
function askFor(player: YouTubePlayerInstance, ms: number): boolean {
  let hasLoaded = hasGuestLoaded(player, PLACE);
  for (let at = 0; at < ms && !hasLoaded; at += 50) {
    wait(50);
    hasLoaded = hasGuestLoaded(player, PLACE);
  }
  return hasLoaded;
}

beforeEach(() => {
  vi.useFakeTimers();
  resetGuestLoadTime();
});
afterEach(() => vi.useRealTimers());

describe('how long a guest loads', () => {
  it.each([false, true])('has nothing until the place is loaded (live: %s)', (isLive) => {
    const state = { holds: null as number | null, isLive };
    const player = makePlayer(state);

    noteGuestSeek(true);
    expect(askFor(player, 4_000)).toBe(false);
    // What was on its way for the place before arrives first.
    state.holds = PLACE - 1;
    expect(askFor(player, 500)).toBe(false);
    state.holds = PLACE + 2;
    expect(askFor(player, 0)).toBe(true);

    expect(getGuestMarginSec(player, 2, PLACE)).toBeCloseTo(9, 0);
  });

  it('does not take the sleep of a page for loading', () => {
    const state = { holds: null as number | null };
    const player = makePlayer(state);
    noteGuestSeek(true);
    askFor(player, 400);

    wait(30_000);
    state.holds = PLACE + 20;

    expect(hasGuestLoaded(player, PLACE)).toBe(true);
    expect(getGuestMarginSec(player, 2, PLACE)).toBe(RENDEZVOUS_MARGIN_SEC);
  });

  it('does not take the hold itself for loading when the iframe does not tell what it has', () => {
    const player = {
      getCurrentTime: () => PLACE,
      getDuration: () => 600,
    } as unknown as YouTubePlayerInstance;
    noteGuestSeek(true);
    expect(askFor(player, 300)).toBe(true);

    wait(6_000);
    noteGuestRelease();
    wait(200);
    noteGuestYouTubeState(player, 1);

    expect(getGuestMarginSec(player, 1, PLACE)).toBe(RENDEZVOUS_MARGIN_SEC);
  });

  it('is measured from the seek when the iframe plays only long after its release', () => {
    const player = makePlayer({ holds: PLACE + 2 });
    noteGuestSeek();
    wait(3_000);
    noteGuestYouTubeState(player, 1);

    expect(getGuestMarginSec(player, 3, PLACE)).toBe(6);
    // An iframe that plays, and has the place, needs no more than the usual margin.
    expect(getGuestMarginSec(makePlayer({ holds: PLACE + 10 }), 1, PLACE)).toBe(
      RENDEZVOUS_MARGIN_SEC,
    );
  });

  it('is short again as soon as one place loads quickly', () => {
    const player = makePlayer({ holds: PLACE + 2 });
    for (const [ms, margin] of [
      [4_000, 8],
      [500, RENDEZVOUS_MARGIN_SEC],
    ] as const) {
      noteGuestSeek();
      wait(ms);
      noteGuestYouTubeState(player, 1);
      expect(getGuestMarginSec(player, 3, PLACE)).toBe(margin);
    }
  });

  /** A hold, as long as this device needs, which is `loadMs` too short, and the start after it. */
  function holdTooShort(
    player: YouTubePlayerInstance,
    loadMs: number,
    holdMs = getGuestMarginSec(player, 2, PLACE) * 1000,
  ): number {
    noteGuestSeek(true);
    expect(askFor(player, holdMs)).toBe(false);
    noteGuestRelease();
    wait(loadMs);
    noteGuestYouTubeState(player, 1);
    return holdMs / 1000;
  }

  it('makes no long holds for an iframe that loads only once it plays', () => {
    const player = makePlayer({ holds: null });

    expect([1_000, 1_100, 900, 1_000, 1_200].map((ms) => holdTooShort(player, ms))).toEqual([
      RENDEZVOUS_MARGIN_SEC,
      5,
      RENDEZVOUS_MARGIN_SEC,
      RENDEZVOUS_MARGIN_SEC,
      RENDEZVOUS_MARGIN_SEC,
    ]);
  });

  it('goes on making long holds when two short ones were equally late', () => {
    const state = { holds: null as number | null };
    const player = makePlayer(state);
    holdTooShort(player, 1_200);
    // The next place is loaded already, so this hold tells nothing.
    state.holds = PLACE + 20;
    noteGuestSeek(true);
    expect(askFor(player, 500)).toBe(true);
    expect(getGuestMarginSec(player, 2, PLACE)).toBe(RENDEZVOUS_MARGIN_SEC);

    state.holds = null;
    holdTooShort(player, 1_000, 900);
    expect(getGuestMarginSec(player, 2, PLACE)).toBeCloseTo(3.8, 1);
  });

  it('makes no third hold of the longest kind when two were equally late', () => {
    // A live is held that long at once, so no later hold can be longer.
    const player = makePlayer({ holds: null, isLive: true });
    holdTooShort(player, 3_000, SLOW_LOAD_MARGIN_MAX_SEC * 1000);
    expect(holdTooShort(player, 3_000)).toBe(SLOW_LOAD_MARGIN_MAX_SEC);
    expect(getGuestMarginSec(player, 2, PLACE)).toBe(RENDEZVOUS_MARGIN_SEC);
  });

  it('makes longer holds again once an iframe loads while it is held', () => {
    const state = { holds: null as number | null };
    const player = makePlayer(state);
    holdTooShort(player, 2_000);
    noteGuestSeek(true);
    askFor(player, 3_000);
    state.holds = PLACE + 2;
    expect(hasGuestLoaded(player, PLACE)).toBe(true);

    // The network got slower: this hold is too short as well, but holds do help.
    state.holds = null;
    expect(holdTooShort(player, 2_000)).toBeCloseTo(6, 0);
    expect(getGuestMarginSec(player, 2, PLACE)).toBe(SLOW_LOAD_MARGIN_MAX_SEC);
  });

  it.each([
    [false, 1_000, 3],
    [true, 1_000, 6],
    [true, 2_000, SLOW_LOAD_MARGIN_MAX_SEC],
  ])('is expected to go on while it loads (live: %s, for %i ms)', (isLive, ms, margin) => {
    const player = makePlayer({ holds: null, isLive });
    noteGuestSeek();
    wait(ms);

    expect(getGuestMarginSec(player, 3, PLACE)).toBe(margin);
    // A pause or another video ends it.
    forgetGuestSeek();
    expect(getGuestMarginSec(player, 3, PLACE)).toBe(RENDEZVOUS_MARGIN_SEC);
  });

  it('does not count a long rest that the iframe says nothing about', () => {
    const player = makePlayer({ holds: null });
    noteGuestSeek();
    wait(60_000);
    expect(getGuestMarginSec(player, 3, PLACE)).toBe(RENDEZVOUS_MARGIN_SEC);

    noteGuestYouTubeState(player, 1);
    expect(getGuestMarginSec(player, 2, PLACE)).toBe(RENDEZVOUS_MARGIN_SEC);
  });

  it('has not played on while an ad stands still', () => {
    const state = { holds: PLACE + 2, time: PLACE };
    noteGuestYouTubeState(makePlayer(state), 1);

    expect(hasGuestPlayedOn(1, PLACE)).toBe(false);
    expect(hasGuestPlayedOn(1, PLACE + 0.5)).toBe(true);
    expect(hasGuestPlayedOn(3, PLACE + 0.5)).toBe(false);
  });
});
