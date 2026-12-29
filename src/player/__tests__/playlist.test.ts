/**
 * @vitest-environment jsdom
 */
import {
  describe,
  it,
  expect,
  beforeEach,
  afterEach,
  onTestFinished,
  vi,
  type MockInstance,
} from 'vitest';
import { resetState, getState, setState } from '../../core/state.ts';
import { bus } from '../../core/events.ts';
import { configureSystemAudioCaptureActivityProbe } from '../../audio/system-audio-policy.ts';
import { log } from '../../core/log.ts';
import * as audioContext from '../../audio/context.ts';
import * as audioEngine from '../../audio/engine.ts';
import { MSG, PLAYBACK_STATE, REMOTE_SHARE_MAX_BYTES } from '../../core/constants.ts';
import { clearAllManagedTimers, getManagedTimer } from '../../core/timers.ts';
import { HOST_SILENCE_MS } from '../../network/host-presence.ts';
import { handleData } from '../../network/protocol.ts';
import { playQueueItem } from '../queue-selection.ts';
import {
  consumePendingAutoSyncOnReady,
  getPendingAutoSyncOnReadyForTests as getPendingAutoSyncOnReady,
  initYouTube,
  setPendingAutoSyncOnReady,
  stopYouTubeMode,
} from '../../youtube/player.ts';
import * as youtubeIframe from '../../youtube/iframe.ts';
import * as startOwnership from '../../youtube/start-ownership.ts';
import { PRO_YOUTUBE_UNBARRIERED_PREPARE_TIMEOUT_MS } from '../../youtube/constants.ts';
import {
  markYtPlayerReady,
  setYouTubePlayer,
  type YouTubePlayerInstance,
  updateSubItemIds,
  updateSubItemTitlesBulk,
} from '../../youtube/_state.ts';
import {
  claimPlaybackOwner,
  createSystemAudioTrackMeta,
  setPlaybackFilePaused,
  setPlaybackFilePlaying,
  setPlaybackIdle,
  setPlaybackSystemAudioPlaying,
  setPlaybackTrackMeta,
  setPlaybackYouTubePaused,
  setPlaybackYouTubePlaying,
} from '../ownership.ts';
import {
  applyPlaylistQueueModeState,
  capturePlaylistQueueModeState,
  setRepeatMode,
  setShuffle,
  toggleRepeat,
  toggleShuffle,
  getShuffleNextPlayableQueueItemId,
  getShuffleStartQueueItemId,
  advanceToShuffleNextQueueItemId,
  getPreviousQueueItemId,
  clearPreloadState,
  initPlaylist,
  playNextTrack,
  switchPlaylist,
  playPrevTrack,
  playTrack,
  reconcileShuffleOrderForCurrentPlaylist,
} from '../playlist.ts';
import { broadcastFileDebounced } from '../../storage/transfer.ts';
import {
  getCurrentAudioBuffer,
  getCurrentLoadEpoch,
  isCurrentLoadEpoch,
  isLatestLoadChoice,
  newLoadEpoch,
  markTrackFailed,
  runAutomaticLoad,
  setCurrentAudioBuffer,
} from '../_state.ts';
import { initDecodeHandlers } from '../decode.ts';
import { markFailedAndAdvance } from '../device-track-failure.ts';
import * as remoteShare from '../../share/remote-share.ts';
import { shareRemoteFileIfNeeded } from '../../share/remote-share.ts';
import { cancelPreloadTransfer, schedulePreload } from '../../storage/preload.ts';
import type {
  ConnectedPeer,
  DataConnection,
  PlaylistItem,
  PlaylistWireItem,
  QueueItemId,
  ResidentFile,
} from '../../types/index.ts';
import { MAX_QUEUE_ITEMS, findQueueItemIndex, selectQueueItemById } from '../queue-model.ts';
import { t } from '../../i18n/index.ts';
import { showFilesNotAdded } from '../../ui/files-not-added.ts';
import * as transport from '../transport.ts';
import { endPreviousWalk, setPreviousWalk } from '../previous-walk.ts';
import * as standardPlaylist from '../../youtube/standard-playlist.ts';
import { transition } from '../lifecycle.ts';
import { initPlayback } from '../playback.ts';
import { hasQueueAuthority } from '../../network/queue-authority.ts';
import { registerProRoomMediaHooks, type ProRoomMediaHooks } from '../../pro-room/media-hooks.ts';
import { ProRoomAssetCache } from '../../pro-room/media-cache.ts';
import { PRO_ROOM_MAX_ASSET_BYTES } from '../../pro-room/contracts.ts';
import {
  cancelProPlaybackPreparation,
  createProPlaybackAuthorityToken,
  commitProPlaybackAuthority,
  invalidateCommittedProPlaybackMedia,
  prepareProPlaybackAuthority,
  registerProPlaybackCommandHandler,
  registerProPlaybackMediaEndpoint,
  resetProPlaybackAuthorityHooks,
} from '../../pro-room/playback-authority-hooks.ts';
import { administratorCapabilities } from '../../network/__tests__/__helpers__/administrator-capabilities.ts';

const decodeMocks = vi.hoisted(() => ({
  loadPreloadedTrack: vi.fn<(queueItemId: QueueItemId, epoch?: number) => Promise<boolean>>(),
  loadAndBroadcastFile: vi.fn(),
}));
const standardHostManualOffsetFacade = vi.hoisted(() => {
  const facade = {
    pending: false,
    listeners: [] as Array<() => void>,
    settle() {
      facade.pending = false;
      const listeners = facade.listeners.splice(0);
      for (const listener of listeners) listener();
    },
  };
  return facade;
});

vi.mock('../../youtube/standard-host-manual-offset-gate.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../youtube/standard-host-manual-offset-gate.ts')>()),
  isStandardHostManualOffsetTransactionPending: vi.fn(() => standardHostManualOffsetFacade.pending),
  afterStandardHostManualOffsetTransaction: vi.fn((listener: () => void) => {
    if (!standardHostManualOffsetFacade.pending) return false;
    standardHostManualOffsetFacade.listeners.push(listener);
    return true;
  }),
}));

vi.mock('../../ui/files-not-added.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../ui/files-not-added.ts')>()),
  showFilesNotAdded: vi.fn(async () => ({ action: 'ok' })),
}));

vi.mock('../decode.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../decode.ts')>();
  return {
    ...actual,
    loadPreloadedTrack: decodeMocks.loadPreloadedTrack,
    loadAndBroadcastFile: decodeMocks.loadAndBroadcastFile,
  };
});

beforeEach(() => {
  vi.restoreAllMocks();
  decodeMocks.loadPreloadedTrack.mockReset();
  decodeMocks.loadPreloadedTrack.mockResolvedValue(false);
  decodeMocks.loadAndBroadcastFile.mockReset();
  standardHostManualOffsetFacade.pending = false;
  standardHostManualOffsetFacade.listeners.length = 0;
  resetState();
  bus.clear();
  setPendingAutoSyncOnReady(false);
  registerProRoomMediaHooks(null);
  registerProPlaybackCommandHandler(null);
  registerProPlaybackMediaEndpoint(null);
  resetProPlaybackAuthorityHooks();
  setYouTubePlayer(null);
});

afterEach(() => {
  setYouTubePlayer(null);
  registerProRoomMediaHooks(null);
  registerProPlaybackCommandHandler(null);
  registerProPlaybackMediaEndpoint(null);
  resetProPlaybackAuthorityHooks();
  clearAllManagedTimers();
  vi.useRealTimers();
});

function proMediaHooks(overrides: Partial<ProRoomMediaHooks> = {}): ProRoomMediaHooks {
  return {
    addFiles: () => false,
    addYouTube: () => false,
    updateTrackMetadata: () => false,
    removeTracks: () => false,
    reorderTrack: () => false,
    resolveFile: () => null,
    ...overrides,
  };
}

function enterProRoom(
  capabilities: Array<'asset.upload' | 'queue.mutate' | 'playback.control'>,
  role: 'member' | 'coordinator' = 'member',
): void {
  setState('room.context', {
    kind: 'pro',
    roomId: '000001',
    role,
    coordinatorId: 'coordinator-1',
    epoch: 1,
    snapshotRevision: 1,
    capabilities,
  });
}

function makeConnection(peer: string): DataConnection {
  return { peer } as DataConnection;
}

function makeConnectedPeer(id: string, isOp: boolean): ConnectedPeer {
  return {
    id,
    slot: 0,
    label: id,
    conn: null,
    isOp,
    roomCapabilities: isOp ? administratorCapabilities() : [],
    preloadedQueueItemIds: new Set<QueueItemId>(),
    status: 'connected',
    isDataTarget: true,
    joinOrder: 0,
    connectionType: 'unknown',
    lastHeartbeat: 0,
  };
}

function mountToastMessage(): HTMLElement {
  document.body.innerHTML = '<div id="toast"><span id="toast-msg"></span></div>';
  return document.getElementById('toast-msg') as HTMLElement;
}

let nextQueueItemIdValue = 1;
function nextQueueItemId(): QueueItemId {
  const suffix = String(nextQueueItemIdValue++).padStart(12, '0');
  return `10000000-0000-4000-8000-${suffix}`;
}

function fileItem(name: string, file?: File): PlaylistItem {
  return {
    queueItemId: nextQueueItemId(),
    type: 'file',
    name,
    ...(file ? { file } : {}),
    videoId: null,
    playlistId: null,
  };
}

function wireItem(item: PlaylistItem): PlaylistWireItem {
  return {
    queueItemId: item.queueItemId,
    type: item.type,
    name: item.name,
    ...(item.title === undefined ? {} : { title: item.title }),
    ...(item.artist === undefined ? {} : { artist: item.artist }),
    ...(item.thumbnail === undefined ? {} : { thumbnail: item.thumbnail }),
    videoId: item.videoId,
    playlistId: item.playlistId,
  };
}

function youtubeItem(
  name: string,
  videoId: string,
  playlistId: string | null = null,
): PlaylistItem {
  return {
    queueItemId: nextQueueItemId(),
    type: 'youtube',
    name,
    videoId,
    playlistId,
  };
}

// These playlist-only tests stub iframe loading. Model its exact onReady
// boundary only when inspecting a pending intent's eventual options.
function setReadyYouTubePlayer(videoId: string): void {
  const player = { getVideoData: () => ({ video_id: videoId }) } as never;
  setYouTubePlayer(player);
  expect(markYtPlayerReady(player)).toBe(true);
}

function selectIndex(index: number): QueueItemId | null {
  const queueItemId = getState('playlist.items')[index]?.queueItemId ?? null;
  setState('playlist.currentQueueItemId', queueItemId);
  return queueItemId;
}

function currentIndex(): number {
  return findQueueItemIndex(getState('playlist.currentQueueItemId'));
}

function residentFor(item: PlaylistItem, blob: Blob, sessionId = 7): ResidentFile {
  return {
    queueItemId: item.queueItemId,
    indexHint: findQueueItemIndex(item.queueItemId),
    name: item.name,
    sessionId,
    blob,
    mime: blob.type || 'audio/mpeg',
    size: blob.size,
  };
}

describe('PRO unavailable occurrence preparation', () => {
  function authority(revision: number, transitionId: string | null = `failed_${revision}`) {
    return createProPlaybackAuthorityToken({
      roomId: '000001',
      roomEpoch: 1,
      basePlaybackRevision: revision - 1,
      transitionId,
    });
  }

  it.each([false, true])(
    'suppresses repeated failed occurrences across snapshots and revisions (control=$0)',
    async (control) => {
      enterProRoom(control ? ['playback.control'] : []);
      setState('network.appRole', 'host');
      setState('network.isOperator', true);
      const file = new File(['same bytes'], 'large.flac', { type: 'audio/flac' });
      const failed = fileItem(file.name, file);
      const next = fileItem(file.name, file);
      setState('playlist.items', [failed, next]);
      const resolveFile = vi.fn(async () => null);
      registerProRoomMediaHooks(proMediaHooks({ resolveFile, handlesPersistentFile: () => true }));
      decodeMocks.loadAndBroadcastFile.mockImplementation(async (_file: File, qid: QueueItemId) => {
        markTrackFailed(`queue:${qid}`);
        return false;
      });
      initPlaylist();
      await expect(
        prepareProPlaybackAuthority({
          authority: authority(1),
          queueItemId: failed.queueItemId,
          positionSeconds: 0,
        }),
      ).resolves.toMatchObject({ status: 'failed', reason: 'device-unavailable' });
      expect(decodeMocks.loadAndBroadcastFile).toHaveBeenCalledOnce();
      decodeMocks.loadAndBroadcastFile.mockClear();
      const stop = vi.spyOn(transport, 'stopAllMedia');
      // Projection can drop the downloaded File reference; terminal identity
      // must survive that projection and a newer server playback revision.
      setState('playlist.items', [{ ...failed, file: undefined }, next]);
      for (const revision of [1, 1, 2, 3]) {
        await expect(
          prepareProPlaybackAuthority({
            authority: authority(revision),
            queueItemId: failed.queueItemId,
            positionSeconds: revision * 10,
            state: revision === 2 ? 'paused' : 'playing',
          }),
        ).resolves.toMatchObject({ status: 'failed', reason: 'device-unavailable' });
      }
      expect(resolveFile).not.toHaveBeenCalled();
      expect(decodeMocks.loadAndBroadcastFile).not.toHaveBeenCalled();
      expect(decodeMocks.loadPreloadedTrack).not.toHaveBeenCalled();
      expect(stop).not.toHaveBeenCalled();

      // A distinct queue occurrence, even with the same File object, is eligible.
      decodeMocks.loadAndBroadcastFile.mockImplementation(async (_file: File, qid: QueueItemId) => {
        setCurrentAudioBuffer({ duration: 60 } as AudioBuffer);
        setState('files.current', residentFor(next, file));
        return qid === next.queueItemId;
      });
      await expect(
        prepareProPlaybackAuthority({
          authority: authority(4),
          queueItemId: next.queueItemId,
          positionSeconds: 0,
        }),
      ).resolves.toMatchObject({ status: 'ready', queueItemId: next.queueItemId });
      expect(decodeMocks.loadAndBroadcastFile).toHaveBeenCalledOnce();
      expect(getState('playback.failedTrackKeys')).toEqual(
        new Set([`queue:${failed.queueItemId}`]),
      );
    },
  );

  it('keeps a failed R2 download eligible for the next snapshot', async () => {
    enterProRoom([]);
    const item = fileItem('network.flac');
    const file = new File(['ok'], item.name, { type: 'audio/flac' });
    setState('playlist.items', [item]);
    const resolveFile = vi
      .fn()
      .mockRejectedValueOnce(new Error('network unavailable'))
      .mockImplementationOnce(async () => {
        setState('playlist.items', [{ ...item, file }]);
        return file;
      });
    registerProRoomMediaHooks(proMediaHooks({ resolveFile, handlesPersistentFile: () => true }));
    decodeMocks.loadAndBroadcastFile.mockImplementation(async () => {
      setCurrentAudioBuffer({ duration: 60 } as AudioBuffer);
      setState('files.current', residentFor(item, file));
      return true;
    });
    initPlaylist();
    await expect(
      prepareProPlaybackAuthority({
        authority: authority(1),
        queueItemId: item.queueItemId,
        positionSeconds: 0,
      }),
    ).resolves.toMatchObject({ status: 'failed', reason: 'decode-failed' });
    expect(getState('playback.failedTrackKeys').size).toBe(0);
    await expect(
      prepareProPlaybackAuthority({
        authority: authority(2),
        queueItemId: item.queueItemId,
        positionSeconds: 0,
      }),
    ).resolves.toMatchObject({ status: 'ready' });
    expect(resolveFile).toHaveBeenCalledTimes(2);
  });

  it.each(['file', 'youtube'] as const)(
    'retires outgoing %s only when unavailable A is committed',
    async (kind) => {
      enterProRoom([]);
      const failed = fileItem('failed.flac');
      const file = new File(['healthy'], 'healthy.mp3', { type: 'audio/mpeg' });
      const healthy =
        kind === 'file' ? fileItem(file.name, file) : youtubeItem('healthy video', 'healthy-video');
      setState('playlist.items', [failed, healthy]);
      setState('playlist.currentQueueItemId', healthy.queueItemId);
      if (kind === 'file') {
        setCurrentAudioBuffer({ duration: 60 } as AudioBuffer);
        setState('files.current', residentFor(healthy, file));
      } else {
        setPlaybackYouTubePlaying();
        // Canonical projection may select A before the old iframe is retired.
        setState('playlist.currentQueueItemId', failed.queueItemId);
      }
      markTrackFailed(`queue:${failed.queueItemId}`);
      const stop = vi.spyOn(transport, 'stopAllMedia');
      initPlaylist();
      const token = authority(3);
      await expect(
        prepareProPlaybackAuthority({
          authority: token,
          queueItemId: failed.queueItemId,
          positionSeconds: 0,
        }),
      ).resolves.toMatchObject({ status: 'failed', reason: 'device-unavailable' });
      expect(stop).not.toHaveBeenCalled();
      const request = {
        authority: token,
        committedPlaybackRevision: 3,
        queueItemId: failed.queueItemId,
        state: 'playing' as const,
        positionSeconds: 0,
        scheduleDelayMs: 0,
        timingMode: 'scheduled-control' as const,
        isCurrent: () => true,
      };
      await invalidateCommittedProPlaybackMedia(request);
      expect(stop).toHaveBeenCalledExactlyOnceWith({ cancelInFlight: true });
      expect(getCurrentAudioBuffer()).toBeNull();
      expect(getState('files.current')).toBeNull();
      expect(getState('playlist.currentQueueItemId')).toBe(failed.queueItemId);
      expect(getState('player.currentTrackMeta')?.name).toBe(failed.name);
      expect(getState('playback.activity')).toBe('idle');
      stop.mockClear();
      await invalidateCommittedProPlaybackMedia(request);
      expect(stop).not.toHaveBeenCalled();
      expect(decodeMocks.loadAndBroadcastFile).not.toHaveBeenCalled();
    },
  );

  it.each(['request', 'load', 'room'] as const)(
    'does not retire a successor after the %s fence changes',
    async (fence) => {
      vi.useFakeTimers();
      enterProRoom([]);
      const failed = fileItem('failed.flac');
      const file = new File(['healthy'], 'healthy.mp3', { type: 'audio/mpeg' });
      const healthy = fileItem(file.name, file);
      setState('playlist.items', [failed, healthy]);
      setState('playlist.currentQueueItemId', healthy.queueItemId);
      const buffer = { duration: 60 } as AudioBuffer;
      setCurrentAudioBuffer(buffer);
      setState('files.current', residentFor(healthy, file));
      markTrackFailed(`queue:${failed.queueItemId}`);
      initPlaylist();
      const stop = vi.spyOn(transport, 'stopAllMedia');
      let current = true;
      const pending = invalidateCommittedProPlaybackMedia({
        authority: authority(3),
        committedPlaybackRevision: 3,
        queueItemId: failed.queueItemId,
        state: 'playing',
        positionSeconds: 0,
        scheduleDelayMs: 100,
        timingMode: 'scheduled-control',
        isCurrent: () => current,
      });
      if (fence === 'request') current = false;
      else if (fence === 'load') newLoadEpoch();
      else setState('room.context', { ...getState('room.context'), epoch: 2 });
      await vi.advanceTimersByTimeAsync(100);
      await pending;
      expect(stop).not.toHaveBeenCalled();
      expect(getCurrentAudioBuffer()).toBe(buffer);
      expect(getState('files.current')?.queueItemId).toBe(healthy.queueItemId);
    },
  );

  it('rejects a direct seek/pause commit for an unavailable occurrence', async () => {
    enterProRoom([]);
    const failed = fileItem('failed.flac');
    setState('playlist.items', [failed]);
    markTrackFailed(`queue:${failed.queueItemId}`);
    initPlaylist();
    await expect(
      commitProPlaybackAuthority({
        authority: authority(1, null),
        committedPlaybackRevision: 1,
        queueItemId: failed.queueItemId,
        state: 'paused',
        positionSeconds: 25,
        scheduleDelayMs: 0,
        timingMode: 'scheduled-control',
      }),
    ).resolves.toMatchObject({ status: 'failed', reason: 'device-unavailable' });
    expect(decodeMocks.loadAndBroadcastFile).not.toHaveBeenCalled();
  });

  it.each([
    ['file', 'before'],
    ['file', 'while'],
    ['youtube', 'before'],
    ['youtube', 'while'],
  ] as const)(
    'leaves a share that replaced %s media %s a paused commit waits',
    async (kind, moment) => {
      vi.useFakeTimers();
      enterProRoom([]);
      const file = new File(['replaced'], 'replaced.mp3', { type: 'audio/mpeg' });
      const replaced =
        kind === 'file' ? fileItem(file.name, file) : youtubeItem('replaced', 'dQw4w9WgXcQ');
      setState('playlist.items', [replaced]);
      setState('playlist.currentQueueItemId', replaced.queueItemId);
      if (kind === 'file') {
        setState('files.current', residentFor(replaced, file));
        setCurrentAudioBuffer({ duration: 60 } as AudioBuffer);
        setPlaybackFilePlaying();
      } else {
        setPlaybackYouTubePlaying();
      }
      initPlaylist();
      const share = createSystemAudioTrackMeta('sharing');
      const startShare = () => claimPlaybackOwner('system-audio', { currentTrackMeta: share });

      if (moment === 'before') startShare();
      const pending = commitProPlaybackAuthority({
        authority: authority(1, null),
        committedPlaybackRevision: 1,
        queueItemId: replaced.queueItemId,
        state: 'paused',
        positionSeconds: 25,
        scheduleDelayMs: 100,
        timingMode: 'scheduled-control',
      });
      await vi.advanceTimersByTimeAsync(50);
      if (moment === 'while') startShare();
      await vi.advanceTimersByTimeAsync(50);

      await expect(pending).resolves.toMatchObject({ status: 'applied' });
      expect(getState('playback.mode')).toBe('system-audio');
      expect(getState('player.currentTrackMeta')).toBe(share);
    },
  );
});

describe('coordinator-free PRO playback routing', () => {
  it('routes a queue occurrence selection without mutating local playback first', async () => {
    const item = youtubeItem('Server-owned selection', 'dQw4w9WgXcQ');
    setState('playlist.items', [item]);
    enterProRoom(['playback.control']);
    const handler = vi.fn();
    registerProPlaybackCommandHandler(handler);

    await playTrack(item.queueItemId);

    expect(handler).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: 'select',
        queueItemId: item.queueItemId,
        youtubeSubIndex: 0,
        youtubeVideoId: 'dQw4w9WgXcQ',
      }),
    );
    expect(getState('playlist.currentQueueItemId')).toBeNull();
    expect(decodeMocks.loadAndBroadcastFile).not.toHaveBeenCalled();
  });

  describe('transport press on a PRO YouTube endpoint the room is playing', () => {
    function enterPlayingYouTubeRoom(): ReturnType<typeof vi.fn> {
      const item = youtubeItem('Room video', 'ROOM_VIDEO_0001');
      setState('playlist.items', [item]);
      selectIndex(0);
      setPlaybackYouTubePlaying();
      enterProRoom(['playback.control']);
      const handler = vi.fn();
      registerProPlaybackCommandHandler(handler);
      return handler;
    }

    it('rejoins with Play, never a room-wide Pause, when the button shows a silent endpoint', () => {
      const handler = enterPlayingYouTubeRoom();

      // A failed or locked iframe leaves the room projection "playing" while
      // the button shows Play. The press must not pause every participant.
      transport.togglePlay({ displayedPlaying: false });

      expect(handler).toHaveBeenCalledTimes(1);
      expect(handler).toHaveBeenCalledWith(expect.objectContaining({ kind: 'play' }));
    });

    it('pauses the room when the button shows this endpoint playing', () => {
      const handler = enterPlayingYouTubeRoom();

      transport.togglePlay({ displayedPlaying: true });

      expect(handler).toHaveBeenCalledWith(expect.objectContaining({ kind: 'pause' }));
    });

    it('keeps the room-state toggle for explicit callers without a displayed state', () => {
      const handler = enterPlayingYouTubeRoom();

      transport.togglePlay();

      expect(handler).toHaveBeenCalledWith(expect.objectContaining({ kind: 'pause' }));
    });
  });

  it('routes a PRO playlist row from its stored selected manifest video', async () => {
    const item = youtubeItem('Server-owned playlist', 'secondVideo', 'playlist-pro');
    setState('playlist.items', [item]);
    setState('youtube.subItemsMap', {
      'playlist-pro': {
        ids: ['firstVideo', 'secondVideo'],
        titles: ['First', 'Second'],
        manifestComplete: true,
      },
    });
    enterProRoom(['playback.control']);
    const handler = vi.fn();
    registerProPlaybackCommandHandler(handler);

    await playTrack(item.queueItemId);

    expect(handler).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: 'select',
        queueItemId: item.queueItemId,
        youtubeSubIndex: 1,
        youtubeVideoId: 'secondVideo',
      }),
    );
  });

  it('reuses the exact resident YouTube video during server preparation', async () => {
    const item = youtubeItem('Resident video', 'RESIDENT_VIDEO_01');
    setState('playlist.items', [item]);
    selectIndex(0);
    setPlaybackYouTubePlaying();
    enterProRoom(['playback.control']);
    const player = {
      getVideoData: () => ({ video_id: 'RESIDENT_VIDEO_01' }),
    };
    setYouTubePlayer(player as never);
    markYtPlayerReady(player as never);
    const load = vi.fn();
    bus.on('youtube:load', load);
    vi.spyOn(youtubeIframe, 'prepareYouTubeAuthorityOccurrence').mockResolvedValue({
      ready: true,
      durationSeconds: 120,
      videoId: 'RESIDENT_VIDEO_01',
      subIndex: 0,
    });
    initPlaylist();
    const authority = createProPlaybackAuthorityToken({
      roomId: '000001',
      roomEpoch: 1,
      basePlaybackRevision: 4,
      transitionId: 'resident-resume',
    });

    await expect(
      prepareProPlaybackAuthority({
        authority,
        queueItemId: item.queueItemId,
        positionSeconds: 42,
        // A server PREPARE carries its READY budget; the barriered default stays.
        prepareBudgetMs: 2_000,
        youtubeSubIndex: 0,
        youtubeVideoId: 'RESIDENT_VIDEO_01',
      }),
    ).resolves.toMatchObject({ status: 'ready', mediaKind: 'youtube' });

    expect(load).not.toHaveBeenCalled();
    expect(youtubeIframe.prepareYouTubeAuthorityOccurrence).toHaveBeenCalledWith({
      authorityKey: expect.any(String),
      queueItemId: item.queueItemId,
      videoId: 'RESIDENT_VIDEO_01',
      subIndex: 0,
      positionSeconds: 42,
    });
  });

  it('lets an unbarriered YouTube restore wait for a first player load', async () => {
    const item = youtubeItem('Resident video', 'RESIDENT_VIDEO_01');
    setState('playlist.items', [item]);
    selectIndex(0);
    setPlaybackYouTubePlaying();
    enterProRoom(['playback.control']);
    const player = {
      getVideoData: () => ({ video_id: 'RESIDENT_VIDEO_01' }),
    };
    setYouTubePlayer(player as never);
    markYtPlayerReady(player as never);
    vi.spyOn(youtubeIframe, 'prepareYouTubeAuthorityOccurrence').mockResolvedValue({
      ready: true,
      durationSeconds: 120,
      videoId: 'RESIDENT_VIDEO_01',
      subIndex: 0,
    });
    initPlaylist();

    await expect(
      prepareProPlaybackAuthority({
        authority: createProPlaybackAuthorityToken({
          roomId: '000001',
          roomEpoch: 1,
          basePlaybackRevision: 4,
          transitionId: 'snapshot_5',
        }),
        queueItemId: item.queueItemId,
        positionSeconds: 42,
        youtubeSubIndex: 0,
        youtubeVideoId: 'RESIDENT_VIDEO_01',
      }),
    ).resolves.toMatchObject({ status: 'ready', mediaKind: 'youtube' });

    // No server READY barrier exists, so a first IFrame API load may finish.
    expect(youtubeIframe.prepareYouTubeAuthorityOccurrence).toHaveBeenCalledWith(
      expect.objectContaining({
        timeoutMs: PRO_YOUTUBE_UNBARRIERED_PREPARE_TIMEOUT_MS,
      }),
    );
  });

  it('loads a different YouTube identity exactly once during server preparation', async () => {
    const previous = youtubeItem('Previous video', 'PREVIOUS_VIDEO_01');
    const next = youtubeItem('Next video', 'NEXT_VIDEO_01');
    setState('playlist.items', [previous, next]);
    selectIndex(0);
    setPlaybackYouTubePlaying();
    enterProRoom(['playback.control']);
    const player = {
      getVideoData: () => ({ video_id: 'PREVIOUS_VIDEO_01' }),
    };
    setYouTubePlayer(player as never);
    markYtPlayerReady(player as never);
    const order: string[] = [];
    const load = vi.fn((videoId: string | null) => {
      order.push(`load:${videoId}`);
    });
    bus.on('youtube:load', load);
    const prepareOccurrence = vi
      .spyOn(youtubeIframe, 'prepareYouTubeAuthorityOccurrence')
      .mockImplementation(async (request) => {
        order.push(`prepare:${request.videoId}`);
        return { ready: true, durationSeconds: 120, videoId: 'NEXT_VIDEO_01', subIndex: 0 };
      });
    initPlaylist();
    const authority = createProPlaybackAuthorityToken({
      roomId: '000001',
      roomEpoch: 1,
      basePlaybackRevision: 5,
      transitionId: 'different-video',
    });

    await expect(
      prepareProPlaybackAuthority({
        authority,
        queueItemId: next.queueItemId,
        positionSeconds: 0,
        youtubeSubIndex: 0,
        youtubeVideoId: 'NEXT_VIDEO_01',
      }),
    ).resolves.toMatchObject({ status: 'ready', mediaKind: 'youtube' });

    expect(load).toHaveBeenCalledOnce();
    expect(load).toHaveBeenCalledWith('NEXT_VIDEO_01', null, next.queueItemId, false, 0);
    // The load comes first, then the iframe preparation of that same video.
    expect(order).toEqual(['load:NEXT_VIDEO_01', 'prepare:NEXT_VIDEO_01']);
    // No server READY budget, so the preparation is unbarriered.
    expect(prepareOccurrence).toHaveBeenCalledWith({
      authorityKey: expect.any(String),
      queueItemId: next.queueItemId,
      videoId: 'NEXT_VIDEO_01',
      subIndex: 0,
      positionSeconds: 0,
      timeoutMs: PRO_YOUTUBE_UNBARRIERED_PREPARE_TIMEOUT_MS,
    });
  });

  it('does not let an older YouTube PREPARE resume after a newer authority wins the prime wait', async () => {
    const first = youtubeItem('First video', 'FIRST_VIDEO_01');
    const second = youtubeItem('Second video', 'SECOND_VIDEO_01');
    setState('playlist.items', [first, second]);
    enterProRoom(['playback.control']);
    let releaseFirstPrime!: (primed: boolean) => void;
    const firstPrime = new Promise<boolean>((resolve) => {
      releaseFirstPrime = resolve;
    });
    const primeWait = vi
      .spyOn(youtubeIframe, 'waitForPendingYouTubePrimeBounce')
      .mockReturnValueOnce(firstPrime)
      .mockResolvedValueOnce(true);
    const prepareOccurrence = vi
      .spyOn(youtubeIframe, 'prepareYouTubeAuthorityOccurrence')
      .mockResolvedValue({
        ready: true,
        durationSeconds: 120,
        videoId: 'SECOND_VIDEO_01',
        subIndex: 0,
      });
    const load = vi.fn();
    bus.on('youtube:load', load);
    initPlaylist();
    const firstAuthority = createProPlaybackAuthorityToken({
      roomId: '000001',
      roomEpoch: 1,
      basePlaybackRevision: 10,
      transitionId: 'first-prime-wait',
    });
    const secondAuthority = createProPlaybackAuthorityToken({
      roomId: '000001',
      roomEpoch: 1,
      basePlaybackRevision: 11,
      transitionId: 'second-prime-wait',
    });

    const stalePreparation = prepareProPlaybackAuthority({
      authority: firstAuthority,
      queueItemId: first.queueItemId,
      positionSeconds: 0,
      youtubeVideoId: 'FIRST_VIDEO_01',
    });
    await vi.waitFor(() =>
      expect(youtubeIframe.waitForPendingYouTubePrimeBounce).toHaveBeenCalledTimes(1),
    );
    await expect(
      prepareProPlaybackAuthority({
        authority: secondAuthority,
        queueItemId: second.queueItemId,
        positionSeconds: 0,
        youtubeVideoId: 'SECOND_VIDEO_01',
      }),
    ).resolves.toMatchObject({ status: 'ready', queueItemId: second.queueItemId });

    releaseFirstPrime(true);
    await expect(stalePreparation).resolves.toMatchObject({
      status: 'superseded',
      queueItemId: first.queueItemId,
      reason: 'superseded',
    });
    expect(load).toHaveBeenCalledTimes(1);
    expect(load).toHaveBeenCalledWith('SECOND_VIDEO_01', null, second.queueItemId, false, 0);
    expect(getState('playlist.currentQueueItemId')).toBe(second.queueItemId);
    // Both preparations waited for the prime; only the newer one reached the
    // iframe preparation, and the stale one never did.
    expect(primeWait).toHaveBeenCalledTimes(2);
    expect(prepareOccurrence).toHaveBeenCalledOnce();
    expect(prepareOccurrence).toHaveBeenCalledWith(
      expect.objectContaining({ queueItemId: second.queueItemId, videoId: 'SECOND_VIDEO_01' }),
    );
  });

  it('does not let a cancelled YouTube PREPARE touch the iframe when its prime wait resolves', async () => {
    const item = youtubeItem('Cancelled video', 'CANCELLED_VIDEO_01');
    setState('playlist.items', [item]);
    enterProRoom(['playback.control']);
    let releasePrime!: (primed: boolean) => void;
    const pendingPrime = new Promise<boolean>((resolve) => {
      releasePrime = resolve;
    });
    vi.spyOn(youtubeIframe, 'waitForPendingYouTubePrimeBounce').mockReturnValue(pendingPrime);
    const prepareOccurrence = vi.spyOn(youtubeIframe, 'prepareYouTubeAuthorityOccurrence');
    const load = vi.fn();
    bus.on('youtube:load', load);
    initPlaylist();
    const authority = createProPlaybackAuthorityToken({
      roomId: '000001',
      roomEpoch: 1,
      basePlaybackRevision: 12,
      transitionId: 'cancelled-prime-wait',
    });

    const preparation = prepareProPlaybackAuthority({
      authority,
      queueItemId: item.queueItemId,
      positionSeconds: 0,
      youtubeVideoId: 'CANCELLED_VIDEO_01',
    });
    await vi.waitFor(() =>
      expect(youtubeIframe.waitForPendingYouTubePrimeBounce).toHaveBeenCalledOnce(),
    );
    expect(cancelProPlaybackPreparation(authority)).toBe(true);

    releasePrime(true);
    await expect(preparation).resolves.toMatchObject({
      status: 'superseded',
      queueItemId: item.queueItemId,
      reason: 'superseded',
    });
    expect(load).not.toHaveBeenCalled();
    expect(prepareOccurrence).not.toHaveBeenCalled();
    expect(getState('playlist.currentQueueItemId')).toBeNull();

    // Positive control: a fresh authority for the same item, past the same
    // (now resolved) prime wait, does reach the iframe preparation spy.
    prepareOccurrence.mockResolvedValueOnce({
      ready: true,
      durationSeconds: 120,
      videoId: 'CANCELLED_VIDEO_01',
      subIndex: 0,
    });
    await expect(
      prepareProPlaybackAuthority({
        authority: createProPlaybackAuthorityToken({
          roomId: '000001',
          roomEpoch: 1,
          basePlaybackRevision: 13,
          transitionId: 'fresh-after-cancel',
        }),
        queueItemId: item.queueItemId,
        positionSeconds: 0,
        youtubeVideoId: 'CANCELLED_VIDEO_01',
      }),
    ).resolves.toMatchObject({ status: 'ready', queueItemId: item.queueItemId });
    expect(prepareOccurrence).toHaveBeenCalledOnce();
    expect(prepareOccurrence).toHaveBeenCalledWith(
      expect.objectContaining({ queueItemId: item.queueItemId, videoId: 'CANCELLED_VIDEO_01' }),
    );
  });
});

