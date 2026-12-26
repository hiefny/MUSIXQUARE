import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { bus } from '../../core/events.ts';
import { resetState, setState } from '../../core/state.ts';
import type { DataConnection, QueueItemId } from '../../types/index.ts';
import {
  claimTrackLoadFailureNotice,
  forgetTrackLoadFailureNotice,
  isTrackLoadFailureNoticed,
} from '../track-load-notice.ts';

const FIRST = 'track-1' as QueueItemId;
const SECOND = 'track-2' as QueueItemId;

function joinAsGuest(): void {
  setState('network.hostConn', { open: true } as unknown as DataConnection);
}

describe('the notice that a track cannot be loaded on this device', () => {
  beforeEach(() => {
    bus.clear();
    resetState();
    setState('playlist.currentQueueItemId', FIRST);
  });

  afterEach(() => {
    forgetTrackLoadFailureNotice();
    bus.clear();
  });

  it('tells the host of a Standard room every time', () => {
    expect(claimTrackLoadFailureNotice(FIRST)).toBe(true);
    expect(claimTrackLoadFailureNotice(FIRST)).toBe(true);
    expect(isTrackLoadFailureNoticed(FIRST)).toBe(false);
  });

  it('tells a guest once, however often its player tries the video of the host again', () => {
    joinAsGuest();
    expect(claimTrackLoadFailureNotice(FIRST)).toBe(true);
    expect(claimTrackLoadFailureNotice(FIRST)).toBe(false);
    expect(claimTrackLoadFailureNotice(FIRST)).toBe(false);
    expect(isTrackLoadFailureNoticed(FIRST)).toBe(true);
  });

  it('keeps quiet while the retry clears the selection and sets it again', () => {
    joinAsGuest();
    claimTrackLoadFailureNotice(FIRST);
    setState('playlist.currentQueueItemId', null);
    setState('playlist.currentQueueItemId', FIRST);
    expect(claimTrackLoadFailureNotice(FIRST)).toBe(false);
  });

  it('tells it again for another track, also when the first one comes back', () => {
    joinAsGuest();
    claimTrackLoadFailureNotice(FIRST);
    setState('playlist.currentQueueItemId', SECOND);
    expect(claimTrackLoadFailureNotice(SECOND)).toBe(true);
    setState('playlist.currentQueueItemId', FIRST);
    expect(claimTrackLoadFailureNotice(FIRST)).toBe(true);
  });

  it('tells it for every video of a playlist that this device cannot play', () => {
    joinAsGuest();
    setState('youtube.currentSubIndex', 2);
    expect(claimTrackLoadFailureNotice(FIRST)).toBe(true);
    expect(claimTrackLoadFailureNotice(FIRST)).toBe(false);
    setState('youtube.currentSubIndex', 3);
    expect(claimTrackLoadFailureNotice(FIRST)).toBe(true);
    expect(claimTrackLoadFailureNotice(FIRST)).toBe(false);
  });

  it('takes both numbers of a single video for the same video', () => {
    joinAsGuest();
    setState('youtube.currentSubIndex', -1);
    expect(claimTrackLoadFailureNotice(FIRST)).toBe(true);
    setState('youtube.currentSubIndex', 0);
    expect(claimTrackLoadFailureNotice(FIRST)).toBe(false);
  });

  it('starts anew in the next room', () => {
    joinAsGuest();
    claimTrackLoadFailureNotice(FIRST);
    setState('network.hostConn', null);
    joinAsGuest();
    expect(claimTrackLoadFailureNotice(FIRST)).toBe(true);
  });

  it('tells it again after it was forgotten', () => {
    joinAsGuest();
    claimTrackLoadFailureNotice(FIRST);
    forgetTrackLoadFailureNotice();
    expect(isTrackLoadFailureNoticed(FIRST)).toBe(false);
    expect(claimTrackLoadFailureNotice(FIRST)).toBe(true);
  });
});
