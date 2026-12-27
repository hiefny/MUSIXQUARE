/** @vitest-environment jsdom */
import { beforeEach, expect, it, vi, type Mock } from 'vitest';
import { MSG } from '../../core/constants.ts';
import { bus } from '../../core/events.ts';
import { resetState, setState } from '../../core/state.ts';
import type { DataConnection } from '../../types/index.ts';
import { setPlaybackYouTubePlaying } from '../ownership.ts';
import { stopPlayback } from '../transport.ts';

const QUEUE_ITEM = '91400000-0000-4000-8000-000000000001';

beforeEach(() => {
  resetState();
});

function arrangeAdministrator(): Mock {
  const send = vi.fn();
  const hostConn = { peer: 'host', open: true, send } as unknown as DataConnection;
  setState('network.appRole', 'guest');
  setState('network.hostConn', hostConn);
  setState('network.isOperator', true);
  setState('network.standardRoomCapabilities', ['playback.control']);
  setState('playlist.currentQueueItemId', QUEUE_ITEM);
  return send;
}

it('asks the host to pause before it seeks to the start', () => {
  const send = arrangeAdministrator();

  stopPlayback();

  // A hidden host refuses a seek while its local file plays, but applies a
  // paused seek. Pausing first keeps the stop whole in either case.
  expect(send.mock.calls.map(([msg]) => msg)).toEqual([
    { type: MSG.REQUEST_PAUSE, queueItemId: QUEUE_ITEM },
    { type: MSG.REQUEST_SEEK, time: 0, queueItemId: QUEUE_ITEM },
  ]);
});

it.each(['youtube', null] as const)(
  'asks the host only to pause a YouTube track while this device is in mode %s',
  (mode) => {
    const send = arrangeAdministrator();
    setState('playlist.items', [
      {
        queueItemId: QUEUE_ITEM,
        type: 'youtube',
        name: 'Video',
        title: 'Video',
        videoId: 'abcdefghijk',
        playlistId: null,
      },
    ]);
    if (mode) setPlaybackYouTubePlaying();

    stopPlayback();
    stopPlayback();

    // A seek right after the pause finds the host's iframe still PLAYING and
    // would start the video again.
    expect(send.mock.calls.map(([msg]) => msg)).toEqual([
      { type: MSG.REQUEST_YOUTUBE_PAUSE, queueItemId: QUEUE_ITEM },
      { type: MSG.REQUEST_YOUTUBE_PAUSE, queueItemId: QUEUE_ITEM },
    ]);
  },
);

it('sends no Stop while the host shares its audio', () => {
  const send = arrangeAdministrator();
  setState('playback.mode', 'system-audio');
  setState('playback.activity', 'playing');
  const toast = vi.fn();
  const stop = bus.on('ui:show-toast', toast);

  stopPlayback();
  stop();

  expect(send).not.toHaveBeenCalled();
  expect(toast).not.toHaveBeenCalled();
});