describe('server preparation native decode lifetime', () => {
  it.each(['ready', 'failed'] as const)(
    'keeps a current PRO native decode %s result and its own cleanup',
    async (status) => {
      const actualDecode = await vi.importActual<typeof import('../decode.ts')>('../decode.ts');
      decodeMocks.loadAndBroadcastFile.mockImplementation(actualDecode.loadAndBroadcastFile);
      vi.spyOn(audioEngine, 'initAudio').mockResolvedValue();
      const buffer = { duration: 120 } as AudioBuffer;
      const decodeAudioData = vi.fn();
      if (status === 'ready') decodeAudioData.mockResolvedValue(buffer);
      else decodeAudioData.mockRejectedValue(new Error('Unsupported current codec'));
      vi.spyOn(audioContext, 'getAudioContext').mockReturnValue({
        state: 'running',
        currentTime: 100,
        sampleRate: 48_000,
        decodeAudioData,
      } as unknown as AudioContext);
      const item = fileItem(
        'current-pro.mp3',
        new File(['a'], 'current-pro.mp3', { type: 'audio/mpeg' }),
      );
      const next = fileItem('following-pro.mp3');
      setCurrentAudioBuffer(null);
      setState('playlist.items', [item, next]);
      enterProRoom(['playback.control']);
      initPlaylist();
      const authority = createProPlaybackAuthorityToken({
        roomId: '000001',
        roomEpoch: 1,
        basePlaybackRevision: 1,
        transitionId: 'current-native',
      });
      await expect(
        prepareProPlaybackAuthority({
          authority,
          queueItemId: item.queueItemId,
          positionSeconds: 0,
        }),
      ).resolves.toMatchObject({ status, queueItemId: item.queueItemId });
      expect(decodeAudioData).toHaveBeenCalledOnce();
      expect(getManagedTimer('decode-fail-advance')).toBeNull();
      expect(getState('playlist.currentQueueItemId')).toBe(item.queueItemId);
      if (status === 'ready') {
        expect(getCurrentAudioBuffer()).toBe(buffer);
        expect(getState('files.current')?.queueItemId).toBe(item.queueItemId);
      }
    },
  );

  it.each([
    { gone: true, readableCopy: true, status: 'ready', resolved: 1 },
    { gone: true, readableCopy: false, status: 'failed', resolved: 1 },
    { gone: false, readableCopy: true, status: 'failed', resolved: 0 },
  ])(
    'loads the room copy once when the uploaded file is gone ($gone, $readableCopy)',
    async ({ gone, readableCopy, status, resolved }) => {
      const actualDecode = await vi.importActual<typeof import('../decode.ts')>('../decode.ts');
      decodeMocks.loadAndBroadcastFile.mockImplementation(actualDecode.loadAndBroadcastFile);
      vi.spyOn(audioEngine, 'initAudio').mockResolvedValue();
      const buffer = { duration: 120 } as AudioBuffer;
      const decodeAudioData = vi.fn();
      if (readableCopy && gone) decodeAudioData.mockResolvedValue(buffer);
      else decodeAudioData.mockRejectedValue(new Error('Unsupported codec'));
      vi.spyOn(audioContext, 'getAudioContext').mockReturnValue({
        state: 'running',
        currentTime: 100,
        sampleRate: 48_000,
        decodeAudioData,
      } as unknown as AudioContext);
      const original = new File(['a'], 'uploaded.mp3', { type: 'audio/mpeg' });
      if (gone) {
        vi.spyOn(original, 'arrayBuffer').mockRejectedValue(
          new DOMException('A requested file could not be found', 'NotFoundError'),
        );
      }
      const item = fileItem('uploaded.mp3', original);
      const setRowFile = (file: File | undefined): void =>
        setState(
          'playlist.items',
          getState('playlist.items').map(({ file: _old, ...row }) => ({
            ...row,
            ...(file ? { file } : {}),
          })),
        );
      setCurrentAudioBuffer(null);
      setState('playlist.items', [item]);
      enterProRoom(['playback.control']);
      const resolveFile = vi.fn(async () => {
        const copy = new File(['a'], 'uploaded.mp3', { type: 'audio/mpeg' });
        setRowFile(copy);
        return copy;
      });
      registerProRoomMediaHooks(
        proMediaHooks({
          resolveFile,
          handlesPersistentFile: () => true,
          releaseUnreadableFile: async (_queueItemId, file) => {
            if (file !== original || !gone) return false;
            setRowFile(undefined);
            return true;
          },
        }),
      );
      initPlaylist();
      const authority = createProPlaybackAuthorityToken({
        roomId: '000001',
        roomEpoch: 1,
        basePlaybackRevision: 1,
        transitionId: 'uploaded-file-gone',
      });
      await expect(
        prepareProPlaybackAuthority({
          authority,
          queueItemId: item.queueItemId,
          positionSeconds: 5,
        }),
      ).resolves.toMatchObject({ status, queueItemId: item.queueItemId });
      expect(resolveFile).toHaveBeenCalledTimes(resolved);
      expect(getState('playback.failedTrackKeys').has(`queue:${item.queueItemId}`)).toBe(
        status === 'failed',
      );
      if (status === 'ready') {
        expect(getCurrentAudioBuffer()).toBe(buffer);
        expect(getState('playback.activity')).toBe('paused');
        expect(getState('player.pausedAt')).toBe(5);
      }
    },
  );

  it.each(['resolve', 'reject'] as const)(
    'keeps the successor Standard decode recovery when the cancelled PRO decoder later %s',
    async (settlement) => {
      vi.useFakeTimers();
      const actualDecode = await vi.importActual<typeof import('../decode.ts')>('../decode.ts');
      decodeMocks.loadAndBroadcastFile.mockImplementation(actualDecode.loadAndBroadcastFile);
      vi.spyOn(audioEngine, 'initAudio').mockResolvedValue();
      let resolveOld!: (buffer: AudioBuffer) => void;
      let rejectOld!: (error: Error) => void;
      const oldNativeDecode = new Promise<AudioBuffer>((resolve, reject) => {
        resolveOld = resolve;
        rejectOld = reject;
      });
      const decodeAudioData = vi
        .fn()
        .mockReturnValueOnce(oldNativeDecode)
        .mockRejectedValueOnce(new Error('Unsupported successor codec'))
        .mockResolvedValue({ duration: 120 } as AudioBuffer);
      vi.spyOn(audioContext, 'getAudioContext').mockReturnValue({
        state: 'running',
        currentTime: 100,
        sampleRate: 48_000,
        decodeAudioData,
      } as unknown as AudioContext);
      const first = fileItem('old-pro.mp3', new File(['a'], 'old-pro.mp3', { type: 'audio/mpeg' }));
      const failed = fileItem(
        'failed-standard.mp3',
        new File(['b'], 'failed-standard.mp3', { type: 'audio/mpeg' }),
      );
      const successor = fileItem(
        'next-standard.mp3',
        new File(['c'], 'next-standard.mp3', { type: 'audio/mpeg' }),
      );
      setCurrentAudioBuffer(null);
      setState('playlist.items', [first]);
      enterProRoom(['playback.control']);
      initPlaylist();
      const authority = createProPlaybackAuthorityToken({
        roomId: '000001',
        roomEpoch: 1,
        basePlaybackRevision: 1,
        transitionId: 'native-wait',
      });
      const oldPreparation = prepareProPlaybackAuthority({
        authority,
        queueItemId: first.queueItemId,
        positionSeconds: 0,
      });
      await vi.advanceTimersByTimeAsync(0);
      expect(decodeAudioData).toHaveBeenCalledTimes(1);

      // Room teardown invalidates the PRO preparation but cannot abort the
      // browser's decodeAudioData promise. A new Standard host can load files.
      expect(cancelProPlaybackPreparation(authority)).toBe(true);
      resetState();
      setState('network.appRole', 'host');
      setState('setup.sessionStarted', true);
      setState('playlist.items', [failed, successor]);
      await playTrack(failed.queueItemId);
      expect(decodeAudioData).toHaveBeenCalledTimes(2);
      const recovery = getManagedTimer('decode-fail-advance');
      expect(recovery).toBeTruthy();
      const failedLoadEpoch = getCurrentLoadEpoch();

      if (settlement === 'resolve') resolveOld({ duration: 120 } as AudioBuffer);
      else rejectOld(new Error('Old native decode failed'));
      await expect(oldPreparation).resolves.toMatchObject({ status: 'superseded' });
      expect(getManagedTimer('decode-fail-advance')).toBe(recovery);
      await vi.advanceTimersByTimeAsync(601);
      expect(getState('playlist.currentQueueItemId')).toBe(successor.queueItemId);
      expect(decodeAudioData).toHaveBeenCalledTimes(3);
      expect(isCurrentLoadEpoch(failedLoadEpoch)).toBe(false);
      expect(isLatestLoadChoice(failedLoadEpoch)).toBe(true);
    },
  );
});

async function loadBrokenFile(brokenIsLast = false): Promise<{
  broken: PlaylistItem;
  next: PlaylistItem;
  settleDecode: () => Promise<void>;
}> {
  vi.useFakeTimers();
  const actualDecode = await vi.importActual<typeof import('../decode.ts')>('../decode.ts');
  decodeMocks.loadAndBroadcastFile.mockImplementationOnce(actualDecode.loadAndBroadcastFile);
  decodeMocks.loadAndBroadcastFile.mockResolvedValue(true);
  vi.spyOn(audioEngine, 'initAudio').mockResolvedValue();
  let rejectDecode!: (error: Error) => void;
  vi.spyOn(audioContext, 'getAudioContext').mockReturnValue({
    state: 'running',
    currentTime: 100,
    sampleRate: 48_000,
    decodeAudioData: () =>
      new Promise((_resolve, reject) => {
        rejectDecode = reject;
      }),
  } as unknown as AudioContext);
  const broken = fileItem('broken.mp3', new File(['a'], 'broken.mp3', { type: 'audio/mpeg' }));
  const next = fileItem('next.mp3', new File(['b'], 'next.mp3', { type: 'audio/mpeg' }));
  setCurrentAudioBuffer(null);
  setState('network.appRole', 'host');
  setState('setup.sessionStarted', true);
  setState('player.isFirstTrackLoad', false);
  setState('playlist.items', brokenIsLast ? [next, broken] : [broken, next]);
  setPlaybackFilePlaying();
  const loading = playTrack(broken.queueItemId);
  await vi.advanceTimersByTimeAsync(0);
  return {
    broken,
    next,
    settleDecode: async () => {
      rejectDecode(new Error('Unable to decode audio data'));
      await loading;
      expect(getManagedTimer('decode-fail-advance')).toBeTruthy();
    },
  };
}

describe('advance after a file that cannot be decoded', () => {
  it.each(['none', 'pause while decoding', 'pause before the advance', 'seek', 'stop'] as const)(
    'starts the next track unless it was paused in between (%s)',
    async (press) => {
      const start = vi.spyOn(transport, 'startHostFileAndBroadcastPlay').mockResolvedValue(true);
      const { broken, next, settleDecode } = await loadBrokenFile();
      if (press === 'pause while decoding') transport.pause();
      await settleDecode();
      if (press === 'pause before the advance') transport.pause();
      if (press === 'seek') transport.seekTo(12);
      if (press === 'stop') transport.stopPlayback();
      await vi.advanceTimersByTimeAsync(601);

      expect(getState('playlist.currentQueueItemId')).toBe(
        press === 'stop' ? broken.queueItemId : next.queueItemId,
      );
      expect(decodeMocks.loadAndBroadcastFile).toHaveBeenCalledTimes(press === 'stop' ? 1 : 2);
      expect(start).toHaveBeenCalledTimes(press === 'none' || press === 'seek' ? 1 : 0);
    },
  );
});

describe('next track after a file that breaks', () => {
  it.each([false, true])(
    'plays the YouTube track that follows although a later file is prepared (shuffle=%s)',
    async (shuffle) => {
      vi.spyOn(Math, 'random').mockReturnValue(0.99);
      const { broken, next, settleDecode } = await loadBrokenFile();
      const video = youtubeItem('Between', 'VIDEO_BETWEEN');
      setState('playlist.items', [broken, video, next]);
      bus.clear('youtube:load');
      setShuffle(shuffle, false);
      setState('preload.nextQueueItemId', next.queueItemId);

      await settleDecode();
      await vi.advanceTimersByTimeAsync(601);

      expect(getState('playlist.currentQueueItemId')).toBe(video.queueItemId);
    },
  );
});

describe('a file that breaks after Previous led to it', () => {
  /** Rows A, the broken file and C, with C playing when Previous is pressed. */
  async function goBackToBrokenFile(before: PlaylistItem[], afterPress?: () => void) {
    const { broken, next, settleDecode } = await loadBrokenFile();
    const send = vi.fn();
    const conn = { peer: 'guest-1', open: true, send } as unknown as DataConnection;
    setState('network.connectedPeers', [{ ...makeConnectedPeer('guest-1', false), conn }]);
    setState('playlist.items', [...before, broken, next]);
    bus.clear('youtube:load');
    // The load that the helper began belongs to a walk that starts at C.
    setPreviousWalk(broken.queueItemId, { queueItemId: next.queueItemId });
    afterPress?.();
    const pressed = getCurrentLoadEpoch();
    await settleDecode();
    await vi.advanceTimersByTimeAsync(601);
    // Nobody chose the row the queue went to, so a share being set up goes on.
    expect(isCurrentLoadEpoch(pressed)).toBe(false);
    expect(isLatestLoadChoice(pressed)).toBe(true);
    const skipLines = send.mock.calls.filter(
      ([message]) => message.i18nKey === 'chat.decode_skip_system_message',
    );
    return { next, skipLines };
  }

  it('plays the track before it and says nothing about a next one', async () => {
    const video = youtubeItem('Before', 'VIDEO_BEFORE');
    const { skipLines } = await goBackToBrokenFile([video]);
    expect(getState('playlist.currentQueueItemId')).toBe(video.queueItemId);
    expect(skipLines).toHaveLength(0);
  });

  it('passes a file that is known to be broken as well', async () => {
    const video = youtubeItem('Before', 'VIDEO_BEFORE');
    const known = fileItem('known.mp3', new File(['x'], 'known.mp3', { type: 'audio/mpeg' }));
    markTrackFailed(`queue:${known.queueItemId}`);
    await goBackToBrokenFile([video, known]);
    expect(getState('playlist.currentQueueItemId')).toBe(video.queueItemId);
  });

  it('returns to the track where Previous was pressed when nothing before it plays', async () => {
    const { next, skipLines } = await goBackToBrokenFile([]);
    expect(getState('playlist.currentQueueItemId')).toBe(next.queueItemId);
    expect(skipLines).toHaveLength(0);
  });

  it('goes on forwards when the file had played already', async () => {
    const video = youtubeItem('Before', 'VIDEO_BEFORE');
    const { next, skipLines } = await goBackToBrokenFile([video], endPreviousWalk);
    expect(getState('playlist.currentQueueItemId')).toBe(next.queueItemId);
    expect(skipLines).toHaveLength(1);
  });
});

describe('a file that is known not to play', () => {
  function setupQueue(shuffle: boolean, repeatMode: 0 | 1, failed: number[], current = 0) {
    setState('network.appRole', 'host');
    setState('player.isFirstTrackLoad', false);
    decodeMocks.loadAndBroadcastFile.mockResolvedValue(true);
    vi.spyOn(transport, 'startHostFileAndBroadcastPlay').mockResolvedValue(true);
    const items = ['a.mp3', 'b.mp3', 'c.mp3'].map((name) => fileItem(name, new File(['a'], name)));
    setState('playlist.items', items);
    selectIndex(current);
    // A shuffled order that equals the list, so both orders expect the same row.
    vi.spyOn(Math, 'random').mockReturnValue(0.99);
    setRepeatMode(repeatMode, false);
    if (shuffle) {
      setState('playlist.isShuffle', true);
      applyPlaylistQueueModeState({
        repeatMode,
        shuffleEnabled: true,
        shuffleOrder: items.map((item) => item.queueItemId),
      });
    }
    for (const index of failed) markTrackFailed(`queue:${items[index]!.queueItemId}`);
    return items;
  }

  describe.each([false, true])('with shuffle=%s', (shuffle) => {
    it.each([
      { label: 'the row after it follows', repeatMode: 0, failed: [1], current: 0, next: 2 },
      {
        label: 'repeat-all passes it at the wrap',
        repeatMode: 1,
        failed: [0],
        current: 2,
        next: 1,
      },
      {
        label: 'the only playable row repeats',
        repeatMode: 1,
        failed: [1, 2],
        current: 0,
        next: 0,
      },
      { label: 'nothing playable follows', repeatMode: 0, failed: [1, 2], current: 0, next: null },
      { label: 'every row is tried again', repeatMode: 0, failed: [0, 1, 2], current: 0, next: 1 },
    ] as const)('Next: $label', ({ repeatMode, failed, current, next }) => {
      const items = setupQueue(shuffle, repeatMode, [...failed], current);
      playNextTrack();
      expect(getState('playlist.currentQueueItemId')).toBe(
        next === null ? null : items[next]!.queueItemId,
      );
      if (next === null) expect(decodeMocks.loadAndBroadcastFile).not.toHaveBeenCalled();
    });
  });

  it('is passed over once, with one line in the chat, for as many rounds as repeat-all plays', async () => {
    const send = vi.fn();
    const conn = { peer: 'guest-1', open: true, send } as unknown as DataConnection;
    const { broken, next, settleDecode } = await loadBrokenFile();
    vi.spyOn(transport, 'startHostFileAndBroadcastPlay').mockResolvedValue(true);
    setState('network.connectedPeers', [{ ...makeConnectedPeer('guest-1', false), conn }]);
    setRepeatMode(1, false);
    initPlaylist();
    await settleDecode();
    await vi.advanceTimersByTimeAsync(601);
    for (let round = 0; round < 3; round++) {
      bus.emit('player:ended');
      await vi.advanceTimersByTimeAsync(501);
      expect(getState('playlist.currentQueueItemId')).toBe(next.queueItemId);
    }
    const loaded = decodeMocks.loadAndBroadcastFile.mock.calls.map(
      ([, queueItemId]) => queueItemId,
    );
    expect(loaded.filter((queueItemId) => queueItemId === broken.queueItemId)).toHaveLength(1);
    expect(
      send.mock.calls.filter(([message]) => message.i18nKey === 'chat.decode_skip_system_message'),
    ).toHaveLength(1);
  });

  it('is still tried when it is chosen by hand', async () => {
    const [, broken] = setupQueue(false, 0, [1]);
    await playTrack(broken!.queueItemId);
    expect(decodeMocks.loadAndBroadcastFile.mock.calls.at(-1)?.[1]).toBe(broken!.queueItemId);
  });
});

describe('what a file that cannot be decoded says', () => {
  it.each([false, true])(
    'names the skip only when a track follows, and never the end of the playlist (last=%s)',
    async (brokenIsLast) => {
      vi.spyOn(transport, 'startHostFileAndBroadcastPlay').mockResolvedValue(true);
      const send = vi.fn();
      const conn = { peer: 'guest-1', open: true, send } as unknown as DataConnection;
      const toast = mountToastMessage();
      const { broken, next, settleDecode } = await loadBrokenFile(brokenIsLast);
      setState('network.connectedPeers', [{ ...makeConnectedPeer('guest-1', false), conn }]);
      send.mockClear();
      const sent = () => send.mock.calls.map(([message]) => message as Record<string, unknown>);
      const skipLines = () =>
        sent().filter((message) => message.i18nKey === 'chat.decode_skip_system_message');
      await settleDecode();
      expect(toast.innerText).toBe(t('error.track_unplayable'));
      expect(skipLines()).toHaveLength(0);
      await vi.advanceTimersByTimeAsync(601);

      expect(toast.innerText).toBe(t('error.track_unplayable'));
      expect(getState('playback.failedTrackKeys')).toEqual(
        new Set([`queue:${broken.queueItemId}`]),
      );
      if (brokenIsLast) {
        expect(skipLines()).toHaveLength(0);
        expect(getState('playlist.currentQueueItemId')).toBeNull();
        expect(getState('playback.activity')).toBe('idle');
        expect(sent().at(-1)).toMatchObject({ type: MSG.PAUSE, endOfPlaylist: true });
        expect(decodeMocks.loadAndBroadcastFile).toHaveBeenCalledOnce();
      } else {
        expect(skipLines()).toHaveLength(1);
        expect(getState('playlist.currentQueueItemId')).toBe(next.queueItemId);
      }
    },
  );
});

describe('track chosen while the output of the host is held', () => {
  it('keeps the chosen track and asks for the output instead of skipping it', async () => {
    vi.useFakeTimers();
    const actualDecode = await vi.importActual<typeof import('../decode.ts')>('../decode.ts');
    decodeMocks.loadAndBroadcastFile.mockImplementation(actualDecode.loadAndBroadcastFile);
    const buffer = { duration: 120 } as AudioBuffer;
    vi.spyOn(audioContext, 'getAudioContext').mockReturnValue({
      state: 'suspended',
      currentTime: 100,
      sampleRate: 48_000,
      decodeAudioData: vi.fn().mockResolvedValue(buffer),
    } as unknown as AudioContext);
    vi.spyOn(audioContext, 'ensureRunning').mockRejectedValue(
      new Error('AudioContext did not enter running state (state: suspended)'),
    );
    vi.spyOn(audioEngine, 'initAudio').mockResolvedValue();
    const recoveryNeeded = vi.fn();
    bus.on('audio:output-recovery-needed', recoveryNeeded);
    const chosen = fileItem('chosen.mp3', new File(['a'], 'chosen.mp3', { type: 'audio/mpeg' }));
    const next = fileItem('next.mp3', new File(['b'], 'next.mp3', { type: 'audio/mpeg' }));
    setCurrentAudioBuffer(null);
    setState('network.appRole', 'host');
    setState('setup.sessionStarted', true);
    setState('player.isFirstTrackLoad', false);
    setState('playlist.items', [chosen, next]);

    await playTrack(chosen.queueItemId);
    await vi.advanceTimersByTimeAsync(5_000);

    expect(recoveryNeeded).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ source: 'play', queueItemId: chosen.queueItemId }),
    );
    expect(getState('playlist.currentQueueItemId')).toBe(chosen.queueItemId);
    expect(getCurrentAudioBuffer()).toBe(buffer);
    expect(getState('playback.failedTrackKeys').size).toBe(0);
  });
});

describe('setRepeatMode', () => {
  it('sets repeat mode 0 (off)', () => {
    setRepeatMode(0, false);
    expect(getState('playlist.repeatMode')).toBe(0);
  });

  it('sets repeat mode 1 (all)', () => {
    setRepeatMode(1, false);
    expect(getState('playlist.repeatMode')).toBe(1);
  });

  it('sets repeat mode 2 (one)', () => {
    setRepeatMode(2, false);
    expect(getState('playlist.repeatMode')).toBe(2);
  });

  it('names the current repeat mode instead of a pressed state', () => {
    // Three modes do not fit aria-pressed (hint and name copy rule): the name
    // is the mode, kept for language changes, and the icon variant shows it.
    document.body.innerHTML = '<button id="btn-repeat" aria-pressed="false"></button>';
    const button = document.getElementById('btn-repeat')!;

    setRepeatMode(1, false);
    expect(button.hasAttribute('aria-pressed')).toBe(false);
    expect(button.getAttribute('aria-label')).toBe(t('player.repeat_all_aria'));
    expect(button.getAttribute('data-i18n-aria-label')).toBe('player.repeat_all_aria');
    expect(button.classList).toContain('active');
    expect(button.classList).not.toContain('active-one');

    setRepeatMode(2, false);
    expect(button.hasAttribute('aria-pressed')).toBe(false);
    expect(button.getAttribute('aria-label')).toBe(t('player.repeat_one_aria'));
    expect(button.getAttribute('data-i18n-aria-label')).toBe('player.repeat_one_aria');
    expect(button.classList).not.toContain('active');
    expect(button.classList).toContain('active-one');

    setRepeatMode(0, false);
    expect(button.hasAttribute('aria-pressed')).toBe(false);
    expect(button.getAttribute('aria-label')).toBe(t('player.repeat_off_aria'));
    expect(button.getAttribute('data-i18n-aria-label')).toBe('player.repeat_off_aria');
    expect(button.classList).not.toContain('active-one');
  });
});

describe('setShuffle', () => {
  it('enables shuffle', () => {
    setShuffle(true, false);
    expect(getState('playlist.isShuffle')).toBe(true);
  });

  it('disables shuffle', () => {
    setShuffle(false, false);
    expect(getState('playlist.isShuffle')).toBe(false);
  });

  it('mirrors shuffle state to aria-pressed and keeps its Shuffle name', () => {
    // A two-state toggle: the name is fixed and aria-pressed says the state.
    document.body.innerHTML =
      '<button id="btn-shuffle" aria-label="Shuffle" data-i18n-aria-label="player.shuffle_mode"></button>';
    const button = document.getElementById('btn-shuffle')!;

    setShuffle(true, false);
    expect(button.getAttribute('aria-pressed')).toBe('true');
    expect(button.getAttribute('aria-label')).toBe('Shuffle');
    expect(button.getAttribute('data-i18n-aria-label')).toBe('player.shuffle_mode');
    expect(button.classList).toContain('active');

    setShuffle(false, false);
    expect(button.getAttribute('aria-pressed')).toBe('false');
    expect(button.getAttribute('aria-label')).toBe('Shuffle');
    expect(button.classList).not.toContain('active');
  });
});

describe('media-manager queue mode', () => {
  it('lets queue.mutate toggle repeat and shuffle without playback.control', () => {
    enterProRoom(['queue.mutate']);
    setState('playlist.repeatMode', 0);
    setState('playlist.isShuffle', false);

    toggleRepeat();
    toggleShuffle();

    expect(getState('playlist.repeatMode')).toBe(1);
    expect(getState('playlist.isShuffle')).toBe(true);
  });
});

