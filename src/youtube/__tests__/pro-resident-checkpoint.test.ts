/**
 * @vitest-environment jsdom
 *
 * The video that kept going while its device entered the same PRO room again:
 * at the room's position it is left alone, anywhere else the caller has to
 * prepare it (a plain seek and play would leave it late by the seek's latency).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetState, setState } from '../../core/state.ts';
import { setPlaybackYouTubePaused, setPlaybackYouTubePlaying } from '../../player/ownership.ts';
import {
  createProPlaybackAuthorityToken,
  type ProPlaybackCommitRequest,
} from '../../pro-room/playback-authority-hooks.ts';
import type { QueueItemId } from '../../types/index.ts';
import {
  markYtPlayerReady,
  resetYouTubeModuleState,
  setYouTubePlayer,
  setYouTubeSubIndex,
  setYtLoadInProgress,
  type YouTubePlayerInstance,
} from '../_state.ts';
import { applyProPlaybackYouTubeCommit, readProYouTubePosition } from '../player.ts';

const ITEM = '65000000-0000-4000-8000-000000000001' as QueueItemId;
const VIDEO = 'proResident1';

function commit(overrides: Partial<ProPlaybackCommitRequest> = {}): Promise<boolean> {
  return applyProPlaybackYouTubeCommit({
    authority: createProPlaybackAuthorityToken({
      roomId: '000001',
      roomEpoch: 7,
      basePlaybackRevision: 1,
      transitionId: null,
    }),
    committedPlaybackRevision: 2,
    queueItemId: ITEM,
    state: 'playing',
    positionSeconds: 60,
    scheduleDelayMs: 0,
    timingMode: 'scheduled-control',
    youtubeSubIndex: 0,
    youtubeVideoId: VIDEO,
    keepsResidentMedia: true,
    ...overrides,
  });
}

describe('a resident PRO video at the checkpoint of its room', () => {
  let position: number;
  let playerState: number;
  let player: Record<'seekTo' | 'playVideo' | 'pauseVideo' | 'mute', ReturnType<typeof vi.fn>>;

  beforeEach(() => {
    resetState();
    resetYouTubeModuleState();
    position = 60;
    playerState = 1;
    player = { seekTo: vi.fn(), playVideo: vi.fn(), pauseVideo: vi.fn(), mute: vi.fn() };
    const instance = {
      ...player,
      getCurrentTime: () => position,
      getDuration: () => 300,
      getPlayerState: () => playerState,
      getVideoData: () => ({ video_id: VIDEO, title: 'Video' }),
    } as unknown as YouTubePlayerInstance;
    setYouTubePlayer(instance);
    markYtPlayerReady(instance);
    setYouTubeSubIndex(0);
    setYtLoadInProgress(false);
    setState('playlist.items', [
      { queueItemId: ITEM, type: 'youtube', videoId: VIDEO, playlistId: null, name: 'Video' },
    ]);
    setState('playlist.currentQueueItemId', ITEM);
    setState('room.context', {
      kind: 'pro',
      roomId: '000001',
      role: 'member',
      coordinatorId: null,
      epoch: 7,
      snapshotRevision: 1,
      capabilities: [],
    });
    setPlaybackYouTubePlaying();
  });

  afterEach(() => {
    resetYouTubeModuleState();
    resetState();
  });

  function expectUntouched(): void {
    for (const control of Object.values(player)) expect(control).not.toHaveBeenCalled();
  }

  it('leaves a video at the room position alone, playing or paused', async () => {
    await expect(commit()).resolves.toBe(true);
    position = 60.1;
    await expect(commit()).resolves.toBe(true);
    setPlaybackYouTubePaused();
    playerState = 2;
    await expect(commit({ state: 'paused' })).resolves.toBe(true);
    expectUntouched();
  });

  it('reads the position without the offset this device plays at', async () => {
    setState('sync.youtubeCoordinatorAppliedOffset', 0.5);
    await expect(commit()).resolves.toBe(false);
    position = 60.5;
    await expect(commit()).resolves.toBe(true);
    expectUntouched();
  });

  it('tells where the video runs only while it runs', () => {
    const media = { queueItemId: ITEM, youtubeVideoId: VIDEO, youtubeSubIndex: 0 };
    setState('sync.youtubeCoordinatorAppliedOffset', 0.5);
    expect(readProYouTubePosition(media, 'playing')).toEqual({
      positionSeconds: 59.5,
      durationSeconds: 300,
    });
    expect(readProYouTubePosition({ ...media, youtubeSubIndex: 3 }, 'playing')).toBeNull();
    // It ran out of what it had loaded.
    playerState = 3;
    expect(readProYouTubePosition(media, 'playing')).toBeNull();
    expectUntouched();
  });

  it.each([
    ['is behind the room', () => void (position = 48)],
    ['paused by itself', () => void (playerState = 2)],
    ['still loads', () => setYtLoadInProgress(true)],
    ['runs in a room that paused', () => undefined, { state: 'paused' as const }],
    ['is another video', () => undefined, { youtubeVideoId: 'otherVideo1' }],
    ['is another part of its playlist', () => undefined, { youtubeSubIndex: 3 }],
    ['belongs to an older checkpoint', () => undefined, { isCurrent: () => false }],
    [
      'belongs to another row',
      () => undefined,
      { queueItemId: '65000000-0000-4000-8000-000000000002' as QueueItemId },
    ],
  ])(
    'hands a video over to its preparation, untouched, when it %s',
    async (_label, change, request: Partial<ProPlaybackCommitRequest> = {}) => {
      change();
      await expect(commit(request)).resolves.toBe(false);
      expectUntouched();
    },
  );
});
