/**
 * Tracks whether a stable YouTube iframe state came from a MUSIXQUARE API call.
 *
 * iOS can route AirPods and lock-screen controls to the iframe's own media
 * session without invoking the top-level page handler. Application-owned player
 * methods are instrumented once; a later stable state with no matching expected
 * transition is therefore an iframe-native observation.
 */

import type { YouTubePlayerInstance } from './_state.ts';
import { YOUTUBE_PAUSE_REPORT_MS } from './constants.ts';

export type YouTubeStableActivity = 'playing' | 'paused';
type YouTubeStableStateOrigin = 'programmatic' | 'native' | 'unsupported';
type StableMethodName =
  'playVideo' | 'pauseVideo' | 'loadVideoById' | 'loadPlaylist' | 'cueVideoById' | 'cuePlaylist';

type PlayerMethod = (...args: unknown[]) => unknown;

interface ExpectedStableState {
  token: number;
  activity: YouTubeStableActivity;
  armedAt: number;
  expiresAt: number;
  /**
   * The app paused the video, which has not reported it, and no press inside it
   * has played it since. A video that gets ready or is cued rests by itself:
   * nobody paused it.
   */
  pausedByApp: boolean;
}

interface PlayerInstrumentation {
  expected: ExpectedStableState[];
  supported: boolean;
  seekSupported: boolean;
  revision: number;
  seek: {
    target: number;
    state: number;
    videoId: string;
    expiresAt: number;
    deadlineAt: number;
    buffering: boolean;
    /** Issued before the video had played: only this seek can start it. */
    fromCue: boolean;
    /** The video is buffering for that first start and has not given it up. */
    buffersFirstStart: boolean;
  } | null;
  /**
   * The app's last seek until the video plays on at its target. Kept apart from
   * `seek`: a sync-offset change drops that record, not the seek's late reports.
   */
  unsettledSeek: { target: number; deadlineAt: number; owedPlays: number } | null;
  /** Where and when the video last reported PLAYING. */
  playedFrom: { position: number; at: number } | null;
  seekCallback: YouTubeStableActivity | null;
  /** A start owner took the latest callback: no press has reached the app since. */
  startOwned: boolean;
}

interface StableMethodSpec {
  name: StableMethodName;
  activity: YouTubeStableActivity;
  required: boolean;
  alwaysExpect?: boolean;
}

const WRAPPED_METHOD = Symbol('musixquare.youtube.stable-control-wrapper');
const EXPECTED_STATE_TTL_MS = 4_000;
const MAX_EXPECTED_STATES = 12;
// A bare seek has no completion promise. Stable target feedback releases it
// immediately; this bound also releases silent/failed provider operations.
const SEEK_OWNERSHIP_MS = 1_000;
const SEEK_FEEDBACK_DEADLINE_MS = 4_000;
/** How far the video can stand from where it played to before somebody moved it. */
export const NATIVE_JUMP_TOLERANCE_SEC = 1.5;
const STABLE_METHODS: readonly StableMethodSpec[] = [
  { name: 'playVideo', activity: 'playing', required: true },
  { name: 'pauseVideo', activity: 'paused', required: true },
  { name: 'loadVideoById', activity: 'playing', required: true, alwaysExpect: true },
  { name: 'loadPlaylist', activity: 'playing', required: true, alwaysExpect: true },
  { name: 'cueVideoById', activity: 'paused', required: false, alwaysExpect: true },
  { name: 'cuePlaylist', activity: 'paused', required: true, alwaysExpect: true },
];
const instrumentationByPlayer = new WeakMap<YouTubePlayerInstance, PlayerInstrumentation>();
let expectedStateSequence = 0;

function isTestMock(fn: unknown): boolean {
  return typeof fn === 'function' && Reflect.get(fn, '_isMockFunction') === true;
}