describe('playlist navigation context', () => {
  it('keeps the current queue identity immutable while a Standard-host edit is pending', async () => {
    const first = fileItem('first.mp3');
    const second = fileItem('second.mp3');
    setState('playlist.items', [first, second]);
    setState('playlist.currentQueueItemId', first.queueItemId);
    standardHostManualOffsetFacade.pending = true;
    initPlaylist();

    playNextTrack();
    await playTrack(second.queueItemId);
    bus.emit('playlist:remove-tracks', [first.queueItemId]);

    expect(getState('playlist.currentQueueItemId')).toBe(first.queueItemId);
    expect(getState('playlist.items').map((item) => item.queueItemId)).toEqual([
      first.queueItemId,
      second.queueItemId,
    ]);
  });

  it('stops and says so here and on guests when nothing in a repeating queue plays', () => {
    const first = youtubeItem('First video', 'FIRST_VIDEO_01');
    const send = vi.fn();
    const conn = { peer: 'guest-1', open: true, send } as unknown as DataConnection;
    setState('network.connectedPeers', [{ ...makeConnectedPeer('guest-1', false), conn }]);
    setState('network.appRole', 'host');
    setState('playlist.items', [first]);
    setState('playlist.currentQueueItemId', first.queueItemId);
    setPlaybackYouTubePlaying();
    initPlaylist();
    const toastMessage = mountToastMessage();

    bus.emit('playlist:nothing-playable');

    expect(getState('playlist.currentQueueItemId')).toBeNull();
    expect(toastMessage.innerText).toBe(t('error.all_tracks_failed'));
    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({ type: MSG.PAUSE, endOfPlaylist: true, nothingPlayable: true }),
    );
  });

  it('replays one natural next intent exactly once after the Standard-host edit settles', async () => {
    vi.useFakeTimers();
    const first = youtubeItem('First video', 'FIRST_VIDEO_01');
    const second = youtubeItem('Second video', 'SECOND_VIDEO_02');
    setState('network.appRole', 'host');
    setState('playlist.items', [first, second]);
    setState('playlist.currentQueueItemId', first.queueItemId);
    setState('youtube.currentSubIndex', 0);
    setPlaybackYouTubePlaying();
    const load = vi.fn();
    bus.on('youtube:load', load);
    bus.on('youtube:try-next-internal', (done: (success: boolean) => void) => done(false));
    initPlaylist();

    standardHostManualOffsetFacade.pending = true;
    bus.emit('playlist:next-track');
    await vi.advanceTimersByTimeAsync(500);

    expect(getState('playlist.currentQueueItemId')).toBe(first.queueItemId);
    expect(load).not.toHaveBeenCalled();

    standardHostManualOffsetFacade.settle();
    await vi.advanceTimersByTimeAsync(100);

    expect(getState('playlist.currentQueueItemId')).toBe(second.queueItemId);
    expect(load).toHaveBeenCalledTimes(1);
    expect(load).toHaveBeenCalledWith('SECOND_VIDEO_02', null, second.queueItemId, false, 0);

    await vi.advanceTimersByTimeAsync(1_000);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('keeps only the latest deferred selection and drops it if the source identity changes', async () => {
    vi.useFakeTimers();
    const first = youtubeItem('First video', 'FIRST_VIDEO_01');
    const second = youtubeItem('Second video', 'SECOND_VIDEO_02');
    const third = youtubeItem('Third video', 'THIRD_VIDEO_03');
    setState('network.appRole', 'host');
    setState('playlist.items', [first, second, third]);
    setState('playlist.currentQueueItemId', first.queueItemId);
    setState('youtube.currentSubIndex', 0);
    setPlaybackYouTubePlaying();
    const load = vi.fn();
    bus.on('youtube:load', load);

    standardHostManualOffsetFacade.pending = true;
    await playTrack(second.queueItemId);
    await playTrack(third.queueItemId);
    standardHostManualOffsetFacade.settle();
    await vi.advanceTimersByTimeAsync(100);

    expect(getState('playlist.currentQueueItemId')).toBe(third.queueItemId);
    expect(load).toHaveBeenCalledTimes(1);
    expect(load).toHaveBeenCalledWith('THIRD_VIDEO_03', null, third.queueItemId, false, 0);

    standardHostManualOffsetFacade.pending = true;
    await playTrack(second.queueItemId);
    setState('youtube.currentSubIndex', 1);
    standardHostManualOffsetFacade.settle();
    await vi.advanceTimersByTimeAsync(100);

    expect(getState('playlist.currentQueueItemId')).toBe(third.queueItemId);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['next track', () => playNextTrack()],
    ['previous track', () => playPrevTrack()],
    [
      'deleted current track',
      (current: QueueItemId) => bus.emit('playlist:remove-tracks', [current]),
    ],
    [
      "administrator's pick",
      (_current: QueueItemId, other: QueueItemId, administrator: DataConnection) =>
        handleData({ type: MSG.REQUEST_TRACK_CHANGE, queueItemId: other }, administrator),
    ],
    ['tap on a row', (_current: QueueItemId, other: QueueItemId) => playQueueItem(other)],
  ] as const)('opens no other tab when a track starts: %s', async (_by, act) => {
    const conn = { peer: 'operator-1', open: true, send: vi.fn() } as unknown as DataConnection;
    setState('network.appRole', 'host');
    setState('network.activeHostConnByPeerId', new Map([[conn.peer, conn]]));
    setState('network.connectedPeers', [{ ...makeConnectedPeer(conn.peer, true), conn }]);
    const [first, second] = [fileItem('a.mp3'), fileItem('b.mp3')];
    const video = youtubeItem('Video', 'PRESSED_VID');
    setState('playlist.items', [first, second, video]);
    setState('playlist.currentQueueItemId', second.queueItemId);
    initPlaylist();
    const switchTab = vi.fn();
    bus.on('ui:switch-tab', switchTab);

    await act(second.queueItemId, video.queueItemId, conn);

    expect(getState('playlist.currentQueueItemId')).not.toBe(second.queueItemId);
    expect(switchTab).not.toHaveBeenCalled();
  });

  it.each(['host', 'administrator'])(
    'opens no other tab for the first file of the %s',
    async (by) => {
      const conn = { peer: 'operator-1', open: true, send: vi.fn() } as unknown as DataConnection;
      setState('network.appRole', 'host');
      setState('network.activeHostConnByPeerId', new Map([[conn.peer, conn]]));
      setState('network.connectedPeers', [{ ...makeConnectedPeer(conn.peer, true), conn }]);
      initPlaylist();
      const switchTab = vi.fn();
      bus.on('ui:switch-tab', switchTab);
      const file = new File(['audio'], 'first.mp3', { type: 'audio/mpeg' });

      if (by === 'host') bus.emit('app:files-selected', [file]);
      else bus.emit('standard-room:operator-file-received', file, vi.fn(), conn);

      await vi.waitFor(() => expect(getState('playlist.currentQueueItemId')).not.toBeNull());
      expect(switchTab).not.toHaveBeenCalled();
    },
  );
});

describe('the prepared next file when a YouTube track is selected', () => {
  const frames = (conn: DataConnection): Array<Record<string, unknown>> =>
    vi
      .mocked(conn.send)
      .mock.calls.map(([frame]) => frame as Record<string, unknown>)
      .filter(({ type }) => String(type).startsWith('preload-'));

  function directGuest(bufferedAmount = 0): DataConnection {
    const conn = {
      open: true,
      peer: 'direct-guest',
      send: vi.fn(),
      dataChannel: { readyState: 'open', bufferedAmount },
    } as unknown as DataConnection;
    setState('network.connectedPeers', [
      { ...makeConnectedPeer(conn.peer, false), conn, connectionType: 'local' },
    ]);
    setState('network.activeHostConnByPeerId', new Map([[conn.peer, conn]]));
    return conn;
  }

  async function hostPlaying(items: PlaylistItem[]): Promise<void> {
    vi.useFakeTimers();
    vi.spyOn(remoteShare, 'preloadRemoteFileIfNeeded').mockResolvedValue();
    setState('network.appRole', 'host');
    setState('playlist.items', items);
    setState('playlist.currentQueueItemId', items[0]!.queueItemId);
    if (items[0]!.type === 'youtube') setPlaybackYouTubePlaying();
    schedulePreload(0);
    await vi.advanceTimersByTimeAsync(100);
  }

  const file = (name: string): PlaylistItem =>
    fileItem(name, new File(['audio'], name, { type: 'audio/mpeg' }));

  afterEach(() => cancelPreloadTransfer());

  it('stays with every guest while the file to play next is the same', async () => {
    const conn = directGuest();
    const next = file('next.mp3');
    const items = [
      youtubeItem('One', 'VIDEO_000001'),
      youtubeItem('Two', 'VIDEO_000002'),
      youtubeItem('Three', 'VIDEO_000003'),
      next,
    ];
    await hostPlaying(items);
    const ready = getState('preload.ready');
    const sent = frames(conn);
    expect(ready?.queueItemId).toBe(next.queueItemId);
    expect(sent).toHaveLength(3);

    await playTrack(items[1]!.queueItemId);
    expect(getState('preload.ready')).toBe(ready);
    await vi.advanceTimersByTimeAsync(3_000);
    await playTrack(items[2]!.queueItemId);
    await vi.advanceTimersByTimeAsync(3_000);

    expect(getState('preload.ready')).toBe(ready);
    expect(frames(conn)).toEqual(sent);

    decodeMocks.loadPreloadedTrack.mockResolvedValueOnce(true);
    await playTrack(next.queueItemId);
    expect(decodeMocks.loadPreloadedTrack).toHaveBeenCalled();
    expect(decodeMocks.loadAndBroadcastFile).not.toHaveBeenCalled();
  });

  it('goes on to a guest that is still receiving it', async () => {
    const conn = directGuest(10 * 1024 * 1024);
    const items = [
      youtubeItem('One', 'VIDEO_000001'),
      youtubeItem('Two', 'VIDEO_000002'),
      file('next.mp3'),
    ];
    await hostPlaying(items);
    expect(frames(conn).map(({ type }) => type)).toEqual([MSG.PRELOAD_START]);

    await playTrack(items[1]!.queueItemId);
    (conn.dataChannel as unknown as { bufferedAmount: number }).bufferedAmount = 0;
    await vi.advanceTimersByTimeAsync(3_000);
    expect(frames(conn).map(({ type }) => type)).toEqual([
      MSG.PRELOAD_START,
      MSG.PRELOAD_CHUNK,
      MSG.PRELOAD_END,
    ]);
  });

  it.each(['Next is pressed on it', 'no device can play it'] as const)(
    'is taken back from a guest that still receives it when %s and nothing follows',
    async (end) => {
      const conn = directGuest(10 * 1024 * 1024);
      const last = file('last.mp3');
      await hostPlaying([youtubeItem('One', 'VIDEO_000001'), last]);
      decodeMocks.loadPreloadedTrack.mockResolvedValueOnce(false);
      await playTrack(last.queueItemId);
      expect(decodeMocks.loadPreloadedTrack).toHaveBeenCalled();
      expect(frames(conn).map(({ type }) => type)).toEqual([MSG.PRELOAD_START]);

      if (end === 'Next is pressed on it') playNextTrack();
      else {
        setState('playlist.items', [last]);
        markFailedAndAdvance(last.queueItemId, transport.stopAllMedia);
      }
      (conn.dataChannel as unknown as { bufferedAmount: number }).bufferedAmount = 0;
      await vi.advanceTimersByTimeAsync(3_000);

      expect(getState('playlist.currentQueueItemId')).toBeNull();
      expect(frames(conn).map(({ type }) => type)).toEqual([MSG.PRELOAD_START, MSG.PRELOAD_ABORT]);
    },
  );

  it('is kept behind a file too, and told again to guests on other networks', async () => {
    const conn = directGuest();
    const next = file('next.mp3');
    const items = [file('current.mp3'), youtubeItem('Two', 'VIDEO_000002'), next];
    await hostPlaying(items);
    const sent = frames(conn);
    const ready = getState('preload.ready')!;
    vi.mocked(remoteShare.preloadRemoteFileIfNeeded).mockClear();

    await playTrack(items[1]!.queueItemId);
    await vi.advanceTimersByTimeAsync(3_000);
    expect(frames(conn)).toEqual(sent);
    expect(remoteShare.preloadRemoteFileIfNeeded).toHaveBeenCalledExactlyOnceWith(
      next.file,
      ready.sessionId,
      next.queueItemId,
    );
  });

  it('is kept and told again when the paused file before the YouTube track is removed', async () => {
    const conn = directGuest();
    const next = file('next.mp3');
    const items = [file('current.mp3'), youtubeItem('Two', 'VIDEO_000002'), next];
    await hostPlaying(items);
    const sent = frames(conn);
    const ready = getState('preload.ready')!;
    vi.mocked(remoteShare.preloadRemoteFileIfNeeded).mockClear();
    const startedPaused = vi.fn();
    bus.on('youtube:restore-room-playback', startedPaused);
    initPlaylist();

    bus.emit('playlist:remove-tracks', [items[0]!.queueItemId]);
    await vi.advanceTimersByTimeAsync(3_000);

    expect(startedPaused).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ queueItemId: items[1]!.queueItemId, autoplay: false }),
    );
    expect(getState('preload.ready')).toBe(ready);
    expect(frames(conn)).toEqual(sent);
    expect(remoteShare.preloadRemoteFileIfNeeded).toHaveBeenCalledExactlyOnceWith(
      next.file,
      ready.sessionId,
      next.queueItemId,
    );
  });

  it.each(['another file', 'repeat one', 'another blob'])(
    'is dropped as before for %s',
    async (change) => {
      directGuest();
      const stale = file('stale.mp3');
      const other = file('other.mp3');
      const items = [
        youtubeItem('One', 'VIDEO_000001'),
        stale,
        youtubeItem('Two', 'VIDEO_000002'),
        change === 'another file' ? other : youtubeItem('Three', 'VIDEO_000003'),
      ];
      await hostPlaying(items);
      const ready = getState('preload.ready');
      expect(ready?.queueItemId).toBe(stale.queueItemId);
      if (change === 'repeat one') setState('playlist.repeatMode', 2);
      if (change === 'another blob') {
        setState('playlist.repeatMode', 1);
        setState(
          'playlist.items',
          items.map((item) => (item === stale ? { ...stale, file: file('stale.mp3').file } : item)),
        );
      }

      await playTrack(items[2]!.queueItemId);
      expect(getState('preload.ready')).toBeNull();
      await vi.advanceTimersByTimeAsync(3_000);
      expect(getState('preload.ready')?.sessionId).not.toBe(ready!.sessionId);
      expect(getState('preload.ready')?.queueItemId).toBe(
        { 'another file': other.queueItemId, 'another blob': stale.queueItemId }[change],
      );
    },
  );

  describe('or when repeat or shuffle changes', () => {
    it.each([
      ['repeat all', () => setRepeatMode(1, false)],
      [
        'shuffle',
        () =>
          setShuffle(
            true,
            false,
            getState('playlist.items').map((item) => item.queueItemId),
          ),
      ],
    ])('is not sent again for %s while it still plays next', async (_change, act) => {
      const conn = directGuest();
      const next = file('next.mp3');
      await hostPlaying([file('current.mp3'), next]);
      const ready = getState('preload.ready');
      const sent = frames(conn);
      expect(sent.map(({ type }) => type)).toEqual([
        MSG.PRELOAD_START,
        MSG.PRELOAD_CHUNK,
        MSG.PRELOAD_END,
      ]);
      vi.mocked(remoteShare.preloadRemoteFileIfNeeded).mockClear();

      act();
      await vi.advanceTimersByTimeAsync(3_000);

      expect(getState('preload.ready')).toBe(ready);
      expect(getState('preload.nextQueueItemId')).toBe(next.queueItemId);
      expect(frames(conn)).toEqual(sent);
      expect(remoteShare.preloadRemoteFileIfNeeded).not.toHaveBeenCalled();
    });

    it('is replaced when the shuffled order picks another file', async () => {
      const conn = directGuest();
      const stale = file('stale.mp3');
      const other = file('other.mp3');
      const current = file('current.mp3');
      await hostPlaying([current, stale, other]);
      expect(getState('preload.ready')?.queueItemId).toBe(stale.queueItemId);

      setShuffle(true, false, [current.queueItemId, other.queueItemId, stale.queueItemId]);
      expect(getState('preload.ready')).toBeNull();
      await vi.advanceTimersByTimeAsync(3_000);

      expect(getState('preload.ready')?.queueItemId).toBe(other.queueItemId);
      expect(frames(conn).at(-1)).toMatchObject({
        type: MSG.PRELOAD_END,
        queueItemId: other.queueItemId,
      });
    });

    it('is dropped for repeat one', async () => {
      directGuest();
      await hostPlaying([file('current.mp3'), file('next.mp3')]);
      expect(getState('preload.ready')).not.toBeNull();

      setRepeatMode(2, false);
      expect(getState('preload.ready')).toBeNull();
      await vi.advanceTimersByTimeAsync(3_000);
      expect(getState('preload.ready')).toBeNull();
    });

    it('goes on downloading in a PRO room', async () => {
      const preloadFile = vi.fn(() => new Promise<File | null>(() => {}));
      const cancelPreload = vi.fn();
      const [current, next] = [fileItem('current.mp3'), fileItem('next.mp3')];
      registerProRoomMediaHooks(
        proMediaHooks({
          preloadFile,
          cancelPreload,
          hasPreloadedFile: (queueItemId) => queueItemId === next.queueItemId,
        }),
      );
      enterProRoom([]);
      await hostPlaying([current, next]);
      expect(preloadFile).toHaveBeenCalledExactlyOnceWith(next.queueItemId);

      setRepeatMode(1, false);
      await vi.advanceTimersByTimeAsync(3_000);
      expect(preloadFile).toHaveBeenCalledOnce();
      expect(cancelPreload).not.toHaveBeenCalled();

      setRepeatMode(2, false);
      expect(cancelPreload).toHaveBeenCalledWith(next.queueItemId);
    });
  });
});

describe('local file admission', () => {
  it('rejects unsupported files that bypass the native picker hint', async () => {
    initPlaylist();
    vi.mocked(showFilesNotAdded).mockClear();

    bus.emit('app:files-selected', [
      new File(['p'], 'document.pdf', { type: 'application/pdf' }),
      new File(['i'], 'cover.png', { type: 'image/png' }),
    ]);

    await vi.waitFor(() =>
      expect(showFilesNotAdded).toHaveBeenCalledExactlyOnceWith([
        { name: 'document.pdf', reason: 'unsupported' },
        { name: 'cover.png', reason: 'unsupported' },
      ]),
    );
    expect(getState('playlist.items')).toHaveLength(0);
  });

  it('adds only audio candidates from a mixed selection', async () => {
    setState('network.appRole', 'host');
    setState('network.myDeviceLabel', 'Studio Host');
    initPlaylist();
    vi.mocked(showFilesNotAdded).mockClear();
    const toastMessage = mountToastMessage();
    const systemMessages: string[] = [];
    bus.on('chat:system-message', (text) => systemMessages.push(text));
    const declaredAudio = new File(['a'], 'track.unknown', { type: 'audio/opus' });
    const extensionFallback = new File(['b'], 'archive.caf', {
      type: 'application/octet-stream',
    });

    bus.emit('app:files-selected', [
      declaredAudio,
      new File(['p'], 'document.pdf', { type: 'application/pdf' }),
      extensionFallback,
    ]);

    await vi.waitFor(() => {
      expect(getState('playlist.items').map((item) => item.file)).toEqual([
        declaredAudio,
        extensionFallback,
      ]);
    });
    expect(toastMessage.innerText).toBe(t('toast.added_tracks', { count: 2 }));
    expect(showFilesNotAdded).toHaveBeenCalledExactlyOnceWith([
      { name: 'document.pdf', reason: 'unsupported' },
    ]);
    expect(systemMessages).toEqual([
      t('chat.tracks_added_named', {
        name: 'Studio Host',
        count: 2,
        title: 'track.unknown',
      }),
    ]);
  });

  it('adds an .ogg and an audio-only .webm that the browser labels as video', async () => {
    setState('network.appRole', 'host');
    initPlaylist();
    // An EBML header, then a segment whose only track is audio.
    const webm = new Uint8Array([
      0x1a, 0x45, 0xdf, 0xa3, 0x80, 0x18, 0x53, 0x80, 0x67, 0x8a, 0x16, 0x54, 0xae, 0x6b, 0x85,
      0xae, 0x83, 0x83, 0x81, 0x02,
    ]);

    bus.emit('app:files-selected', [
      new File(['a'], 'one.ogg', { type: 'video/ogg' }),
      new File([webm], 'two.webm', { type: 'video/webm' }),
      new File(['v'], 'movie.webm', { type: 'video/webm' }),
    ]);

    await vi.waitFor(() => expect(getState('playlist.items')).toHaveLength(2));
    expect(getState('playlist.items').map(({ name, file }) => [name, file?.type])).toEqual([
      ['one.ogg', 'audio/ogg'],
      ['two.webm', 'audio/webm'],
    ]);
  });

  it('delegates filtered PRO uploads without mutating the legacy queue', async () => {
    const addFiles = vi.fn(() => true);
    registerProRoomMediaHooks(proMediaHooks({ addFiles }));
    enterProRoom(['asset.upload', 'queue.mutate']);
    setState('network.hostConn', null);
    initPlaylist();

    const audio = new File(['a'], 'track.flac', { type: 'audio/flac' });
    const image = new File(['x'], 'cover.png', { type: 'image/png' });
    bus.emit('app:files-selected', [audio, image]);

    await vi.waitFor(() => expect(addFiles).toHaveBeenCalledWith([audio], [image]));
    expect(getState('playlist.items')).toEqual([]);
  });

  it('fails closed when a PRO file selection outlives media-management authority', async () => {
    const addFiles = vi.fn(() => true);
    registerProRoomMediaHooks(proMediaHooks({ addFiles }));
    enterProRoom([]);
    setState('network.hostConn', null);
    initPlaylist();
    const toastMessage = mountToastMessage();

    bus.emit('app:files-selected', [new File(['a'], 'track.flac', { type: 'audio/flac' })]);

    await vi.waitFor(() => {
      expect(toastMessage.innerText).toBe(t('toast.media_management_required'));
    });
    expect(addFiles).not.toHaveBeenCalled();
    expect(getState('playlist.items')).toEqual([]);
  });

  it('fails closed when the PRO upload bridge is unavailable', async () => {
    const addFiles = vi.fn(() => false);
    registerProRoomMediaHooks(proMediaHooks({ addFiles }));
    enterProRoom(['asset.upload']);
    setState('network.hostConn', null);
    initPlaylist();
    const toastMessage = mountToastMessage();
    const audio = new File(['a'], 'track.flac', { type: 'audio/flac' });

    bus.emit('app:files-selected', [audio]);

    await vi.waitFor(() => expect(addFiles).toHaveBeenCalledWith([audio], []));
    expect(getState('playlist.items')).toEqual([]);
    expect(toastMessage.innerText).toBe(t('error.network_generic'));
  });
});

describe('PRO playlist mutation bridge', () => {
  it('delegates removal and reorder without applying local legacy revisions', () => {
    const removeTracks = vi.fn(() => true);
    const reorderTrack = vi.fn(() => true);
    registerProRoomMediaHooks(proMediaHooks({ removeTracks, reorderTrack }));
    enterProRoom(['queue.mutate']);
    setState('network.hostConn', null);
    const a = fileItem('a.flac');
    const b = fileItem('b.flac');
    setState('playlist.items', [a, b]);
    setState('playlist.revision', 7);
    initPlaylist();

    bus.emit('playlist:remove-tracks', [a.queueItemId]);
    bus.emit('playlist:reorder-track', b.queueItemId, a.queueItemId, 7);

    expect(removeTracks).toHaveBeenCalledWith([a.queueItemId]);
    expect(reorderTrack).toHaveBeenCalledWith(b.queueItemId, a.queueItemId, 7);
    expect(getState('playlist.items')).toEqual([a, b]);
    expect(getState('playlist.revision')).toBe(7);
  });

  it('fails closed when revoked PRO queue mutations arrive through stale UI events', () => {
    const removeTracks = vi.fn(() => true);
    const reorderTrack = vi.fn(() => true);
    registerProRoomMediaHooks(proMediaHooks({ removeTracks, reorderTrack }));
    enterProRoom([]);
    setState('network.hostConn', null);
    const a = fileItem('a.flac');
    const b = fileItem('b.flac');
    setState('playlist.items', [a, b]);
    setState('playlist.revision', 7);
    initPlaylist();
    const toastMessage = mountToastMessage();

    bus.emit('playlist:remove-tracks', [a.queueItemId]);
    bus.emit('playlist:reorder-track', b.queueItemId, a.queueItemId, 7);

    expect(removeTracks).not.toHaveBeenCalled();
    expect(reorderTrack).not.toHaveBeenCalled();
    expect(getState('playlist.items')).toEqual([a, b]);
    expect(getState('playlist.revision')).toBe(7);
    expect(toastMessage.innerText).toBe(t('toast.media_management_required'));
  });

  it('fails closed when capable PRO queue mutation bridges are unavailable', () => {
    const removeTracks = vi.fn(() => false);
    const reorderTrack = vi.fn(() => false);
    registerProRoomMediaHooks(proMediaHooks({ removeTracks, reorderTrack }));
    enterProRoom(['queue.mutate']);
    setState('network.hostConn', null);
    const a = fileItem('a.flac');
    const b = fileItem('b.flac');
    setState('playlist.items', [a, b]);
    setState('playlist.revision', 7);
    initPlaylist();
    const toastMessage = mountToastMessage();

    bus.emit('playlist:remove-tracks', [a.queueItemId]);
    bus.emit('playlist:reorder-track', b.queueItemId, a.queueItemId, 7);

    expect(removeTracks).toHaveBeenCalledWith([a.queueItemId]);
    expect(reorderTrack).toHaveBeenCalledWith(b.queueItemId, a.queueItemId, 7);
    expect(getState('playlist.items')).toEqual([a, b]);
    expect(getState('playlist.revision')).toBe(7);
    expect(toastMessage.innerText).toBe(t('error.network_generic'));
  });

  it('retries a selected unloaded PRO row only after its verified File is published', async () => {
    const unloaded = fileItem('private.flac');
    const downloaded = new File(['audio'], 'private.flac', { type: 'audio/flac' });
    setState('playlist.items', [unloaded]);
    decodeMocks.loadAndBroadcastFile.mockResolvedValue(false);
    const resolveFile = vi.fn(async () => {
      setState('playlist.items', [{ ...unloaded, file: downloaded }]);
      return downloaded;
    });
    registerProRoomMediaHooks(proMediaHooks({ resolveFile }));

    await playTrack(unloaded.queueItemId);

    expect(resolveFile).toHaveBeenCalledWith(unloaded.queueItemId);
    expect(decodeMocks.loadAndBroadcastFile).toHaveBeenCalledWith(
      downloaded,
      unloaded.queueItemId,
      expect.any(Number),
      expect.any(Number),
      expect.objectContaining({ queueItemId: unloaded.queueItemId, mime: 'audio/flac' }),
    );
  });

  it('releases the old encoded resident before a cold PRO selection enters its R2 receive budget', async () => {
    const current = fileItem('large-old.flac');
    const next = fileItem('next.flac');
    setState('playlist.items', [current, next]);
    setState('playlist.currentQueueItemId', current.queueItemId);
    setState('files.current', {
      queueItemId: current.queueItemId,
      indexHint: 0,
      name: current.name,
      sessionId: 16,
      blob: { size: PRO_ROOM_MAX_ASSET_BYTES } as Blob,
      size: PRO_ROOM_MAX_ASSET_BYTES,
      mime: 'audio/flac',
    });
    enterProRoom(['playback.control']);
    const admitted = vi.fn();
    const resolveFile = vi.fn(async () => {
      // The runtime resolves its canonical R2 source before taking this exact
      // retained-encoded snapshot. Exercise the real receive-budget guard.
      await Promise.resolve();
      new ProRoomAssetCache().prepareForIncoming(4, getState('files.current')?.blob.size ?? 0);
      admitted();
      return null;
    });
    registerProRoomMediaHooks(
      proMediaHooks({
        resolveFile,
        handlesPersistentFile: (id) => id === next.queueItemId,
      }),
    );
    initPlaylist();
    await prepareProPlaybackAuthority({
      authority: createProPlaybackAuthorityToken({
        roomId: '000001',
        roomEpoch: 1,
        basePlaybackRevision: 0,
        transitionId: 'cold-file-budget',
      }),
      queueItemId: next.queueItemId,
      positionSeconds: 0,
    });
    expect(resolveFile).toHaveBeenCalledOnce();
    expect(admitted).toHaveBeenCalledOnce();
  });

  it('prepares an adopted PRO preload through the server-authoritative foreground path', async () => {
    const currentFile = new File(['current'], 'current.flac', { type: 'audio/flac' });
    const current = fileItem(currentFile.name, currentFile);
    const next = fileItem('next.flac');
    const downloaded = new File(['next'], next.name, { type: 'audio/flac' });
    setState('playlist.items', [current, next]);
    setState('playlist.currentQueueItemId', current.queueItemId);
    setState('files.current', {
      queueItemId: current.queueItemId,
      indexHint: 0,
      name: currentFile.name,
      sessionId: 16,
      blob: currentFile,
      mime: currentFile.type,
      size: currentFile.size,
    });
    const currentBuffer = { duration: 60 } as AudioBuffer;
    setCurrentAudioBuffer(currentBuffer);
    setState('preload.nextQueueItemId', next.queueItemId);
    setState('preload.isPreloading', true);
    setState('preload.activeTarget', {
      queueItemId: next.queueItemId,
      indexHint: 1,
      name: next.name,
      sessionId: 17,
      mime: 'audio/flac',
      size: downloaded.size,
    });
    enterProRoom(['playback.control']);

    let finish!: (file: File) => void;
    const inFlight = new Promise<File>((resolve) => {
      finish = resolve;
    });
    const resolveFile = vi.fn(() => {
      return inFlight.then((file) => {
        setState('playlist.items', [current, { ...next, file }]);
        return file;
      });
    });
    registerProRoomMediaHooks(
      proMediaHooks({
        resolveFile,
        handlesPersistentFile: (queueItemId) => queueItemId === next.queueItemId,
      }),
    );
    decodeMocks.loadPreloadedTrack.mockResolvedValue(false);

    initPlaylist();
    const authority = createProPlaybackAuthorityToken({
      roomId: '000001',
      roomEpoch: 1,
      basePlaybackRevision: 0,
      transitionId: 'transition-preload-promotion',
    });
    const preparation = prepareProPlaybackAuthority({
      authority,
      queueItemId: next.queueItemId,
      positionSeconds: 0,
    });
    await vi.waitFor(() => expect(resolveFile).toHaveBeenCalledOnce());
    // The outgoing media is already stopped. Keep its PCM and encoded bytes
    // released throughout the pending receive, before decoding the selected file.
    expect(getState('files.current')).toBeNull();
    expect(getCurrentAudioBuffer()).toBeNull();
    expect(decodeMocks.loadAndBroadcastFile).not.toHaveBeenCalled();
    expect(getState('playback.activity')).toBe('pending');
    finish(downloaded);
    // The mocked decoder deliberately reports no AudioBuffer, so preparation
    // fails after the download seam. The assertion below is about adopting the
    // existing preload promise rather than end-to-end decode success.
    await expect(preparation).resolves.toMatchObject({
      status: 'failed',
      reason: 'decode-failed',
    });

    expect(resolveFile).toHaveBeenCalledOnce();
    // Server PREPARE owns the foreground decode lane, but it adopts the same
    // runtime resolver/promise rather than issuing another R2 request.
    expect(decodeMocks.loadPreloadedTrack).not.toHaveBeenCalled();
    expect(decodeMocks.loadAndBroadcastFile).toHaveBeenCalledOnce();
    expect(decodeMocks.loadAndBroadcastFile).toHaveBeenCalledWith(
      downloaded,
      next.queueItemId,
      expect.any(Number),
      expect.any(Number),
      expect.objectContaining({ queueItemId: next.queueItemId, mime: 'audio/flac' }),
    );
  });

  it('enters the existing file busy lifecycle before awaiting a persistent download', async () => {
    const unloaded = fileItem('slow.flac');
    setState('playlist.items', [unloaded]);
    setPlaybackYouTubePlaying();
    setCurrentAudioBuffer({ duration: 120 } as AudioBuffer);
    let settleDownload!: (file: File | null) => void;
    const pendingDownload = new Promise<File | null>((resolve) => {
      settleDownload = resolve;
    });
    const resolveFile = vi.fn(() => pendingDownload);
    registerProRoomMediaHooks(proMediaHooks({ resolveFile }));

    const playPromise = playTrack(unloaded.queueItemId);
    await vi.waitFor(() => expect(resolveFile).toHaveBeenCalledWith(unloaded.queueItemId));

    expect(getState('playlist.currentQueueItemId')).toBe(unloaded.queueItemId);
    expect(getState('playback.lifecycle')).toBe(PLAYBACK_STATE.DOWNLOADING);
    expect(getState('playback.mode')).toBe('file');
    expect(getState('playback.activity')).toBe('pending');
    expect(getCurrentAudioBuffer()).toBeNull();

    settleDownload(null);
    await playPromise;
    expect(getState('playback.lifecycle')).toBe(PLAYBACK_STATE.FAILED);
  });

  it('does not let a superseded persistent fetch clear the newer file selection', async () => {
    const second = fileItem('second.flac');
    const third = fileItem('third.flac');
    setState('playlist.items', [second, third]);
    let settleSecond!: (file: File | null) => void;
    let settleThird!: (file: File | null) => void;
    const secondDownload = new Promise<File | null>((resolve) => {
      settleSecond = resolve;
    });
    const thirdDownload = new Promise<File | null>((resolve) => {
      settleThird = resolve;
    });
    registerProRoomMediaHooks(
      proMediaHooks({
        resolveFile: (queueItemId) =>
          queueItemId === second.queueItemId ? secondDownload : thirdDownload,
      }),
    );

    const secondPlay = playTrack(second.queueItemId);
    await vi.waitFor(() => expect(getState('playback.lifecycle')).toBe(PLAYBACK_STATE.DOWNLOADING));
    const thirdPlay = playTrack(third.queueItemId);
    await vi.waitFor(() => expect(getState('playlist.currentQueueItemId')).toBe(third.queueItemId));

    settleSecond(null);
    await secondPlay;
    expect(getState('playlist.currentQueueItemId')).toBe(third.queueItemId);
    expect(getState('playback.lifecycle')).toBe(PLAYBACK_STATE.DOWNLOADING);

    settleThird(null);
    await thirdPlay;
    expect(getState('playback.lifecycle')).toBe(PLAYBACK_STATE.FAILED);
  });

  it('releases the file spinner when YouTube supersedes a persistent fetch', async () => {
    const video = youtubeItem('First video', 'VIDEO_ID_01');
    const unloaded = fileItem('second.flac');
    setState('playlist.items', [video, unloaded]);
    setPlaybackYouTubePlaying();
    let settleDownload!: (file: File | null) => void;
    const pendingDownload = new Promise<File | null>((resolve) => {
      settleDownload = resolve;
    });
    registerProRoomMediaHooks(proMediaHooks({ resolveFile: () => pendingDownload }));

    const filePlay = playTrack(unloaded.queueItemId);
    await vi.waitFor(() => expect(getState('playback.lifecycle')).toBe(PLAYBACK_STATE.DOWNLOADING));

    await playTrack(video.queueItemId);
    expect(getState('playlist.currentQueueItemId')).toBe(video.queueItemId);
    expect(getState('playback.lifecycle')).toBe(PLAYBACK_STATE.IDLE);

    settleDownload(null);
    await filePlay;
    expect(getState('playlist.currentQueueItemId')).toBe(video.queueItemId);
    expect(getState('playback.lifecycle')).toBe(PLAYBACK_STATE.IDLE);
  });

  it('cancels a pending PRO resolver during an authoritative in-flight teardown', () => {
    const cancelFileResolution = vi.fn();
    registerProRoomMediaHooks(proMediaHooks({ cancelFileResolution }));
    transition({
      type: 'FILE_PREPARE',
      variant: 'fresh',
      queueItemId: nextQueueItemId(),
      name: 'pending.flac',
    });

    transport.stopAllMedia({ silent: true, cancelInFlight: true });

    expect(cancelFileResolution).toHaveBeenCalledOnce();
    expect(getState('playback.lifecycle')).toBe(PLAYBACK_STATE.IDLE);
  });

  it('releases the download spinner into FAILED when the selected persistent fetch fails', async () => {
    const unloaded = fileItem('offline.flac');
    const downloaded = new File(['audio'], unloaded.name, { type: 'audio/flac' });
    setState('playlist.items', [unloaded]);
    setState('network.appRole', 'host');
    const resolveFile = vi
      .fn<() => Promise<File | null>>()
      .mockRejectedValueOnce(new Error('R2 unavailable'))
      .mockImplementationOnce(async () => {
        setState('playlist.items', [{ ...unloaded, file: downloaded }]);
        return downloaded;
      });
    registerProRoomMediaHooks(proMediaHooks({ resolveFile }));
    decodeMocks.loadAndBroadcastFile.mockResolvedValue(false);

    await playTrack(unloaded.queueItemId);

    expect(getState('playlist.currentQueueItemId')).toBe(unloaded.queueItemId);
    expect(getState('playback.lifecycle')).toBe(PLAYBACK_STATE.FAILED);
    expect(getState('playback.activity')).toBe('pending');

    transport.togglePlay();
    await vi.waitFor(() => expect(resolveFile).toHaveBeenCalledTimes(2));
    await vi.waitFor(() => {
      expect(decodeMocks.loadAndBroadcastFile).toHaveBeenCalledWith(
        downloaded,
        unloaded.queueItemId,
        expect.any(Number),
        expect.any(Number),
        expect.objectContaining({ queueItemId: unloaded.queueItemId }),
      );
    });
  });
});

