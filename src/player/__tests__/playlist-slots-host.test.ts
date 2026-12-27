/** @vitest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bus } from '../../core/events.ts';
import { getState, resetState, setState } from '../../core/state.ts';
import { clearAllManagedTimers } from '../../core/timers.ts';
import type { DataConnection } from '../../types/index.ts';
import { registerProPlaybackMediaEndpoint } from '../../pro-room/playback-authority-hooks.ts';
import { t } from '../../i18n/index.ts';
import { showToast } from '../../ui/toast.ts';
import { isStandardHostManualOffsetTransactionPending } from '../../youtube/standard-host-manual-offset-gate.ts';
import { claimPlaybackOwner } from '../ownership.ts';
import { initPlaylist, switchPlaylist, transferTracks } from '../playlist.ts';

vi.mock('../../ui/toast.ts', () => ({ showLoader: vi.fn(), showToast: vi.fn() }));
vi.mock('../../youtube/standard-host-manual-offset-gate.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../youtube/standard-host-manual-offset-gate.ts')>()),
  isStandardHostManualOffsetTransactionPending: vi.fn(() => false),
}));

function populate(count: number) {
  const items = Array.from({ length: count }, (_, index) => ({
    queueItemId: `20000000-0000-4000-8000-${String(index).padStart(12, '0')}`,
    type: 'file' as const,
    name: `${index}.mp3`,
    file: new File([new Uint8Array(index + 1)], `${index}.mp3`, { type: 'audio/mpeg' }),
    videoId: null,
    playlistId: null,
  }));
  setState('playlist.items', items);
  setState('playlist.currentQueueItemId', items[0]!.queueItemId);
  setState('playlist.revision', 4);
  return items;
}

beforeEach(() => {
  resetState();
  bus.clear();
  vi.mocked(showToast).mockClear();
  setState('network.appRole', 'host');
  setState('network.sessionCode', '123456');
  setState('setup.sessionStarted', true);
  initPlaylist();
});

afterEach(() => {
  clearAllManagedTimers();
  registerProPlaybackMediaEndpoint(null);
  bus.clear();
  vi.mocked(isStandardHostManualOffsetTransactionPending).mockReturnValue(false);
  vi.restoreAllMocks();
});

describe('standard host playlists', () => {
  it('copies, switches with no track selected, and starts a new session with one playlist', () => {
    const items = populate(3);
    expect(transferTracks([items[0]!.queueItemId, items[2]!.queueItemId], [1], 'copy')).toBe(true);
    expect(getState('playlist.items')).toBe(items);
    expect(getState('playlist.slots')?.slots[1]).toEqual({ count: 2, bytes: 4 });

    expect(switchPlaylist(1)).toBe(true);
    const switched = getState('playlist.items');
    expect(switched.map((item) => item.name)).toEqual(['0.mp3', '2.mp3']);
    expect(
      switched.every((item) => !items.some((old) => old.queueItemId === item.queueItemId)),
    ).toBe(true);
    expect(getState('playlist.currentQueueItemId')).toBeNull();
    expect(getState('playlist.slots')).toEqual({
      activeSlot: 1,
      slots: [
        { count: 3, bytes: 6 },
        { count: 2, bytes: 4 },
        { count: 0, bytes: null },
      ],
    });

    // Another room drops the old inactive playlists and their files.
    setState('playlist.items', []);
    setState('network.sessionCode', '654321');
    expect(getState('playlist.slots')).toEqual({
      activeSlot: 0,
      slots: [
        { count: 0, bytes: null },
        { count: 0, bytes: null },
        { count: 0, bytes: null },
      ],
    });
    expect(switchPlaylist(1)).toBe(true);
    expect(getState('playlist.items')).toEqual([]);
  });

  it('says why the list stays while system audio is shared', () => {
    const items = populate(2);
    claimPlaybackOwner('system-audio');

    expect(switchPlaylist(1)).toBe(false);
    expect(showToast).toHaveBeenLastCalledWith(t('system_audio.sharing'));
    vi.mocked(showToast).mockClear();
    expect(transferTracks([items[0]!.queueItemId], [1], 'copy')).toBe(false);

    expect(showToast).toHaveBeenLastCalledWith(t('system_audio.sharing'));
    expect(getState('playlist.items')).toBe(items);
    expect(getState('playlist.currentQueueItemId')).toBe(items[0]!.queueItemId);
  });

  it('publishes the summary after any active-playlist commit, such as a YouTube add', async () => {
    const items = populate(2);
    await Promise.resolve();
    expect(getState('playlist.slots')?.slots[0]).toEqual({ count: 2, bytes: 3 });
    setState('playlist.items', [
      ...items,
      {
        queueItemId: '30000000-0000-4000-8000-000000000001',
        type: 'youtube' as const,
        name: 'video',
        videoId: 'dQw4w9WgXcQ',
        playlistId: null,
      },
    ]);
    await Promise.resolve();
    expect(getState('playlist.slots')?.slots[0]).toEqual({ count: 3, bytes: 3 });
  });

  it('moves tracks out of the active playlist like a deletion', () => {
    const items = populate(3);
    expect(transferTracks([items[1]!.queueItemId], [2], 'move')).toBe(true);
    expect(getState('playlist.items').map((item) => item.queueItemId)).toEqual([
      items[0]!.queueItemId,
      items[2]!.queueItemId,
    ]);
    expect(getState('playlist.slots')?.slots).toEqual([
      { count: 2, bytes: 4 },
      { count: 0, bytes: null },
      { count: 1, bytes: 2 },
    ]);
  });

  it('counts only the tracks that were still there to transfer', () => {
    const items = populate(3);
    setState('playlist.items', items.slice(1));
    expect(transferTracks([items[0]!.queueItemId, items[1]!.queueItemId], [1], 'copy')).toBe(true);
    expect(showToast).toHaveBeenLastCalledWith(t('toast.copied_tracks', { count: 1 }));

    expect(transferTracks([items[0]!.queueItemId], [1], 'copy')).toBe(false);
    expect(showToast).toHaveBeenLastCalledWith(t('playlist.mutation_retry'));
  });

  it('says why nothing moved: a full playlist, or a manual sync being applied', () => {
    const items = populate(600);
    const ids = items.map((item) => item.queueItemId);
    expect(transferTracks(ids, [1], 'copy')).toBe(true);
    expect(transferTracks(ids, [1], 'copy')).toBe(false);
    expect(showToast).toHaveBeenLastCalledWith(t('playlist.queue_full'));

    setState('playback.mode', 'youtube');
    vi.mocked(isStandardHostManualOffsetTransactionPending).mockReturnValue(true);
    expect(transferTracks([ids[0]!], [2], 'move')).toBe(false);
    expect(showToast).toHaveBeenLastCalledWith(t('toast.sync_not_ready'));

    vi.mocked(showToast).mockClear();
    expect(switchPlaylist(1)).toBe(false);
    expect(showToast).toHaveBeenCalledExactlyOnceWith(t('toast.sync_not_ready'));
    expect(getState('playlist.items')).toBe(items);
  });

  it('gives the rows of a deletion the host cannot do yet back with the reason', () => {
    const items = populate(2);
    setState('playback.mode', 'youtube');
    vi.mocked(isStandardHostManualOffsetTransactionPending).mockReturnValue(true);
    const refused = vi.fn();
    bus.on('playlist:removal-refused', refused);
    bus.emit('playlist:remove-tracks', [items[0]!.queueItemId]);
    expect(refused).toHaveBeenCalledExactlyOnceWith([items[0]!.queueItemId]);
    expect(showToast).toHaveBeenCalledExactlyOnceWith(t('toast.sync_not_ready'));
  });

  it('puts an administrator file into the playlist it was sent to after a switch', () => {
    const items = populate(1);
    setState('playlist.slots', null);
    expect(switchPlaylist(1)).toBe(true);
    const conn = { peer: 'admin', open: true, send: vi.fn() } as unknown as DataConnection;
    setState('network.activeHostConnByPeerId', new Map([[conn.peer, conn]]));
    setState('network.connectedPeers', [
      {
        id: conn.peer,
        slot: 1,
        label: 'Admin',
        conn,
        isOp: true,
        preloadedQueueItemIds: new Set(),
        status: 'connected',
        isDataTarget: true,
        joinOrder: 1,
        connectionType: 'local',
        lastHeartbeat: Date.now(),
      },
    ]);
    const acknowledge = vi.fn();
    const file = new File([new Uint8Array(8)], 'late.mp3', { type: 'audio/mpeg' });
    const uploadId = '7a7a7a7a-7a7a-4a7a-8a7a-7a7a7a7a7a7a';
    vi.mocked(showToast).mockClear();
    bus.emit('standard-room:operator-file-received', file, acknowledge, conn, uploadId, 0);

    expect(acknowledge).toHaveBeenCalledWith(true);
    // The administrator is told, not the host.
    expect(showToast).not.toHaveBeenCalled();
    expect(getState('playlist.items')).toEqual([]);
    expect(getState('playlist.currentQueueItemId')).toBeNull();
    expect(getState('playlist.slots')?.slots[0]).toEqual({ count: 2, bytes: 9 });
    expect(switchPlaylist(0)).toBe(true);
    expect(getState('playlist.items').map((item) => item.name)).toEqual([
      items[0]!.name,
      'late.mp3',
    ]);
    // The sender still knows its own file by the upload.
    expect(getState('playlist.items')[1]!.queueItemId).toBe(uploadId);
  });
});
