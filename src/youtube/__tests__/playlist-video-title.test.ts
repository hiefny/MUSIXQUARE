/**
 * @vitest-environment jsdom
 *
 * The now-playing title of a playlist row. The row carries the playlist's own
 * name; the title of the selected video takes its place as soon as this device
 * knows it. The real handlers, state and ownership run; only the IFrame API is
 * absent, so no title ever comes from a player here unless a test writes one.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bus } from '../../core/events.ts';
import { getState, resetState, setState } from '../../core/state.ts';
import { clearAllManagedTimers } from '../../core/timers.ts';
import { updatePlaybackTrackDetails } from '../../player/ownership.ts';
import type { DataConnection, PlaylistItem, QueueItemId } from '../../types/index.ts';
import { resetYouTubeModuleState, setSubItemsData, setYouTubeSubIndex } from '../_state.ts';
import { handleYouTubePlay } from '../handlers.ts';
import { initYouTube } from '../player.ts';

vi.mock('../../core/log.ts', () => ({
  log: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));
vi.mock('../../network/peer.ts', () => ({
  broadcast: vi.fn(),
  safeSend: vi.fn(),
  sendToHost: vi.fn(),
}));
vi.mock('../../network/protocol.ts', () => ({
  registerHandlers: vi.fn(),
  verifyOperator: vi.fn(() => true),
}));
vi.mock('../../ui/toast.ts', () => ({
  showToast: vi.fn(),
  showLoader: vi.fn(),
  updateLoader: vi.fn(),
}));

const PLAYLIST_ID = 'PL_TITLES';
const IDS = ['firstVideo1', 'secondVideo'];
const TITLES = ['First video', 'Second video'];
const ROW: PlaylistItem = {
  queueItemId: '71000000-0000-4000-8000-000000000001' as QueueItemId,
  type: 'youtube',
  name: 'Playlist name',
  title: 'Playlist name',
  artist: 'Playlist owner',
  videoId: IDS[0],
  playlistId: PLAYLIST_ID,
};
const hostConn = { peer: 'host-peer', open: true } as unknown as DataConnection;

const nowPlaying = () => getState('player.currentTrackMeta');
const hostPlays = (subIndex: number) =>
  handleYouTubePlay(
    {
      videoId: IDS[subIndex],
      playlistId: PLAYLIST_ID,
      queueItemId: ROW.queueItemId,
      autoplay: false,
      subIndex,
    },
    hostConn,
  );

beforeEach(() => {
  vi.useFakeTimers();
  resetState();
  bus.clear();
  resetYouTubeModuleState();
  document.body.innerHTML =
    '<div class="video-wrapper"><div id="youtube-player-container"><div id="youtube-player"></div></div></div>';
  setState('network.appRole', 'guest');
  setState('network.hostConn', hostConn);
  setState('playlist.items', [ROW]);
  initYouTube();
});

afterEach(() => {
  bus.emit('youtube:stop-mode', { silent: true });
  clearAllManagedTimers();
  vi.useRealTimers();
  document.body.replaceChildren();
});

describe('the now-playing title of a playlist video', () => {
  it('names a known video from the moment the host selects it, without its channel', () => {
    setSubItemsData(PLAYLIST_ID, IDS, TITLES);
    hostPlays(0);
    updatePlaybackTrackDetails({ title: 'First video', artist: 'First channel' });

    hostPlays(1);

    expect(nowPlaying()?.title).toBe('Second video');
    expect(nowPlaying()?.artist).toBeUndefined();
  });

  it.each(['before', 'after'])(
    'names the video of a late joiner whose player is made %s the titles arrive',
    (order) => {
      hostPlays(1);
      if (order === 'before') setYouTubeSubIndex(1);
      setSubItemsData(PLAYLIST_ID, IDS, ['First video', '']);
      expect(nowPlaying()?.title).toBe('Playlist name');

      setSubItemsData(PLAYLIST_ID, IDS, TITLES);
      if (order === 'after') setYouTubeSubIndex(1);
      expect(nowPlaying()?.title).toBe('Second video');
    },
  );

  it('keeps a title that the player or the host has given', () => {
    hostPlays(1);
    setYouTubeSubIndex(1);
    updatePlaybackTrackDetails({ title: 'Localized title', artist: 'Channel' });

    setSubItemsData(PLAYLIST_ID, IDS, TITLES);

    expect(nowPlaying()).toMatchObject({ title: 'Localized title', artist: 'Channel' });
  });

  it('leaves the title of another source alone', () => {
    hostPlays(1);
    const demoTrack = { type: 'file' as const, name: 'demo.mp3', title: 'Playlist name' };
    setState('player.currentTrackMeta', demoTrack);
    setYouTubeSubIndex(1);

    setSubItemsData(PLAYLIST_ID, IDS, TITLES);

    expect(nowPlaying()).toBe(demoTrack);
  });
});
