import { describe, expect, it } from 'vitest';
import { MSG } from '../../core/constants.ts';
import { playlistInfoMessages } from '../queue-manifest.ts';

describe('playlistInfoMessages()', () => {
  it('sends a short list and its titles at once', () => {
    expect(playlistInfoMessages('PL', ['A', 'B', 'C'], ['Title A', '', 'Title C'])).toEqual([
      {
        type: MSG.YOUTUBE_PLAYLIST_INFO,
        playlistId: 'PL',
        ids: ['A', 'B', 'C'],
        titles: ['Title A', '', 'Title C'],
      },
    ]);
  });

  it('keeps every message of the longest list small enough for a data channel', () => {
    const ids = Array.from({ length: 5_000 }, (_, index) => String(index).padStart(11, '0'));
    const titles = ids.map((id) => `${'가'.repeat(180)}${id}`);
    const messages = playlistInfoMessages('PL', ids, titles);

    expect(messages.length).toBeGreaterThan(1);
    for (const message of messages) {
      expect(new TextEncoder().encode(JSON.stringify(message)).byteLength).toBeLessThan(256 * 1024);
    }
    const received: string[] = [];
    for (const message of messages) {
      if (message.type === MSG.YOUTUBE_PLAYLIST_INFO) received.push(...message.titles);
      if (message.type === MSG.YOUTUBE_SUB_TITLE_UPDATE) {
        for (const { index, title } of message.updates) received[index] = title;
      }
    }
    expect(received).toEqual(titles);
  });
});