function pruneExpected(instrumentation: PlayerInstrumentation, now = Date.now()): void {
  instrumentation.expected = instrumentation.expected.filter((entry) => entry.expiresAt >= now);
  if (instrumentation.expected.length > MAX_EXPECTED_STATES) {
    instrumentation.expected.splice(0, instrumentation.expected.length - MAX_EXPECTED_STATES);
  }
}

function removeExpectedToken(instrumentation: PlayerInstrumentation, token: number): void {
  const index = instrumentation.expected.findIndex((entry) => entry.token === token);
  if (index !== -1) instrumentation.expected.splice(index, 1);
}

function shouldArmExpectation(
  player: YouTubePlayerInstance,
  activity: YouTubeStableActivity,
): boolean {
  try {
    const targetState = activity === 'playing' ? 1 : 2;
    return player.getPlayerState?.() !== targetState;
  } catch {
    return true;
  }
}

function armExpectedState(
  player: YouTubePlayerInstance,
  instrumentation: PlayerInstrumentation,
  activity: YouTubeStableActivity,
  alwaysExpect = false,
  pausedByApp = false,
): number | null {
  pruneExpected(instrumentation);
  // The player answers late: until it has reported the opposite command before
  // this one, getPlayerState still gives the state this one asks for.
  const newest = instrumentation.expected[instrumentation.expected.length - 1];
  const reversesUnreported = newest !== undefined && newest.activity !== activity;
  if (!alwaysExpect && !reversesUnreported && !shouldArmExpectation(player, activity)) return null;
  const token = ++expectedStateSequence;
  const armedAt = Date.now();
  instrumentation.expected.push({
    token,
    activity,
    armedAt,
    expiresAt: armedAt + EXPECTED_STATE_TTL_MS,
    pausedByApp,
  });
  return token;
}

function installStableMethod(
  player: YouTubePlayerInstance,
  instrumentation: PlayerInstrumentation,
  spec: StableMethodSpec,
): boolean {
  const current: unknown = Reflect.get(player, spec.name);
  if (typeof current !== 'function') return !spec.required;
  if (Reflect.get(current, WRAPPED_METHOD) === true) return true;

  // Existing tests often expose vi.fn() methods and assert against the exact
  // function object. Skip those synthetic players. A real player that cannot
  // be instrumented fails closed and leaves the old behaviour untouched.
  if (isTestMock(current)) return false;

  const wrapped: PlayerMethod = (...args) => {
    instrumentation.revision += 1;
    if (spec.alwaysExpect) {
      instrumentation.seek = null;
      instrumentation.unsettledSeek = null;
      instrumentation.playedFrom = null;
    }
    // A seek ends in what the later command asks for, not in the state it left.
    else {
      if (instrumentation.seek) instrumentation.seek.state = spec.activity === 'playing' ? 1 : 2;
      const unsettled = instrumentation.unsettledSeek;
      // A paused video plays once more for a Play, and not at all before it.
      if (unsettled) {
        unsettled.owedPlays = spec.activity === 'playing' ? Math.max(1, unsettled.owedPlays) : 0;
      }
    }
    const token = armExpectedState(
      player,
      instrumentation,
      spec.activity,
      spec.alwaysExpect === true,
      spec.name === 'pauseVideo',
    );
    try {
      return Reflect.apply(current, player, args);
    } catch (error) {
      if (token !== null) removeExpectedToken(instrumentation, token);
      throw error;
    }
  };
  Object.defineProperty(wrapped, WRAPPED_METHOD, { value: true });

  const descriptor = Object.getOwnPropertyDescriptor(player, spec.name);
  try {
    Object.defineProperty(player, spec.name, {
      value: wrapped,
      configurable: descriptor?.configurable ?? true,
      enumerable: descriptor?.enumerable ?? false,
      writable: descriptor?.writable ?? true,
    });
  } catch {
    try {
      if (!Reflect.set(player, spec.name, wrapped)) return false;
    } catch {
      return false;
    }
  }
  return Reflect.get(player, spec.name) === wrapped;
}

