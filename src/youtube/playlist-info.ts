/** The video list of a YouTube playlist row, as the Standard host sends it to its guests. */
import { getState } from '../core/state.ts';
import { broadcast, safeSend } from '../network/peer.ts';
import type { DataConnection } from '../types/index.ts';
import { playlistInfoMessages } from './queue-manifest.ts';

interface SentList {
  readonly playlistId: string;
  readonly ids: readonly string[];
}

/** The list each guest got last. A guest that reconnects has a new connection. */
const lastSentLists = new WeakMap<DataConnection, SentList>();

/**
 * Send the list of the row that starts now. While YouTube goes on from one
 * video of a list to the next, a guest that has the list already gets nothing:
 * titles that the host finds later reach it as updates. The stored `ids` array
 * is replaced whenever the list is set again, so a changed list is always sent.
 * A room that comes to YouTube from something else sends it to everyone again.
 */
export function shareYouTubePlaylistInfo(
  playlistId: string,
  ids: string[],
  titles: string[],
  continuesYouTube: boolean,
): void {
  // The first message alone: a guest keeps the titles that it has, and one that
  // does not know the list yet asks for all of it (handleYouTubePlay).
  const [info] = playlistInfoMessages(playlistId, ids, titles);
  if (!continuesYouTube) broadcast(info);
  for (const peer of getState('network.connectedPeers')) {
    const conn = peer.conn as DataConnection | null;
    if (peer.status !== 'connected' || !conn?.open) continue;
    const last = lastSentLists.get(conn);
    if (continuesYouTube) {
      if (last?.playlistId === playlistId && last.ids === ids) continue;
      if (!safeSend(conn, info)) continue;
    }
    lastSentLists.set(conn, { playlistId, ids });
  }
}