describe('shuffle row order helpers', () => {
  /** Press Next from the current row until the pass ends or `limit` rows played. */
  function walkShufflePass(limit = 100): QueueItemId[] {
    const heard: QueueItemId[] = [];
    let queueItemId = getState('playlist.currentQueueItemId');
    while (queueItemId && heard.length < limit) {
      selectQueueItemById(queueItemId);
      heard.push(queueItemId);
      if (heard.length < limit) queueItemId = advanceToShuffleNextQueueItemId();
    }
    return heard;
  }

  beforeEach(() => {
    vi.spyOn(Math, 'random').mockReturnValue(0.99);
    setState('playlist.items', [fileItem('a.mp3'), fileItem('b.mp3'), fileItem('c.mp3')]);
  });

  it('finds the next playable row without falling back to a fresh random pick', () => {
    setRepeatMode(0, false);
    setShuffle(true, false);
    selectIndex(1);

    const itemC = getState('playlist.items')[2]!;
    expect(
      getShuffleNextPlayableQueueItemId((queueItemId) => queueItemId !== itemC.queueItemId),
    ).toBeNull();

    setRepeatMode(1, false);
    expect(
      getShuffleNextPlayableQueueItemId((queueItemId) => queueItemId !== itemC.queueItemId),
    ).toBe(getState('playlist.items')[0]?.queueItemId);
  });

  it('wraps previous row navigation through the same shuffle order', () => {
    selectIndex(0);
    setRepeatMode(1, false);
    setShuffle(true, false);

    expect(getPreviousQueueItemId()).toBe(getState('playlist.items')[2]?.queueItemId);
  });

  it('replays the same shuffle order on every repeat-all pass', () => {
    vi.mocked(Math.random).mockRestore();
    setRepeatMode(1, false);
    for (let run = 0; run < 20; run++) {
      selectIndex(1);
      setShuffle(true, false);
      const firstPass = walkShufflePass(3);
      expect(new Set(firstPass).size).toBe(3);
      selectQueueItemById(advanceToShuffleNextQueueItemId());
      expect(walkShufflePass(3)).toEqual(firstPass);
    }
  });

  it('plays every other track once after shuffle is turned on mid-list', () => {
    vi.mocked(Math.random).mockRestore();
    setState(
      'playlist.items',
      ['a', 'b', 'c', 'd', 'e'].map((name) => fileItem(name)),
    );
    setRepeatMode(0, false);
    for (let run = 0; run < 40; run++) {
      const current = selectIndex(run % 5);
      setShuffle(true, false);
      const heard = walkShufflePass();
      expect(heard[0]).toBe(current);
      expect([...heard].sort()).toEqual(
        getState('playlist.items')
          .map((item) => item.queueItemId)
          .sort(),
      );
    }
  });

  it('places added tracks among the ones that have not played yet', () => {
    vi.mocked(Math.random).mockRestore();
    initPlaylist();
    setRepeatMode(0, false);
    const firstNewPositions = new Set<number>();
    for (let run = 0; run < 40; run++) {
      setState(
        'playlist.items',
        ['a', 'b', 'c', 'd', 'e'].map((name) => fileItem(name)),
      );
      selectIndex(0);
      setShuffle(true, false);
      const played = walkShufflePass(3);
      const preloaded = getShuffleNextPlayableQueueItemId();
      setState('preload.nextQueueItemId', run % 2 === 0 ? preloaded : null);

      const added = [youtubeItem('f', 'VIDEO_FFFFF'), fileItem('g')];
      setState('playlist.items', [...getState('playlist.items'), ...added]);
      bus.emit(
        'playlist:items-added',
        added.map((item) => item.queueItemId),
      );

      const order = capturePlaylistQueueModeState().shuffleOrder;
      expect(order.slice(0, 3)).toEqual(played);
      if (run % 2 === 0) expect(order[3]).toBe(preloaded);
      firstNewPositions.add(order.indexOf(added[0]!.queueItemId));
      const rest = walkShufflePass();
      expect([...played.slice(0, 2), ...rest]).toEqual(order);
    }
    expect(firstNewPositions.size).toBeGreaterThan(1);
  });

  it('starts a full pass at the new track when nothing was selected before the add', () => {
    vi.mocked(Math.random).mockRestore();
    initPlaylist();
    setRepeatMode(0, false);
    setShuffle(true, false);
    const added = fileItem('d.mp3');
    setState('playlist.items', [...getState('playlist.items'), added]);
    selectQueueItemById(added.queueItemId);
    bus.emit('playlist:items-added', [added.queueItemId]);

    const heard = walkShufflePass();
    expect(heard[0]).toBe(added.queueItemId);
    expect(new Set(heard).size).toBe(4);
  });

  it('starts at the front of the order from every control when nothing is selected', () => {
    setRepeatMode(0, false);
    selectIndex(1);
    setShuffle(true, false);
    selectIndex(-1);
    const front = getState('playlist.items')[1]!.queueItemId;

    expect(getShuffleStartQueueItemId()).toBe(front);
    expect(advanceToShuffleNextQueueItemId()).toBe(front);
    expect(getPreviousQueueItemId()).toBeNull();
    setState('network.appRole', 'host');
    playPrevTrack();
    expect(getState('playlist.currentQueueItemId')).toBe(front);
  });

  it.each([
    ['off', 0, false, 0],
    ['off', 0, true, 1],
    ['all', 1, false, 2],
    ['all', 1, true, 2],
  ] as const)(
    'goes back from no selection with repeat %s (mode=%s, shuffle=%s)',
    (_name, repeatMode, shuffle, expected) => {
      setState('network.appRole', 'host');
      setState('playlist.items', [
        youtubeItem('A', 'aaaaaaaaaaa'),
        youtubeItem('B', 'bbbbbbbbbbb'),
        youtubeItem('C', 'ccccccccccc'),
      ]);
      setRepeatMode(repeatMode, false);
      selectIndex(1);
      // Order B, A, C.
      setShuffle(shuffle, false);
      selectIndex(-1);
      playPrevTrack();
      expect(currentIndex()).toBe(expected);
    },
  );

  it('restores the exact persisted shuffle permutation and repeat mode', () => {
    const items = getState('playlist.items');
    selectIndex(0);
    const persistedOrder = [items[2]!.queueItemId, items[0]!.queueItemId, items[1]!.queueItemId];

    expect(
      applyPlaylistQueueModeState({
        repeatMode: 1,
        shuffleEnabled: true,
        shuffleOrder: persistedOrder,
      }),
    ).toBe(true);

    expect(capturePlaylistQueueModeState()).toEqual({
      repeatMode: 1,
      shuffleEnabled: true,
      shuffleOrder: persistedOrder,
    });
    expect(advanceToShuffleNextQueueItemId()).toBe(items[1]!.queueItemId);
  });

  it('preserves surviving shuffle order across removal and rejects stale permutations', () => {
    const items = getState('playlist.items');
    const persistedOrder = [items[2]!.queueItemId, items[0]!.queueItemId, items[1]!.queueItemId];
    expect(
      applyPlaylistQueueModeState({
        repeatMode: 2,
        shuffleEnabled: true,
        shuffleOrder: persistedOrder,
      }),
    ).toBe(true);

    setState('playlist.items', [items[0]!, items[2]!]);
    reconcileShuffleOrderForCurrentPlaylist();
    expect(capturePlaylistQueueModeState().shuffleOrder).toEqual([
      items[2]!.queueItemId,
      items[0]!.queueItemId,
    ]);
    expect(
      applyPlaylistQueueModeState({
        repeatMode: 1,
        shuffleEnabled: true,
        shuffleOrder: persistedOrder,
      }),
    ).toBe(false);
  });
});

describe('playNext/playPrev mode-branch parity', () => {
  function setupModeBranch(owner: 'file' | 'youtube', currentIndex: number): void {
    resetState();
    bus.clear();
    setState('network.appRole', 'host');
    setPendingAutoSyncOnReady(false);
    setState('player.isFirstTrackLoad', false);
    const items =
      owner === 'youtube'
        ? [
            youtubeItem('A', 'VIDEO_AAAAA'),
            youtubeItem('B', 'VIDEO_BBBBB'),
            youtubeItem('C', 'VIDEO_CCCCC'),
          ]
        : [fileItem('a.mp3'), fileItem('b.mp3'), fileItem('c.mp3')];
    setState('playlist.items', items);
    selectIndex(currentIndex);
    setRepeatMode(1, false);
    setShuffle(true, false);

    if (owner === 'youtube') {
      setPlaybackYouTubePlaying();
      bus.on('youtube:try-next-internal', (done: (success: boolean) => void) => done(false));
      bus.on('youtube:try-prev-internal', (done: (success: boolean) => void) => done(false));
      bus.on('youtube:load', () => {});
    }
  }

  it('shuffle Next chooses the same next row in local and YouTube fallback branches', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.99);

    setupModeBranch('file', 1);
    playNextTrack();
    const localNext = currentIndex();

    setupModeBranch('youtube', 1);
    playNextTrack();
    const youtubeNext = currentIndex();

    expect(localNext).toBe(0);
    expect(youtubeNext).toBe(localNext);
  });

  it('shuffle Next follows the order past an outdated preload choice', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.99);

    // Order B, A, C.
    setupModeBranch('file', 1);
    setState('preload.nextQueueItemId', getState('playlist.items')[2]!.queueItemId);
    playNextTrack();

    expect(currentIndex()).toBe(0);
  });

  it('shuffle Prev wraps the same previous row in local and YouTube fallback branches', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.99);

    setupModeBranch('file', 0);
    playPrevTrack();
    const localPrev = currentIndex();

    setupModeBranch('youtube', 0);
    playPrevTrack();
    const youtubePrev = currentIndex();

    expect(localPrev).toBe(2);
    expect(youtubePrev).toBe(localPrev);
  });
});

describe('both ends of the list without shuffle', () => {
  /** Three files that the host can play, with one of them selected at a position. */
  function threeFiles(selected: number, repeatMode: 0 | 1 | 2, position = 0) {
    const items = ['a.mp3', 'b.mp3', 'c.mp3'].map((name) =>
      fileItem(name, new File([name], name, { type: 'audio/mpeg' })),
    ) as [PlaylistItem, PlaylistItem, PlaylistItem];
    const send = vi.fn();
    const conn = { peer: 'guest-1', open: true, send } as unknown as DataConnection;
    setState('network.appRole', 'host');
    setState('network.connectedPeers', [{ ...makeConnectedPeer('guest-1', false), conn }]);
    setState('playlist.items', items);
    setState('player.isFirstTrackLoad', false);
    selectIndex(selected);
    setState('files.current', residentFor(items[selected]!, items[selected]!.file!));
    setCurrentAudioBuffer({ duration: 120 } as AudioBuffer);
    setPlaybackFilePaused();
    setState('player.pausedAt', position);
    setRepeatMode(repeatMode, false);
    initPlaylist();
    return { items, send, toast: mountToastMessage() };
  }

  function expectEndOfPlaylist({ send, toast }: ReturnType<typeof threeFiles>): void {
    expect(getState('playlist.currentQueueItemId')).toBeNull();
    expect(getState('files.current')).toBeNull();
    expect(getCurrentAudioBuffer()).toBeNull();
    expect(decodeMocks.loadAndBroadcastFile).not.toHaveBeenCalled();
    expect(send.mock.lastCall?.[0]).toMatchObject({
      type: MSG.PAUSE,
      time: 0,
      queueItemId: null,
      endOfPlaylist: true,
    });
    expect(toast.innerText).toBe(t('toast.playlist_ended'));
  }

  it('ends for everyone with Next on the last track while repeat is off', () => {
    const room = threeFiles(2, 0);
    playNextTrack();
    expectEndOfPlaylist(room);
  });

  it('goes on with the first track after the last one with repeat-all', async () => {
    const { items, send } = threeFiles(2, 1);
    playNextTrack();
    expect(getState('playlist.currentQueueItemId')).toBe(items[0].queueItemId);
    await vi.waitFor(() => expect(decodeMocks.loadAndBroadcastFile).toHaveBeenCalledOnce());
    expect(decodeMocks.loadAndBroadcastFile.mock.lastCall?.slice(0, 2)).toEqual([
      items[0].file,
      items[0].queueItemId,
    ]);
    expect(send).not.toHaveBeenCalledWith(expect.objectContaining({ endOfPlaylist: true }));
  });

  // Only repeat-all starts the list again. This is the way out of a last video
  // that cannot play.
  it('ends after a last track that cannot play with repeat-one', () => {
    const room = threeFiles(2, 2);
    markTrackFailed(`queue:${room.items[2].queueItemId}`);
    bus.emit('playlist:next-track', {});
    expectEndOfPlaylist(room);
  });

  it.each([
    [3, false],
    [3, true],
    [1, false],
    [1, true],
  ])(
    'plays the last of %s tracks again with Next while it repeats (shuffle=%s)',
    (count, shuffle) => {
      const start = vi.spyOn(transport, 'startHostFileAndBroadcastPlay').mockResolvedValue(true);
      const { items, send } = threeFiles(2, 2, 50);
      if (count === 1) setState('playlist.items', [items[2]]);
      if (shuffle) {
        const order = getState('playlist.items').map((item) => item.queueItemId);
        setShuffle(true, false, order);
      }
      playNextTrack();
      expect(getState('playlist.currentQueueItemId')).toBe(items[2].queueItemId);
      expect(start).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ time: 0, queueItemId: items[2].queueItemId }),
      );
      expect(send).not.toHaveBeenCalledWith(expect.objectContaining({ endOfPlaylist: true }));
    },
  );

  it.each([
    [3, false],
    [3, true],
    [1, false],
    [1, true],
  ])(
    'never repeats the last of %s tracks when nobody pressed Next (shuffle=%s)',
    (count, shuffle) => {
      const room = threeFiles(2, 2, 50);
      if (count === 1) setState('playlist.items', [room.items[2]]);
      if (shuffle) {
        const order = getState('playlist.items').map((item) => item.queueItemId);
        setShuffle(true, false, order);
      }
      runAutomaticLoad(() => bus.emit('playlist:next-track', {}));
      expectEndOfPlaylist(room);
    },
  );

  it('starts once with Next in the gap before a repeated track starts again', () => {
    vi.useFakeTimers();
    onTestFinished(() => void vi.useRealTimers());
    const start = vi.spyOn(transport, 'startHostFileAndBroadcastPlay').mockResolvedValue(true);
    threeFiles(2, 2);
    bus.emit('player:ended');
    playNextTrack();
    vi.advanceTimersByTime(1_000);
    expect(start).toHaveBeenCalledOnce();
  });

  it.each([0, 1, 2] as const)(
    'starts a lone track with Next when nothing is selected under shuffle (repeat=%s)',
    async (repeatMode) => {
      const { items, send } = threeFiles(0, repeatMode);
      setState('playlist.items', [items[0]]);
      setShuffle(true, false);
      setState('playlist.currentQueueItemId', null);
      setState('files.current', null);
      setCurrentAudioBuffer(null);
      setPlaybackIdle();
      playNextTrack();
      expect(getState('playlist.currentQueueItemId')).toBe(items[0].queueItemId);
      await vi.waitFor(() => expect(decodeMocks.loadAndBroadcastFile).toHaveBeenCalledOnce());
      expect(send).not.toHaveBeenCalledWith(expect.objectContaining({ endOfPlaylist: true }));
    },
  );

  it('ends with Next on a lone selected track under shuffle while repeat is off', () => {
    const room = threeFiles(0, 0);
    setState('playlist.items', [room.items[0]]);
    setShuffle(true, false);
    playNextTrack();
    expectEndOfPlaylist(room);
  });

  it.each([
    [2.9, 0],
    [3.1, 1],
  ])('goes back a track with Previous until three seconds have played (%s s)', (at, expected) => {
    const start = vi.spyOn(transport, 'startHostFileAndBroadcastPlay').mockResolvedValue(true);
    const { items } = threeFiles(1, 0, at);
    playPrevTrack();
    expect(getState('playlist.currentQueueItemId')).toBe(items[expected]!.queueItemId);
    if (expected === 0) {
      expect(start).not.toHaveBeenCalled();
      return;
    }
    expect(start).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ time: 0, queueItemId: items[1].queueItemId }),
    );
    expect(decodeMocks.loadAndBroadcastFile).not.toHaveBeenCalled();
  });

  it.each([
    ['off', 0, 0],
    ['all', 1, 2],
    ['one', 2, 0],
  ] as const)(
    'leads from the first track with Previous to the right one with repeat %s',
    (_name, repeatMode, expected) => {
      const start = vi.spyOn(transport, 'startHostFileAndBroadcastPlay').mockResolvedValue(true);
      const { items } = threeFiles(0, repeatMode, 1);
      playPrevTrack();
      expect(getState('playlist.currentQueueItemId')).toBe(items[expected].queueItemId);
      // Nothing comes before the first track, so it starts again.
      expect(start).toHaveBeenCalledTimes(expected === 0 ? 1 : 0);
    },
  );
});

describe('the notice for the first loaded file', () => {
  afterEach(() => localStorage.clear());

  it.each([
    ['a guest that can receive it', 0, true, 'toast.file_ready'],
    ['a guest that cannot receive it', 1, true, 'toast.file_ready_too_large_for_some'],
    ['only a guest that already left', 1, false, 'toast.file_ready'],
  ] as const)('with %s', async (_label, extraBytes, open, expected) => {
    localStorage.setItem('musixquare-remote-share-endpoint', 'https://share.example.test');
    const message = mountToastMessage();
    const file = new File(['audio'], 'long-mix.flac', { type: 'audio/flac' });
    Object.defineProperty(file, 'size', { value: REMOTE_SHARE_MAX_BYTES + extraBytes });
    const item = fileItem('long-mix.flac', file);
    const conn = { peer: 'guest-1', open: true, send: vi.fn() } as unknown as DataConnection;
    setState('network.connectedPeers', [
      { ...makeConnectedPeer('guest-1', false), conn, connectionType: 'remote' },
    ]);
    setState('playlist.items', [item]);
    decodeMocks.loadAndBroadcastFile.mockImplementation(
      async (_file: File, queueItemId: QueueItemId, sessionId: number) => {
        setState('files.current', { ...residentFor(item, file), sessionId });
        if (extraBytes) {
          await shareRemoteFileIfNeeded(file, sessionId, undefined, { queueItemId });
        }
        (conn as { open: boolean }).open = open;
        return true;
      },
    );

    // An administrator's upload started it. That device still receives the file,
    // so it only learns that some guests cannot.
    const uploader = { peer: 'operator-1', open: true, send: vi.fn() } as unknown as DataConnection;
    setState('network.appRole', 'host');
    setState('network.activeHostConnByPeerId', new Map([[uploader.peer, uploader]]));
    setState('network.connectedPeers', [
      ...getState('network.connectedPeers'),
      { ...makeConnectedPeer(uploader.peer, true), conn: uploader },
    ]);

    await playTrack(item.queueItemId, undefined, { requestedBy: uploader });

    expect(message.innerText).toBe(t(expected));
    const told = vi
      .mocked(uploader.send)
      .mock.calls.map(([message]) => message as { type: string; i18nKey?: string })
      .filter(({ type }) => type === MSG.OPERATOR_TOAST)
      .map(({ i18nKey }) => i18nKey);
    expect(told).toEqual(expected === 'toast.file_ready' ? [] : [expected]);
  });
});

describe('shuffle inside a YouTube playlist', () => {
  const videoIds = Array.from({ length: 6 }, (_, index) => `listVideo0${index}`);
  let list: PlaylistItem;
  let single: PlaylistItem;

  /** The host plays the third video of a six-video playlist, then a single video follows. */
  function setupList(
    items?: (rows: { list: PlaylistItem; single: PlaylistItem }) => PlaylistItem[],
  ) {
    vi.restoreAllMocks();
    bus.clear();
    setState('network.appRole', 'host');
    setState('player.isFirstTrackLoad', false);
    list = youtubeItem('List', videoIds[2], 'PL_SHUFFLE');
    single = youtubeItem('Single', 'SINGLE_VIDEO');
    setState('playlist.items', items ? items({ list, single }) : [list, single]);
    setState('youtube.subItemsMap', {
      PL_SHUFFLE: { ids: videoIds, titles: [], manifestComplete: true },
    });
    selectQueueItemById(list.queueItemId);
    setPlaybackYouTubePlaying();
    initPlaylist();
    initYouTube();
    bus.clear('youtube:load');
    bus.on('youtube:load', (_videoId, _playlistId, _queueItemId, _autoplay, subIndex) => {
      setState('youtube.currentSubIndex', subIndex ?? 0);
    });
    setRepeatMode(0, false);
    setShuffle(false, false);
    setState('youtube.currentSubIndex', 2);
  }

  const video = () => getState('youtube.currentSubIndex');
  const inList = () => getState('playlist.currentQueueItemId') === list.queueItemId;
  function walkList(): number[] {
    const heard: number[] = [];
    while (inList() && heard.length < 20) {
      heard.push(video());
      playNextTrack();
    }
    return heard;
  }

  it('plays every video once from the current one and then leaves the row', () => {
    const orders = new Set<string>();
    for (let run = 0; run < 8; run += 1) {
      setupList();
      setShuffle(true, false);
      const heard = walkList();
      expect(heard[0]).toBe(2);
      expect([...heard].sort()).toEqual([0, 1, 2, 3, 4, 5]);
      expect(getState('playlist.currentQueueItemId')).toBe(single.queueItemId);
      orders.add(heard.join());
    }
    expect(orders.size).toBeGreaterThan(1);
  });

  it('ends after one pass when the playlist is the only row', () => {
    setupList(({ list }) => [list]);
    setShuffle(true, false);
    expect(walkList()).toHaveLength(6);
    expect(getState('playlist.currentQueueItemId')).toBeNull();
  });

  it('repeats the same order in every repeat-all round', () => {
    setupList(({ list }) => [list]);
    setRepeatMode(1, false);
    setShuffle(true, false);
    const heard: number[] = [];
    for (let step = 0; step < 18; step += 1) {
      heard.push(video());
      playNextTrack();
    }
    expect(new Set(heard.slice(0, 6)).size).toBe(6);
    expect(heard.slice(6, 12)).toEqual(heard.slice(0, 6));
    expect(heard.slice(12)).toEqual(heard.slice(0, 6));
  });

  it('starts a full round again when the linked video was the last of the round before', () => {
    setupList(({ list }) => [list]);
    setState('youtube.subItemsMap', {
      PL_SHUFFLE: { ids: videoIds.slice(0, 3), titles: [], manifestComplete: true },
    });
    setRepeatMode(1, false);
    for (let run = 0; run < 20; run += 1) {
      setShuffle(false, false);
      setState('youtube.currentSubIndex', 0);
      setShuffle(true, false);
      const heard: number[] = [];
      for (let step = 0; step < 6; step += 1) {
        heard.push(video());
        playNextTrack();
      }
      expect(new Set(heard.slice(0, 3)).size).toBe(3);
      expect(heard[3]).toBe(2);
      expect(new Set(heard.slice(3)).size).toBe(3);
    }
  });

  it('returns to the same videos with Previous and Next', () => {
    setupList();
    // Previous reads the time of the current video first.
    setYouTubePlayer({ getCurrentTime: () => 0 } as YouTubePlayerInstance);
    setShuffle(true, false);
    const forward = [video()];
    for (let step = 0; step < 3; step += 1) {
      playNextTrack();
      forward.push(video());
    }
    const back: number[] = [];
    for (let step = 0; step < 3; step += 1) {
      playPrevTrack();
      back.push(video());
    }
    expect(back).toEqual(forward.slice(0, 3).reverse());
    playNextTrack();
    expect(video()).toBe(forward[1]);
  });

  it.each(['the only row', 'the first row'])(
    'restarts the first video of the pass with Previous in %s',
    (place) => {
      setupList(place === 'the only row' ? ({ list }) => [list] : undefined);
      setYouTubePlayer({ getCurrentTime: () => 0 } as YouTubePlayerInstance);
      setState('youtube.currentSubIndex', 4);
      setShuffle(true, false);
      const loads: number[] = [];
      bus.on('youtube:load', (_videoId, _playlistId, _queueItemId, _autoplay, subIndex) => {
        loads.push(subIndex ?? 0);
      });
      playNextTrack();
      const second = video();
      playPrevTrack();
      playPrevTrack();
      expect(video()).toBe(4);
      expect(loads).toEqual([second, 4, 4]);

      const heard = walkList();
      expect(heard.slice(0, 2)).toEqual([4, second]);
      expect([...heard].sort()).toEqual([0, 1, 2, 3, 4, 5]);
    },
  );

  it('plays every other video after a video is chosen by hand', () => {
    setupList();
    setShuffle(true, false);
    playNextTrack();
    playNextTrack();
    bus.emit('youtube:sub-seek', list.queueItemId, 4);
    expect(video()).toBe(4);
    const heard = walkList();
    expect(heard[0]).toBe(4);
    expect([...heard].sort()).toEqual([0, 1, 2, 3, 4, 5]);
  });

  it.each([
    ['a video', false],
    ['a video', true],
    ['a file', false],
    ['a file', true],
  ])(
    'goes back from %s to the last video and forward again (shuffle=%s)',
    async (after, shuffle) => {
      const file = fileItem('after.mp3', new File(['a'], 'after.mp3', { type: 'audio/mpeg' }));
      setupList(({ list, single }) => [list, after === 'a file' ? file : single]);
      vi.spyOn(transport, 'startHostFileAndBroadcastPlay').mockResolvedValue(true);
      decodeMocks.loadAndBroadcastFile.mockResolvedValue(true);
      setYouTubePlayer({ getCurrentTime: () => 0 } as YouTubePlayerInstance);
      setShuffle(shuffle, false);
      const heard = walkList();
      const next = getState('playlist.currentQueueItemId');
      expect(inList()).toBe(false);

      playPrevTrack();
      expect(inList()).toBe(true);
      expect(video()).toBe(heard.at(-1));
      setPlaybackYouTubePlaying();
      playNextTrack();
      expect(getState('playlist.currentQueueItemId')).toBe(next);

      // The pass that was left goes on: Previous walks back through all of it.
      playPrevTrack();
      setPlaybackYouTubePlaying();
      setYouTubePlayer({ getCurrentTime: () => 0 } as YouTubePlayerInstance);
      const back = [video()];
      while (back.length < heard.length) {
        playPrevTrack();
        back.push(video());
      }
      expect(back).toEqual([...heard].reverse());
    },
  );

  it('reads the whole playlist before it goes back to its last video', async () => {
    setupList(({ list, single }) => [list, single]);
    selectQueueItemById(single.queueItemId);
    setState('youtube.subItemsMap', {
      PL_SHUFFLE: { ids: videoIds.slice(0, 2), titles: [], manifestComplete: false },
    });
    vi.spyOn(standardPlaylist, 'prepareStandardPlaylistSelection').mockImplementation(
      async (_queueItemId, onReady) => {
        setState('youtube.subItemsMap', {
          PL_SHUFFLE: { ids: videoIds, titles: [], manifestComplete: true },
        });
        await onReady?.();
        return true;
      },
    );
    playPrevTrack();
    expect(inList()).toBe(true);
    expect(video()).toBe(5);
  });

  it('starts at the linked video when the row is chosen or reached with Next', async () => {
    setupList(({ list, single }) => [single, list]);
    selectQueueItemById(single.queueItemId);
    playNextTrack();
    expect(inList()).toBe(true);
    expect(video()).toBe(2);
    setState('youtube.currentSubIndex', 5);
    await playTrack(list.queueItemId);
    expect(video()).toBe(2);
  });

  describe('when the video that Previous led to cannot play', () => {
    const passed = () => {
      let result: boolean | undefined;
      bus.emit('playlist:pass-failed-previous', (ok) => {
        result = ok;
      });
      return result;
    };
    const current = () => (inList() ? video() : getState('playlist.currentQueueItemId'));

    beforeEach(() => {
      setupList();
      setYouTubePlayer({ getCurrentTime: () => 0 } as YouTubePlayerInstance);
    });

    it('goes on backwards video by video and then returns to the exact start', () => {
      setState('youtube.currentSubIndex', 3);
      playPrevTrack();
      const heard = [video()];
      while (heard.length < 4) {
        expect(passed()).toBe(true);
        heard.push(video());
      }
      expect(heard).toEqual([2, 1, 0, 3]);
      // The start of the walk is no part of it: its own failure leads on.
      expect(passed()).toBe(false);
    });

    it('goes from the last video of the row before to an earlier one', () => {
      selectQueueItemById(single.queueItemId);
      playPrevTrack();
      expect(video()).toBe(5);
      expect(passed()).toBe(true);
      expect(video()).toBe(4);
    });

    it('does not start a video that cannot play again after three seconds', () => {
      setState('youtube.currentSubIndex', 3);
      playPrevTrack();
      setYouTubePlayer({ getCurrentTime: () => 40 } as YouTubePlayerInstance);
      expect(passed()).toBe(true);
      expect(video()).toBe(1);
    });

    it.each([
      ['off', 0, false],
      ['all', 1, true],
    ] as const)('leads over the front of the list only with repeat %s', (_name, repeat, over) => {
      const last = youtubeItem('Last', 'LAST_VIDEO__');
      setState('playlist.items', [list, single, last]);
      setRepeatMode(repeat, false);
      selectQueueItemById(single.queueItemId);
      setState('youtube.currentSubIndex', 0);
      selectQueueItemById(list.queueItemId);
      setState('youtube.currentSubIndex', 1);
      playPrevTrack();
      expect(video()).toBe(0);
      const heard = [];
      for (let step = 0; step < (over ? 3 : 1); step += 1) {
        expect(passed()).toBe(true);
        heard.push(current());
      }
      expect(heard).toEqual(over ? [last.queueItemId, single.queueItemId, 1] : [1]);
    });

    it('keeps the first start through a second press and ends when the video plays', () => {
      setState('youtube.currentSubIndex', 2);
      playPrevTrack();
      playPrevTrack();
      expect(video()).toBe(0);
      expect(passed()).toBe(true);
      expect(video()).toBe(2);

      playPrevTrack();
      endPreviousWalk();
      expect(passed()).toBe(false);
    });

    it('leads on forwards after Next, after a choice and when the start is gone', async () => {
      setState('youtube.currentSubIndex', 2);
      playPrevTrack();
      playNextTrack();
      expect(passed()).toBe(false);

      playPrevTrack();
      await playTrack(list.queueItemId, 1);
      expect(passed()).toBe(false);

      setState('playlist.items', [single, youtubeItem('Gone', 'GONE_VIDEO__')]);
      selectQueueItemById(getState('playlist.items')[1]!.queueItemId);
      playPrevTrack();
      expect(current()).toBe(single.queueItemId);
      setState('playlist.items', [single]);
      expect(passed()).toBe(false);
    });

    it('stops at the front when nothing was selected before', () => {
      setRepeatMode(1, false);
      selectQueueItemById(null);
      playPrevTrack();
      expect(current()).toBe(single.queueItemId);
      for (let step = 0; step < 6; step += 1) expect(passed()).toBe(true);
      expect(video()).toBe(0);
      expect(passed()).toBe(false);
    });
  });

  describe('in the rounds of repeat-all', () => {
    /** Press Next this many times and name every track that played. */
    function listen(steps: number): (number | string)[] {
      const heard: (number | string)[] = [];
      for (let step = 0; step <= steps; step += 1) {
        heard.push(inList() ? video() : 'single');
        if (step < steps) playNextTrack();
      }
      return heard;
    }

    it.each([
      ['the only row', ({ list }: { list: PlaylistItem }) => [list], []],
      ['the first row', undefined, ['single']],
      [
        'a later row',
        ({ list, single }: { list: PlaylistItem; single: PlaylistItem }) => [single, list],
        ['single'],
      ],
    ])(
      'starts at the link once and then at the first video when the list is %s',
      (_place, items, between) => {
        setupList(items);
        setRepeatMode(1, false);
        const round = [...between, 0, 1, 2, 3, 4, 5];
        const heard = listen(4 + 2 * round.length - 1);
        expect(heard).toEqual([2, 3, 4, 5, ...round, ...round]);
      },
    );

    it('starts at the link again after a choice, after the end and in an added playlist', async () => {
      setupList(({ list }) => [list]);
      setRepeatMode(1, false);
      expect(listen(5)).toEqual([2, 3, 4, 5, 0, 1]);

      await playTrack(list.queueItemId);
      expect(listen(4)).toEqual([2, 3, 4, 5, 0]);

      const added = youtubeItem('Added', videoIds[4], 'PL_SHUFFLE');
      setState('playlist.items', [list, added]);
      setState('youtube.currentSubIndex', 5);
      playNextTrack();
      expect(getState('playlist.currentQueueItemId')).toBe(added.queueItemId);
      expect(video()).toBe(4);

      setRepeatMode(0, false);
      setState('youtube.currentSubIndex', 5);
      playNextTrack();
      expect(getState('playlist.currentQueueItemId')).toBeNull();
      setState('playlist.items', [single, list]);
      selectQueueItemById(single.queueItemId);
      setPlaybackYouTubePlaying();
      playNextTrack();
      expect(video()).toBe(2);
    });

    it('goes back and forth over the end of a round', () => {
      setupList();
      setYouTubePlayer({ getCurrentTime: () => 0 } as YouTubePlayerInstance);
      setRepeatMode(1, false);
      expect(listen(5)).toEqual([2, 3, 4, 5, 'single', 0]);
      playPrevTrack();
      expect(inList()).toBe(false);
      playNextTrack();
      expect(video()).toBe(0);
    });
  });

  it.each([false, true])(
    'starts at the linked video when Previous finds nothing selected (shuffle=%s)',
    (shuffle) => {
      setupList();
      setShuffle(shuffle, false);
      setState('playlist.items', [list]);
      for (const repeatMode of [0, 1] as const) {
        setRepeatMode(repeatMode, false);
        selectQueueItemById(null);
        setPlaybackIdle();
        setState('youtube.currentSubIndex', -1);
        playPrevTrack();
        expect(inList()).toBe(true);
        expect(video()).toBe(2);
      }
    },
  );

  it.each([
    ['the only row', 0],
    ['the only row', 1],
    ['the first row', 0],
  ] as const)(
    'restarts the first video with Previous when the list is %s (repeat=%s)',
    (place, repeatMode) => {
      setupList(place === 'the only row' ? ({ list }) => [list] : undefined);
      setYouTubePlayer({ getCurrentTime: () => 0 } as YouTubePlayerInstance);
      setRepeatMode(repeatMode, false);
      setState('youtube.currentSubIndex', 0);
      playPrevTrack();
      expect(inList()).toBe(true);
      expect(video()).toBe(0);
    },
  );

  it.each([false, true])(
    'plays the last video again with Next while it repeats (shuffle=%s)',
    (shuffle) => {
      setupList(({ list }) => [list]);
      setRepeatMode(2, false);
      setShuffle(shuffle, false);
      const heard = [video()];
      while (heard.length < 8) {
        playNextTrack();
        heard.push(video());
      }
      const last = shuffle ? heard[5] : 5;
      expect(inList()).toBe(true);
      expect(heard.slice(-3)).toEqual([last, last, last]);

      runAutomaticLoad(() => playNextTrack());
      expect(getState('playlist.currentQueueItemId')).toBeNull();
    },
  );

  it('starts the selected video again with Previous after playback was stopped', () => {
    setupList();
    setPlaybackIdle();
    setState('youtube.currentSubIndex', 4);
    playPrevTrack();
    expect(inList()).toBe(true);
    expect(video()).toBe(4);
  });

  it('keeps the order of the playlist while shuffle is off', () => {
    setupList();
    setShuffle(true, false);
    playNextTrack();
    setShuffle(false, false);
    setState('youtube.currentSubIndex', 1);
    expect(walkList()).toEqual([1, 2, 3, 4, 5]);
  });
});

