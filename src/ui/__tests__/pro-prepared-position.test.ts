/** @vitest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bus } from '../../core/events.ts';
import { getState, resetState, setState } from '../../core/state.ts';
import { clearAllManagedTimers } from '../../core/timers.ts';
import { getCurrentAudioBuffer, setCurrentAudioBuffer } from '../../player/_state.ts';
import { setPlaybackFilePaused } from '../../player/ownership.ts';
import { initPlaylist } from '../../player/playlist.ts';
import { stopAllMedia } from '../../player/transport.ts';
import {
  commitProPlaybackAuthority,
  createProPlaybackAuthorityToken,
  prepareProPlaybackAuthority,
  resetProPlaybackAuthorityHooks,
} from '../../pro-room/playback-authority-hooks.ts';
import type { PlaylistItem } from '../../types/index.ts';
import { initSeekBar } from '../seekbar.ts';

const audio = vi.hoisted(() => ({ decodes: [] as Array<() => void> }));
vi.mock('../../audio/context.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../audio/context.ts')>()),
  ensureRunning: async () => undefined,
  getCurrentTime: () => 100,
  getAudioContext: () => ({
    state: 'running',
    sampleRate: 48_000,
    currentTime: 100,
    decodeAudioData: () =>
      new Promise((resolve) => {
        audio.decodes.push(() =>
          resolve({ duration: 180, sampleRate: 48_000, length: 8_640_000, numberOfChannels: 2 }),
        );
      }),
  }),
}));
vi.mock('../../audio/engine.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../audio/engine.ts')>()),
  initAudio: async () => undefined,
  getFilePlaybackDestination: () => null,
}));

const ROOM = '000001';
const RESIDENT = '23000000-0000-4000-8000-000000000001';
const OTHER = '23000000-0000-4000-8000-000000000002';
const track = (queueItemId: string, name: string): PlaylistItem => ({
  queueItemId,
  type: 'file',
  name,
  file: new File(['audio'], name, { type: 'audio/mpeg' }),
  videoId: null,
  playlistId: null,
});

function prepare(queueItemId: string, positionSeconds: number) {
  const authority = createProPlaybackAuthorityToken({
    roomId: ROOM,
    roomEpoch: 1,
    basePlaybackRevision: 4,
    transitionId: 'transition-5',
  });
  return prepareProPlaybackAuthority({ authority, queueItemId, positionSeconds, state: 'playing' });
}

const shown = () => ({
  time: document.getElementById('time-curr')?.textContent,
  bar: (document.getElementById('seek-slider') as HTMLInputElement).value,
});

beforeEach(() => {
  resetState();
  bus.clear();
  audio.decodes = [];
  document.body.innerHTML = `
    <input id="seek-slider" type="range" value="0" max="180" step="0.1" />
    <span id="time-curr"></span><span id="time-dur"></span>
  `;
  initPlaylist();
  initSeekBar();

  const items = [track(RESIDENT, 'one.mp3'), track(OTHER, 'two.mp3')];
  setState('room.context', {
    kind: 'pro',
    roomId: ROOM,
    role: 'member',
    coordinatorId: null,
    epoch: 1,
    snapshotRevision: 1,
    capabilities: ['playback.control'],
  });
  setState('playlist.items', items);
  setState('playlist.currentQueueItemId', RESIDENT);
  setState('files.current', {
    queueItemId: RESIDENT,
    indexHint: 0,
    name: 'one.mp3',
    mime: 'audio/mpeg',
    size: 5,
    sessionId: 1,
    total: 1,
    blob: items[0]!.file!,
  });
  setCurrentAudioBuffer({ duration: 180, sampleRate: 48_000 } as AudioBuffer);
  setState('player.pausedAt', 80);
  setPlaybackFilePaused();
  expect(shown()).toEqual({ time: '1:20', bar: '80' });
});

afterEach(() => {
  resetProPlaybackAuthorityHooks();
  stopAllMedia({ cancelInFlight: true, clearBuffer: true });
  clearAllManagedTimers();
  bus.clear();
});

describe('the position while a PRO room prepares a file', () => {
  it('keeps the paused position when the room resumes the same track', async () => {
    const prepared = prepare(RESIDENT, 80);
    await vi.waitFor(() => expect(audio.decodes).toHaveLength(1));
    expect(getCurrentAudioBuffer()).toBeNull();
    expect(shown()).toEqual({ time: '1:20', bar: '80' });

    audio.decodes[0]!();
    await expect(prepared).resolves.toMatchObject({ status: 'ready' });
    expect(shown()).toEqual({ time: '1:20', bar: '80' });
    expect(getState('player.pausedAt')).toBe(80);
  });

  it('shows where someone else moved the track, and keeps it when that is paused again', async () => {
    const prepared = prepare(RESIDENT, 125);
    await vi.waitFor(() => expect(audio.decodes).toHaveLength(1));
    expect(shown()).toEqual({ time: '2:05', bar: '125' });

    // A Pause ends the preparation before the file is back.
    await commitProPlaybackAuthority({
      authority: createProPlaybackAuthorityToken({
        roomId: ROOM,
        roomEpoch: 1,
        basePlaybackRevision: 4,
        transitionId: null,
      }),
      committedPlaybackRevision: 5,
      queueItemId: RESIDENT,
      state: 'paused',
      positionSeconds: 125,
      scheduleDelayMs: 0,
      timingMode: 'scheduled-control',
    });
    await expect(prepared).resolves.toMatchObject({ status: 'superseded' });
    expect(shown()).toEqual({ time: '2:05', bar: '125' });
  });

  it('starts another track at the beginning', async () => {
    const prepared = prepare(OTHER, 0);
    await vi.waitFor(() => expect(audio.decodes).toHaveLength(1));
    expect(shown()).toEqual({ time: '0:00', bar: '0' });
    audio.decodes[0]!();
    await expect(prepared).resolves.toMatchObject({ status: 'ready' });
  });
});