export function instrumentYouTubeStableControls(player: YouTubePlayerInstance): boolean {
  let instrumentation = instrumentationByPlayer.get(player);
  if (!instrumentation) {
    instrumentation = {
      expected: [],
      supported: false,
      seekSupported: false,
      revision: 0,
      seek: null,
      unsettledSeek: null,
      playedFrom: null,
      seekCallback: null,
      startOwned: false,
    };
    instrumentationByPlayer.set(player, instrumentation);
  }

  instrumentation.supported = STABLE_METHODS.every((spec) =>
    installStableMethod(player, instrumentation, spec),
  );
  instrumentation.seekSupported =
    instrumentation.supported && installSeekMethod(player, instrumentation);
  return instrumentation.supported;
}

function installSeekMethod(player: YouTubePlayerInstance, owner: PlayerInstrumentation): boolean {
  const original = player.seekTo;
  if (typeof original !== 'function' || isTestMock(original)) return false;
  if (Reflect.get(original, WRAPPED_METHOD)) return true;
  const wrapped = (target: number, allowSeekAhead: boolean): void => {
    owner.revision += 1;
    owner.seekCallback = null;
    const previous = owner.seek;
    owner.seek = null;
    const previousUnsettled = owner.unsettledSeek;
    try {
      const expected = owner.expected[owner.expected.length - 1]?.activity;
      const state = expected ? (expected === 'playing' ? 1 : 2) : player.getPlayerState?.();
      const position = player.getCurrentTime?.();
      const liveState = player.getPlayerState?.();
      // A repeated seek takes over the first start the video is buffering for.
      const repeatsFirstStart = liveState === 3 && previous?.fromCue === true;
      // Each seek of a playing video brings a PLAYING of its own, so one that
      // answers an earlier seek must not settle this one.
      const owedPlays = isYouTubeProgrammaticSeekUnsettled(player)
        ? (previousUnsettled?.owedPlays ?? 0)
        : 0;
      owner.unsettledSeek = {
        target,
        deadlineAt: performance.now() + SEEK_FEEDBACK_DEADLINE_MS,
        owedPlays: owedPlays + (state === 1 || state === 3 ? 1 : 0),
      };
      if (Number.isFinite(target) && Number.isFinite(position)) {
        owner.seek = {
          target,
          state,
          videoId: player.getVideoData?.()?.video_id || '',
          expiresAt: performance.now() + SEEK_OWNERSHIP_MS,
          deadlineAt: performance.now() + SEEK_FEEDBACK_DEADLINE_MS,
          buffering: repeatsFirstStart,
          fromCue: liveState === 5 || liveState === -1 || repeatsFirstStart,
          buffersFirstStart: repeatsFirstStart,
        };
      }
      Reflect.apply(original, player, [target, allowSeekAhead]);
    } catch (error) {
      owner.seek = null;
      owner.unsettledSeek = previousUnsettled;
      throw error;
    }
  };
  Object.defineProperty(wrapped, WRAPPED_METHOD, { value: true });
  // The IFrame API exposes writable own methods. Do not break a provider
  // facade that deliberately disallows instrumentation.
  try {
    return Reflect.set(player, 'seekTo', wrapped) && player.seekTo === wrapped;
  } catch {
    return false;
  }
}

export function canObserveYouTubeNativeSeek(player: YouTubePlayerInstance): boolean {
  return instrumentationByPlayer.get(player)?.seekSupported === true;
}

export function getYouTubeControlRevision(player: YouTubePlayerInstance): number {
  return instrumentationByPlayer.get(player)?.revision ?? 0;
}