describe('clearPreloadState', () => {
  it('clears the next queue occurrence', () => {
    setRepeatMode(0, false);
    clearPreloadState();
    expect(getState('preload.nextQueueItemId')).toBeNull();
  });
});

describe('playTrack YouTube auto-rendezvous', () => {
  it('keeps an ordinary first YouTube selection paused for the manual play tap', async () => {
    const video = youtubeItem('First Video', 'FIRST_VIDEO_01');
    setState('playlist.items', [video]);
    const load = vi.fn();
    bus.on('youtube:load', load);

    await playTrack(video.queueItemId);

    expect(load).toHaveBeenCalledWith('FIRST_VIDEO_01', null, video.queueItemId, false, 0);
    expect(getPendingAutoSyncOnReady()).toBe(false);
    expect(getState('player.isFirstTrackLoad')).toBe(false);
  });

  it('arms paused-load zero-start for an explicit first YouTube play intent', async () => {
    const video = youtubeItem('First Video', 'FIRST_VIDEO_01');
    setState('playlist.items', [video]);
    const load = vi.fn();
    bus.on('youtube:load', load);

    await playTrack(video.queueItemId, undefined, { explicitPlaybackIntent: true });

    expect(load).toHaveBeenCalledWith('FIRST_VIDEO_01', null, video.queueItemId, false, 0);
    expect(getPendingAutoSyncOnReady()).toBe(true);
    setReadyYouTubePlayer('FIRST_VIDEO_01');
    expect(consumePendingAutoSyncOnReady()).toMatchObject({
      isTrackTransition: false,
      zeroStart: true,
      targetTime: 0,
      subIndex: 0,
      videoId: 'FIRST_VIDEO_01',
      skipSeek: true,
    });
    expect(getState('player.isFirstTrackLoad')).toBe(false);
  });

  it('stops the outgoing YouTube occurrence before selecting a persistent PRO file', async () => {
    const send = vi.fn();
    const conn = { peer: 'guest-1', open: true, send } as unknown as DataConnection;
    setState('network.connectedPeers', [{ ...makeConnectedPeer('guest-1', true), conn }]);
    setState('player.isFirstTrackLoad', false);

    const oldVideo = youtubeItem('Old Video', 'OLD_VIDEO_01');
    const file = new File(['persistent'], 'persistent.flac', { type: 'audio/flac' });
    const persistentFile = fileItem(file.name, file);
    setState('playlist.items', [oldVideo, persistentFile]);
    selectIndex(0);
    setPlaybackTrackMeta(oldVideo);
    setPlaybackYouTubePlaying();
    registerProRoomMediaHooks(
      proMediaHooks({
        handlesPersistentFile: (queueItemId) => queueItemId === persistentFile.queueItemId,
      }),
    );

    const order: string[] = [];
    bus.on('youtube:stop-mode', (options) => {
      order.push(`stop:${getState('playlist.currentQueueItemId')}`);
      stopYouTubeMode(options);
    });
    decodeMocks.loadAndBroadcastFile.mockImplementation(
      async (_file, queueItemId, _sessionId, _loadEpoch, prepareMsg) => {
        order.push(`prepare:${queueItemId}`);
        expect(prepareMsg).toEqual(
          expect.objectContaining({
            type: MSG.FILE_PREPARE,
            queueItemId: persistentFile.queueItemId,
          }),
        );
        return false;
      },
    );

    await playTrack(persistentFile.queueItemId);

    expect(order).toEqual([
      `stop:${oldVideo.queueItemId}`,
      `prepare:${persistentFile.queueItemId}`,
    ]);
    expect(send).toHaveBeenCalledWith({
      type: MSG.YOUTUBE_STOP,
      queueItemId: oldVideo.queueItemId,
    });
    expect(send).not.toHaveBeenCalledWith({
      type: MSG.YOUTUBE_STOP,
      queueItemId: persistentFile.queueItemId,
    });
    expect(getState('playlist.currentQueueItemId')).toBe(persistentFile.queueItemId);
  });

  it('keeps pending auto-sync armed after fresh non-YouTube -> YouTube load cleanup', async () => {
    setState('player.isFirstTrackLoad', false);
    const local = fileItem('local.mp3');
    const video = youtubeItem('Video', 'VIDEO_ID_01');
    setState('playlist.items', [local, video]);
    selectIndex(0);

    bus.on('youtube:stop-mode', () => setPendingAutoSyncOnReady(false));
    bus.on('player:stop-all-media', () => {
      bus.emit('youtube:stop-mode', { silent: false });
    });
    bus.on('youtube:load', () => {
      bus.emit('player:stop-all-media');
    });

    await playTrack(video.queueItemId);

    expect(getPendingAutoSyncOnReady()).toBe(true);
    setReadyYouTubePlayer('VIDEO_ID_01');
    expect(consumePendingAutoSyncOnReady()).toMatchObject({
      isTrackTransition: false,
      targetTime: 0,
      subIndex: 0,
      videoId: 'VIDEO_ID_01',
      skipSeek: true,
    });
  });

  it.each(
    [false, true].flatMap((otherItem) =>
      ['playing', 'paused'].map((activity) => ({ otherItem, activity })),
    ),
  )(
    'prepares canonical OP sub-selection with otherItem=$otherItem from $activity',
    async ({ otherItem, activity }) => {
      const { handleRequestYouTubeSubSeek } = await import('../../youtube/handlers.ts');
      setPlaybackYouTubePlaying();
      setState('playback.activity', activity as 'playing' | 'paused');
      setState('player.isFirstTrackLoad', false);
      setState('network.appRole', 'host');
      const conn = { peer: 'guest-op', open: true, send: vi.fn() } as unknown as DataConnection;
      setState('network.activeHostConnByPeerId', new Map([[conn.peer, conn]]));
      setState('network.connectedPeers', [{ ...makeConnectedPeer(conn.peer, true), conn }]);
      const current = youtubeItem('Current', 'CURRENT_VIDEO', 'PL_CURRENT');
      const target = otherItem ? youtubeItem('Target', 'TARGET_FIRST', 'PL_TARGET') : current;
      setState('playlist.items', otherItem ? [current, target] : [current]);
      selectIndex(0);
      setState('youtube.subItemsMap', {
        [target.playlistId!]: {
          ids: [target.videoId!, 'TARGET_NEXT'],
          titles: ['First', 'Next'],
          manifestComplete: true,
        },
      });
      setState('youtube.currentSubIndex', 0);
      setYouTubePlayer({
        getVideoData: () => ({ video_id: 'CURRENT_VIDEO' }),
        loadVideoById: vi.fn(),
      } as never);
      initPlaylist();
      const load = vi.fn();
      const switchTab = vi.fn();

      bus.on('youtube:load', load);
      bus.on('ui:switch-tab', switchTab);

      handleRequestYouTubeSubSeek({ queueItemId: target.queueItemId, subIdx: 1 }, conn);

      expect(load).toHaveBeenCalledWith('TARGET_NEXT', null, target.queueItemId, false, 1);
      expect(getPendingAutoSyncOnReady()).toBe(true);
      // Identity mismatch must still refuse consumption even after READY.
      setReadyYouTubePlayer('CURRENT_VIDEO');
      expect(consumePendingAutoSyncOnReady()).toBeNull();
      expect(getPendingAutoSyncOnReady()).toBe(true);
      setReadyYouTubePlayer('TARGET_NEXT');
      expect(consumePendingAutoSyncOnReady()).toMatchObject({
        isTrackTransition: true,
        zeroStart: true,
        targetTime: 0,
        subIndex: 1,
        videoId: 'TARGET_NEXT',
      });
      expect(conn.send).toHaveBeenCalledWith(
        expect.objectContaining({
          type: MSG.YOUTUBE_PLAY,
          videoId: 'TARGET_NEXT',
          queueItemId: target.queueItemId,
          autoplay: false,
          subIndex: 1,
        }),
      );
      expect(switchTab).not.toHaveBeenCalled();
      expect(getState('playlist.currentQueueItemId')).toBe(target.queueItemId);
    },
  );
  it('marks YouTube-to-YouTube loads as track transitions', async () => {
    setPlaybackYouTubePlaying();
    setState('player.isFirstTrackLoad', false);
    const oldVideo = youtubeItem('Old Video', 'OLD_VIDEO_01');
    const newVideo = youtubeItem('New Video', 'NEW_VIDEO_01');
    setState('playlist.items', [oldVideo, newVideo]);
    selectIndex(0);

    bus.on('youtube:load', () => {});

    await playTrack(newVideo.queueItemId);

    expect(getPendingAutoSyncOnReady()).toBe(true);
    setReadyYouTubePlayer('NEW_VIDEO_01');
    expect(consumePendingAutoSyncOnReady()).toMatchObject({
      isTrackTransition: true,
      targetTime: 0,
      subIndex: 0,
      videoId: 'NEW_VIDEO_01',
      skipSeek: true,
    });
  });

  it('restarts the current YouTube occurrence without reloading its iframe', async () => {
    setPlaybackYouTubePlaying();
    setState('player.isFirstTrackLoad', false);
    const video = youtubeItem('Current Video', 'CURRENT_VIDEO_01');
    setState('playlist.items', [video]);
    selectIndex(0);
    setState('youtube.currentSubIndex', 0);
    setYouTubePlayer({
      getVideoData: () => ({ video_id: 'CURRENT_VIDEO_01' }),
    } as never);
    const { getYouTubePlayer, markYtPlayerReady } = await import('../../youtube/_state.ts');
    expect(markYtPlayerReady(getYouTubePlayer()!)).toBe(true);
    const autoPlay = vi.fn();
    const load = vi.fn();
    const outbound = vi.fn();
    bus.on('youtube:auto-play', autoPlay);
    bus.on('youtube:load', load);
    bus.on('network:broadcast', outbound);

    await playTrack(video.queueItemId);

    expect(autoPlay).toHaveBeenCalledOnce();
    expect(autoPlay).toHaveBeenCalledWith({
      isTrackTransition: false,
      zeroStart: true,
      targetTime: 0,
      videoId: 'CURRENT_VIDEO_01',
      subIndex: 0,
      skipSeek: false,
    });
    expect(load).not.toHaveBeenCalled();
    expect(outbound).not.toHaveBeenCalled();
    expect(getState('playlist.currentQueueItemId')).toBe(video.queueItemId);
  });

  it('directly hands off a new queue occurrence of the resident YouTube video', async () => {
    setPlaybackYouTubePlaying();
    setState('player.isFirstTrackLoad', false);
    const firstOccurrence = youtubeItem('First occurrence', 'SAME_VIDEO_1');
    const secondOccurrence = youtubeItem('Second occurrence', 'SAME_VIDEO_1');
    setState('playlist.items', [firstOccurrence, secondOccurrence]);
    selectIndex(0);
    setPlaybackTrackMeta({
      ...firstOccurrence,
      title: 'Resolved resident title',
      artist: 'Resolved resident channel',
    });

    bus.on('youtube:load', () => {});
    const prepareRestart = vi
      .spyOn(youtubeIframe, 'prepareSameVideoOccurrenceRestart')
      .mockReturnValue(true);
    const handoff = vi
      .spyOn(youtubeIframe, 'handoffSameVideoOccurrenceRestart')
      .mockReturnValue(true);

    await playTrack(secondOccurrence.queueItemId);

    expect(prepareRestart).toHaveBeenCalledOnce();
    expect(prepareRestart).toHaveBeenCalledWith(secondOccurrence.queueItemId, 'SAME_VIDEO_1');
    expect(handoff).toHaveBeenCalledOnce();
    expect(handoff).toHaveBeenCalledWith(secondOccurrence.queueItemId, 'SAME_VIDEO_1');
    expect(getState('playlist.currentQueueItemId')).toBe(secondOccurrence.queueItemId);
    expect(getState('player.currentTrackMeta')).toMatchObject({
      queueItemId: secondOccurrence.queueItemId,
      title: 'Resolved resident title',
      artist: 'Resolved resident channel',
    });
    expect(getPendingAutoSyncOnReady()).toBe(true);
    setReadyYouTubePlayer('SAME_VIDEO_1');
    expect(consumePendingAutoSyncOnReady()).toMatchObject({
      isTrackTransition: true,
      zeroStart: true,
      videoId: 'SAME_VIDEO_1',
      targetTime: 0,
      skipSeek: false,
    });
  });

  it('forces a removed same-video occurrence successor back to zero after selection clears', async () => {
    setPlaybackYouTubePlaying();
    setState('player.isFirstTrackLoad', false);
    const successor = youtubeItem('Surviving occurrence', 'SAME_VIDEO_1');
    setState('playlist.items', [successor]);
    setState('playlist.currentQueueItemId', null);

    bus.on('youtube:load', () => {});
    const prepareRestart = vi
      .spyOn(youtubeIframe, 'prepareSameVideoOccurrenceRestart')
      .mockReturnValue(true);
    const handoff = vi
      .spyOn(youtubeIframe, 'handoffSameVideoOccurrenceRestart')
      .mockReturnValue(true);

    await playTrack(successor.queueItemId, undefined, { forceNewYouTubeOccurrence: true });

    expect(prepareRestart).toHaveBeenCalledWith(successor.queueItemId, 'SAME_VIDEO_1');
    expect(handoff).toHaveBeenCalledWith(successor.queueItemId, 'SAME_VIDEO_1');
    expect(getPendingAutoSyncOnReady()).toBe(true);
    setReadyYouTubePlayer('SAME_VIDEO_1');
    expect(consumePendingAutoSyncOnReady()).toMatchObject({
      zeroStart: true,
      videoId: 'SAME_VIDEO_1',
      targetTime: 0,
      skipSeek: false,
    });
  });

  it('repairs an old 200-item manifest before selecting its 201st video', async () => {
    const search = await import('../../youtube/search.ts');
    const ids = Array.from({ length: 248 }, (_, i) => `video${String(i).padStart(6, '0')}`);
    const old = youtubeItem('Playing', 'OLD_VIDEO01');
    const target = youtubeItem('Full', ids[0], 'PL_REPAIR');
    setState('playlist.items', [old, target]);
    selectIndex(0);
    setPlaybackYouTubePlaying();
    setState('youtube.subItemsMap', { PL_REPAIR: { ids: ids.slice(0, 200), titles: [] } });
    let finish!: (value: import('../../youtube/search.ts').YouTubePlaylistManifest) => void;
    vi.spyOn(search, 'resolveYouTubePlaylistManifest').mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    const load = vi.fn();
    bus.on('youtube:load', load);
    const selecting = playTrack(target.queueItemId, 200);
    expect(getState('playlist.currentQueueItemId')).toBe(old.queueItemId);
    expect(getState('playback.activity')).toBe('playing');
    expect(load).not.toHaveBeenCalled();
    finish({ playlistId: 'PL_REPAIR', videoId: ids[0], videoIds: ids, title: 'Full' });
    await selecting;
    expect(getState('playlist.currentQueueItemId')).toBe(target.queueItemId);
    expect(load).toHaveBeenCalledWith(ids[200], null, target.queueItemId, false, 200);
    expect(getState('youtube.subItemsMap').PL_REPAIR.ids).toHaveLength(248);
  });

  it('does not stop or select a legacy partial playlist when its manifest is unavailable', async () => {
    const search = await import('../../youtube/search.ts');
    vi.spyOn(search, 'resolveYouTubePlaylistManifest').mockRejectedValueOnce(
      new Error('unavailable'),
    );
    const old = youtubeItem('Playing', 'OLD_VIDEO01');
    const target = youtubeItem('Full', 'TARGETVIDEO', 'PL_REPAIR_FAILURE');
    const queue = [old, target];
    setState('playlist.items', queue);
    selectIndex(0);
    setPlaybackYouTubePlaying();
    const load = vi.fn();
    bus.on('youtube:load', load);
    const stop = vi.spyOn(transport, 'stopAllMedia');
    await playTrack(target.queueItemId);
    expect(getState('playlist.currentQueueItemId')).toBe(old.queueItemId);
    expect(getState('playlist.items')).toBe(queue);
    expect(getState('playback.activity')).toBe('playing');
    expect(load).not.toHaveBeenCalled();
    expect(stop).not.toHaveBeenCalled();
  });

  it('broadcasts the requested YouTube playlist sub-index on playTrack', async () => {
    const send = vi.fn();
    const conn = { peer: 'guest-1', open: true, send } as unknown as DataConnection;
    setState('network.connectedPeers', [{ ...makeConnectedPeer('guest-1', false), conn }]);
    setState('player.isFirstTrackLoad', false);
    const playlistItem = {
      ...youtubeItem('Playlist', 'entryVideo', 'playlist-1'),
      title: 'Playlist',
    };
    setState('playlist.items', [playlistItem]);
    selectIndex(0);
    setState('youtube.subItemsMap', {
      'playlist-1': {
        ids: ['firstVideo', 'secondVideo'],
        titles: ['First', 'Second'],
        manifestComplete: true,
      },
    });

    const load = vi.fn();
    bus.on('youtube:load', load);

    await playTrack(playlistItem.queueItemId, 1);

    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({
        type: MSG.YOUTUBE_PLAY,
        videoId: 'secondVideo',
        playlistId: 'playlist-1',
        queueItemId: playlistItem.queueItemId,
        subIndex: 1,
      }),
    );
    expect(load).toHaveBeenCalledWith('secondVideo', null, playlistItem.queueItemId, false, 1);
  });

  it.each([
    ['Second', 'Second'],
    ['', 'Playlist'],
  ])(
    'shows the title of the selected playlist video at once (known: "%s")',
    async (title, shown) => {
      const playlistItem = {
        ...youtubeItem('Playlist', 'entryVideo', 'playlist-1'),
        title: 'Playlist',
        artist: 'Playlist owner',
      };
      setState('playlist.items', [playlistItem]);
      selectIndex(0);
      setState('youtube.subItemsMap', {
        'playlist-1': {
          ids: ['firstVideo', 'secondVideo'],
          titles: ['First', title],
          manifestComplete: true,
        },
      });
      setState('player.currentTrackMeta', { ...playlistItem, title: 'First', artist: 'Channel' });
      bus.on('youtube:load', () => {});

      await playTrack(playlistItem.queueItemId, 1);

      expect(getState('player.currentTrackMeta')?.title).toBe(shown);
      expect(getState('player.currentTrackMeta')?.artist).toBeUndefined();
    },
  );

  it('sends the list of a YouTube playlist once while its videos follow one another', async () => {
    const guest = (peer: string) => {
      const send = vi.fn();
      const conn = { peer, open: true, send } as unknown as DataConnection;
      return { send, entry: { ...makeConnectedPeer(peer, false), conn } };
    };
    const lists = (send: ReturnType<typeof vi.fn>) =>
      send.mock.calls
        .map(([frame]) => frame as { type: string; ids: string[] })
        .filter((frame) => frame.type === MSG.YOUTUBE_PLAYLIST_INFO)
        .map((frame) => frame.ids);
    const first = guest('guest-1');
    setState('network.connectedPeers', [first.entry]);
    setState('player.isFirstTrackLoad', false);
    const row = youtubeItem('Playlist', 'firstVideo', 'playlist-once');
    setState('playlist.items', [row]);
    selectIndex(0);
    const ids = ['firstVideo', 'secondVideo', 'thirdVideo'];
    updateSubItemIds('playlist-once', ids, { manifestComplete: true });
    bus.on('youtube:load', () => {});

    await playTrack(row.queueItemId, 0);
    setPlaybackYouTubePlaying();
    await playTrack(row.queueItemId, 1);
    updateSubItemTitlesBulk('playlist-once', [{ index: 1, title: 'Second' }]);
    await playTrack(row.queueItemId, 2);
    expect(lists(first.send)).toEqual([ids]);
    expect(first.send.mock.calls.filter(([frame]) => frame.type === MSG.YOUTUBE_PLAY)).toHaveLength(
      3,
    );

    // A guest that joined or came back has a connection the list never went to.
    const second = guest('guest-1');
    setState('network.connectedPeers', [first.entry, second.entry]);
    await playTrack(row.queueItemId, 0);
    expect(lists(first.send)).toEqual([ids]);
    expect(lists(second.send)).toEqual([ids]);

    const longer = [...ids, 'fourthVideo'];
    updateSubItemIds('playlist-once', longer, { manifestComplete: true });
    await playTrack(row.queueItemId, 3);
    expect(lists(first.send)).toEqual([ids, longer]);
    expect(lists(second.send)).toEqual([ids, longer]);

    // Coming back to YouTube sends it again.
    setPlaybackIdle();
    await playTrack(row.queueItemId, 0);
    expect(lists(first.send)).toEqual([ids, longer, longer]);
  });

  it('starts the longest YouTube playlist with one message that a data channel can carry', async () => {
    const send = vi.fn();
    const conn = { peer: 'guest-1', open: true, send } as unknown as DataConnection;
    setState('network.connectedPeers', [{ ...makeConnectedPeer('guest-1', false), conn }]);
    setState('player.isFirstTrackLoad', false);
    const row = youtubeItem('Playlist', '00000000000', 'playlist-longest');
    setState('playlist.items', [row]);
    selectIndex(0);
    const ids = Array.from({ length: 5_000 }, (_, index) => String(index).padStart(11, '0'));
    const titles = ids.map((id) => `${'가'.repeat(80)}${id}`);
    updateSubItemIds('playlist-longest', ids, { manifestComplete: true, titles });
    bus.on('youtube:load', () => {});

    await playTrack(row.queueItemId, 0);

    const lists = send.mock.calls
      .map(([frame]) => frame as { type: string; playlistId?: string; ids?: string[] })
      .filter((frame) => frame.playlistId === 'playlist-longest' && 'ids' in frame);
    expect(lists).toHaveLength(1);
    expect(lists[0]!.ids).toHaveLength(5_000);
    expect(new TextEncoder().encode(JSON.stringify(lists[0])).byteLength).toBeLessThan(256 * 1024);
    expect(send).not.toHaveBeenCalledWith(
      expect.objectContaining({ type: MSG.YOUTUBE_SUB_TITLE_UPDATE }),
    );
  });

  it('replays a queued playlist from its stored selected video when no sub-index is supplied', async () => {
    const send = vi.fn();
    const conn = { peer: 'guest-1', open: true, send } as unknown as DataConnection;
    setState('network.connectedPeers', [{ ...makeConnectedPeer('guest-1', false), conn }]);
    setState('player.isFirstTrackLoad', false);
    const playlistItem = {
      ...youtubeItem('Playlist', 'secondVideo', 'playlist-selected'),
      title: 'Playlist',
    };
    setState('playlist.items', [playlistItem]);
    selectIndex(0);
    setState('youtube.subItemsMap', {
      'playlist-selected': {
        ids: ['firstVideo', 'secondVideo'],
        titles: ['First', 'Second'],
        manifestComplete: true,
      },
    });

    const load = vi.fn();
    bus.on('youtube:load', load);
    await playTrack(playlistItem.queueItemId);

    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({
        type: MSG.YOUTUBE_PLAY,
        videoId: 'secondVideo',
        subIndex: 1,
      }),
    );
    expect(load).toHaveBeenCalledWith('secondVideo', null, playlistItem.queueItemId, false, 1);
  });

  it('drops a local-file broadcast parked in the debounce window when switching to YouTube', async () => {
    // A mode switch within the send debounce must cancel the pending local
    // transfer; otherwise guests can receive stale file traffic in YouTube mode.
    vi.useFakeTimers();
    const send = vi.fn();
    const conn = {
      peer: 'guest-1',
      open: true,
      send,
      peerConnection: { connectionState: 'connected' },
      dataChannel: { readyState: 'open', bufferedAmount: 0 },
    } as unknown as DataConnection;
    setState('network.connectedPeers', [
      { ...makeConnectedPeer('guest-1', false), conn, connectionType: 'local' },
    ]);
    setState('player.isFirstTrackLoad', false);
    const file = new File(['abc'], 'local.mp3', { type: 'audio/mpeg' });
    const local = fileItem('local.mp3', file);
    const video = youtubeItem('Video', 'VIDEO_ID_01');
    setState('playlist.items', [local, video]);
    selectIndex(0);
    bus.on('youtube:load', () => {});

    broadcastFileDebounced(file, local.queueItemId, 1, {
      type: MSG.FILE_PREPARE,
      name: 'local.mp3',
      queueItemId: local.queueItemId,
      sessionId: 1,
      mime: 'audio/mpeg',
      size: file.size,
    });

    await playTrack(video.queueItemId);
    await vi.advanceTimersByTimeAsync(301);

    expect(send).not.toHaveBeenCalledWith(expect.objectContaining({ type: MSG.FILE_PREPARE }));
    expect(send).not.toHaveBeenCalledWith(expect.objectContaining({ type: MSG.FILE_START }));
    expect(send).toHaveBeenCalledWith(expect.objectContaining({ type: MSG.YOUTUBE_PLAY }));
  });
});

