/**
 * @vitest-environment jsdom
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { getState, resetState, setState } from '../../core/state.ts';
import type { QueueItemId } from '../../types/index.ts';
import type { ProRoomSnapshot } from '../contracts.ts';
import { updateSubItemIds, updateSubItemTitlesBulk } from '../../youtube/_state.ts';
import { getPlaylistSubItems, proYouTubeSubItemsKey } from '../../youtube/queue-manifest.ts';
import { ProRoomPlaylistProjection } from '../playlist-projection.ts';
import {
  claimLegacyYouTubeManifestCandidates,
  hydrateProRoomYouTubeManifests,
} from '../youtube-manifest-policy.ts';
import { proSnapshot } from './__helpers__/pro-snapshot.ts';

const QUEUE_ITEM_ID = '11111111-1111-4111-8111-111111111111';

function snapshot(videoIds: string[]): ProRoomSnapshot {
  return proSnapshot({
    roomCode: '000001',
    status: 'active',
    runtime: 'awake',
    revision: 1,
    playlistRevision: 1,
    effectsRevision: 0,
    queueModeRevision: 0,
    playlist: [
      {
        queueItemId: QUEUE_ITEM_ID,
        name: 'Playlist',
        source: {
          kind: 'youtube',
          playlistId: 'PL_MANIFEST',
          videoId: videoIds[0]!,
          videoIds,
        },
      },
    ],
    currentQueueItemId: null,
    playback: {
      coordinatorEpoch: 1,
      revision: 0,
      state: 'idle',
      queueItemId: null,
      positionSeconds: 0,
      youtubeVideoId: null,
      youtubeSubIndex: null,
      updatedAtMs: 1,
    },
    presence: {
      coordinatorEpoch: 1,
      revision: 1,
      participants: [],
    },
    quota: {
      limitBytes: 1024 * 1024 * 1024,
      perAssetLimitBytes: 200 * 1024 * 1024,
      usedBytes: 0,
      reservedBytes: 0,
    },
    viewer: null,
    administrators: [
      {
        memberId: 'member_owner_0001',
        memberDisplayNumber: 0,
        isAuthenticated: true,
        displayName: 'Owner',
        role: 'owner',
        permissions: {
          'media.add': true,
          'playback.control': true,
          'members.kick': true,
          'chat.notice': true,
        },
        inheritedPermissions: ['media.add', 'playback.control', 'members.kick', 'chat.notice'],
        onlineDeviceCount: 0,
      },
    ],
  });
}

describe('PRO YouTube manifest runtime projection', () => {
  beforeEach(() => resetState());

  it.each([
    {
      ids: ['OLDVIDEO002', 'OLDVIDEO001'],
      titles: ['Resolved second title', 'Resolved first title'],
    },
    { ids: ['NEWVIDEO001', 'NEWVIDEO002'], titles: ['', ''] },
    { ids: ['OLDVIDEO002', 'NEWVIDEO001'], titles: ['Resolved second title', ''] },
  ])(
    'hydrates canonical IDs $ids with titles bound to the same video identity',
    ({ ids, titles }) => {
      setState('youtube.subItemsMap', {
        PL_MANIFEST: {
          ids: ['OLDVIDEO001', 'OLDVIDEO002'],
          titles: ['Resolved first title', 'Resolved second title'],
          loadError: true,
        },
      });
      const authoritative = snapshot(ids);

      hydrateProRoomYouTubeManifests(authoritative);

      expect(getState('youtube.subItemsMap')[proYouTubeSubItemsKey(QUEUE_ITEM_ID)]).toEqual({
        ids,
        titles,
        loadError: undefined,
        manifestComplete: true,
      });
      if (authoritative.playlist[0]?.source.kind !== 'youtube') throw new Error('fixture');
      const firstVideoId = ids[0];
      authoritative.playlist[0].source.videoIds![0] = 'MUTATED0001';
      expect(getState('youtube.subItemsMap')[proYouTubeSubItemsKey(QUEUE_ITEM_ID)]?.ids[0]).toBe(
        firstVideoId,
      );
      expect(getState('youtube.subItemsMap').PL_MANIFEST?.ids).toEqual([
        'OLDVIDEO001',
        'OLDVIDEO002',
      ]);
    },
  );

  it('keeps the titles of an opened list when a room has more lists than the cache holds', () => {
    const authoritative = snapshot(['VIDEO000000']);
    authoritative.playlist = Array.from({ length: 60 }, (_, index) => ({
      queueItemId: `10000000-0000-4000-8000-${String(index).padStart(12, '0')}` as QueueItemId,
      name: `Playlist ${index}`,
      source: {
        kind: 'youtube' as const,
        playlistId: `PL_${index}`,
        videoId: `VIDEO${String(index).padStart(6, '0')}`,
        videoIds: [`VIDEO${String(index).padStart(6, '0')}`],
      },
    }));
    const items = new ProRoomPlaylistProjection().project(authoritative.playlist);
    setState('playlist.items', items);
    hydrateProRoomYouTubeManifests(authoritative);

    // One opened list was cached with the room, the other only when it was opened.
    const opened = [items[3]!, items[58]!];
    for (const item of opened) {
      const key = proYouTubeSubItemsKey(item.queueItemId);
      updateSubItemIds(key, item.youtubeVideoIds!, { manifestComplete: true });
      updateSubItemTitlesBulk(key, [{ index: 0, title: `Title of ${item.name}` }]);
    }
    // The room moves on to a list that is not cached.
    authoritative.currentQueueItemId = items[59]!.queueItemId;
    for (let update = 0; update < 3; update++) hydrateProRoomYouTubeManifests(authoritative);

    expect(opened.map((item) => getPlaylistSubItems(item)?.titles)).toEqual([
      ['Title of Playlist 3'],
      ['Title of Playlist 58'],
    ]);
    const cache = getState('youtube.subItemsMap');
    expect(Object.keys(cache)).toHaveLength(50);
    expect(cache[proYouTubeSubItemsKey(items[59]!.queueItemId)]?.manifestComplete).toBe(true);
    expect(items.map((item) => getPlaylistSubItems(item)?.ids)).toEqual(
      items.map((item) => item.youtubeVideoIds),
    );
  });

  it('promotes an identical one-item placeholder to a complete server manifest', () => {
    setState('youtube.subItemsMap', {
      PL_MANIFEST: {
        ids: ['NEWVIDEO001'],
        titles: ['Only video'],
      },
    });

    hydrateProRoomYouTubeManifests(snapshot(['NEWVIDEO001']));

    expect(getState('youtube.subItemsMap')[proYouTubeSubItemsKey(QUEUE_ITEM_ID)]).toMatchObject({
      ids: ['NEWVIDEO001'],
      titles: ['Only video'],
      manifestComplete: true,
    });
  });

  it('reserves most of the per-IP resolver budget for explicit user actions', () => {
    const legacy = snapshot(['NEWVIDEO001']);
    legacy.playlist = Array.from({ length: 7 }, (_, index) => ({
      queueItemId: `${index + 1}0000000-0000-4000-8000-000000000000`,
      name: `Legacy ${index}`,
      source: {
        kind: 'youtube' as const,
        videoId: `VIDEOID${String(index).padStart(4, '0')}`,
        playlistId: `PL_LEGACY_${index}`,
      },
    }));
    legacy.currentQueueItemId = legacy.playlist[0]!.queueItemId;
    const alreadyHydrated = legacy.playlist[1]!.source;
    if (alreadyHydrated.kind !== 'youtube') throw new Error('fixture');
    alreadyHydrated.videoIds = [alreadyHydrated.videoId];

    const attempted = new Set<QueueItemId>();
    expect(
      claimLegacyYouTubeManifestCandidates(legacy, attempted).map(
        (candidate) => candidate.queueItemId,
      ),
    ).toEqual(legacy.playlist.slice(2, 6).map((item) => item.queueItemId));
  });
});