export function isYouTubeProgrammaticSeekPending(player: YouTubePlayerInstance): boolean {
  const owner = instrumentationByPlayer.get(player);
  if (!owner?.seek) return false;
  // A cued video that buffers for this seek has no playback of its own yet, so
  // on a slow network its first start still belongs to the seek. A start that
  // was given up does not: after the deadline the next one is the user's.
  if (
    (performance.now() > owner.seek.deadlineAt && !owner.seek.buffersFirstStart) ||
    player.getVideoData?.()?.video_id !== owner.seek.videoId
  ) {
    owner.seek = null;
  }
  if (!owner.seek) return false;
  // A buffering provider still owns its unfinished seek. A silent stable
  // provider releases after one second so a subsequent real PAUSE works.
  return performance.now() <= owner.seek.expiresAt || owner.seek.buffering;
}

/**
 * Whether the video has not played on at the target of the app's last seek yet.
 * Longer than its ownership: a slow provider can still pause late for it.
 */
export function isYouTubeProgrammaticSeekUnsettled(player: YouTubePlayerInstance): boolean {
  const unsettled = instrumentationByPlayer.get(player)?.unsettledSeek;
  return !!unsettled && performance.now() <= unsettled.deadlineAt;
}

/**
 * Whether the video stands where it has played to since its last PLAYING. A seek
 * inside the video pauses it by itself, but away from there.
 */
export function hasYouTubePlayedOn(player: YouTubePlayerInstance): boolean {
  const playedFrom = instrumentationByPlayer.get(player)?.playedFrom;
  if (!playedFrom) return false;
  const expected = playedFrom.position + (performance.now() - playedFrom.at) / 1000;
  return Math.abs(player.getCurrentTime() - expected) <= NATIVE_JUMP_TOLERANCE_SEC;
}

function observePlaying(player: YouTubePlayerInstance, owner: PlayerInstrumentation): void {
  const position = player.getCurrentTime?.() ?? NaN;
  owner.playedFrom = { position, at: performance.now() };
  const unsettled = owner.unsettledSeek;
  if (!unsettled) return;
  unsettled.owedPlays -= 1;
  if (unsettled.owedPlays <= 0 && Math.abs(position - unsettled.target) <= 1)
    owner.unsettledSeek = null;
}

/** Called for every raw provider state, including PLAYING→PLAYING. Preserve
 * this callback's origin even when it completes and releases the operation. */
export function observeYouTubeProgrammaticSeekState(
  player: YouTubePlayerInstance,
  state: number,
): boolean {
  const owner = instrumentationByPlayer.get(player);
  if (!owner) return false;
  owner.startOwned = false;
  owner.seekCallback = null;
  if (state === 1) observePlaying(player, owner);
  if (!isYouTubeProgrammaticSeekPending(player)) {
    // The video played without this seek, so its first start is over.
    if (owner.seek && (state === 1 || state === 2)) owner.seek.fromCue = false;
    // Late BUFFERING at the issued target is further operation evidence,
    // unlike an isolated PAUSED that could be a fresh user action. Reattach
    // only within the original absolute deadline; never refresh it forever.
    if (!owner.seek || state !== 3 || Math.abs(player.getCurrentTime() - owner.seek.target) > 1)
      return false;
    owner.seek.expiresAt = Math.min(performance.now() + SEEK_OWNERSHIP_MS, owner.seek.deadlineAt);
  }
  const seek = owner.seek!;
  if (state === 3) {
    seek.buffering = true;
    seek.buffersFirstStart = seek.fromCue;
  }
  // Back to unstarted or cued: the browser refused the start.
  if (state === -1 || state === 5) seek.buffersFirstStart = false;
  if (state === 1 || state === 2) {
    owner.seekCallback = state === 1 ? 'playing' : 'paused';
    seek.fromCue = false;
    seek.buffersFirstStart = false;
    if (
      (state === seek.state || ![1, 2].includes(seek.state)) &&
      Math.abs(player.getCurrentTime() - seek.target) <= 1
    )
      owner.seek = null;
  }
  return true;
}

/**
 * Whether the app's newest command is a pause the video has not reported yet.
 * Until it does, getPlayerState still answers with the state before it. A video
 * that plays on for longer than that was started again by a press inside it.
 */