describe('playTrack explicit file playback intent', () => {
  it.each(
    (['none', 'pause', 'stop'] as const).flatMap((action) =>
      (['fresh', 'preloaded'] as const).map((source) => ({ action, source })),
    ),
  )(
    'honors $action while the selected $source file waits for native decode',
    async ({ action, source }) => {
      vi.useFakeTimers();
      const actualDecode = await vi.importActual<typeof import('../decode.ts')>('../decode.ts');
      decodeMocks.loadAndBroadcastFile.mockImplementation(actualDecode.loadAndBroadcastFile);
      decodeMocks.loadPreloadedTrack.mockImplementation(actualDecode.loadPreloadedTrack);
      vi.spyOn(audioEngine, 'initAudio').mockResolvedValue();
      vi.spyOn(audioEngine, 'getFilePlaybackDestination').mockReturnValue({} as GainNode);
      vi.spyOn(audioContext, 'ensureRunning').mockResolvedValue();
      vi.spyOn(audioContext, 'getCurrentTime').mockReturnValue(100);
      let finishDecode!: (buffer: AudioBuffer) => void;
      const decodeAudioData = vi.fn(
        () =>
          new Promise<AudioBuffer>((resolve) => {
            finishDecode = resolve;
          }),
      );
      const start = vi.fn();
      vi.spyOn(audioContext, 'getAudioContext').mockReturnValue({
        state: 'running',
        currentTime: 100,
        sampleRate: 48_000,
        decodeAudioData,
        createBufferSource: () => ({
          buffer: null,
          connect: vi.fn(),
          disconnect: vi.fn(),
          stop: vi.fn(),
          start,
          onended: null,
        }),
      } as unknown as AudioContext);
      const selected = fileItem(
        'pending.mp3',
        new File(['audio'], 'pending.mp3', { type: 'audio/mpeg' }),
      );
      setCurrentAudioBuffer(null);
      setState('network.appRole', 'host');
      setState('setup.sessionStarted', true);
      setState('player.isFirstTrackLoad', false);
      setState('playlist.items', [selected]);
      if (source === 'preloaded') {
        setState('preload.nextQueueItemId', selected.queueItemId);
        setState('preload.ready', residentFor(selected, selected.file!, 2));
      }
      const selection = playTrack(selected.queueItemId);
      await vi.advanceTimersByTimeAsync(0);
      expect(decodeAudioData).toHaveBeenCalledOnce();
      expect(getState('playback.activity')).toBe('pending');
      if (action === 'pause') transport.pause();
      if (action === 'stop') transport.stopAllMedia({ cancelInFlight: true });
      finishDecode({ duration: 120 } as AudioBuffer);
      await selection;
      await vi.advanceTimersByTimeAsync(300);
      expect(start).toHaveBeenCalledTimes(action === 'none' ? 1 : 0);
      if (action === 'pause') {
        expect(getCurrentAudioBuffer()).not.toBeNull();
        expect(await transport.play(0)).toBe(true);
        expect(start).toHaveBeenCalledOnce();
      }
      transport.stopAllMedia({ cancelInFlight: true, clearBuffer: true });
    },
  );

  it('retires the predecessor announcement when activating a ready preload', async () => {
    vi.useFakeTimers();
    const send = vi.fn();
    const conn = { peer: 'guest-1', open: true, send } as unknown as DataConnection;
    setState('network.connectedPeers', [
      { ...makeConnectedPeer('guest-1', false), conn, connectionType: 'local' },
    ]);
    const oldFile = new File(['old'], 'old.mp3', { type: 'audio/mpeg' });
    const nextFile = new File(['next'], 'next.mp3', { type: 'audio/mpeg' });
    const previous = fileItem(oldFile.name, oldFile);
    const selected = fileItem(nextFile.name, nextFile);
    setState('playlist.items', [previous, selected]);
    selectIndex(0);
    setState('preload.nextQueueItemId', selected.queueItemId);
    setState('preload.ready', residentFor(selected, nextFile, 2));
    broadcastFileDebounced(oldFile, previous.queueItemId, 1, {
      type: MSG.FILE_PREPARE,
      queueItemId: previous.queueItemId,
      name: oldFile.name,
      mime: oldFile.type,
      size: oldFile.size,
      sessionId: 1,
    });

    await playTrack(selected.queueItemId);
    await vi.advanceTimersByTimeAsync(301);
    expect(decodeMocks.loadPreloadedTrack).toHaveBeenCalledOnce();
    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({
        type: MSG.PLAY_PRELOADED,
        queueItemId: selected.queueItemId,
      }),
    );
    expect(send).not.toHaveBeenCalledWith(
      expect.objectContaining({
        type: MSG.FILE_PREPARE,
        queueItemId: previous.queueItemId,
      }),
    );
  });

  it('announces an accepted file selection before its host decode can finish', async () => {
    const send = vi.fn();
    const conn = { peer: 'guest-1', open: true, send } as unknown as DataConnection;
    setState('network.connectedPeers', [
      { ...makeConnectedPeer('guest-1', false), conn, connectionType: 'local' },
    ]);
    const file = new File(['audio'], 'selected.mp3', { type: 'audio/mpeg' });
    const selected = fileItem(file.name, file);
    setState('playlist.items', [selected]);
    let finishDecode!: (loaded: boolean) => void;
    decodeMocks.loadAndBroadcastFile.mockImplementation(
      () =>
        new Promise<boolean>((resolve) => {
          finishDecode = resolve;
        }),
    );

    const selection = playTrack(selected.queueItemId);
    expect(decodeMocks.loadAndBroadcastFile).toHaveBeenCalledOnce();
    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({
        type: MSG.FILE_PREPARE,
        queueItemId: selected.queueItemId,
        name: file.name,
        sessionId: getState('transfer.currentSessionId'),
      }),
    );
    expect(send).not.toHaveBeenCalledWith(expect.objectContaining({ type: MSG.PLAY }));
    expect(send).not.toHaveBeenCalledWith(expect.objectContaining({ type: MSG.FILE_START }));
    finishDecode(false);
    await selection;
  });

  it('retires a parked predecessor announcement while the next file is decoding', async () => {
    vi.useFakeTimers();
    const send = vi.fn();
    const conn = { peer: 'guest-1', open: true, send } as unknown as DataConnection;
    setState('network.connectedPeers', [
      { ...makeConnectedPeer('guest-1', false), conn, connectionType: 'local' },
    ]);
    const oldFile = new File(['old'], 'old.mp3', { type: 'audio/mpeg' });
    const newFile = new File(['new'], 'new.mp3', { type: 'audio/mpeg' });
    const previous = fileItem(oldFile.name, oldFile);
    const selected = fileItem(newFile.name, newFile);
    setState('playlist.items', [previous, selected]);
    selectIndex(0);
    broadcastFileDebounced(oldFile, previous.queueItemId, 1, {
      type: MSG.FILE_PREPARE,
      queueItemId: previous.queueItemId,
      name: oldFile.name,
      mime: oldFile.type,
      size: oldFile.size,
      sessionId: 1,
    });
    let finishDecode!: (loaded: boolean) => void;
    decodeMocks.loadAndBroadcastFile.mockImplementation(
      () =>
        new Promise<boolean>((resolve) => {
          finishDecode = resolve;
        }),
    );

    const selection = playTrack(selected.queueItemId);
    await vi.advanceTimersByTimeAsync(301);
    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({
        type: MSG.FILE_PREPARE,
        queueItemId: selected.queueItemId,
      }),
    );
    expect(send).not.toHaveBeenCalledWith(
      expect.objectContaining({
        type: MSG.FILE_PREPARE,
        queueItemId: previous.queueItemId,
      }),
    );
    finishDecode(false);
    await selection;
  });

  it('keeps an ordinary first file ready for the manual play tap', async () => {
    const file = new File(['audio'], 'first.flac', { type: 'audio/flac' });
    const item = fileItem(file.name, file);
    setState('playlist.items', [item]);
    decodeMocks.loadAndBroadcastFile.mockResolvedValue(true);
    const startSpy = vi
      .spyOn(transport, 'startHostFileAndBroadcastPlay')
      .mockResolvedValueOnce(true);

    await playTrack(item.queueItemId);

    expect(decodeMocks.loadAndBroadcastFile.mock.calls[0]?.[4]).toEqual({
      type: MSG.FILE_PREPARE,
      name: file.name,
      queueItemId: item.queueItemId,
      sessionId: expect.any(Number),
      size: file.size,
      mime: file.type,
    });
    expect(startSpy).not.toHaveBeenCalled();
    expect(getState('player.isFirstTrackLoad')).toBe(false);
  });

  it('starts an explicitly played first file immediately', async () => {
    const file = new File(['audio'], 'first.flac', { type: 'audio/flac' });
    const item = fileItem(file.name, file);
    setState('playlist.items', [item]);
    decodeMocks.loadAndBroadcastFile.mockResolvedValue(true);
    const startSpy = vi
      .spyOn(transport, 'startHostFileAndBroadcastPlay')
      .mockResolvedValueOnce(true);

    await playTrack(item.queueItemId, undefined, { explicitPlaybackIntent: true });

    expect(startSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        time: 0,
        queueItemId: item.queueItemId,
        name: file.name,
      }),
    );
    expect(getState('player.isFirstTrackLoad')).toBe(false);
  });
});

describe('a file added to a room where nothing plays', () => {
  const addFile = async (name: string): Promise<void> => {
    bus.emit('app:files-selected', [new File(['audio'], name, { type: 'audio/mpeg' })]);
    await vi.waitFor(() => {
      const item = getState('playlist.items').at(-1);
      expect(item?.name).toBe(name);
      expect(decodeMocks.loadAndBroadcastFile.mock.calls.at(-1)?.[1]).toBe(item?.queueItemId);
      expect(getState('player.isFirstTrackLoad')).toBe(false);
    });
  };
  let startSpy: MockInstance<typeof transport.startHostFileAndBroadcastPlay>;

  beforeEach(() => {
    setState('network.appRole', 'host');
    setState('network.sessionCode', '123456');
    decodeMocks.loadAndBroadcastFile.mockResolvedValue(true);
    startSpy = vi.spyOn(transport, 'startHostFileAndBroadcastPlay').mockResolvedValue(true);
    initPlaylist();
  });

  it.each(['removed', 'left behind in another playlist'])(
    'waits for Play when the first file was %s before it played',
    async (how) => {
      const toastMessage = mountToastMessage();
      await addFile('first.mp3');
      if (how === 'removed') {
        bus.emit('playlist:remove-tracks', [getState('playlist.items')[0]!.queueItemId]);
      } else {
        expect(switchPlaylist(1)).toBe(true);
      }
      expect(getState('playlist.items')).toHaveLength(0);
      toastMessage.innerText = '';

      await addFile('second.mp3');

      expect(toastMessage.innerText).toBe(t('toast.file_ready'));
      expect(startSpy).not.toHaveBeenCalled();

      // Next still starts its track at once.
      bus.emit('app:files-selected', [new File(['c'], 'third.mp3', { type: 'audio/mpeg' })]);
      expect(getState('playlist.items')).toHaveLength(2);
      playNextTrack();
      await vi.waitFor(() => expect(startSpy).toHaveBeenCalledOnce());
    },
  );

  it('names what was left out in a window and leaves the ready notice to the ready file', async () => {
    vi.mocked(showFilesNotAdded).mockClear();
    const toastMessage = mountToastMessage();
    const image = new File(['i'], 'cover.png', { type: 'image/png' });
    bus.emit('app:files-selected', [new File(['a'], 'first.mp3', { type: 'audio/mpeg' }), image]);
    await vi.waitFor(() => expect(toastMessage.innerText).toBe(t('toast.file_ready')));
    expect(showFilesNotAdded).toHaveBeenCalledExactlyOnceWith([
      { name: 'cover.png', reason: 'unsupported' },
    ]);

    bus.emit('playlist:remove-tracks', [getState('playlist.items')[0]!.queueItemId]);
    bus.emit(
      'app:files-selected',
      Array.from(
        { length: MAX_QUEUE_ITEMS + 2 },
        (_, index) => new File(['a'], `${index}.mp3`, { type: 'audio/mpeg' }),
      ),
    );
    expect(getState('playlist.items')).toHaveLength(MAX_QUEUE_ITEMS);
    expect(toastMessage.innerText).toBe(t('toast.added_tracks', { count: MAX_QUEUE_ITEMS }));
    expect(showFilesNotAdded).toHaveBeenLastCalledWith([
      { name: `${MAX_QUEUE_ITEMS}.mp3`, reason: 'playlistFull' },
      { name: `${MAX_QUEUE_ITEMS + 1}.mp3`, reason: 'playlistFull' },
    ]);
    await vi.waitFor(() => expect(toastMessage.innerText).toBe(t('toast.file_ready')));
    expect(showFilesNotAdded).toHaveBeenCalledTimes(2);
  });

  it.each([
    { played: 'something', demo: false, starts: 1 },
    { played: 'only the demo', demo: true, starts: 0 },
  ])(
    'after $played has played, an added file starts at once $starts times',
    async ({ demo, starts }) => {
      await addFile('first.mp3');
      setState('demo.active', demo);
      setPlaybackFilePlaying();
      setPlaybackIdle();
      setState('demo.active', false);
      bus.emit('playlist:remove-tracks', [getState('playlist.items')[0]!.queueItemId]);

      await addFile('second.mp3');

      await vi.waitFor(() => expect(startSpy).toHaveBeenCalledTimes(starts));
    },
  );
});

describe('remove-track playlist-empty teardown supersedes in-flight loads', () => {
  // Removing the final track during its decode window must advance the load
  // epoch so that a late decode cannot republish or play the deleted track.
  // decode.test.ts covers the corresponding stale-decode checkpoint.
  it('bumps the load epoch when the last track is removed', () => {
    initPlaylist();
    const only = fileItem('only.mp3');
    setState('playlist.items', [only]);
    selectIndex(0);

    const before = getCurrentLoadEpoch();
    bus.emit('playlist:remove-tracks', [only.queueItemId]);

    expect(getState('playlist.items')).toHaveLength(0);
    expect(getState('playlist.currentQueueItemId')).toBeNull();
    expect(getCurrentLoadEpoch()).toBe(before + 1);
  });

  it('does NOT bump the epoch when a non-current track is removed (live load must survive)', () => {
    initPlaylist();
    const a = fileItem('a.mp3');
    const b = fileItem('b.mp3');
    setState('playlist.items', [a, b]);
    selectIndex(0);

    const before = getCurrentLoadEpoch();
    bus.emit('playlist:remove-tracks', [b.queueItemId]);

    expect(getState('playlist.items')).toHaveLength(1);
    expect(getState('playlist.currentQueueItemId')).toBe(a.queueItemId);
    expect(getCurrentLoadEpoch()).toBe(before);
  });
});

describe('atomic batch playlist removal', () => {
  it('normalizes duplicate and unknown IDs into one revision and one snapshot', () => {
    const send = vi.fn();
    const conn = { peer: 'guest-1', open: true, send } as unknown as DataConnection;
    setState('network.connectedPeers', [{ ...makeConnectedPeer('guest-1', false), conn }]);
    const a = fileItem('a.mp3');
    const b = fileItem('b.mp3');
    const c = fileItem('c.mp3');
    const d = fileItem('d.mp3');
    const unknown = nextQueueItemId();
    setState('playlist.items', [a, b, c, d]);
    setState('playlist.currentQueueItemId', b.queueItemId);
    setState('playlist.revision', 12);
    initPlaylist();

    bus.emit('playlist:remove-tracks', [a.queueItemId, c.queueItemId, a.queueItemId, unknown]);

    expect(getState('playlist.items')).toEqual([b, d]);
    expect(getState('playlist.currentQueueItemId')).toBe(b.queueItemId);
    expect(getState('playlist.revision')).toBe(13);
    const snapshots = send.mock.calls
      .map(([message]) => message as { type?: string; revision?: number })
      .filter((message) => message.type === MSG.PLAYLIST_UPDATE);
    expect(snapshots).toEqual([expect.objectContaining({ revision: 13 })]);
  });

  it('skips every selected successor and then falls back to the nearest survivor', () => {
    const a = fileItem('a.mp3');
    const b = fileItem('b.mp3');
    const c = fileItem('c.mp3');
    const d = fileItem('d.mp3');
    const e = fileItem('e.mp3');
    setState('playlist.items', [a, b, c, d, e]);
    setState('playlist.currentQueueItemId', b.queueItemId);
    initPlaylist();

    bus.emit('playlist:remove-tracks', [b.queueItemId, c.queueItemId, d.queueItemId]);
    expect(getState('playlist.items')).toEqual([a, e]);
    expect(getState('playlist.currentQueueItemId')).toBe(e.queueItemId);

    bus.emit('playlist:remove-tracks', [e.queueItemId]);
    expect(getState('playlist.items')).toEqual([a]);
    expect(getState('playlist.currentQueueItemId')).toBe(a.queueItemId);
  });

  it('cleans selected asynchronous owners and invalidates stale peer preload caches', () => {
    const a = fileItem('a.mp3');
    const b = fileItem('b.mp3');
    const c = fileItem('c.mp3');
    const peer = makeConnectedPeer('guest-1', false);
    peer.preloadedQueueItemIds = new Set([a.queueItemId, b.queueItemId, c.queueItemId]);
    setState('network.connectedPeers', [peer]);
    setState('playlist.items', [a, b, c]);
    setState('playlist.currentQueueItemId', a.queueItemId);
    setState('preload.nextQueueItemId', b.queueItemId);
    setState('preload.activeTarget', {
      queueItemId: b.queueItemId,
      indexHint: 1,
      name: b.name,
      sessionId: 9,
    });
    setState('playback.pendingRecoveryTarget', {
      queueItemId: c.queueItemId,
      indexHint: 2,
      name: c.name,
    });
    setState('recovery.pending', true);
    initPlaylist();

    bus.emit('playlist:remove-tracks', [b.queueItemId, c.queueItemId]);

    expect(getState('preload.nextQueueItemId')).toBeNull();
    expect(getState('preload.activeTarget')).toBeNull();
    expect(getState('playback.pendingRecoveryTarget')).toBeNull();
    expect(getState('recovery.pending')).toBe(false);
    expect([...getState('network.connectedPeers')[0]!.preloadedQueueItemIds]).toEqual([]);
  });

  it('ignores batch removal attempts from a guest', () => {
    const a = fileItem('a.mp3');
    const b = fileItem('b.mp3');
    setState('playlist.items', [a, b]);
    setState('playlist.currentQueueItemId', a.queueItemId);
    setState('network.hostConn', makeConnection('host'));
    initPlaylist();

    bus.emit('playlist:remove-tracks', [a.queueItemId, b.queueItemId]);

    expect(getState('playlist.items')).toEqual([a, b]);
    expect(getState('playlist.revision')).toBe(0);
  });

  it('tears down a multi-item queue once when every item is selected', () => {
    const a = fileItem('a.mp3');
    const b = fileItem('b.mp3');
    const c = fileItem('c.mp3');
    setState('playlist.items', [a, b, c]);
    setState('playlist.currentQueueItemId', b.queueItemId);
    setState('playlist.revision', 4);
    initPlaylist();
    const beforeEpoch = getCurrentLoadEpoch();

    bus.emit('playlist:remove-tracks', [a.queueItemId, b.queueItemId, c.queueItemId]);

    expect(getState('playlist.items')).toEqual([]);
    expect(getState('playlist.currentQueueItemId')).toBeNull();
    expect(getState('playlist.revision')).toBe(5);
    expect(getCurrentLoadEpoch()).toBe(beforeEpoch + 1);
  });

  it('chooses the first live successor after the removed set in shuffle order', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.99);
    const a = fileItem('a.mp3');
    const b = fileItem('b.mp3');
    const c = fileItem('c.mp3');
    const d = fileItem('d.mp3');
    setState('playlist.items', [a, b, c, d]);
    setShuffle(true, false);
    setState('playlist.currentQueueItemId', b.queueItemId);
    initPlaylist();

    bus.emit('playlist:remove-tracks', [b.queueItemId, c.queueItemId]);

    expect(getState('playlist.items')).toEqual([a, d]);
    expect(getState('playlist.currentQueueItemId')).toBe(d.queueItemId);
  });

  it('leaves YouTube mode once when a selected current video promotes a file', () => {
    const current = youtubeItem('Video', 'VIDEO_ID_01');
    const successor = fileItem('next.mp3');
    const extra = fileItem('extra.mp3');
    setState('playlist.items', [current, successor, extra]);
    setState('playlist.currentQueueItemId', current.queueItemId);
    initPlaylist();
    const stopYouTube = vi.fn();
    bus.on('youtube:stop-mode', stopYouTube);

    bus.emit('playlist:remove-tracks', [current.queueItemId, extra.queueItemId]);

    expect(getState('playlist.items')).toEqual([successor]);
    expect(getState('playlist.currentQueueItemId')).toBe(successor.queueItemId);
    expect(stopYouTube).toHaveBeenCalledTimes(1);
  });

  it('publishes a new occurrence when removing the playing row selects the same YouTube video', () => {
    const current = youtubeItem('First occurrence', 'SAME_VIDEO_1');
    const successor = youtubeItem('Second occurrence', 'SAME_VIDEO_1');
    const send = vi.fn();
    const conn = { peer: 'guest-1', open: true, send } as unknown as DataConnection;
    setState('network.connectedPeers', [{ ...makeConnectedPeer('guest-1', false), conn }]);
    setState('playlist.items', [current, successor]);
    setState('playlist.currentQueueItemId', current.queueItemId);
    setState('player.isFirstTrackLoad', false);
    setPlaybackYouTubePlaying();
    setPlaybackTrackMeta(current);
    setYouTubePlayer({
      getPlayerState: () => 1,
      getVideoData: () => ({ video_id: 'SAME_VIDEO_1' }),
    } as never);
    const prepareRestart = vi
      .spyOn(youtubeIframe, 'prepareSameVideoOccurrenceRestart')
      .mockReturnValue(true);
    const handoff = vi
      .spyOn(youtubeIframe, 'handoffSameVideoOccurrenceRestart')
      .mockReturnValue(true);
    initPlaylist();

    bus.emit('playlist:remove-tracks', [current.queueItemId]);

    expect(getState('playlist.currentQueueItemId')).toBe(successor.queueItemId);
    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({
        type: MSG.YOUTUBE_PLAY,
        queueItemId: successor.queueItemId,
        videoId: 'SAME_VIDEO_1',
        autoplay: false,
      }),
    );
    expect(prepareRestart).toHaveBeenCalledWith(successor.queueItemId, 'SAME_VIDEO_1');
    expect(handoff).toHaveBeenCalledWith(successor.queueItemId, 'SAME_VIDEO_1');
    expect(getPendingAutoSyncOnReady()).toBe(true);
    setReadyYouTubePlayer('SAME_VIDEO_1');
    expect(consumePendingAutoSyncOnReady()).toMatchObject({
      isTrackTransition: true,
      zeroStart: true,
      targetTime: 0,
      videoId: 'SAME_VIDEO_1',
      skipSeek: false,
    });
  });
});

describe('removing the current track without a Play command', () => {
  function pausedRoom(
    items: PlaylistItem[],
    currentIndex = 0,
  ): { send: ReturnType<typeof vi.fn>; startSpy: ReturnType<typeof vi.spyOn> } {
    const send = vi.fn();
    const conn = { peer: 'guest-1', open: true, send } as unknown as DataConnection;
    setState('network.connectedPeers', [{ ...makeConnectedPeer('guest-1', false), conn }]);
    setState('playlist.items', items);
    setState('playlist.currentQueueItemId', items[currentIndex]?.queueItemId ?? null);
    setState('player.isFirstTrackLoad', false);
    const startSpy = vi.spyOn(transport, 'startHostFileAndBroadcastPlay').mockResolvedValue(true);
    decodeMocks.loadAndBroadcastFile.mockResolvedValue(true);
    decodeMocks.loadPreloadedTrack.mockResolvedValue(true);
    initPlaylist();
    return { send, startSpy };
  }

  const audioFile = (name: string) => new File([name], name, { type: 'audio/mpeg' });
  const track = (name: string) => fileItem(name, audioFile(name));

  it.each(['paused', 'never played'] as const)(
    'loads the next file for a room that is %s and leaves it paused',
    async (room) => {
      const a = track('a.mp3');
      const b = track('b.mp3');
      const { startSpy } = pausedRoom([a, b]);
      if (room === 'paused') setPlaybackFilePaused();
      const switchTab = vi.fn();
      bus.on('ui:switch-tab', switchTab);

      bus.emit('playlist:remove-tracks', [a.queueItemId]);
      await vi.waitFor(() =>
        expect(decodeMocks.loadAndBroadcastFile).toHaveBeenCalledWith(
          b.file,
          b.queueItemId,
          expect.any(Number),
          expect.any(Number),
          expect.objectContaining({ type: MSG.FILE_PREPARE, queueItemId: b.queueItemId }),
        ),
      );
      await Promise.resolve();

      expect(getState('playlist.currentQueueItemId')).toBe(b.queueItemId);
      expect(startSpy).not.toHaveBeenCalled();
      expect(switchTab).not.toHaveBeenCalled();
    },
  );

  it('goes on with the next file while the room plays', async () => {
    const a = track('a.mp3');
    const b = track('b.mp3');
    const { startSpy } = pausedRoom([a, b]);
    setPlaybackFilePlaying();

    bus.emit('playlist:remove-tracks', [a.queueItemId]);

    await vi.waitFor(() =>
      expect(startSpy).toHaveBeenCalledWith(
        expect.objectContaining({ time: 0, queueItemId: b.queueItemId }),
      ),
    );
  });

  it('goes on after a removal between the end of a track and the next one', async () => {
    const a = track('a.mp3');
    const b = track('b.mp3');
    const { startSpy } = pausedRoom([a, b]);
    setPlaybackFilePlaying();
    bus.emit('player:ended');
    setPlaybackIdle();

    bus.emit('playlist:remove-tracks', [a.queueItemId]);

    await vi.waitFor(() =>
      expect(startSpy).toHaveBeenCalledWith(
        expect.objectContaining({ queueItemId: b.queueItemId }),
      ),
    );
  });

  it('activates a ready preload for a paused room without starting it', async () => {
    const a = track('a.mp3');
    const b = track('b.mp3');
    const { send, startSpy } = pausedRoom([a, b]);
    setPlaybackFilePaused();
    const ready = residentFor(b, b.file!, 12);
    setState('preload.nextQueueItemId', b.queueItemId);
    setState('preload.activeTarget', ready);
    setState('preload.ready', ready);

    bus.emit('playlist:remove-tracks', [a.queueItemId]);
    await vi.waitFor(() =>
      expect(decodeMocks.loadPreloadedTrack).toHaveBeenCalledWith(
        b.queueItemId,
        getCurrentLoadEpoch(),
      ),
    );
    await Promise.resolve();
    await Promise.resolve();

    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({ type: MSG.PLAY_PRELOADED, queueItemId: b.queueItemId }),
    );
    expect(startSpy).not.toHaveBeenCalled();
  });

  it.each([
    ['a chosen track that is still loading', true],
    ['a paused successor that is still loading', false],
  ])('keeps the intent of %s', async (_name, starts) => {
    const a = track('a.mp3');
    const b = track('b.mp3');
    const c = track('c.mp3');
    const { startSpy } = pausedRoom([a, b, c]);
    setPlaybackFilePaused();
    decodeMocks.loadAndBroadcastFile.mockImplementationOnce(() => {
      transition({
        type: 'FILE_PREPARE',
        variant: 'preload-match',
        queueItemId: b.queueItemId,
        name: b.name,
      });
      return new Promise<boolean>(() => undefined);
    });
    if (starts) playTrack(b.queueItemId).catch(() => undefined);
    else bus.emit('playlist:remove-tracks', [a.queueItemId]);
    await Promise.resolve();
    expect(getState('playlist.currentQueueItemId')).toBe(b.queueItemId);

    bus.emit('playlist:remove-tracks', [b.queueItemId]);
    await vi.waitFor(() =>
      expect(decodeMocks.loadAndBroadcastFile).toHaveBeenLastCalledWith(
        c.file,
        c.queueItemId,
        expect.any(Number),
        expect.any(Number),
        expect.anything(),
      ),
    );
    await Promise.resolve();
    await Promise.resolve();

    expect(startSpy).toHaveBeenCalledTimes(starts ? 1 : 0);
  });

  it('tells an administrator whose Play comes while the paused successor is still loading', async () => {
    const a = track('a.mp3');
    const b = track('b.mp3');
    const { startSpy } = pausedRoom([a, b]);
    const operator = { peer: 'operator-1', open: true, send: vi.fn() } as unknown as DataConnection;
    setState('network.appRole', 'host');
    setState('network.activeHostConnByPeerId', new Map([[operator.peer, operator]]));
    setState('network.connectedPeers', [
      { ...makeConnectedPeer(operator.peer, true), conn: operator },
    ]);
    initPlayback();
    setPlaybackFilePaused();
    let finishLoad!: (loaded: boolean) => void;
    decodeMocks.loadAndBroadcastFile.mockImplementationOnce(() => {
      transition({
        type: 'FILE_PREPARE',
        variant: 'preload-match',
        queueItemId: b.queueItemId,
        name: b.name,
      });
      return new Promise<boolean>((resolve) => {
        finishLoad = resolve;
      });
    });
    const play = () =>
      handleData({ type: MSG.REQUEST_PLAY, time: 0, queueItemId: b.queueItemId }, operator);

    bus.emit('playlist:remove-tracks', [a.queueItemId]);
    await Promise.resolve();
    await play();
    expect(operator.send).toHaveBeenLastCalledWith({
      type: MSG.OPERATOR_TOAST,
      i18nKey: 'toast.sync_not_ready',
    });

    setState('files.current', residentFor(b, b.file!));
    setCurrentAudioBuffer({ duration: 120 } as AudioBuffer);
    setState('playback.lifecycle', PLAYBACK_STATE.READY);
    finishLoad(true);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(startSpy).not.toHaveBeenCalled();
    await play();
    expect(startSpy).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ queueItemId: b.queueItemId, requestedBy: operator }),
    );
  });

  it('stays paused on the track after a successor that cannot be decoded', async () => {
    vi.useFakeTimers();
    const [a, b, c] = [track('a.mp3'), track('b.mp3'), track('c.mp3')];
    const { startSpy } = pausedRoom([a, b, c]);
    const actualDecode = await vi.importActual<typeof import('../decode.ts')>('../decode.ts');
    decodeMocks.loadAndBroadcastFile.mockImplementationOnce(actualDecode.loadAndBroadcastFile);
    vi.spyOn(audioEngine, 'initAudio').mockResolvedValue();
    vi.spyOn(audioContext, 'getAudioContext').mockReturnValue({
      state: 'running',
      currentTime: 100,
      sampleRate: 48_000,
      decodeAudioData: vi.fn().mockRejectedValue(new Error('Unsupported codec')),
    } as unknown as AudioContext);
    setPlaybackFilePaused();

    bus.emit('playlist:remove-tracks', [a.queueItemId]);
    await vi.advanceTimersByTimeAsync(700);
    await vi.waitFor(() => expect(getState('playlist.currentQueueItemId')).toBe(c.queueItemId));
    await vi.advanceTimersByTimeAsync(0);

    expect(decodeMocks.loadAndBroadcastFile).toHaveBeenCalledTimes(2);
    expect(startSpy).not.toHaveBeenCalled();
  });

  it.each([
    ['cued but never played', false],
    ['playing', true],
  ])('hands a video over from a video that is %s', (_name, starts) => {
    const a = youtubeItem('Video A', 'VIDEO_ID_0A');
    const b = youtubeItem('Video B', 'VIDEO_ID_0B');
    pausedRoom([a, b]);
    // A cued video keeps reporting the playing activity of its load.
    setPlaybackYouTubePlaying();
    setPlaybackTrackMeta(a);
    setYouTubePlayer({
      getPlayerState: () => (starts ? 1 : 5),
      getVideoData: () => ({ video_id: 'VIDEO_ID_0A' }),
    } as never);
    const restore = vi.fn();
    bus.on('youtube:restore-room-playback', restore);
    const stop = vi.fn();
    bus.on('youtube:stop-mode', stop);

    bus.emit('playlist:remove-tracks', [a.queueItemId]);

    expect(getState('playlist.currentQueueItemId')).toBe(b.queueItemId);
    expect(getPendingAutoSyncOnReady()).toBe(starts);
    if (starts) {
      expect(restore).not.toHaveBeenCalled();
    } else {
      // The resident player takes the next video without being torn down.
      expect(stop).not.toHaveBeenCalled();
      expect(restore).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({
          videoId: 'VIDEO_ID_0B',
          queueItemId: b.queueItemId,
          autoplay: false,
          positionSeconds: 0,
        }),
      );
    }
  });

  it('goes on while the start of the removed video is still being prepared', () => {
    const a = youtubeItem('Video A', 'VIDEO_ID_0A');
    const b = youtubeItem('Video B', 'VIDEO_ID_0B');
    pausedRoom([a, b]);
    // The muted warm-up of a start pauses the player before it plays aloud.
    setPlaybackYouTubePaused();
    vi.spyOn(startOwnership, 'isYouTubeStartTimelineHeld').mockReturnValue(true);
    const restore = vi.fn();
    bus.on('youtube:restore-room-playback', restore);

    bus.emit('playlist:remove-tracks', [a.queueItemId]);

    expect(restore).not.toHaveBeenCalled();
    expect(getPendingAutoSyncOnReady()).toBe(true);
  });

  it('stops the resident player when the next row is the same video', () => {
    const a = youtubeItem('First occurrence', 'SAME_VIDEO_1');
    const b = youtubeItem('Second occurrence', 'SAME_VIDEO_1');
    pausedRoom([a, b]);
    setPlaybackYouTubePlaying();
    setYouTubePlayer({
      getPlayerState: () => 2,
      getVideoData: () => ({ video_id: 'SAME_VIDEO_1' }),
    } as never);
    const order: string[] = [];
    bus.on('youtube:stop-mode', () => void order.push('stop'));
    bus.on('youtube:restore-room-playback', () => void order.push('restore'));

    bus.emit('playlist:remove-tracks', [a.queueItemId]);

    expect(order).toEqual(['stop', 'restore']);
  });

  it.each([
    [1, true],
    [2, false],
  ] as const)('reads a video that waits for its player with target state %i', (state, starts) => {
    const a = youtubeItem('Video A', 'VIDEO_ID_0A');
    const b = youtubeItem('Video B', 'VIDEO_ID_0B');
    pausedRoom([a, b]);
    setPlaybackYouTubePlaying();
    setPendingAutoSyncOnReady(true, { videoId: 'VIDEO_ID_0A', state });
    const restore = vi.fn();
    bus.on('youtube:restore-room-playback', restore);

    bus.emit('playlist:remove-tracks', [a.queueItemId]);

    expect(restore).toHaveBeenCalledTimes(starts ? 0 : 1);
  });
});

describe('removing the last track of a shuffled pass', () => {
  function shuffledRoom(repeatMode: 0 | 1 | 2): PlaylistItem[] {
    const items = [fileItem('a.mp3'), fileItem('b.mp3'), fileItem('c.mp3')];
    setState('playlist.items', items);
    applyPlaylistQueueModeState({
      repeatMode,
      shuffleEnabled: true,
      shuffleOrder: [items[2]!, items[0]!, items[1]!].map((item) => item.queueItemId),
    });
    setState('playlist.currentQueueItemId', items[1]!.queueItemId);
    setPlaybackFilePlaying();
    initPlaylist();
    return items;
  }

  it.each([0, 2] as const)('ends the playlist with repeat mode %i', (repeatMode) => {
    const send = vi.fn();
    const conn = { peer: 'guest-1', open: true, send } as unknown as DataConnection;
    setState('network.connectedPeers', [{ ...makeConnectedPeer('guest-1', false), conn }]);
    const toast = mountToastMessage();
    const [a, b, c] = shuffledRoom(repeatMode);

    bus.emit('playlist:remove-tracks', [b!.queueItemId]);

    expect(getState('playlist.items')).toEqual([a, c]);
    expect(getState('playlist.currentQueueItemId')).toBeNull();
    expect(getState('playback.activity')).toBe('idle');
    const types = send.mock.calls.map(([message]) => message as Record<string, unknown>);
    expect(types).toContainEqual(
      expect.objectContaining({ type: MSG.PLAYLIST_UPDATE, currentQueueItemId: null }),
    );
    expect(types.at(-1)).toMatchObject({ type: MSG.PAUSE, endOfPlaylist: true });
    expect(toast.innerText).toBe(t('toast.playlist_ended'));
    // The next Play starts at the front of the same order.
    expect(getShuffleStartQueueItemId()).toBe(c!.queueItemId);
  });

  it('does not start the removed track when it was still loading', async () => {
    const [, b] = shuffledRoom(0);
    b!.file = new File(['b'], 'b.mp3', { type: 'audio/mpeg' });
    setState('player.isFirstTrackLoad', false);
    const startSpy = vi.spyOn(transport, 'startHostFileAndBroadcastPlay').mockResolvedValue(true);
    let finishLoad!: (loaded: boolean) => void;
    decodeMocks.loadAndBroadcastFile.mockReturnValueOnce(
      new Promise<boolean>((resolve) => {
        finishLoad = resolve;
      }),
    );
    const loading = playTrack(b!.queueItemId);
    await Promise.resolve();

    bus.emit('playlist:remove-tracks', [b!.queueItemId]);
    finishLoad(true);
    await loading;

    expect(getState('playlist.currentQueueItemId')).toBeNull();
    const starts = startSpy.mock.calls.filter(([request]) => request.shouldApply?.() !== false);
    expect(starts).toEqual([]);
  });

  it('starts the pass again with repeat-all', () => {
    const [, b, c] = shuffledRoom(1);
    bus.emit('playlist:remove-tracks', [b!.queueItemId]);
    expect(getState('playlist.currentQueueItemId')).toBe(c!.queueItemId);
  });
});

describe('guest queue authority bootstrap', () => {
  function setupGuestConnection(peer: string): DataConnection {
    const conn = { peer, open: true, send: vi.fn() } as unknown as DataConnection;
    setState('network.appRole', 'guest');
    setState('network.hostConn', conn);
    initPlaylist();
    return conn;
  }

  it('accepts an empty revision-zero baseline from a new connection and clears old media owners', async () => {
    const oldFile = new File(['old'], 'old.mp3', { type: 'audio/mpeg' });
    const old = fileItem('old.mp3', oldFile);
    const resident = residentFor(old, oldFile, 91);
    setState('playlist.items', [old]);
    setState('playlist.currentQueueItemId', old.queueItemId);
    setState('playlist.revision', 27);
    setState('transfer.localSessionId', 92);
    setState('transfer.currentSessionId', 92);
    setState('files.current', resident);
    setState('preload.nextQueueItemId', old.queueItemId);
    setState('preload.activeTarget', resident);
    setState('preload.ready', resident);
    setState('transfer.meta', {
      name: old.name,
      type: oldFile.type,
      queueItemId: old.queueItemId,
      indexHint: 0,
      size: oldFile.size,
      mime: oldFile.type,
      sessionId: resident.sessionId,
      total: 1,
    });
    setState('preload.sessionId', 92);
    setState(
      'preload.sessionState',
      new Map([
        [
          92,
          {
            skipped: false,
            progress: 1,
            total: 1,
            name: old.name,
            queueItemId: old.queueItemId,
            indexHint: 0,
            size: oldFile.size,
            mime: oldFile.type,
            nextExpectedChunk: 1,
            finalized: true,
          },
        ],
      ]),
    );
    setState('preload.ackSent', new Map([[old.queueItemId, 92]]));
    setState('recovery.pending', true);
    setState('recovery.retryCount', 3);
    setState('playback.pendingRecoveryTarget', {
      queueItemId: old.queueItemId,
      indexHint: 0,
      name: old.name,
    });
    const conn = setupGuestConnection('host-rebaseline-empty');

    await handleData(
      {
        type: MSG.PLAYLIST_UPDATE,
        list: [],
        revision: 0,
        currentQueueItemId: null,
        bootstrap: true,
      },
      conn,
    );

    expect(getState('playlist.items')).toEqual([]);
    expect(getState('playlist.currentQueueItemId')).toBeNull();
    expect(getState('playlist.revision')).toBe(0);
    expect(getState('files.current')).toBeNull();
    expect(getState('preload.ready')).toBeNull();
    expect(getState('preload.activeTarget')).toBeNull();
    expect(getState('transfer.meta')).toBeNull();
    expect(getState('transfer.localSessionId')).toBe(0);
    expect(getState('transfer.currentSessionId')).toBe(0);
    expect(getState('preload.sessionId')).toBe(0);
    expect(getState('preload.sessionState').size).toBe(0);
    expect(getState('preload.ackSent').size).toBe(0);
    expect(getState('recovery.pending')).toBe(false);
    expect(getState('recovery.retryCount')).toBe(0);
    expect(getState('playback.pendingRecoveryTarget')).toBeNull();
  });

  it('clears an identical-looking new authority, then preserves its duplicate replay', async () => {
    const file = new File(['same'], 'same.mp3', { type: 'audio/mpeg' });
    const item = fileItem('same.mp3', file);
    const resident = residentFor(item, file, 92);
    setState('playlist.items', [item]);
    setState('playlist.currentQueueItemId', item.queueItemId);
    setState('playlist.revision', 4);
    setState('files.current', resident);
    setState('preload.nextQueueItemId', item.queueItemId);
    setState('preload.activeTarget', resident);
    setState('preload.ready', resident);
    const conn = setupGuestConnection('host-identical');
    const frame = {
      type: MSG.PLAYLIST_UPDATE,
      list: [wireItem(item)],
      revision: 4,
      currentQueueItemId: item.queueItemId,
      bootstrap: true as const,
    };
    const warn = vi.spyOn(log, 'warn');

    await handleData(frame, conn);
    expect(getState('playlist.items')[0]).not.toBe(item);
    expect(getState('files.current')).toBeNull();
    expect(getState('preload.ready')).toBeNull();

    setState('files.current', resident);
    setState('preload.nextQueueItemId', item.queueItemId);
    setState('preload.activeTarget', resident);
    setState('preload.ready', resident);
    await handleData(
      {
        type: MSG.PLAYLIST_UPDATE,
        list: [wireItem(item)],
        revision: 4,
        currentQueueItemId: item.queueItemId,
      },
      conn,
    );

    expect(getState('files.current')).toBe(resident);
    expect(getState('preload.ready')).toBe(resident);
    expect(warn).not.toHaveBeenCalled();
  });

  it('drops removed current media as soon as a non-empty successor snapshot arrives', async () => {
    const oldFile = new File(['old'], 'old.mp3', { type: 'audio/mpeg' });
    const old = fileItem('old.mp3', oldFile);
    const successor = fileItem('next.mp3');
    const conn = setupGuestConnection('host-current-removal');

    await handleData(
      {
        type: MSG.PLAYLIST_UPDATE,
        list: [wireItem(old), wireItem(successor)],
        revision: 0,
        currentQueueItemId: old.queueItemId,
        bootstrap: true,
      },
      conn,
    );

    setState('files.current', residentFor(old, oldFile, 101));
    setCurrentAudioBuffer({} as AudioBuffer);
    setState('transfer.meta', {
      name: old.name,
      type: oldFile.type,
      queueItemId: old.queueItemId,
      indexHint: 0,
      size: oldFile.size,
      mime: oldFile.type,
      sessionId: 101,
      total: 1,
    });
    const successorPreload = {
      queueItemId: successor.queueItemId,
      indexHint: 1,
      name: successor.name,
      sessionId: 102,
    };
    setState('preload.nextQueueItemId', successor.queueItemId);
    setState('preload.activeTarget', successorPreload);
    setState('preload.isPreloading', true);

    await handleData(
      {
        type: MSG.PLAYLIST_UPDATE,
        list: [wireItem(successor)],
        revision: 1,
        currentQueueItemId: successor.queueItemId,
      },
      conn,
    );

    expect(getState('playlist.currentQueueItemId')).toBe(successor.queueItemId);
    expect(getState('files.current')).toBeNull();
    expect(getState('transfer.meta')).toBeNull();
    expect(getCurrentAudioBuffer()).toBeNull();
    expect(getState('preload.nextQueueItemId')).toBe(successor.queueItemId);
    expect(getState('preload.activeTarget')).toEqual(successorPreload);
    expect(getState('preload.isPreloading')).toBe(true);
  });

  it('allows one rebaseline per connection and opens a fresh gate for a replacement connection', async () => {
    const item = fileItem('new.mp3');
    const conn = setupGuestConnection('host-one-shot');

    // A regular update cannot establish authority or consume the bootstrap gate.
    await handleData(
      {
        type: MSG.PLAYLIST_UPDATE,
        list: [wireItem(item)],
        revision: 5,
        currentQueueItemId: item.queueItemId,
      },
      conn,
    );
    expect(getState('playlist.items')).toEqual([]);
    expect(getState('playlist.revision')).toBe(0);

    await handleData(
      {
        type: MSG.PLAYLIST_UPDATE,
        list: [],
        revision: 0,
        currentQueueItemId: null,
        bootstrap: true,
      },
      conn,
    );
    await handleData(
      {
        type: MSG.PLAYLIST_UPDATE,
        list: [wireItem(item)],
        revision: 5,
        currentQueueItemId: item.queueItemId,
      },
      conn,
    );
    await handleData(
      {
        type: MSG.PLAYLIST_UPDATE,
        list: [],
        revision: 0,
        currentQueueItemId: null,
        bootstrap: true,
      },
      conn,
    );

    // The bootstrap marker itself is one-shot; even a higher revision cannot
    // turn it into a second rebaseline on this connection.
    await handleData(
      {
        type: MSG.PLAYLIST_UPDATE,
        list: [],
        revision: 6,
        currentQueueItemId: null,
        bootstrap: true,
      },
      conn,
    );

    expect(getState('playlist.items')).toEqual([wireItem(item)]);
    expect(getState('playlist.currentQueueItemId')).toBe(item.queueItemId);
    expect(getState('playlist.revision')).toBe(5);

    const replacement = {
      peer: 'host-one-shot-replacement',
      open: true,
      send: vi.fn(),
    } as unknown as DataConnection;
    setState('network.hostConn', replacement);
    await handleData(
      {
        type: MSG.PLAYLIST_UPDATE,
        list: [],
        revision: 0,
        currentQueueItemId: null,
        bootstrap: true,
      },
      replacement,
    );

    expect(getState('playlist.items')).toEqual([]);
    expect(getState('playlist.currentQueueItemId')).toBeNull();
    expect(getState('playlist.revision')).toBe(0);
  });

  it('does not consume the bootstrap gate for a malformed baseline', async () => {
    const item = fileItem('valid-after-malformed.mp3');
    const conn = setupGuestConnection('host-malformed-first');
    const warn = vi.spyOn(log, 'warn');

    await handleData(
      {
        type: MSG.PLAYLIST_UPDATE,
        list: [wireItem(item), wireItem(item)],
        revision: 1,
        currentQueueItemId: item.queueItemId,
        bootstrap: true,
      },
      conn,
    );
    expect(warn).toHaveBeenCalledWith(
      '[Protocol] Invalid payload for playlist-update',
      expect.any(Array),
    );

    await handleData(
      {
        type: MSG.PLAYLIST_UPDATE,
        list: [wireItem(item)],
        revision: 0,
        currentQueueItemId: item.queueItemId,
        bootstrap: true,
      },
      conn,
    );
    expect(getState('playlist.items')).toEqual([wireItem(item)]);
    expect(getState('playlist.currentQueueItemId')).toBe(item.queueItemId);
    expect(getState('playlist.revision')).toBe(0);
  });

  it('warns for equal-revision conflicts and malformed snapshots, but only debugs stale ones', async () => {
    const current = fileItem('current.mp3');
    const conflict = fileItem('conflict.mp3');
    const conn = setupGuestConnection('host-classification');
    const warn = vi.spyOn(log, 'warn');
    const debug = vi.spyOn(log, 'debug');

    await handleData(
      {
        type: MSG.PLAYLIST_UPDATE,
        list: [wireItem(current)],
        revision: 3,
        currentQueueItemId: current.queueItemId,
        bootstrap: true,
      },
      conn,
    );
    warn.mockClear();
    debug.mockClear();

    await handleData(
      {
        type: MSG.PLAYLIST_UPDATE,
        list: [wireItem(conflict)],
        revision: 3,
        currentQueueItemId: conflict.queueItemId,
      },
      conn,
    );
    expect(warn).toHaveBeenCalledWith(
      '[Playlist] Rejected conflicting playlist snapshot at equal revision',
    );

    warn.mockClear();
    await handleData(
      {
        type: MSG.PLAYLIST_UPDATE,
        list: [wireItem(current), wireItem(current)],
        revision: 4,
        currentQueueItemId: current.queueItemId,
      },
      conn,
    );
    expect(warn).toHaveBeenCalledWith(
      '[Protocol] Invalid payload for playlist-update',
      expect.any(Array),
    );

    warn.mockClear();
    await handleData(
      {
        type: MSG.PLAYLIST_UPDATE,
        list: [],
        revision: 2,
        currentQueueItemId: null,
      },
      conn,
    );
    expect(warn).not.toHaveBeenCalled();
    expect(debug).toHaveBeenCalledWith('[Playlist] Ignored stale playlist snapshot');
    expect(getState('playlist.revision')).toBe(3);
  });
});

describe('late-join playlist bootstrap', () => {
  it('marks repeat and shuffle mode frames as bootstrap so guests do not toast', () => {
    const send = vi.fn();
    const acknowledge = vi.fn();
    const conn = { peer: 'guest-1', open: true, send } as unknown as DataConnection;
    initPlaylist();
    setState('playlist.repeatMode', 2);
    setState('playlist.isShuffle', false);
    const a = fileItem('a.mp3');
    const b = fileItem('b.mp3');
    setState('playlist.items', [a, b]);
    selectIndex(1);

    bus.emit(
      'network:peer-bootstrap',
      conn,
      (frame) => {
        send(frame);
        return true;
      },
      acknowledge,
    );

    expect(send.mock.calls.slice(0, 3).map(([message]) => message.type)).toEqual([
      MSG.PLAYLIST_UPDATE,
      MSG.REPEAT_MODE,
      MSG.SHUFFLE_MODE,
    ]);
    expect(send).toHaveBeenCalledWith({ type: MSG.REPEAT_MODE, value: 2, _bootstrap: true });
    expect(send).toHaveBeenCalledWith({
      type: MSG.SHUFFLE_MODE,
      value: false,
      _bootstrap: true,
    });
    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({
        type: MSG.PLAYLIST_UPDATE,
        bootstrap: true,
        revision: 0,
        currentQueueItemId: b.queueItemId,
        list: [
          expect.objectContaining({ queueItemId: a.queueItemId }),
          expect.objectContaining({ queueItemId: b.queueItemId }),
        ],
      }),
    );
    expect(acknowledge).toHaveBeenCalledTimes(1);
    expect(acknowledge).toHaveBeenCalledWith(true);
  });

  it('fails the host bootstrap synchronously at the first unsent frame', () => {
    const conn = { peer: 'guest-1', open: true, send: vi.fn() } as unknown as DataConnection;
    const send = vi.fn().mockReturnValueOnce(true).mockReturnValueOnce(false);
    const acknowledge = vi.fn();
    initPlaylist();

    bus.emit('network:peer-bootstrap', conn, send, acknowledge);

    expect(send).toHaveBeenCalledTimes(2);
    expect(acknowledge).toHaveBeenCalledTimes(1);
    expect(acknowledge).toHaveBeenCalledWith(false);
  });

  it('applies the exact three-frame guest baseline and establishes queue authority', () => {
    const conn = { peer: 'host-1', open: true, send: vi.fn() } as unknown as DataConnection;
    setState('network.hostConn', conn);
    initPlaylist();

    const playlistAck = vi.fn();
    bus.emit(
      'network:peer-bootstrap-apply',
      {
        type: MSG.PLAYLIST_UPDATE,
        list: [],
        revision: 0,
        currentQueueItemId: null,
        bootstrap: true,
      },
      conn,
      playlistAck,
    );
    expect(playlistAck).toHaveBeenCalledTimes(1);
    expect(playlistAck).toHaveBeenCalledWith(true);
    expect(hasQueueAuthority(conn)).toBe(true);

    const repeatAck = vi.fn();
    bus.emit(
      'network:peer-bootstrap-apply',
      { type: MSG.REPEAT_MODE, value: 2, _bootstrap: true },
      conn,
      repeatAck,
    );
    expect(repeatAck).toHaveBeenCalledTimes(1);
    expect(repeatAck).toHaveBeenCalledWith(true);
    expect(getState('playlist.repeatMode')).toBe(2);

    const shuffleAck = vi.fn();
    bus.emit(
      'network:peer-bootstrap-apply',
      { type: MSG.SHUFFLE_MODE, value: true, _bootstrap: true },
      conn,
      shuffleAck,
    );
    expect(shuffleAck).toHaveBeenCalledTimes(1);
    expect(shuffleAck).toHaveBeenCalledWith(true);
    expect(getState('playlist.isShuffle')).toBe(true);

    const repeatedAuthorityAck = vi.fn();
    bus.emit(
      'network:peer-bootstrap-apply',
      {
        type: MSG.PLAYLIST_UPDATE,
        list: [],
        revision: 0,
        currentQueueItemId: null,
        bootstrap: true,
      },
      conn,
      repeatedAuthorityAck,
    );
    expect(repeatedAuthorityAck).toHaveBeenCalledTimes(1);
    expect(repeatedAuthorityAck).toHaveBeenCalledWith(false);
  });
});

describe('device-local decode failures preserve room playback', () => {
  // Only a decode failure on the authoritative host may advance the room.
  // Guest and operator reports are informational under every repeat mode.
  function setupOpReporter(): ReturnType<typeof vi.fn> {
    const send = vi.fn();
    const conn = { peer: 'guest-op', open: true, send } as unknown as DataConnection;
    setState('network.appRole', 'host');
    setState('network.activeHostConnByPeerId', new Map([[conn.peer, conn]]));
    setState('network.connectedPeers', [{ ...makeConnectedPeer('guest-op', true), conn }]);
    initDecodeHandlers();
    setState('playlist.items', [fileItem('a.mp3'), fileItem('b.mp3'), fileItem('c.mp3')]);
    selectIndex(2);
    return send;
  }

  it('repeat OFF: an operator device failure does not end the playlist', async () => {
    vi.useFakeTimers();
    const send = setupOpReporter();
    setRepeatMode(0, false);

    const opConn = getState('network.connectedPeers')[0].conn!;
    await handleData(
      {
        type: MSG.GUEST_DECODE_FAILED,
        queueItemId: getState('playlist.currentQueueItemId')!,
      },
      opConn,
    );
    await vi.advanceTimersByTimeAsync(700);

    expect(currentIndex()).toBe(2);
    expect(send).not.toHaveBeenCalledWith(
      expect.objectContaining({ type: MSG.PAUSE, endOfPlaylist: true }),
    );
  });

  it('repeat ALL: an operator device failure does not wrap the playlist', async () => {
    vi.useFakeTimers();
    setupOpReporter();
    setRepeatMode(1, false);

    const opConn = getState('network.connectedPeers')[0].conn!;
    await handleData(
      {
        type: MSG.GUEST_DECODE_FAILED,
        queueItemId: getState('playlist.currentQueueItemId')!,
      },
      opConn,
    );
    await vi.advanceTimersByTimeAsync(700);

    expect(currentIndex()).toBe(2);
  });
});

describe('loads nobody chose', () => {
  it.each([
    { label: 'the track ends', repeatMode: 0 as const, end: () => bus.emit('player:ended') },
    {
      label: 'the track ends during an offset edit',
      repeatMode: 0 as const,
      pendingEdit: true,
      end: () => bus.emit('player:ended'),
    },
    { label: 'repeat one replays it', repeatMode: 2 as const, end: () => bus.emit('player:ended') },
    { label: 'Next is pressed', repeatMode: 0 as const, end: () => playNextTrack(), chosen: true },
  ])('tells a choice from the queue moving on when $label', async (row) => {
    vi.useFakeTimers();
    setState('network.appRole', 'host');
    setState('setup.sessionStarted', true);
    initPlaylist();
    const file = new File(['audio'], 'a.mp3', { type: 'audio/mpeg' });
    const a = fileItem('a.mp3', file);
    const b = fileItem('b.mp3', new File(['audio'], 'b.mp3', { type: 'audio/mpeg' }));
    setState('playlist.items', [a, b]);
    selectIndex(0);
    setState('files.current', residentFor(a, file));
    setCurrentAudioBuffer({ duration: 120 } as AudioBuffer);
    setRepeatMode(row.repeatMode, false);
    vi.spyOn(transport, 'startHostFileAndBroadcastPlay').mockResolvedValue(true);
    const before = getCurrentLoadEpoch();

    standardHostManualOffsetFacade.pending = !!row.pendingEdit;
    row.end();
    await vi.advanceTimersByTimeAsync(520);
    if (row.pendingEdit) {
      expect(isCurrentLoadEpoch(before)).toBe(true);
      standardHostManualOffsetFacade.settle();
      await vi.advanceTimersByTimeAsync(100);
    }

    expect(isCurrentLoadEpoch(before)).toBe(false);
    expect(isLatestLoadChoice(before)).toBe(!row.chosen);
    expect(currentIndex()).toBe(row.repeatMode === 2 ? 0 : 1);

    newLoadEpoch();
    expect(isLatestLoadChoice(before)).toBe(false);
  });
});

describe('repeat-one ended-advance after a mid-window removal (SA-12)', () => {
  it('starts the stable current qid after a lower row is removed', async () => {
    vi.useFakeTimers();
    const send = vi.fn();
    const conn = { peer: 'guest-1', open: true, send } as unknown as DataConnection;
    setState('network.connectedPeers', [{ ...makeConnectedPeer('guest-1', false), conn }]);
    initPlaylist();
    const a = fileItem('a.mp3');
    const b = fileItem('b.mp3');
    const file = new File(['audio'], 'c.mp3', { type: 'audio/mpeg' });
    const c = fileItem('c.mp3', file);
    setState('playlist.items', [a, b, c]);
    selectIndex(2);
    setState('files.current', residentFor(c, file));
    setCurrentAudioBuffer({ duration: 120 } as AudioBuffer);
    setRepeatMode(2, false);
    const startSpy = vi
      .spyOn(transport, 'startHostFileAndBroadcastPlay')
      .mockResolvedValueOnce(true);

    bus.emit('player:ended');
    // A non-current track removal during the 300ms window shifts the
    // current index down — the replay broadcast must follow it.
    bus.emit('playlist:remove-tracks', [a.queueItemId]);
    await vi.advanceTimersByTimeAsync(320);

    expect(startSpy).toHaveBeenCalledWith(
      expect.objectContaining({ time: 0, queueItemId: c.queueItemId }),
    );
  });
});

describe('immediate same-track replay stable identity (F-2404)', () => {
  it('starts the same qid immediately and keeps its stable identity', async () => {
    const send = vi.fn();
    const conn = { peer: 'guest-1', open: true, send } as unknown as DataConnection;
    setState('network.connectedPeers', [{ ...makeConnectedPeer('guest-1', false), conn }]);
    initPlaylist();

    const file = new File([new Uint8Array([1, 2, 3])], 'c.mp3', { type: 'audio/mpeg' });
    const a = fileItem('a.mp3');
    const b = fileItem('b.mp3');
    const c = fileItem('c.mp3', file);
    setState('playlist.items', [a, b, c]);
    selectIndex(2);
    setState('player.isFirstTrackLoad', false);
    // A matching resident buffer selects the fast-replay path under test.
    setState('files.current', residentFor(c, file));
    setCurrentAudioBuffer({} as AudioBuffer);
    const startSpy = vi
      .spyOn(transport, 'startHostFileAndBroadcastPlay')
      .mockResolvedValueOnce(true);

    await playTrack(c.queueItemId);

    expect(startSpy).toHaveBeenCalledTimes(1);
    expect(startSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        time: 0,
        queueItemId: c.queueItemId,
        name: 'c.mp3',
      }),
    );

    // A later lower-index removal may shift the projected array index, but it
    // cannot change the occurrence identity already sent to the play kernel.
    bus.emit('playlist:remove-tracks', [a.queueItemId]);
    expect(getState('playlist.currentQueueItemId')).toBe(c.queueItemId);
  });

  it('does not send a transfer prepare for an already-resident replay', async () => {
    const send = vi.fn();
    const conn = { peer: 'guest-1', open: true, send } as unknown as DataConnection;
    setState('network.connectedPeers', [{ ...makeConnectedPeer('guest-1', false), conn }]);
    initPlaylist();

    const file = new File(['audio'], 'loop.mp3', { type: 'audio/mpeg' });
    const item = fileItem('loop.mp3', file);
    setState('playlist.items', [item]);
    selectIndex(0);
    setState('player.isFirstTrackLoad', false);
    setState('files.current', residentFor(item, file));
    setCurrentAudioBuffer({ duration: 120 } as AudioBuffer);
    const startSpy = vi
      .spyOn(transport, 'startHostFileAndBroadcastPlay')
      .mockResolvedValueOnce(true);

    await playTrack(item.queueItemId);

    expect(startSpy).toHaveBeenCalledOnce();
    expect(send).not.toHaveBeenCalledWith(expect.objectContaining({ type: MSG.FILE_PREPARE }));
  });

  it('ends a system audio share instead of replaying the file on this device only', async () => {
    const file = new File(['audio'], 'shared-over.mp3', { type: 'audio/mpeg' });
    const item = fileItem(file.name, file);
    setState('playlist.items', [item]);
    selectIndex(0);
    setState('player.isFirstTrackLoad', false);
    // The file stays resident while the share plays.
    setState('files.current', residentFor(item, file));
    setCurrentAudioBuffer({ duration: 120 } as AudioBuffer);
    const startSpy = vi.spyOn(transport, 'startHostFileAndBroadcastPlay').mockResolvedValue(true);
    let sharing = true;
    setPlaybackSystemAudioPlaying();
    const restoreProbe = configureSystemAudioCaptureActivityProbe(() => sharing);
    bus.on('system-audio:force-stop', () => {
      sharing = false;
      setPlaybackIdle();
    });

    try {
      await playTrack(item.queueItemId);
    } finally {
      restoreProbe();
    }

    expect(sharing).toBe(false);
    expect(startSpy).not.toHaveBeenCalled();
    expect(decodeMocks.loadAndBroadcastFile).toHaveBeenCalledExactlyOnceWith(
      file,
      item.queueItemId,
      expect.any(Number),
      getCurrentLoadEpoch(),
      expect.objectContaining({ type: MSG.FILE_PREPARE, queueItemId: item.queueItemId }),
    );
  });
});

describe('Next on the last track before every participant has it', () => {
  it.each(['is still being prepared', 'is about to be sent', 'is being sent'] as const)(
    'ends the playlist while the track %s',
    async (stage) => {
      vi.useFakeTimers();
      const actualDecode = await vi.importActual<typeof import('../decode.ts')>('../decode.ts');
      decodeMocks.loadAndBroadcastFile.mockImplementation(actualDecode.loadAndBroadcastFile);
      vi.spyOn(audioEngine, 'initAudio').mockResolvedValue();
      vi.spyOn(transport, 'startHostFileAndBroadcastPlay').mockResolvedValue(true);
      let finishDecode!: (buffer: AudioBuffer) => void;
      vi.spyOn(audioContext, 'getAudioContext').mockReturnValue({
        state: 'running',
        decodeAudioData: () =>
          new Promise<AudioBuffer>((resolve) => {
            finishDecode = resolve;
          }),
      } as unknown as AudioContext);
      const send = vi.fn();
      const conn = {
        peer: 'guest-1',
        open: true,
        send,
        peerConnection: { connectionState: 'connected' },
        // A full channel keeps a started transfer waiting for its first chunk.
        dataChannel: { readyState: 'open', bufferedAmount: Number.MAX_SAFE_INTEGER },
      } as unknown as DataConnection;
      setState('network.connectedPeers', [
        { ...makeConnectedPeer('guest-1', false), conn, connectionType: 'local' },
      ]);
      const file = new File(['last'], 'last.mp3', { type: 'audio/mpeg' });
      const last = fileItem(file.name, file);
      setState('network.appRole', 'host');
      setState('playlist.items', [fileItem('first.mp3'), last]);
      selectIndex(0);
      setState('player.isFirstTrackLoad', false);

      const loading = playTrack(last.queueItemId);
      await vi.advanceTimersByTimeAsync(0);
      const decoded = { duration: 120 } as AudioBuffer;
      if (stage !== 'is still being prepared') {
        finishDecode(decoded);
        await loading;
        expect(getState('transfer.meta')?.queueItemId).toBe(last.queueItemId);
      }
      if (stage === 'is being sent') {
        await vi.advanceTimersByTimeAsync(300);
        expect(getState('transfer.activeBroadcastSession')).not.toBeNull();
      }
      const loadEpoch = getCurrentLoadEpoch();
      send.mockClear();

      playNextTrack();

      expect(getCurrentLoadEpoch()).toBeGreaterThan(loadEpoch);
      expect(getState('playlist.currentQueueItemId')).toBeNull();
      expect(getState('transfer.meta')).toBeNull();
      expect(getState('transfer.activeBroadcastSession')).toBeNull();
      finishDecode(decoded);
      await loading;
      await vi.advanceTimersByTimeAsync(1_000);
      // The end of the playlist is the last thing the participants hear. A
      // later file message would put the track back on their screens.
      expect(send.mock.calls.map(([message]) => message.type)).toEqual([MSG.PAUSE, MSG.PAUSE]);
      expect(send.mock.lastCall?.[0]).toMatchObject({ endOfPlaylist: true, queueItemId: null });
    },
  );
});