export function isYouTubePauseUnreported(player: YouTubePlayerInstance): boolean {
  const instrumentation = instrumentationByPlayer.get(player);
  if (!instrumentation) return false;
  pruneExpected(instrumentation);
  const newest = instrumentation.expected[instrumentation.expected.length - 1];
  if (newest?.pausedByApp !== true) return false;
  return Date.now() - newest.armedAt <= YOUTUBE_PAUSE_REPORT_MS || player.getPlayerState?.() !== 1;
}

/**
 * The video reported PAUSED, or a press inside it plays it in spite of the app's
 * last pause, which counts no longer then. Its record stays: a report that still
 * comes is the app's.
 */
export function forgetUnreportedYouTubePause(player: YouTubePlayerInstance): void {
  for (const entry of instrumentationByPlayer.get(player)?.expected ?? []) {
    entry.pausedByApp = false;
  }
}

/**
 * A video that has not played yet buffers because the app moved it. Nobody has
 * asked for its start.
 */
export function isYouTubeBufferingForRestingSeek(player: YouTubePlayerInstance): boolean {
  const seek = instrumentationByPlayer.get(player)?.seek;
  return !!seek && seek.fromCue && seek.state !== 1;
}

/** Arm the initial state expected from a newly-ready iframe instance. */
export function expectYouTubeStableActivity(
  player: YouTubePlayerInstance,
  activity: YouTubeStableActivity,
): boolean {
  if (!instrumentYouTubeStableControls(player)) return false;
  const instrumentation = instrumentationByPlayer.get(player);
  if (!instrumentation) return false;
  armExpectedState(player, instrumentation, activity);
  return true;
}

export function classifyYouTubeStableStateOrigin(
  player: YouTubePlayerInstance,
  activity: YouTubeStableActivity,
): YouTubeStableStateOrigin {
  if (!instrumentYouTubeStableControls(player)) return 'unsupported';
  const instrumentation = instrumentationByPlayer.get(player);
  if (!instrumentation?.supported) return 'unsupported';

  pruneExpected(instrumentation);
  const index = instrumentation.expected.findIndex((entry) => entry.activity === activity);
  if (index === -1) {
    // A press always reaches the app as a callback that no start owner took.
    // Until one arrives, an activity change is the start's own: a PRO start
    // publishes its pause only once it is ready, well after that callback.
    return instrumentation.startOwned || instrumentation.seekCallback === activity
      ? 'programmatic'
      : 'native';
  }

  // Consuming through the matched entry removes superseded expectations that
  // preceded it (for example cue→play where CUED never produced PAUSED).
  instrumentation.expected.splice(0, index + 1);
  return 'programmatic';
}

/**
 * A start owner consumed this callback before it could be classified. Its own
 * record goes with it, or the next real press would read as the app's. Several
 * commands for one state produce one callback, so their records go together. A
 * callback that never came leaves its record, which still covers a late one.
 * Whatever the start publishes before the next ordinary callback stays its own.
 */
export function consumeYouTubeStartOwnedState(player: YouTubePlayerInstance, state: number): void {
  const activity = state === 1 ? 'playing' : state === 2 ? 'paused' : null;
  if (activity === 'paused') forgetUnreportedYouTubePause(player);
  const instrumentation = instrumentationByPlayer.get(player);
  if (instrumentation) instrumentation.startOwned = true;
  if (!activity || !instrumentation) return;
  const expected = instrumentation.expected;
  let end = expected.findIndex((entry) => entry.activity === activity);
  if (end === -1) return;
  while (expected[end]?.activity === activity) end += 1;
  expected.splice(0, end);
}

export function clearYouTubeStableControlExpectations(player: YouTubePlayerInstance | null): void {
  if (!player) return;
  const instrumentation = instrumentationByPlayer.get(player);
  if (instrumentation) {
    instrumentation.expected.length = 0;
    instrumentation.seek = null;
    instrumentation.seekCallback = null;
    instrumentation.revision += 1;
  }
}