it('ends a share when the selected track is started again', async () => {
  const file = new File(['audio'], 'share.mp3', { type: 'audio/mpeg' });
  const item = fileItem('share.mp3', file);
  initPlaylist();
  setState('playlist.items', [item]);
  selectIndex(0);
  setState('player.isFirstTrackLoad', false);
  setState('files.current', residentFor(item, file));
  setCurrentAudioBuffer({ duration: 120 } as AudioBuffer);
  setState('playback.mode', 'system-audio');
  setState('playback.activity', 'playing');
  let sharing = true;
  const restoreProbe = configureSystemAudioCaptureActivityProbe(() => sharing);
  const endShare = vi.fn(() => {
    sharing = false;
    setPlaybackIdle();
  });
  decodeMocks.loadAndBroadcastFile.mockResolvedValueOnce(true);
  bus.on('system-audio:force-stop', endShare);
  const startSpy = vi.spyOn(transport, 'startHostFileAndBroadcastPlay').mockResolvedValueOnce(true);

  try {
    await playTrack(item.queueItemId, undefined, { explicitPlaybackIntent: true });
  } finally {
    restoreProbe();
  }

  expect(endShare).toHaveBeenCalledOnce();
  expect(startSpy).toHaveBeenCalledOnce();
  expect(endShare.mock.invocationCallOrder[0]!).toBeLessThan(startSpy.mock.invocationCallOrder[0]!);
});

describe('qid-stable removal and reorder regressions', () => {
  it('promotes the preloaded successor by qid after current-row removal without redownloading', async () => {
    const fileA = new File(['a'], 'a.mp3', { type: 'audio/mpeg' });
    const fileB = new File(['preloaded-b'], 'b.mp3', { type: 'audio/mpeg' });
    const a = fileItem('a.mp3', fileA);
    const b = fileItem('b.mp3', fileB);
    const readyB = residentFor(b, fileB, 42);

    setState('playlist.items', [a, b]);
    selectIndex(0);
    setState('files.current', residentFor(a, fileA, 41));
    setState('preload.nextQueueItemId', b.queueItemId);
    setState('preload.activeTarget', {
      queueItemId: b.queueItemId,
      indexHint: 1,
      name: b.name,
      sessionId: readyB.sessionId,
    });
    setState('preload.ready', readyB);

    decodeMocks.loadPreloadedTrack.mockImplementation(async (queueItemId) => {
      const ready = getState('preload.ready');
      if (!ready || ready.queueItemId !== queueItemId) return false;
      setState('files.current', ready);
      setState('preload.ready', null);
      setState('preload.activeTarget', null);
      setState('preload.nextQueueItemId', null);
      return true;
    });

    initPlaylist();
    bus.emit('playlist:remove-tracks', [a.queueItemId]);

    await vi.waitFor(() => {
      expect(decodeMocks.loadPreloadedTrack).toHaveBeenCalledWith(
        b.queueItemId,
        expect.any(Number),
      );
      expect(getState('files.current')).toBe(readyB);
    });

    expect(getState('playlist.items')).toEqual([b]);
    expect(getState('playlist.currentQueueItemId')).toBe(b.queueItemId);
    expect(getState('files.current')?.blob).toBe(fileB);
    expect(getState('files.current')?.sessionId).toBe(42);
    expect(decodeMocks.loadAndBroadcastFile).not.toHaveBeenCalled();
  });

  it('reorders another row without disturbing current, resident, or preload ownership', async () => {
    vi.useFakeTimers();
    const send = vi.fn();
    const conn = { peer: 'guest-1', open: true, send } as unknown as DataConnection;
    setState('network.connectedPeers', [{ ...makeConnectedPeer('guest-1', false), conn }]);

    const fileB = new File(['resident-b'], 'b.mp3', { type: 'audio/mpeg' });
    const fileC = new File(['preloaded-c'], 'c.mp3', { type: 'audio/mpeg' });
    const a = fileItem('a.mp3');
    const b = fileItem('b.mp3', fileB);
    const c = fileItem('c.mp3', fileC);
    const residentB = residentFor(b, fileB, 51);
    const readyC = residentFor(c, fileC, 52);

    setState('playlist.items', [a, b, c]);
    setState('playlist.revision', 8);
    setState('playlist.currentQueueItemId', b.queueItemId);
    setState('files.current', residentB);
    setState('preload.nextQueueItemId', c.queueItemId);
    setState('preload.activeTarget', {
      queueItemId: c.queueItemId,
      indexHint: 2,
      name: c.name,
      sessionId: readyC.sessionId,
    });
    setState('preload.ready', readyC);

    initPlaylist();
    bus.emit('playlist:reorder-track', a.queueItemId, null, 8);
    await vi.advanceTimersByTimeAsync(500);

    expect(getState('playlist.items').map((item) => item.queueItemId)).toEqual([
      b.queueItemId,
      c.queueItemId,
      a.queueItemId,
    ]);
    expect(getState('playlist.revision')).toBe(9);
    expect(getState('playlist.currentQueueItemId')).toBe(b.queueItemId);
    expect(getState('files.current')).toBe(residentB);
    expect(getState('preload.ready')).toBe(readyC);
    expect(getState('preload.nextQueueItemId')).toBe(c.queueItemId);
    expect(decodeMocks.loadPreloadedTrack).not.toHaveBeenCalled();
    expect(decodeMocks.loadAndBroadcastFile).not.toHaveBeenCalled();

    const snapshots = send.mock.calls
      .map(([message]) => message as { type?: string })
      .filter((message) => message.type === MSG.PLAYLIST_UPDATE);
    expect(snapshots).toHaveLength(1);
  });

  it('recomputes the sequential preload target after reorder without reusing the wrong row', async () => {
    vi.useFakeTimers();
    const fileA = new File(['a'], 'a.mp3', { type: 'audio/mpeg' });
    const fileB = new File(['b'], 'b.mp3', { type: 'audio/mpeg' });
    const fileC = new File(['c'], 'c.mp3', { type: 'audio/mpeg' });
    const a = fileItem('a.mp3', fileA);
    const b = fileItem('b.mp3', fileB);
    const c = fileItem('c.mp3', fileC);
    const readyB = residentFor(b, fileB, 61);

    setState('playlist.items', [a, b, c]);
    setState('playlist.revision', 3);
    setState('playlist.currentQueueItemId', a.queueItemId);
    setState('preload.nextQueueItemId', b.queueItemId);
    setState('preload.activeTarget', readyB);
    setState('preload.ready', readyB);

    initPlaylist();
    bus.emit('playlist:reorder-track', c.queueItemId, b.queueItemId, 3);
    await vi.advanceTimersByTimeAsync(500);

    expect(getState('playlist.items').map((item) => item.queueItemId)).toEqual([
      a.queueItemId,
      c.queueItemId,
      b.queueItemId,
    ]);
    expect(getState('preload.nextQueueItemId')).toBe(c.queueItemId);
    expect(getState('preload.ready')?.queueItemId).toBe(c.queueItemId);
    expect(getState('preload.ready')?.blob).toBe(fileC);
    expect(getState('preload.ready')).not.toBe(readyB);
  });

  it('keeps shuffle previous-to-next roundtrip stable across reorder and deletion', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.99);
    const a = fileItem('a.mp3');
    const b = fileItem('b.mp3');
    const c = fileItem('c.mp3');
    const d = fileItem('d.mp3');
    setState('playlist.items', [a, b, c, d]);
    setRepeatMode(1, false);
    setShuffle(true, false);
    setState('playlist.currentQueueItemId', c.queueItemId);
    initPlaylist();

    expect(getPreviousQueueItemId()).toBe(b.queueItemId);
    setState('playlist.currentQueueItemId', b.queueItemId);

    const revision = getState('playlist.revision');
    bus.emit('playlist:reorder-track', a.queueItemId, null, revision);
    bus.emit('playlist:remove-tracks', [d.queueItemId]);

    expect(advanceToShuffleNextQueueItemId()).toBe(c.queueItemId);
  });

  it('ignores stale reorder revisions and broadcasts exactly one snapshot for a valid reorder', () => {
    const send = vi.fn();
    const conn = { peer: 'guest-1', open: true, send } as unknown as DataConnection;
    setState('network.connectedPeers', [{ ...makeConnectedPeer('guest-1', false), conn }]);
    const a = fileItem('a.mp3');
    const b = fileItem('b.mp3');
    const c = fileItem('c.mp3');
    setState('playlist.items', [a, b, c]);
    setState('playlist.currentQueueItemId', b.queueItemId);
    setState('playlist.revision', 5);
    initPlaylist();

    bus.emit('playlist:reorder-track', c.queueItemId, a.queueItemId, 4);
    expect(getState('playlist.items')).toEqual([a, b, c]);
    expect(getState('playlist.revision')).toBe(5);
    expect(send).not.toHaveBeenCalled();

    bus.emit('playlist:reorder-track', c.queueItemId, a.queueItemId, 5);
    expect(getState('playlist.items')).toEqual([c, a, b]);
    expect(getState('playlist.revision')).toBe(6);
    expect(getState('playlist.currentQueueItemId')).toBe(b.queueItemId);

    const snapshots = send.mock.calls
      .map(([message]) => message as { type?: string; revision?: number })
      .filter((message) => message.type === MSG.PLAYLIST_UPDATE);
    expect(snapshots).toEqual([expect.objectContaining({ revision: 6 })]);
  });
});

describe('preloaded activation post-play ownership', () => {
  it('does not broadcast or schedule from an activation superseded while play awaits', async () => {
    const send = vi.fn();
    const conn = { peer: 'guest-1', open: true, send } as unknown as DataConnection;
    setState('network.connectedPeers', [{ ...makeConnectedPeer('guest-1', false), conn }]);

    const fileA = new File(['preloaded-a'], 'a.mp3', { type: 'audio/mpeg' });
    const fileB = new File(['b'], 'b.mp3', { type: 'audio/mpeg' });
    const a = fileItem('a.mp3', fileA);
    const b = fileItem('b.mp3', fileB);
    const readyA = residentFor(a, fileA, 61);
    setState('playlist.items', [a, b]);
    selectIndex(1);
    setState('preload.nextQueueItemId', a.queueItemId);
    setState('preload.activeTarget', readyA);
    setState('preload.ready', readyA);

    decodeMocks.loadPreloadedTrack.mockImplementation(async () => {
      setState('files.current', readyA);
      setState('preload.nextQueueItemId', null);
      setState('preload.activeTarget', null);
      setState('preload.ready', null);
      setState('playback.lifecycle', PLAYBACK_STATE.READY);
      setState('playback.mode', 'file');
      setState('playback.activity', 'pending');
      return true;
    });

    let releaseStart!: () => void;
    const startGate = new Promise<void>((resolve) => {
      releaseStart = resolve;
    });
    const startSpy = vi
      .spyOn(transport, 'startHostFileAndBroadcastPlay')
      .mockImplementationOnce(async (options) => {
        await startGate;
        if (options.shouldApply?.() === false) return false;
        options.onStarted?.();
        return true;
      });

    const activation = playTrack(a.queueItemId);
    await vi.waitFor(() =>
      expect(startSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          time: 0,
          queueItemId: a.queueItemId,
          shouldApply: expect.any(Function),
          onStarted: expect.any(Function),
        }),
      ),
    );

    // Model a newer playTrack invocation taking ownership while the old
    // transport is suspended inside AudioContext/engine initialization.
    newLoadEpoch();
    setState('playlist.currentQueueItemId', b.queueItemId);
    setState('playback.lifecycle', PLAYBACK_STATE.PLAYING);
    setState('playback.mode', 'file');
    setState('playback.activity', 'playing');

    releaseStart();
    await activation;

    expect(
      send.mock.calls.some(
        ([message]) =>
          (message as { type?: string; queueItemId?: QueueItemId }).type === MSG.PLAY &&
          (message as { queueItemId?: QueueItemId }).queueItemId === a.queueItemId,
      ),
    ).toBe(false);
    expect(getManagedTimer('preloadScheduleTimer')).toBeNull();
  });

  it('keeps offline preloaded playback eligible and schedules the next preload after start', async () => {
    vi.useFakeTimers();
    const file = new File(['offline'], 'offline.mp3', { type: 'audio/mpeg' });
    const item = fileItem('offline.mp3', file);
    const ready = residentFor(item, file, 71);
    setState('playlist.items', [item]);
    setState('preload.nextQueueItemId', item.queueItemId);
    setState('preload.activeTarget', ready);
    setState('preload.ready', ready);
    decodeMocks.loadPreloadedTrack.mockImplementation(async () => {
      setState('playlist.currentQueueItemId', item.queueItemId);
      setState('files.current', ready);
      setCurrentAudioBuffer({ duration: 120 } as AudioBuffer);
      return true;
    });
    const startSpy = vi
      .spyOn(transport, 'startHostFileAndBroadcastPlay')
      .mockImplementationOnce(async (options) => {
        expect(options.shouldApply?.()).toBe(true);
        options.onStarted?.();
        return true;
      });

    await playTrack(item.queueItemId);

    expect(startSpy).toHaveBeenCalledWith(
      expect.objectContaining({ time: 0, queueItemId: item.queueItemId }),
    );
    expect(getManagedTimer('preloadScheduleTimer')).not.toBeNull();
  });
});

describe('standard operator queue mutation requests', () => {
  function setupOperator(isOp = true): {
    conn: DataConnection;
    send: ReturnType<typeof vi.fn>;
  } {
    const send = vi.fn();
    const conn = { peer: 'operator-1', open: true, send } as unknown as DataConnection;
    setState('network.appRole', 'host');
    setState('network.activeHostConnByPeerId', new Map([[conn.peer, conn]]));
    setState('network.connectedPeers', [{ ...makeConnectedPeer(conn.peer, isOp), conn }]);
    initPlaylist();
    return { conn, send };
  }

  it('rejects a removal by an administrator without permission data even when the row IDs are valid', async () => {
    const { conn, send } = setupOperator();
    // Its host never recorded what this administrator may do.
    setState('network.connectedPeers', [
      { ...getState('network.connectedPeers')[0], roomCapabilities: undefined },
    ]);
    const a = fileItem('a.mp3');
    const b = fileItem('b.mp3');
    const c = fileItem('c.mp3');
    setState('playlist.items', [a, b, c]);
    setState('playlist.currentQueueItemId', a.queueItemId);
    setState('playlist.revision', 9);
    const request = {
      type: MSG.REQUEST_PLAYLIST_REMOVE,
      requestId: nextQueueItemId(),
      baseRevision: 7,
      queueItemIds: [b.queueItemId],
    } as const;

    await handleData(request, conn);
    expect(getState('playlist.items').map((item) => item.queueItemId)).toEqual([
      a.queueItemId,
      b.queueItemId,
      c.queueItemId,
    ]);
    expect(getState('playlist.revision')).toBe(9);

    send.mockClear();
    await handleData(request, conn);
    expect(getState('playlist.revision')).toBe(9);
    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({
        type: MSG.OPERATOR_QUEUE_MUTATION_RESULT,
        outcome: 'rejected',
        code: 'unauthorized',
      }),
    );
  });

  it('rejects a reorder by an administrator without permission data with an explicit result', async () => {
    const { conn, send } = setupOperator();
    // Its host never recorded what this administrator may do.
    setState('network.connectedPeers', [
      { ...getState('network.connectedPeers')[0], roomCapabilities: undefined },
    ]);
    const a = fileItem('a.mp3');
    const b = fileItem('b.mp3');
    const c = fileItem('c.mp3');
    setState('playlist.items', [a, b, c]);
    setState('playlist.revision', 4);

    await handleData(
      {
        type: MSG.REQUEST_PLAYLIST_REORDER,
        requestId: nextQueueItemId(),
        baseRevision: 2,
        queueItemId: c.queueItemId,
        beforeQueueItemId: a.queueItemId,
      },
      conn,
    );
    expect(getState('playlist.items').map((item) => item.queueItemId)).toEqual([
      a.queueItemId,
      b.queueItemId,
      c.queueItemId,
    ]);
    expect(getState('playlist.revision')).toBe(4);
    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({
        type: MSG.OPERATOR_QUEUE_MUTATION_RESULT,
        outcome: 'rejected',
        code: 'unauthorized',
      }),
    );

    send.mockClear();
    await handleData(
      {
        type: MSG.REQUEST_PLAYLIST_REORDER,
        requestId: nextQueueItemId(),
        baseRevision: 4,
        queueItemId: c.queueItemId,
        beforeQueueItemId: a.queueItemId,
      },
      conn,
    );
    expect(getState('playlist.revision')).toBe(4);
    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({
        type: MSG.OPERATOR_QUEUE_MUTATION_RESULT,
        outcome: 'rejected',
        code: 'unauthorized',
      }),
    );

    send.mockClear();
    await handleData(
      {
        type: MSG.REQUEST_PLAYLIST_REORDER,
        requestId: nextQueueItemId(),
        baseRevision: 4,
        queueItemId: b.queueItemId,
        beforeQueueItemId: nextQueueItemId(),
      },
      conn,
    );
    expect(getState('playlist.revision')).toBe(4);
    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({
        type: MSG.OPERATOR_QUEUE_MUTATION_RESULT,
        outcome: 'rejected',
        code: 'unauthorized',
      }),
    );
  });

  it("refuses a change of the chosen track or playlist during the host's demo, and accepts the rest", async () => {
    const { conn, send } = setupOperator();
    setState('network.connectedPeers', [
      {
        ...makeConnectedPeer(conn.peer, true),
        conn,
        roomCapabilities: ['media.add', 'queue.mutate', 'asset.upload'],
      },
    ]);
    const a = fileItem('a.mp3');
    const b = fileItem('b.mp3');
    const c = fileItem('c.mp3');
    setState('playlist.items', [a, b, c]);
    setState('playlist.currentQueueItemId', a.queueItemId);
    setState('demo.active', true);
    const stopped = vi.fn();
    bus.on('player:stop-all-media', stopped);
    const request = async (body: Record<string, unknown>) => {
      send.mockClear();
      const requestId = nextQueueItemId();
      await handleData({ requestId, baseRevision: getState('playlist.revision'), ...body }, conn);
      return send.mock.calls
        .map(([frame]) => frame as Record<string, unknown>)
        .filter((frame) => frame.type === MSG.OPERATOR_QUEUE_MUTATION_RESULT)
        .at(-1);
    };
    const refused = { outcome: 'rejected', code: 'demo-active' };

    expect(await request({ type: MSG.REQUEST_PLAYLIST_SWITCH, slot: 1 })).toMatchObject(refused);
    expect(
      await request({
        type: MSG.REQUEST_PLAYLIST_TRANSFER,
        queueItemIds: [a.queueItemId],
        targetSlots: [1],
        mode: 'move',
      }),
    ).toMatchObject(refused);
    expect(
      await request({ type: MSG.REQUEST_PLAYLIST_REMOVE, queueItemIds: [a.queueItemId] }),
    ).toMatchObject(refused);
    expect(getState('playlist.items')).toEqual([a, b, c]);
    expect(getState('playlist.currentQueueItemId')).toBe(a.queueItemId);

    expect(
      await request({ type: MSG.REQUEST_PLAYLIST_REMOVE, queueItemIds: [b.queueItemId] }),
    ).toMatchObject({ outcome: 'applied' });
    expect(getState('playlist.items')).toEqual([a, c]);
    // With nothing chosen, emptying the playlist would still stop all media.
    setState('playlist.currentQueueItemId', null);
    expect(
      await request({
        type: MSG.REQUEST_PLAYLIST_REMOVE,
        queueItemIds: [a.queueItemId, c.queueItemId],
      }),
    ).toMatchObject(refused);
    expect(stopped).not.toHaveBeenCalled();

    setState('demo.active', false);
    expect(await request({ type: MSG.REQUEST_PLAYLIST_SWITCH, slot: 1 })).toMatchObject({
      outcome: 'applied',
    });
  });

  it('rejects non-operators, malformed shapes, and replaced connections', async () => {
    const { conn } = setupOperator(false);
    const a = fileItem('a.mp3');
    const b = fileItem('b.mp3');
    setState('playlist.items', [a, b]);
    setState('playlist.revision', 3);
    const base = {
      type: MSG.REQUEST_PLAYLIST_REMOVE,
      requestId: nextQueueItemId(),
      baseRevision: 3,
      queueItemIds: [b.queueItemId],
    } as const;

    await handleData(base, conn);
    await handleData({ ...base, requestId: nextQueueItemId(), unexpected: true }, conn);
    const stale = { ...conn, send: vi.fn() } as unknown as DataConnection;
    await handleData({ ...base, requestId: nextQueueItemId() }, stale);

    expect(getState('playlist.items')).toEqual([a, b]);
    expect(getState('playlist.revision')).toBe(3);
  });

  it('routes removal and reorder for a standard media manager without playback permission', () => {
    const send = vi.fn();
    const hostConn = { peer: 'host', open: true, send } as unknown as DataConnection;
    setState('network.appRole', 'guest');
    setState('network.hostConn', hostConn);
    setState('network.isOperator', true);
    setState('network.standardRoomCapabilities', ['media.add', 'queue.mutate', 'asset.upload']);
    const a = fileItem('a.mp3');
    const b = fileItem('b.mp3');
    setState('playlist.items', [a, b]);
    setState('playlist.revision', 6);
    initPlaylist();

    bus.emit('playlist:remove-tracks', [b.queueItemId]);
    bus.emit('playlist:reorder-track', b.queueItemId, a.queueItemId, 6);

    expect(getState('playlist.items')).toEqual([a, b]);
    expect(getState('playlist.revision')).toBe(6);
    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({
        type: MSG.REQUEST_PLAYLIST_REMOVE,
        baseRevision: 6,
        queueItemIds: [b.queueItemId],
      }),
    );
    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({
        type: MSG.REQUEST_PLAYLIST_REORDER,
        baseRevision: 6,
        queueItemId: b.queueItemId,
        beforeQueueItemId: a.queueItemId,
      }),
    );
  });

  it('appends only a fully received supported operator file on the host', () => {
    const { conn } = setupOperator();
    const file = new File(['audio'], 'operator.mp3', { type: 'audio/mpeg' });
    const acknowledge = vi.fn();
    const toastMessage = mountToastMessage();

    bus.emit('standard-room:operator-file-received', file, acknowledge, conn);

    expect(getState('playlist.items')).toEqual([
      expect.objectContaining({ type: 'file', file, name: 'operator.mp3' }),
    ]);
    // The administrator's own device confirms the upload.
    expect(toastMessage.innerText ?? '').not.toContain(t('toast.added_tracks', { count: 1 }));
    expect(getState('playlist.revision')).toBe(1);
    expect(acknowledge).toHaveBeenCalledWith(true);
  });

  it('names the queue item of an operator file after its upload, but never twice', () => {
    const { conn } = setupOperator();
    const uploadId = '20000000-0000-4000-8000-000000000001';
    for (const name of ['first.mp3', 'second.mp3']) {
      const file = new File(['audio'], name, { type: 'audio/mpeg' });
      bus.emit('standard-room:operator-file-received', file, vi.fn(), conn, uploadId);
    }

    const [first, second] = getState('playlist.items');
    expect(first).toMatchObject({ name: 'first.mp3', queueItemId: uploadId });
    expect(second?.name).toBe('second.mp3');
    expect(second?.queueItemId).not.toBe(uploadId);
  });
});

describe('request-setting authorization', () => {
  beforeEach(() => {
    initPlaylist();
  });

  it('lets a standard media manager set repeat and shuffle without playback control', async () => {
    const conn = makeConnection('media-manager');
    setState('network.appRole', 'host');
    setState('network.activeHostConnByPeerId', new Map([[conn.peer, conn]]));
    setState('network.connectedPeers', [
      {
        ...makeConnectedPeer(conn.peer, true),
        conn,
        roomCapabilities: ['media.add', 'queue.mutate', 'asset.upload'],
      },
    ]);

    await handleData({ type: MSG.REQUEST_SETTING, settingType: MSG.REPEAT_MODE, value: 1 }, conn);
    await handleData(
      { type: MSG.REQUEST_SETTING, settingType: MSG.SHUFFLE_MODE, value: true },
      conn,
    );

    expect(getState('playlist.repeatMode')).toBe(1);
    expect(getState('playlist.isShuffle')).toBe(true);
  });

  it('ignores per-effect request-setting frames from demo guests and administrators', async () => {
    const before = {
      eq: [...getState('audio.eqValues')],
      preamp: getState('audio.userPreampGain'),
      bass: getState('audio.virtualBass'),
      treble: getState('audio.exciter'),
      width: getState('audio.stereoWidth'),
      mix: getState('audio.reverbMix'),
      decay: getState('audio.reverbDecay'),
    };
    const demoGuest = makeConnection('guest-demo-per-effect');
    setState('demo.active', true);
    await handleData(
      { type: MSG.REQUEST_SETTING, settingType: 'eq', band: 0, value: 6 },
      demoGuest,
    );
    await handleData({ type: MSG.REQUEST_SETTING, settingType: 'vbass', value: 60 }, demoGuest);
    await handleData({ type: MSG.REQUEST_SETTING, settingType: 'exciter', value: 1 }, demoGuest);
    await handleData(
      { type: MSG.REQUEST_SETTING, settingType: 'stereo-width', value: 120 },
      demoGuest,
    );
    setState('demo.active', false);

    const administrator = makeConnection('guest-op-per-effect');
    setState('network.appRole', 'host');
    setState('network.activeHostConnByPeerId', new Map([[administrator.peer, administrator]]));
    setState('network.connectedPeers', [
      {
        ...makeConnectedPeer(administrator.peer, true),
        conn: administrator,
        roomCapabilities: ['effects.control'],
      },
    ]);
    for (const [settingType, value] of [
      ['preamp', 6],
      ['reverb', 70],
      ['reverb-decay', 8],
      ['vbass', 60],
    ] as const) {
      await handleData({ type: MSG.REQUEST_SETTING, settingType, value }, administrator);
    }

    expect({
      eq: getState('audio.eqValues'),
      preamp: getState('audio.userPreampGain'),
      bass: getState('audio.virtualBass'),
      treble: getState('audio.exciter'),
      width: getState('audio.stereoWidth'),
      mix: getState('audio.reverbMix'),
      decay: getState('audio.reverbDecay'),
    }).toEqual(before);
  });
});

describe('an administrator changing repeat and shuffle over a slow link', () => {
  function openConnection(peer: string): DataConnection {
    return { peer, open: true, send: vi.fn() } as unknown as DataConnection;
  }

  function setupAdministrator() {
    const host = openConnection('host');
    setState('network.appRole', 'guest');
    setState('network.hostConn', host);
    setState('network.isOperator', true);
    setState('network.standardRoomCapabilities', ['queue.mutate']);
    initPlaylist();
    const send = vi.mocked(host.send);
    const requests = () => send.mock.calls.map(([frame]) => frame as Record<string, unknown>);
    /** What the host sends this administrator for its nth request. */
    const answer = (index: number) => {
      const { settingType, value, requestId } = requests()[index]!;
      return handleData({ type: settingType, value, requestId }, host);
    };
    return { host, requests, answer };
  }

  afterEach(() => {
    vi.useRealTimers();
  });

  it('keeps three quick repeat presses through their late answers', async () => {
    const toast = mountToastMessage();
    const { requests, answer } = setupAdministrator();
    toggleRepeat();
    toggleRepeat();
    await answer(0);
    expect(getState('playlist.repeatMode')).toBe(2);
    toggleRepeat();
    expect(requests().map(({ value }) => value)).toEqual([1, 2, 0]);
    expect(toast.innerText).toBe(t('playlist.repeat_off'));

    await answer(1);
    expect(getState('playlist.repeatMode')).toBe(0);
    await answer(2);
    expect(getState('playlist.repeatMode')).toBe(0);
    expect(toast.innerText).toBe(t('playlist.repeat_off'));
  });

  it('keeps three quick shuffle presses, whose first and last answers look the same', async () => {
    const { answer } = setupAdministrator();
    toggleShuffle();
    toggleShuffle();
    toggleShuffle();
    for (const index of [0, 1, 2]) {
      await answer(index);
      expect(getState('playlist.isShuffle')).toBe(true);
    }
  });

  it('ends on the mode the host reached last when somebody else changes it too', async () => {
    const { host, answer } = setupAdministrator();
    toggleRepeat();
    // Reached the host before this press, so the press has the last word.
    await handleData({ type: MSG.REPEAT_MODE, value: 2 }, host);
    expect(getState('playlist.repeatMode')).toBe(1);
    await answer(0);
    expect(getState('playlist.repeatMode')).toBe(1);
    // Reached the host after it.
    await handleData({ type: MSG.REPEAT_MODE, value: 0 }, host);
    expect(getState('playlist.repeatMode')).toBe(0);
  });

  it('returns to the mode of the room when the host never answers', async () => {
    vi.useFakeTimers();
    const { host } = setupAdministrator();
    toggleRepeat();
    await vi.advanceTimersByTimeAsync(HOST_SILENCE_MS);
    expect(getState('playlist.repeatMode')).toBe(0);

    toggleRepeat();
    await handleData({ type: MSG.REPEAT_MODE, value: 2 }, host);
    await vi.advanceTimersByTimeAsync(HOST_SILENCE_MS);
    expect(getState('playlist.repeatMode')).toBe(2);
  });

  it('lets a revoked permission and a new connection end the wait', async () => {
    const { host } = setupAdministrator();
    toggleRepeat();
    await handleData({ type: MSG.REPEAT_MODE, value: 0, _bootstrap: true }, host);
    expect(getState('playlist.repeatMode')).toBe(0);

    toggleRepeat();
    const replacement = openConnection('host');
    setState('network.hostConn', replacement);
    await handleData({ type: MSG.REPEAT_MODE, value: 2 }, replacement);
    expect(getState('playlist.repeatMode')).toBe(2);
  });

  it('has the host answer the administrator by its request and tell everyone else', async () => {
    const administrator = openConnection('administrator');
    const guest = openConnection('guest');
    setState('network.appRole', 'host');
    setState(
      'network.activeHostConnByPeerId',
      new Map([
        [administrator.peer, administrator],
        [guest.peer, guest],
      ]),
    );
    setState('network.connectedPeers', [
      {
        ...makeConnectedPeer(administrator.peer, true),
        conn: administrator,
        roomCapabilities: ['queue.mutate'],
      },
      { ...makeConnectedPeer(guest.peer, false), conn: guest },
    ]);
    initPlaylist();

    await handleData(
      { type: MSG.REQUEST_SETTING, settingType: MSG.REPEAT_MODE, value: 1, requestId: 4 },
      administrator,
    );
    await handleData(
      { type: MSG.REQUEST_SETTING, settingType: MSG.SHUFFLE_MODE, value: true, requestId: 5 },
      administrator,
    );

    expect(vi.mocked(administrator.send).mock.calls.map(([frame]) => frame)).toEqual([
      { type: MSG.REPEAT_MODE, value: 1, requestId: 4 },
      { type: MSG.SHUFFLE_MODE, value: true, requestId: 5 },
    ]);
    expect(vi.mocked(guest.send).mock.calls.map(([frame]) => frame)).toEqual([
      { type: MSG.REPEAT_MODE, value: 1 },
      { type: MSG.SHUFFLE_MODE, value: true },
    ]);
  });
});
