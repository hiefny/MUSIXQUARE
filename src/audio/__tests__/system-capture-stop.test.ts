/**
 * @vitest-environment jsdom
 *
 * `system-audio:force-stop` is transition/teardown semantics: another
 * playback flow is taking ownership, so only explicit stops may restore the
 * pre-share snapshot.
 */
import { describe, it, expect, beforeEach, afterEach, onTestFinished, vi } from 'vitest';
import { bus } from '../../core/events.ts';
import { log } from '../../core/log.ts';
import { getState, resetState, setState } from '../../core/state.ts';
import { clearAllManagedTimers } from '../../core/timers.ts';
import {
  MAX_SYSTEM_AUDIO_DEVICES,
  MSG,
  PLAYBACK_STATE,
  SYSTEM_AUDIO_SHARE_LIMIT_MS,
  SYSTEM_AUDIO_SHARE_LIMIT_NOTICE_MS,
} from '../../core/constants.ts';
import { t } from '../../i18n/index.ts';
import {
  setPlaybackFilePlaying,
  setPlaybackIdle,
  setPlaybackLifecycleState,
  setPlaybackTrackMeta,
  setPlaybackYouTubePaused,
  setPlaybackYouTubePlaying,
} from '../../player/ownership.ts';
import { stopAllMedia } from '../../player/transport.ts';
import { newLoadEpoch, runAutomaticLoad, setCurrentAudioBuffer } from '../../player/_state.ts';
import { bindProRoomServerClock } from '../../pro-room/server-deadline.ts';
import { beginLocalProSystemAudioLeaseAttempt } from '../../pro-room/system-audio-bridge.ts';
import { getAnalyser, getWidener, initAudio } from '../engine.ts';
import {
  getSystemAudioReplacedPlayback,
  isSystemAudioActive,
  registerSystemCaptureListeners,
  startSystemAudioCapture,
} from '../system-capture.ts';
import {
  getSystemAudioCapturedStartSurface,
  isSystemAudioCaptureStartPending,
} from '../system-audio-policy.ts';
import type { ProRoomSystemAudioPublication } from '../../pro-room/contracts.ts';
import type { ConnectedPeer, DataConnection, PlaylistItem, TrackMeta } from '../../types/index.ts';
import {
  beginSystemAudioShareDelivery,
  endSystemAudioShareDelivery,
  promoteSystemAudioPeerDeliveryToSfu,
} from '../../network/system-audio-delivery.ts';

const YOUTUBE_QUEUE_ITEM_ID = '00000000-0000-4000-8000-000000000001';

const h = vi.hoisted(() => {
  const node = () => ({ connect: vi.fn(), disconnect: vi.fn() });
  let destinationIndex = 0;
  return {
    resetDestinations: () => {
      destinationIndex = 0;
    },
    ctx: {
      createMediaStreamSource: () => node(),
      createChannelSplitter: () => node(),
      createMediaStreamDestination: () => {
        destinationIndex += 1;
        const track = {
          id: `dest-track-${destinationIndex}`,
          kind: 'audio',
          readyState: 'live',
          muted: false,
          stop: vi.fn(),
        } as unknown as MediaStreamTrack;
        return {
          channelCount: 0,
          channelCountMode: '',
          stream: {
            id: `dest-stream-${destinationIndex}`,
            active: true,
            getAudioTracks: () => [track],
            getTracks: () => [track],
          },
          connect: vi.fn(),
          disconnect: vi.fn(),
        };
      },
      createGain: () => ({
        channelCount: 0,
        channelCountMode: '',
        channelInterpretation: '',
        gain: { value: 1 },
        connect: vi.fn(),
        disconnect: vi.fn(),
      }),
    },
  };
});

const proAudio = vi.hoisted(() => ({
  view: {
    roomCode: '000001',
    initialized: true,
    phase: 'idle' as 'idle' | 'preparing' | 'live',
    generation: 0 as number | null,
    ownerParticipantId: null as string | null,
    isLocalOwner: false,
    localRequestPending: false,
    canStart: true,
    canStop: false,
    claimExpiresAt: null as number | null,
    liveExpiresAt: null as number | null,
    publication: null as ProRoomSystemAudioPublication | null,
  },
  ownerName: null as string | null,
  acquire: vi.fn(),
  confirm: vi.fn(async () => {}),
  publish: vi.fn(),
  release: vi.fn(),
  restorePlayback: vi.fn<(isCurrent: () => boolean) => void>(),
  holdPlaybackRepair: vi.fn<() => void>(),
  owePlayback: vi.fn<() => void>(),
  attemptToken: null as symbol | null,
  coordinatorCompatible: true,
}));

const transport = vi.hoisted(() => ({
  stopAllMediaAsync: vi.fn(async () => true),
  getTrackPosition: vi.fn(() => 0),
}));

const transfer = vi.hoisted(() => {
  const suspension = Object.freeze({ id: 101 });
  return {
    suspension,
    beginPendingBroadcastSuspension: vi.fn(() => suspension),
    resumePendingBroadcastSuspension: vi.fn(),
    discardPendingBroadcastSuspension: vi.fn(),
    cancelOutgoingFileTransfers: vi.fn(),
    holdCurrentFileTransfers: vi.fn(),
  };
});

vi.mock('../../player/transport.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../player/transport.ts')>()),
  stopAllMediaAsync: transport.stopAllMediaAsync,
  getTrackPosition: transport.getTrackPosition,
}));

vi.mock('../../storage/transfer.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../storage/transfer.ts')>()),
  beginPendingBroadcastSuspension: transfer.beginPendingBroadcastSuspension,
  resumePendingBroadcastSuspension: transfer.resumePendingBroadcastSuspension,
  discardPendingBroadcastSuspension: transfer.discardPendingBroadcastSuspension,
  cancelOutgoingFileTransfers: transfer.cancelOutgoingFileTransfers,
  holdCurrentFileTransfers: transfer.holdCurrentFileTransfers,
}));

vi.mock('../engine.ts', () => ({
  initAudio: vi.fn(async () => {}),
  getAnalyser: vi.fn(() => ({})),
  getWidener: vi.fn(() => ({ input: {} })),
  getMasterGain: vi.fn(() => null),
}));

vi.mock('../context.ts', () => ({
  getAudioContext: vi.fn(() => h.ctx),
  getCurrentTime: vi.fn(() => 0),
  ensureRunning: vi.fn(async () => {}),
}));

vi.mock('../../pro-room/system-audio-bridge.ts', () => ({
  restoreProPlaybackAfterSystemAudioRelease: proAudio.restorePlayback,
  holdProPlaybackRepairForLocalShare: proAudio.holdPlaybackRepair,
  oweProPlaybackAfterFailedShareStart: proAudio.owePlayback,
  beginLocalProSystemAudioLeaseAttempt: vi.fn(() => {
    const token = Symbol('test-pro-lease-attempt');
    proAudio.attemptToken = token;
    const result = proAudio.acquire();
    let releaseFlight: Promise<unknown> | null = null;
    return {
      result,
      confirmClaim: proAudio.confirm,
      releaseIfCurrent: vi.fn(() => {
        if (releaseFlight) return releaseFlight;
        releaseFlight = result.then(
          () => {
            if (proAudio.attemptToken !== token) return null;
            proAudio.attemptToken = null;
            return proAudio.release();
          },
          () => null,
        );
        return releaseFlight;
      }),
    };
  }),
  canPublishProSystemAudioWithCurrentCoordinator: vi.fn(() => proAudio.coordinatorCompatible),
  getProSystemAudioOwnerDisplayName: vi.fn(() => proAudio.ownerName),
  getProSystemAudioViewState: vi.fn(() => ({ ...proAudio.view })),
  publishLocalProSystemAudio: proAudio.publish,
  releaseLocalProSystemAudioLease: vi.fn(() => {
    proAudio.attemptToken = null;
    return proAudio.release();
  }),
}));

function youtubeMeta(): TrackMeta {
  return {
    queueItemId: YOUTUBE_QUEUE_ITEM_ID,
    type: 'youtube',
    name: 'Video',
    title: 'Video',
    videoId: 'video-1',
    playlistId: null,
  };
}

function fileMeta(name: string): TrackMeta {
  return { type: 'file', name, title: name, videoId: null, playlistId: null };
}

function setProRoom(epoch = 1): void {
  setState('room.context', {
    kind: 'pro',
    roomId: '000001',
    role: 'member',
    coordinatorId: 'host-1',
    epoch,
    snapshotRevision: epoch,
    capabilities: ['playback.control'],
  });
}

let lastDisplayCapture: {
  track: MediaStreamTrack;
  videoTrack: MediaStreamTrack | null;
  videoGetSettings: ReturnType<typeof vi.fn> | null;
  videoStop: ReturnType<typeof vi.fn> | null;
  videoLabelRead: ReturnType<typeof vi.fn> | null;
  dispatchEnded: () => void;
} | null = null;

function stubDisplayMedia(
  implementation?: (stream: MediaStream) => Promise<MediaStream>,
  videoOptions?: { displaySurface?: unknown; settingsError?: Error; label?: string },
  // The browser's "Share audio" switch left off: the picked surface has video only.
  streamOptions?: { withoutAudio?: boolean },
): ReturnType<typeof vi.fn> {
  const endedListeners = new Set<() => void>();
  let readyState: MediaStreamTrackState = 'live';
  const track = {
    id: 'cap-track-1',
    kind: 'audio',
    get readyState() {
      return readyState;
    },
    muted: false,
    stop: vi.fn(() => {
      // MediaStreamTrack.stop() transitions the state but intentionally does
      // not dispatch `ended`; native source termination does both.
      readyState = 'ended';
    }),
    addEventListener: vi.fn((type: string, listener: () => void) => {
      if (type === 'ended') endedListeners.add(listener);
    }),
    removeEventListener: vi.fn((type: string, listener: () => void) => {
      if (type === 'ended') endedListeners.delete(listener);
    }),
  } as unknown as MediaStreamTrack;
  const videoGetSettings = videoOptions
    ? vi.fn(() => {
        if (videoOptions.settingsError) throw videoOptions.settingsError;
        return { displaySurface: videoOptions.displaySurface } as MediaTrackSettings;
      })
    : null;
  const videoStop = videoOptions ? vi.fn() : null;
  const videoLabelRead = videoOptions ? vi.fn(() => videoOptions.label ?? 'private surface') : null;
  const videoTrack = videoOptions
    ? ({
        id: 'discarded-video-track',
        kind: 'video',
        readyState: 'live',
        get label() {
          return videoLabelRead!();
        },
        getSettings: videoGetSettings,
        stop: videoStop,
      } as unknown as MediaStreamTrack)
    : null;
  const audioTracks = streamOptions?.withoutAudio ? [] : [track];
  const stream = {
    get active() {
      return readyState === 'live';
    },
    getVideoTracks: () => (videoTrack ? [videoTrack] : []),
    getAudioTracks: () => audioTracks,
    getTracks: () => (videoTrack ? [...audioTracks, videoTrack] : audioTracks),
  } as unknown as MediaStream;
  const getDisplayMedia = vi.fn(() =>
    implementation ? implementation(stream) : Promise.resolve(stream),
  );
  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true,
    value: { getDisplayMedia },
  });
  lastDisplayCapture = {
    track,
    videoTrack,
    videoGetSettings,
    videoStop,
    videoLabelRead,
    dispatchEnded: () => {
      readyState = 'ended';
      for (const listener of [...endedListeners]) listener();
    },
  };
  return getDisplayMedia;
}

function setConnectedGuests(count: number, status = 'connected'): ConnectedPeer[] {
  const peers = Array.from({ length: count }, (_, index): ConnectedPeer => {
    const slot = index + 1;
    return {
      id: `peer-${slot}`,
      slot,
      label: `Peer ${slot}`,
      conn: {
        open: true,
        peer: `peer-${slot}`,
        send: vi.fn(),
      } as unknown as DataConnection,
      isOp: false,
      preloadedQueueItemIds: new Set(),
      status,
      isDataTarget: true,
      joinOrder: slot,
      connectionType: 'local',
      lastHeartbeat: Date.now(),
    };
  });
  setState('network.connectedPeers', peers);
  return peers;
}

function preparePriorYouTubePlayback(): ReturnType<typeof vi.fn> {
  const restoreSpy = vi.fn();
  bus.on('youtube:restore-room-playback', restoreSpy);

  // Pre-share state: YouTube playing
  setState('playlist.items', [
    {
      queueItemId: YOUTUBE_QUEUE_ITEM_ID,
      type: 'youtube',
      name: 'Video',
      title: 'Video',
      videoId: 'video-1',
      playlistId: null,
    },
  ]);
  setState('playlist.currentQueueItemId', YOUTUBE_QUEUE_ITEM_ID);
  setPlaybackTrackMeta(youtubeMeta());
  setPlaybackYouTubePlaying();
  return restoreSpy;
}

async function startShareWithPriorYouTube(): Promise<ReturnType<typeof vi.fn>> {
  const restoreSpy = preparePriorYouTubePlayback();
  stubDisplayMedia();
  await startSystemAudioCapture();
  expect(getState('playback.mode')).toBe('system-audio');
  return restoreSpy;
}

beforeEach(() => {
  resetState();
  bus.clear();
  clearAllManagedTimers();
  vi.clearAllMocks();
  h.resetDestinations();
  lastDisplayCapture = null;
  Object.assign(proAudio.view, {
    roomCode: '000001',
    initialized: true,
    phase: 'idle',
    generation: 0,
    ownerParticipantId: null,
    isLocalOwner: false,
    localRequestPending: false,
    canStart: true,
    canStop: false,
    claimExpiresAt: null,
    liveExpiresAt: null,
    publication: null,
  });
  proAudio.ownerName = null;
  proAudio.coordinatorCompatible = true;
  proAudio.attemptToken = null;
  proAudio.acquire.mockResolvedValue({
    generation: 1,
    status: 'preparing',
    ownerParticipantId: 'member-1',
    claimExpiresAt: Date.now() + 45_000,
    liveExpiresAt: null,
    publication: null,
  });
  proAudio.publish.mockResolvedValue({
    generation: 1,
    status: 'live',
    ownerParticipantId: 'member-1',
    claimExpiresAt: null,
    liveExpiresAt: Date.now() + SYSTEM_AUDIO_SHARE_LIMIT_MS,
    publication: {
      publicationId: 'publication-1',
      sessionId: 'session-1',
      tracks: [],
    },
  });
  proAudio.release.mockResolvedValue(null);
  transport.stopAllMediaAsync.mockResolvedValue(true);
  transport.getTrackPosition.mockReturnValue(0);
  transfer.beginPendingBroadcastSuspension.mockReturnValue(transfer.suspension);
  setState('network.appRole', 'host');
  registerSystemCaptureListeners();
});

afterEach(() => {
  bus.emit('system-audio:force-stop');
  endSystemAudioShareDelivery();
  clearAllManagedTimers();
  vi.useRealTimers();
});

describe('stopSystemAudioCapture restore semantics (SA-02)', () => {
  it('publishes the allowlisted surface after reading settings before video teardown', async () => {
    const peers = setConnectedGuests(1);
    stubDisplayMedia(undefined, {
      displaySurface: 'browser',
      label: 'Hearts2Hearts YouTube tab',
    });

    await startSystemAudioCapture();

    expect(lastDisplayCapture?.videoGetSettings).toHaveBeenCalledOnce();
    expect(lastDisplayCapture?.videoStop).toHaveBeenCalled();
    expect(lastDisplayCapture?.videoGetSettings?.mock.invocationCallOrder[0]).toBeLessThan(
      lastDisplayCapture?.videoStop?.mock.invocationCallOrder[0] ?? 0,
    );
    expect(lastDisplayCapture?.videoLabelRead).not.toHaveBeenCalled();
    expect(getState('player.currentTrackMeta')).toMatchObject({
      systemAudioMode: 'sharing',
      systemAudioSurface: 'browser',
    });
    expect(peers[0]?.conn?.send).toHaveBeenCalledWith({
      type: 'system-audio-start',
      surface: 'browser',
    });
  });

  it('still stops discarded video and uses DISPLAY when getSettings throws', async () => {
    const peers = setConnectedGuests(1);
    stubDisplayMedia(undefined, { settingsError: new Error('legacy getter failed') });

    await startSystemAudioCapture();

    expect(lastDisplayCapture?.videoStop).toHaveBeenCalled();
    expect(getState('player.currentTrackMeta')?.systemAudioSurface).toBe('display');
    expect(peers[0]?.conn?.send).toHaveBeenCalledWith({
      type: 'system-audio-start',
      surface: 'display',
    });
  });

  it.each(['stop', 'force-stop', 'failed PRO publication'] as const)(
    'tells the settings screen when the capture begins and that it ended after a %s',
    async (ending) => {
      const captureActive: boolean[] = [];
      bus.on('system-audio:capture-changed', () => captureActive.push(isSystemAudioActive()));
      stubDisplayMedia();
      if (ending === 'failed PRO publication') {
        setProRoom();
        proAudio.publish.mockRejectedValueOnce(new Error('publish unavailable'));
        await startSystemAudioCapture();
      } else {
        await startSystemAudioCapture();
        expect(captureActive).toEqual([true]);
        bus.emit(`system-audio:${ending}`);
      }
      expect(captureActive).toEqual([true, false]);
    },
  );

  it.each(['is ready', 'is still being prepared'] as const)(
    'brings back a file that %s and never played only when Play can start it',
    async (state) => {
      const peers = setConnectedGuests(1);
      const file = new File(['audio'], 'One.wav', { type: 'audio/wav' });
      const track: PlaylistItem = {
        queueItemId: '00000000-0000-4000-8000-000000000002',
        type: 'file',
        name: file.name,
        file,
        videoId: null,
        playlistId: null,
      };
      setState('playlist.items', [track]);
      setState('playlist.currentQueueItemId', track.queueItemId);
      setPlaybackTrackMeta(track);
      setPlaybackLifecycleState(PLAYBACK_STATE.DECODING);
      if (state === 'is ready') {
        setCurrentAudioBuffer({ duration: 60 } as AudioBuffer);
        setState('files.current', {
          queueItemId: track.queueItemId,
          indexHint: 0,
          name: file.name,
          mime: file.type,
          size: file.size,
          sessionId: 1,
          blob: file,
        });
        setPlaybackLifecycleState(PLAYBACK_STATE.READY);
      }
      onTestFinished(() => setCurrentAudioBuffer(null));
      expect(getState('playback.activity')).toBe('pending');
      stubDisplayMedia();
      await startSystemAudioCapture();

      bus.emit('system-audio:stop');

      const ready = state === 'is ready';
      expect(getState('player.currentTrackMeta')).toBe(track);
      expect(getState('playback.mode')).toBe(ready ? 'file' : null);
      expect(getState('playback.activity')).toBe(ready ? 'paused' : 'idle');
      expect(
        vi
          .mocked(peers[0]!.conn!.send)
          .mock.calls.filter(([message]) => (message as { type: string }).type === MSG.PAUSE),
      ).toHaveLength(ready ? 1 : 0);
    },
  );

  it('force-stop releases ownership WITHOUT restoring the pre-share snapshot', async () => {
    const restoreSpy = await startShareWithPriorYouTube();

    // A new selection is mid-flight: playTrack already set the new track's
    // meta before its stopAllMedia → force-stop reached us.
    const clicked = fileMeta('clicked.mp3');
    setPlaybackTrackMeta(clicked);

    bus.emit('system-audio:force-stop');

    // No room-wide resurrection of the pre-share YouTube video…
    expect(restoreSpy).not.toHaveBeenCalled();
    // …the in-flight selection's meta survives…
    expect(getState('player.currentTrackMeta')).toBe(clicked);
    // …and system-audio ownership is released so the new flow can claim.
    expect(getState('playback.mode')).toBeNull();
  });

  it('defers PRO YouTube restoration to the current server checkpoint after explicit release', async () => {
    setProRoom();
    const legacyRestore = await startShareWithPriorYouTube();
    bus.emit('system-audio:stop');
    expect(proAudio.restorePlayback).toHaveBeenCalledOnce();
    expect(legacyRestore).not.toHaveBeenCalled();
    expect(getState('playback.activity')).toBe('idle');
    const isCurrent = proAudio.restorePlayback.mock.calls[0][0];
    expect(isCurrent()).toBe(true);
    // Preparing the canonical renderer may repeat a now-inactive teardown.
    bus.emit('system-audio:force-stop');
    expect(isCurrent()).toBe(true);
    await startShareWithPriorYouTube();
    expect(isCurrent()).toBe(false);
  });

  it('does not arm PRO playback restoration on a force-stop transition', async () => {
    setProRoom();
    await startShareWithPriorYouTube();
    bus.emit('system-audio:force-stop');
    expect(proAudio.restorePlayback).not.toHaveBeenCalled();
  });

  it('explicit stop (system-audio:stop) still restores the pre-share snapshot', async () => {
    const restoreSpy = await startShareWithPriorYouTube();

    bus.emit('system-audio:stop');

    expect(restoreSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        videoId: 'video-1',
        queueItemId: YOUTUBE_QUEUE_ITEM_ID,
        autoplay: true,
      }),
    );
  });

  it.each(['file', 'youtube'] as const)(
    'brings nothing back when the replaced %s left the selection during a PRO share',
    async (mode) => {
      setProRoom();
      if (mode === 'file') {
        setState('playlist.currentQueueItemId', YOUTUBE_QUEUE_ITEM_ID);
        setPlaybackTrackMeta(fileMeta('resident.mp3'));
        setPlaybackFilePlaying();
        transport.getTrackPosition.mockReturnValue(71.5);
        stubDisplayMedia();
        await startSystemAudioCapture();
      } else {
        await startShareWithPriorYouTube();
      }
      setState('playlist.currentQueueItemId', null);

      bus.emit('system-audio:stop');

      expect(getState('player.currentTrackMeta')).toBeNull();
      expect(getState('player.pausedAt')).toBe(0);
      expect(getState('playback.mode')).toBeNull();
      expect(getState('playback.activity')).toBe('idle');
    },
  );

  it('restores a legacy file live checkpoint room-wide after a successful share', async () => {
    const queueItemId = '10000000-0000-4000-8000-000000000002';
    const meta = {
      queueItemId,
      type: 'file',
      name: 'resident.mp3',
      title: 'Resident',
      videoId: null,
      playlistId: null,
    } satisfies PlaylistItem;
    setState('playlist.items', [meta]);
    setState('playlist.currentQueueItemId', queueItemId);
    setPlaybackTrackMeta(meta);
    setPlaybackFilePlaying();
    setState('player.pausedAt', 5);
    transport.getTrackPosition.mockReturnValue(71.5);
    const peers = setConnectedGuests(1);
    stubDisplayMedia();

    await startSystemAudioCapture();
    bus.emit('system-audio:stop');

    expect(getState('player.pausedAt')).toBe(71.5);
    expect(getState('playback.mode')).toBe('file');
    expect(getState('playback.activity')).toBe('paused');
    expect(peers[0]?.conn?.send).toHaveBeenCalledWith({
      type: 'pause',
      time: 71.5,
      queueItemId,
      reason: 'seek',
    });
  });

  it.each([
    ['a playing video', 'system_audio.stopped', () => {}],
    ['a paused video', 'system_audio.ended', () => setPlaybackYouTubePaused()],
    ['a playing file', 'system_audio.ended', () => setPlaybackFilePlaying()],
    ['nothing', 'system_audio.ended', () => setPlaybackIdle()],
  ] as const)(
    'promises playback after a share only when it really goes on (%s)',
    async (_label, message, prepare) => {
      preparePriorYouTubePlayback();
      prepare();
      stubDisplayMedia();
      await startSystemAudioCapture();
      const toastSpy = vi.fn();
      bus.on('ui:show-toast', toastSpy);

      bus.emit('system-audio:stop');

      expect(toastSpy.mock.calls).toEqual([[t(message)]]);
    },
  );

  it('does not promise a video that left the selection during the share', async () => {
    const restoreSpy = await startShareWithPriorYouTube();
    setState('playlist.currentQueueItemId', null);
    const toastSpy = vi.fn();
    bus.on('ui:show-toast', toastSpy);

    bus.emit('system-audio:stop');

    expect(restoreSpy).not.toHaveBeenCalled();
    expect(toastSpy.mock.calls).toEqual([[t('system_audio.ended')]]);
  });

  it('reports what the running share replaced, and nothing before or after it', async () => {
    expect(getSystemAudioReplacedPlayback()).toBeNull();
    await startShareWithPriorYouTube();

    expect(getSystemAudioReplacedPlayback()).toMatchObject({
      playback: { mode: 'youtube', activity: 'playing' },
      queueItemId: YOUTUBE_QUEUE_ITEM_ID,
    });

    bus.emit('system-audio:force-stop');
    expect(getSystemAudioReplacedPlayback()).toBeNull();
  });

  it('a force-stopped share does not leak its snapshot into a later explicit stop', async () => {
    const restoreSpy = await startShareWithPriorYouTube();

    bus.emit('system-audio:force-stop');
    expect(restoreSpy).not.toHaveBeenCalled();

    // Second share session with nothing playing before it
    stubDisplayMedia();
    await startSystemAudioCapture();
    bus.emit('system-audio:stop');

    // Restores the SECOND session's (idle) snapshot — not the first one's YouTube.
    expect(restoreSpy).not.toHaveBeenCalled();
  });

  it('routes the browser-native sharing stop through the common stop lifecycle exactly once', async () => {
    const restoreSpy = await startShareWithPriorYouTube();
    const capture = lastDisplayCapture;
    expect(capture).not.toBeNull();
    const commonStopSpy = vi.fn();
    bus.on('system-audio:stop', commonStopSpy);

    capture!.dispatchEnded();
    capture!.dispatchEnded();

    expect(commonStopSpy).toHaveBeenCalledTimes(1);
    expect(capture!.track.removeEventListener).toHaveBeenCalledWith('ended', expect.any(Function));
    expect(restoreSpy).toHaveBeenCalledTimes(1);
    expect(isSystemAudioActive()).toBe(false);
  });

  it('discards a track that ended before the picker promise could expose it', async () => {
    const restoreSpy = preparePriorYouTubePlayback();
    let resolvePicker!: (stream: MediaStream) => void;
    const pickerResult = new Promise<MediaStream>((resolve) => {
      resolvePicker = resolve;
    });
    let selectedStream: MediaStream | null = null;
    stubDisplayMedia((stream) => {
      selectedStream = stream;
      return pickerResult;
    });
    const capture = lastDisplayCapture!;
    const streamsReadySpy = vi.fn();
    bus.on('system-audio:streams-ready', streamsReadySpy);

    const startPromise = startSystemAudioCapture();
    capture.dispatchEnded();
    resolvePicker(selectedStream!);
    await startPromise;

    expect(capture.track.addEventListener).toHaveBeenCalledWith('ended', expect.any(Function));
    expect(capture.track.removeEventListener).toHaveBeenCalledWith('ended', expect.any(Function));
    expect(initAudio).not.toHaveBeenCalled();
    expect(transport.stopAllMediaAsync).not.toHaveBeenCalled();
    expect(streamsReadySpy).not.toHaveBeenCalled();
    expect(restoreSpy).not.toHaveBeenCalled();
    expect(getState('playback.mode')).toBe('youtube');
    expect(getState('playback.activity')).toBe('playing');
    expect(capture.track.stop).toHaveBeenCalledOnce();
    expect(isSystemAudioActive()).toBe(false);
  });

  it('cancels quietly when the native track ends during audio initialization', async () => {
    preparePriorYouTubePlayback();
    let resolveInit!: () => void;
    vi.mocked(initAudio).mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          resolveInit = resolve;
        }),
    );
    stubDisplayMedia();
    const capture = lastDisplayCapture!;
    const commonStopSpy = vi.fn();
    const streamsReadySpy = vi.fn();
    bus.on('system-audio:stop', commonStopSpy);
    bus.on('system-audio:streams-ready', streamsReadySpy);

    const startPromise = startSystemAudioCapture();
    await vi.waitFor(() => expect(initAudio).toHaveBeenCalledOnce());
    expect(capture.track.addEventListener).toHaveBeenCalledWith('ended', expect.any(Function));
    capture.dispatchEnded();
    resolveInit();
    await startPromise;

    expect(commonStopSpy).not.toHaveBeenCalled();
    expect(transport.stopAllMediaAsync).not.toHaveBeenCalled();
    expect(streamsReadySpy).not.toHaveBeenCalled();
    expect(capture.track.removeEventListener).toHaveBeenCalledWith('ended', expect.any(Function));
    expect(getState('playback.mode')).toBe('youtube');
    expect(getState('playback.activity')).toBe('playing');
    expect(isSystemAudioActive()).toBe(false);
  });

  it('restores a stopped standard-room owner and isolates a later start from stale ended events', async () => {
    const restoreSpy = preparePriorYouTubePlayback();
    let settleStop!: (stopped: boolean) => void;
    transport.stopAllMediaAsync.mockImplementationOnce(
      () =>
        new Promise<boolean>((resolve) => {
          settleStop = resolve;
        }),
    );
    stubDisplayMedia();
    const firstCapture = lastDisplayCapture!;
    const commonStopSpy = vi.fn();
    const streamsReadySpy = vi.fn();
    bus.on('system-audio:stop', commonStopSpy);
    bus.on('system-audio:streams-ready', streamsReadySpy);

    const firstStart = startSystemAudioCapture();
    await vi.waitFor(() => expect(transport.stopAllMediaAsync).toHaveBeenCalledOnce());
    setPlaybackIdle();
    firstCapture.dispatchEnded();
    settleStop(true);
    await firstStart;

    expect(commonStopSpy).not.toHaveBeenCalled();
    expect(streamsReadySpy).not.toHaveBeenCalled();
    expect(restoreSpy).toHaveBeenCalledOnce();
    expect(firstCapture.track.removeEventListener).toHaveBeenCalledWith(
      'ended',
      expect.any(Function),
    );
    expect(isSystemAudioActive()).toBe(false);

    stubDisplayMedia();
    await startSystemAudioCapture();
    expect(isSystemAudioActive()).toBe(true);

    // The first track is already detached. A duplicate/stale native event
    // must not tear down the successor capture.
    firstCapture.dispatchEnded();
    expect(commonStopSpy).not.toHaveBeenCalled();
    expect(isSystemAudioActive()).toBe(true);
    bus.emit('system-audio:force-stop');
  });

  it('never publishes a PRO track that ends while its lease is pending', async () => {
    setState('room.context', {
      kind: 'pro',
      roomId: '000001',
      role: 'member',
      coordinatorId: 'host-1',
      epoch: 1,
      snapshotRevision: 1,
      capabilities: ['playback.control'],
    });
    let resolveLease!: (state: unknown) => void;
    proAudio.acquire.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveLease = resolve;
        }),
    );
    stubDisplayMedia();
    const capture = lastDisplayCapture!;

    const startPromise = startSystemAudioCapture();
    await vi.waitFor(() =>
      expect(capture.track.addEventListener).toHaveBeenCalledWith('ended', expect.any(Function)),
    );
    capture.dispatchEnded();
    resolveLease({
      generation: 1,
      status: 'preparing',
      ownerParticipantId: 'member-1',
      claimExpiresAt: Date.now() + 45_000,
      liveExpiresAt: null,
      publication: null,
    });
    await startPromise;

    expect(proAudio.publish).not.toHaveBeenCalled();
    expect(proAudio.release).toHaveBeenCalledOnce();
    expect(transport.stopAllMediaAsync).not.toHaveBeenCalled();
    expect(capture.track.removeEventListener).toHaveBeenCalledWith('ended', expect.any(Function));
    expect(isSystemAudioActive()).toBe(false);
  });

  it('rejects a PRO live commit when the native track ends during publication', async () => {
    setState('room.context', {
      kind: 'pro',
      roomId: '000001',
      role: 'member',
      coordinatorId: 'host-1',
      epoch: 1,
      snapshotRevision: 1,
      capabilities: ['playback.control'],
    });
    let resolvePublication!: (state: unknown) => void;
    proAudio.publish.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolvePublication = resolve;
        }),
    );
    stubDisplayMedia();
    const capture = lastDisplayCapture!;
    const commonStopSpy = vi.fn();
    bus.on('system-audio:stop', commonStopSpy);

    const startPromise = startSystemAudioCapture();
    await vi.waitFor(() => expect(proAudio.publish).toHaveBeenCalledOnce());
    capture.dispatchEnded();
    resolvePublication({
      generation: 1,
      status: 'live',
      ownerParticipantId: 'member-1',
      claimExpiresAt: null,
      liveExpiresAt: Date.now() + SYSTEM_AUDIO_SHARE_LIMIT_MS,
      publication: {
        publicationId: 'publication-1',
        sessionId: 'session-1',
        tracks: [],
      },
    });
    await startPromise;

    expect(commonStopSpy).not.toHaveBeenCalled();
    expect(proAudio.release).toHaveBeenCalledOnce();
    expect(capture.track.removeEventListener).toHaveBeenCalledWith('ended', expect.any(Function));
    expect(getState('playback.activity')).toBe('idle');
    expect(getState('player.currentTrackMeta')).toBeNull();
    expect(isSystemAudioActive()).toBe(false);
  });

  it('does not clear an authoritative replacement meta when PRO publication fails late', async () => {
    setProRoom();
    let rejectPublication!: (error: Error) => void;
    proAudio.publish.mockImplementationOnce(
      () =>
        new Promise((_resolve, reject) => {
          rejectPublication = reject;
        }),
    );
    stubDisplayMedia();

    const startPromise = startSystemAudioCapture();
    await vi.waitFor(() => expect(proAudio.publish).toHaveBeenCalledOnce());
    const authoritativeReplacement: TrackMeta = {
      type: 'file',
      name: 'system-audio-receiving',
      systemAudioMode: 'receiving',
      systemAudioPlaceholder: true,
      systemAudioSurface: 'window',
    };
    setPlaybackTrackMeta(authoritativeReplacement);
    rejectPublication(new Error('publication failed'));
    await startPromise;

    expect(getState('player.currentTrackMeta')).toBe(authoritativeReplacement);
    expect(getState('playback.mode')).toBe('system-audio');
  });

  it.each(['resolve', 'reject'] as const)(
    'does not let an old-room picker %s release a live successor lease',
    async (outcome) => {
      setProRoom(1);
      let resolvePicker!: (stream: MediaStream) => void;
      let rejectPicker!: (error: Error) => void;
      let firstStream: MediaStream | null = null;
      stubDisplayMedia((stream) => {
        firstStream = stream;
        return new Promise<MediaStream>((resolve, reject) => {
          resolvePicker = resolve;
          rejectPicker = reject;
        });
      });

      const staleStart = startSystemAudioCapture();
      await Promise.resolve();
      bus.emit('system-audio:force-stop');

      setProRoom(2);
      stubDisplayMedia();
      await startSystemAudioCapture();
      expect(isSystemAudioActive()).toBe(true);
      expect(proAudio.release).not.toHaveBeenCalled();

      if (outcome === 'resolve') resolvePicker(firstStream!);
      else rejectPicker(new Error('old picker failed'));
      await staleStart;
      await Promise.resolve();

      expect(isSystemAudioActive()).toBe(true);
      expect(proAudio.release).not.toHaveBeenCalled();
      bus.emit('system-audio:force-stop');
    },
  );

  it.each(['resolve', 'reject'] as const)(
    'does not let a stale PRO publish %s release or tear down its live successor',
    async (outcome) => {
      setProRoom();
      let resolvePublish!: (state: unknown) => void;
      let rejectPublish!: (error: Error) => void;
      proAudio.publish.mockImplementationOnce(
        () =>
          new Promise((resolve, reject) => {
            resolvePublish = resolve;
            rejectPublish = reject;
          }),
      );
      stubDisplayMedia();

      const staleStart = startSystemAudioCapture();
      await vi.waitFor(() => expect(proAudio.publish).toHaveBeenCalledTimes(1));
      bus.emit('system-audio:force-stop');
      expect(proAudio.release).toHaveBeenCalledTimes(1);

      stubDisplayMedia();
      await startSystemAudioCapture();
      expect(proAudio.publish).toHaveBeenCalledTimes(2);
      expect(isSystemAudioActive()).toBe(true);

      if (outcome === 'resolve') {
        resolvePublish({
          generation: 1,
          status: 'live',
          ownerParticipantId: 'member-1',
          claimExpiresAt: null,
          liveExpiresAt: Date.now() + SYSTEM_AUDIO_SHARE_LIMIT_MS,
          publication: {
            publicationId: 'stale-publication',
            sessionId: 'stale-session',
            tracks: [],
          },
        });
      } else {
        rejectPublish(new Error('stale publish failed'));
      }
      await staleStart;
      await Promise.resolve();

      expect(isSystemAudioActive()).toBe(true);
      expect(proAudio.release).toHaveBeenCalledTimes(1);
      bus.emit('system-audio:force-stop');
    },
  );
});

describe('host local graph', () => {
  it.each(['stop', 'force-stop', 'publication failure'] as const)(
    'feeds only the analyser at the default-width level and removes it on %s',
    async (ending) => {
      const analyser = { id: 'analyser' } as unknown as AnalyserNode;
      vi.mocked(getAnalyser).mockReturnValueOnce(analyser);
      const createGain = h.ctx.createGain;
      const gains: ReturnType<typeof createGain>[] = [];
      const spy = vi.spyOn(h.ctx, 'createGain').mockImplementation(() => {
        const gain = createGain();
        gains.push(gain);
        return gain;
      });
      onTestFinished(() => spy.mockRestore());
      if (ending === 'publication failure') {
        setProRoom();
        proAudio.publish.mockRejectedValueOnce(new Error('publish unavailable'));
      }
      stubDisplayMedia();

      await startSystemAudioCapture();

      // The effects chain gets no host input, so it idles for the whole share.
      expect(getWidener).not.toHaveBeenCalled();
      expect(gains).toHaveLength(1);
      const [upmix] = gains;
      expect(upmix).toMatchObject({
        channelCount: 2,
        channelCountMode: 'explicit',
        channelInterpretation: 'speakers',
        gain: { value: 0.5 },
      });
      expect(upmix!.connect.mock.calls).toEqual([[analyser]]);
      if (ending === 'stop') bus.emit('system-audio:stop');
      if (ending === 'force-stop') bus.emit('system-audio:force-stop');
      expect(upmix!.disconnect).toHaveBeenCalledWith();
      expect(isSystemAudioActive()).toBe(false);
    },
  );
});

describe('system audio start failure rollback', () => {
  it.each([
    ['picker', 'resolve'],
    ['picker', 'reject'],
    ['initialization', 'resolve'],
    ['initialization', 'reject'],
  ] as const)(
    'keeps a newer YouTube selection when obsolete capture %s settles with %s',
    async (boundary, outcome) => {
      preparePriorYouTubePlayback();
      const successorQueueItemId = '00000000-0000-4000-8000-000000000002';
      const successorItem: PlaylistItem = {
        queueItemId: successorQueueItemId,
        type: 'youtube',
        name: 'New video',
        title: 'New video',
        videoId: 'video-2',
        playlistId: null,
      };
      setState('playlist.items', [...getState('playlist.items'), successorItem]);
      let resolvePending!: () => void;
      let rejectPending!: (error: Error) => void;
      if (boundary === 'initialization') {
        vi.mocked(initAudio).mockImplementationOnce(
          () =>
            new Promise<void>((resolve, reject) => {
              resolvePending = resolve;
              rejectPending = reject;
            }),
        );
        stubDisplayMedia();
      } else {
        stubDisplayMedia(
          (stream) =>
            new Promise<MediaStream>((resolve, reject) => {
              resolvePending = () => resolve(stream);
              rejectPending = reject;
            }),
        );
      }
      const startPromise = startSystemAudioCapture();
      if (boundary === 'initialization') {
        await vi.waitFor(() => expect(initAudio).toHaveBeenCalledOnce());
      }

      // The initialization case is a local click after the picker closes. The
      // picker case also covers a room command accepted while the picker is open.
      // Both use the real playlist entry point to select the next video.
      const { playTrack } = await import('../../player/playlist.ts');
      await playTrack(successorQueueItemId);
      expect(getState('playlist.currentQueueItemId')).toBe(successorQueueItemId);
      expect(getState('player.currentTrackMeta')?.videoId).toBe('video-2');

      const toastSpy = vi.fn();
      const stopSpy = vi.fn();
      bus.on('ui:show-toast', toastSpy);
      bus.on('system-audio:stop', stopSpy);
      if (outcome === 'resolve') resolvePending();
      else rejectPending(new Error('obsolete capture setup failed'));
      await startPromise;

      expect(getState('player.currentTrackMeta')?.videoId).toBe('video-2');
      expect(getState('playback.mode')).toBe('youtube');
      expect(transport.stopAllMediaAsync).not.toHaveBeenCalled();
      expect(lastDisplayCapture?.track.stop).toHaveBeenCalledTimes(
        boundary === 'picker' && outcome === 'reject' ? 0 : 1,
      );
      expect(isSystemAudioActive()).toBe(false);
      expect(toastSpy).not.toHaveBeenCalled();
      expect(stopSpy).not.toHaveBeenCalled();
    },
  );

  it('allows a current capture to advance the real transport load epoch and restore on native stop', async () => {
    const restoreSpy = preparePriorYouTubePlayback();
    const actualTransport = await vi.importActual<typeof import('../../player/transport.ts')>(
      '../../player/transport.ts',
    );
    transport.stopAllMediaAsync.mockImplementationOnce(actualTransport.stopAllMediaAsync);
    stubDisplayMedia();

    await startSystemAudioCapture();

    expect(isSystemAudioActive()).toBe(true);
    expect(getState('playback.mode')).toBe('system-audio');
    expect(restoreSpy).not.toHaveBeenCalled();

    lastDisplayCapture?.dispatchEnded();

    expect(isSystemAudioActive()).toBe(false);
    expect(restoreSpy).toHaveBeenCalledOnce();
    expect(getState('player.currentTrackMeta')?.videoId).toBe('video-1');
  });

  it.each([
    {
      failure: 'audio initialization fails',
      fail: () => vi.mocked(initAudio).mockRejectedValueOnce(new Error('audio unavailable')),
    },
    {
      failure: 'the previous media cannot stop',
      fail: () => transport.stopAllMediaAsync.mockRejectedValueOnce(new Error('stop failed')),
    },
    {
      failure: 'the graph has no analyser',
      fail: () => vi.mocked(getAnalyser).mockReturnValueOnce(null),
    },
    {
      failure: 'the graph cannot be built',
      fail: () =>
        vi.spyOn(h.ctx, 'createMediaStreamSource').mockImplementationOnce(() => {
          throw new Error('media source construction failed');
        }),
    },
  ])('says once that sharing could not start when $failure', async ({ fail }) => {
    fail();
    stubDisplayMedia();
    const toasts = vi.fn();
    const settled = vi.fn();
    bus.on('ui:show-toast', toasts);
    bus.on('system-audio:start-settled', settled);

    // Through the bus, so the stop its listener emits for a throw counts too.
    bus.emit('system-audio:start');
    await vi.waitFor(() => expect(settled).toHaveBeenCalledTimes(1));
    await Promise.resolve();
    await Promise.resolve();

    expect(toasts).toHaveBeenCalledExactlyOnceWith(t('system_audio.pro_publish_failed'));
    expect(isSystemAudioActive()).toBe(false);
  });

  it('leaves prior playback untouched when audio initialization fails', async () => {
    const restoreSpy = preparePriorYouTubePlayback();
    const error = new Error('audio graph unavailable');
    vi.mocked(initAudio).mockRejectedValueOnce(error);
    stubDisplayMedia();

    await expect(startSystemAudioCapture()).rejects.toBe(error);

    expect(getState('playback.mode')).toBe('youtube');
    expect(getState('playback.activity')).toBe('playing');
    expect(getState('player.currentTrackMeta')).toEqual(youtubeMeta());
    expect(restoreSpy).not.toHaveBeenCalled();
    expect(lastDisplayCapture?.track.stop).toHaveBeenCalledTimes(1);
    expect(isSystemAudioActive()).toBe(false);
  });

  it('releases standard capture and resumes the parked broadcast when STOP rejects', async () => {
    const restoreSpy = preparePriorYouTubePlayback();
    const error = new Error('media stop failed');
    transport.stopAllMediaAsync.mockRejectedValueOnce(error);
    stubDisplayMedia();

    await expect(startSystemAudioCapture()).rejects.toBe(error);

    expect(restoreSpy).not.toHaveBeenCalled();
    expect(getState('playback.mode')).toBe('youtube');
    expect(getState('playback.activity')).toBe('playing');
    expect(lastDisplayCapture?.track.stop).toHaveBeenCalledTimes(1);
    expect(transfer.resumePendingBroadcastSuspension).toHaveBeenCalledWith(transfer.suspension);
    expect(transfer.discardPendingBroadcastSuspension).not.toHaveBeenCalled();
    expect(isSystemAudioActive()).toBe(false);
  });

  it('releases a PRO preparing lease and resumes the parked broadcast when STOP rejects', async () => {
    setProRoom();
    const restoreSpy = preparePriorYouTubePlayback();
    const error = new Error('media stop failed');
    transport.stopAllMediaAsync.mockRejectedValueOnce(error);
    stubDisplayMedia();

    await expect(startSystemAudioCapture()).rejects.toBe(error);

    expect(restoreSpy).not.toHaveBeenCalled();
    expect(getState('playback.mode')).toBe('youtube');
    expect(getState('playback.activity')).toBe('playing');
    expect(lastDisplayCapture?.track.stop).toHaveBeenCalledTimes(1);
    expect(proAudio.publish).not.toHaveBeenCalled();
    expect(proAudio.release).toHaveBeenCalledTimes(1);
    expect(transfer.resumePendingBroadcastSuspension).toHaveBeenCalledWith(transfer.suspension);
    expect(transfer.discardPendingBroadcastSuspension).not.toHaveBeenCalled();
    expect(isSystemAudioActive()).toBe(false);
  });

  it('restores the prior snapshot when the prepared graph has no analyser', async () => {
    const restoreSpy = preparePriorYouTubePlayback();
    vi.mocked(getAnalyser).mockReturnValueOnce(null);
    stubDisplayMedia();

    await startSystemAudioCapture();

    expect(restoreSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        videoId: 'video-1',
        queueItemId: YOUTUBE_QUEUE_ITEM_ID,
        autoplay: true,
      }),
    );
    expect(lastDisplayCapture?.track.stop).toHaveBeenCalledTimes(1);
    expect(transfer.resumePendingBroadcastSuspension).toHaveBeenCalledWith(transfer.suspension);
    expect(transfer.discardPendingBroadcastSuspension).not.toHaveBeenCalled();
    expect(isSystemAudioActive()).toBe(false);
  });

  it('restores standard playback when WebAudio graph construction throws after STOP', async () => {
    const restoreSpy = preparePriorYouTubePlayback();
    const error = new Error('media source construction failed');
    vi.spyOn(h.ctx, 'createMediaStreamSource').mockImplementationOnce(() => {
      throw error;
    });
    stubDisplayMedia();

    await expect(startSystemAudioCapture()).rejects.toBe(error);

    expect(restoreSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        videoId: 'video-1',
        queueItemId: YOUTUBE_QUEUE_ITEM_ID,
        autoplay: true,
      }),
    );
    expect(lastDisplayCapture?.track.stop).toHaveBeenCalledTimes(1);
    expect(transfer.resumePendingBroadcastSuspension).toHaveBeenCalledWith(transfer.suspension);
    expect(transfer.discardPendingBroadcastSuspension).not.toHaveBeenCalled();
    expect(isSystemAudioActive()).toBe(false);
  });

  it('leaves a PRO room video to the room checkpoint when setup fails after prior media STOP', async () => {
    setState('room.context', {
      kind: 'pro',
      roomId: '000001',
      role: 'member',
      coordinatorId: 'host-1',
      epoch: 1,
      snapshotRevision: 1,
      capabilities: ['playback.control'],
    });
    const restoreSpy = preparePriorYouTubePlayback();
    vi.mocked(getAnalyser).mockReturnValueOnce(null);
    stubDisplayMedia();

    await startSystemAudioCapture();

    expect(restoreSpy).not.toHaveBeenCalled();
    expect(getState('playback.mode')).toBeNull();
    expect(getState('playback.activity')).toBe('idle');
    expect(proAudio.publish).not.toHaveBeenCalled();
    expect(proAudio.release).toHaveBeenCalledTimes(1);
    expect(transfer.discardPendingBroadcastSuspension).toHaveBeenCalledWith(transfer.suspension);
    expect(transfer.resumePendingBroadcastSuspension).not.toHaveBeenCalled();
    expect(isSystemAudioActive()).toBe(false);
  });

  it('leaves a PRO room video to the room checkpoint when WebAudio graph construction throws after STOP', async () => {
    setProRoom();
    const restoreSpy = preparePriorYouTubePlayback();
    const error = new Error('media source construction failed');
    vi.spyOn(h.ctx, 'createMediaStreamSource').mockImplementationOnce(() => {
      throw error;
    });
    stubDisplayMedia();

    await expect(startSystemAudioCapture()).rejects.toBe(error);

    expect(restoreSpy).not.toHaveBeenCalled();
    expect(getState('playback.mode')).toBeNull();
    expect(getState('playback.activity')).toBe('idle');
    expect(lastDisplayCapture?.track.stop).toHaveBeenCalledTimes(1);
    expect(proAudio.publish).not.toHaveBeenCalled();
    expect(proAudio.release).toHaveBeenCalledTimes(1);
    expect(transfer.discardPendingBroadcastSuspension).toHaveBeenCalledWith(transfer.suspension);
    expect(transfer.resumePendingBroadcastSuspension).not.toHaveBeenCalled();
    expect(isSystemAudioActive()).toBe(false);
  });

  it('keeps the current media playing when a slow share window outlasted a PRO claim that is not given again', async () => {
    setProRoom();
    preparePriorYouTubePlayback();
    const toasts = vi.fn();
    bus.on('ui:show-toast', toasts);
    proAudio.confirm.mockRejectedValueOnce(new Error('claim unavailable'));
    stubDisplayMedia();

    await startSystemAudioCapture();

    expect(transport.stopAllMediaAsync).not.toHaveBeenCalled();
    expect(proAudio.publish).not.toHaveBeenCalled();
    expect(proAudio.release).toHaveBeenCalledTimes(1);
    expect(lastDisplayCapture?.track.stop).toHaveBeenCalledOnce();
    expect(getState('playback.mode')).toBe('youtube');
    expect(getState('playback.activity')).toBe('playing');
    expect(toasts).toHaveBeenCalledExactlyOnceWith(t('system_audio.pro_publish_failed'));
  });

  it('leaves a PRO room video to the room checkpoint when publication fails after prior media STOP', async () => {
    setState('room.context', {
      kind: 'pro',
      roomId: '000001',
      role: 'member',
      coordinatorId: 'host-1',
      epoch: 1,
      snapshotRevision: 1,
      capabilities: ['playback.control'],
    });
    const restoreSpy = preparePriorYouTubePlayback();
    proAudio.publish.mockRejectedValueOnce(new Error('publish unavailable'));
    stubDisplayMedia();

    await startSystemAudioCapture();

    expect(restoreSpy).not.toHaveBeenCalled();
    expect(getState('playback.mode')).toBeNull();
    expect(getState('playback.activity')).toBe('idle');
    expect(proAudio.publish).toHaveBeenCalledTimes(1);
    expect(proAudio.release).toHaveBeenCalledTimes(1);
    expect(isSystemAudioActive()).toBe(false);
  });

  describe('a PRO start that stopped a playing file', () => {
    /** Ends the start at one stage after its own STOP; resolves once it settled. */
    async function endStart(
      ending:
        | 'the setup fails'
        | 'the publication fails'
        | 'the capture ends during the STOP'
        | 'a Stop during the STOP'
        | 'a Stop during the publication'
        | 'a force-stop during the STOP'
        | 'a force-stop during the publication',
    ): Promise<void> {
      setProRoom();
      setPlaybackTrackMeta(fileMeta('room-track.mp3'));
      setState('playback.mode', 'file');
      setState('playback.activity', 'playing');
      transport.getTrackPosition.mockReturnValue(42);
      stubDisplayMedia();
      const signal = ending.startsWith('a Stop') ? 'system-audio:stop' : 'system-audio:force-stop';
      if (ending === 'the setup fails') vi.mocked(getAnalyser).mockReturnValueOnce(null);
      if (ending === 'the publication fails') {
        proAudio.publish.mockRejectedValueOnce(new Error('publish unavailable'));
      }
      if (ending.endsWith('during the STOP')) {
        transport.stopAllMediaAsync.mockImplementationOnce(async () => {
          await Promise.resolve();
          if (ending.startsWith('the capture')) lastDisplayCapture!.dispatchEnded();
          else bus.emit(signal);
          return true;
        });
      }
      if (ending.endsWith('during the publication')) {
        proAudio.publish.mockImplementationOnce(async () => {
          bus.emit(signal);
          throw new Error('publish aborted');
        });
      }
      await startSystemAudioCapture();
      expect(isSystemAudioActive()).toBe(false);
    }

    it.each([
      'the setup fails',
      'the publication fails',
      'the capture ends during the STOP',
      'a Stop during the STOP',
      'a Stop during the publication',
    ] as const)(
      'owes the room playback before it settles and shows the file paused when %s',
      async (ending) => {
        const order: string[] = [];
        proAudio.owePlayback.mockImplementation(() => order.push('owed'));
        bus.on('system-audio:start-settled', ({ started }) => order.push(`settled ${started}`));
        try {
          await endStart(ending);
        } finally {
          proAudio.owePlayback.mockReset();
        }
        expect(order).toEqual(['owed', 'settled false']);
        expect(getState('player.currentTrackMeta')?.title).toBe('room-track.mp3');
        expect(getState('player.pausedAt')).toBe(42);
        expect(getState('playback.mode')).toBe('file');
        expect(getState('playback.activity')).toBe('paused');
      },
    );

    it.each(['a force-stop during the STOP', 'a force-stop during the publication'] as const)(
      'owes nothing to the flow that takes over with %s',
      async (ending) => {
        await endStart(ending);
        expect(proAudio.owePlayback).not.toHaveBeenCalled();
        expect(getState('playback.activity')).not.toBe('paused');
      },
    );
  });
});

describe('system audio operating-cost limits', () => {
  it('keeps standard-room capture coordinator-only', async () => {
    setState('network.appRole', 'guest');
    setState('network.hostConn', {
      peer: 'host-1',
      open: true,
    } as DataConnection);
    const getDisplayMedia = stubDisplayMedia();

    await startSystemAudioCapture();

    expect(getDisplayMedia).not.toHaveBeenCalled();
    expect(isSystemAudioActive()).toBe(false);
  });

  it('allows sharing with four total devices, including the host', async () => {
    setConnectedGuests(MAX_SYSTEM_AUDIO_DEVICES - 1);
    const getDisplayMedia = stubDisplayMedia();

    await startSystemAudioCapture();

    expect(getDisplayMedia).toHaveBeenCalledTimes(1);
    expect(isSystemAudioActive()).toBe(true);
    bus.emit('system-audio:stop');
  });

  it('blocks sharing before the native picker when five total devices are connected', async () => {
    setConnectedGuests(MAX_SYSTEM_AUDIO_DEVICES);
    const getDisplayMedia = stubDisplayMedia();
    const toastSpy = vi.fn();
    bus.on('ui:show-toast', toastSpy);

    await startSystemAudioCapture();

    expect(getDisplayMedia).not.toHaveBeenCalled();
    expect(isSystemAudioActive()).toBe(false);
    expect(toastSpy).toHaveBeenCalledWith(
      t('system_audio.device_limit', { count: MAX_SYSTEM_AUDIO_DEVICES }),
    );
  });

  it.each([
    { devices: MAX_SYSTEM_AUDIO_DEVICES, asks: true },
    { devices: MAX_SYSTEM_AUDIO_DEVICES + 1, asks: false },
  ])('asks a PRO room of $devices devices for a surface: $asks', async ({ devices, asks }) => {
    setProRoom();
    setState(
      'network.lastKnownDeviceList',
      Array.from({ length: devices }, (_, index) => ({
        id: `participant-${index + 1}`,
        label: `Peer ${index + 1}`,
        status: 'connected',
        isHost: false,
        isOp: false,
      })),
    );
    const getDisplayMedia = stubDisplayMedia();
    const toasts = vi.fn();
    bus.on('ui:show-toast', toasts);

    await startSystemAudioCapture();

    expect(getDisplayMedia).toHaveBeenCalledTimes(asks ? 1 : 0);
    expect(proAudio.acquire).toHaveBeenCalledTimes(asks ? 1 : 0);
    if (!asks) {
      expect(toasts).toHaveBeenCalledExactlyOnceWith(
        t('system_audio.device_limit', { count: MAX_SYSTEM_AUDIO_DEVICES }),
      );
    }
  });

  it('discards a capture when a fifth device connects while the native picker is open', async () => {
    setConnectedGuests(MAX_SYSTEM_AUDIO_DEVICES - 1);
    let resolvePicker!: (stream: MediaStream) => void;
    const pickerResult = new Promise<MediaStream>((resolve) => {
      resolvePicker = resolve;
    });
    let selectedStream: MediaStream | null = null;
    stubDisplayMedia((stream) => {
      selectedStream = stream;
      return pickerResult;
    });
    const streamsReadySpy = vi.fn();
    bus.on('system-audio:streams-ready', streamsReadySpy);

    const startPromise = startSystemAudioCapture();
    await Promise.resolve();
    setConnectedGuests(MAX_SYSTEM_AUDIO_DEVICES);
    resolvePicker(selectedStream!);
    await startPromise;

    expect(lastDisplayCapture?.track.stop).toHaveBeenCalledTimes(1);
    expect(streamsReadySpy).not.toHaveBeenCalled();
    expect(isSystemAudioActive()).toBe(false);
  });

  it('does not resume a parked file after coordinator authority is lost in the picker', async () => {
    let resolvePicker!: (stream: MediaStream) => void;
    const pickerResult = new Promise<MediaStream>((resolve) => {
      resolvePicker = resolve;
    });
    let selectedStream: MediaStream | null = null;
    stubDisplayMedia((stream) => {
      selectedStream = stream;
      return pickerResult;
    });

    const startPromise = startSystemAudioCapture();
    await Promise.resolve();
    setState('network.appRole', 'guest');
    setState('network.hostConn', {
      peer: 'successor-host',
      open: true,
    } as DataConnection);
    resolvePicker(selectedStream!);
    await startPromise;

    expect(transport.stopAllMediaAsync).not.toHaveBeenCalled();
    expect(transfer.discardPendingBroadcastSuspension).toHaveBeenCalledWith(transfer.suspension);
    expect(transfer.resumePendingBroadcastSuspension).not.toHaveBeenCalled();
    expect(isSystemAudioActive()).toBe(false);
  });

  it('allows only one native capture start attempt at a time', async () => {
    let resolvePicker!: (stream: MediaStream) => void;
    const pickerResult = new Promise<MediaStream>((resolve) => {
      resolvePicker = resolve;
    });
    let selectedStream: MediaStream | null = null;
    const getDisplayMedia = stubDisplayMedia((stream) => {
      selectedStream = stream;
      return pickerResult;
    });

    const firstStart = startSystemAudioCapture();
    await Promise.resolve();
    const duplicateStart = startSystemAudioCapture();

    expect(getDisplayMedia).toHaveBeenCalledTimes(1);
    resolvePicker(selectedStream!);
    await Promise.all([firstStart, duplicateStart]);

    expect(isSystemAudioActive()).toBe(true);
    bus.emit('system-audio:stop');
  });

  it('starts PRO lease acquisition and the native picker in the same activation turn', async () => {
    setState('room.context', {
      kind: 'pro',
      roomId: '000001',
      role: 'member',
      coordinatorId: 'host-1',
      epoch: 1,
      snapshotRevision: 1,
      capabilities: ['playback.control'],
    });
    let resolveLease!: (state: unknown) => void;
    const leaseResult = new Promise((resolve) => {
      resolveLease = resolve;
    });
    proAudio.acquire.mockImplementationOnce(() => leaseResult);
    const getDisplayMedia = stubDisplayMedia();
    const streamsReadySpy = vi.fn();
    bus.on('system-audio:streams-ready', streamsReadySpy);

    const startPromise = startSystemAudioCapture();
    // Neither request may wait for the other: getDisplayMedia must execute
    // before the still-pending server lease settles, preserving user activation.
    expect(proAudio.acquire).toHaveBeenCalledTimes(1);
    expect(getDisplayMedia).toHaveBeenCalledTimes(1);
    expect(proAudio.publish).not.toHaveBeenCalled();

    resolveLease({
      generation: 1,
      status: 'preparing',
      ownerParticipantId: 'member-1',
      claimExpiresAt: Date.now() + 45_000,
      liveExpiresAt: null,
      publication: null,
    });
    await startPromise;

    expect(proAudio.publish).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'cap-track-1', contentHint: 'music' }),
    );
    expect(streamsReadySpy).not.toHaveBeenCalled();
    expect(isSystemAudioActive()).toBe(true);
    bus.emit('system-audio:stop');
  });

  it('blocks a PRO member before lease acquisition and the native picker when its coordinator is old', async () => {
    setState('room.context', {
      kind: 'pro',
      roomId: '000001',
      role: 'member',
      coordinatorId: 'host-1',
      epoch: 1,
      snapshotRevision: 1,
      capabilities: ['playback.control'],
    });
    proAudio.coordinatorCompatible = false;
    const getDisplayMedia = stubDisplayMedia();
    const toastSpy = vi.fn();
    bus.on('ui:show-toast', toastSpy);

    await startSystemAudioCapture();

    expect(proAudio.acquire).not.toHaveBeenCalled();
    expect(getDisplayMedia).not.toHaveBeenCalled();
    expect(toastSpy).toHaveBeenCalledWith(t('system_audio.pro_publish_failed'));
  });

  it('keeps a PRO publisher alive when coordinator responsibility moves away', async () => {
    setState('room.context', {
      kind: 'pro',
      roomId: '000001',
      role: 'coordinator',
      coordinatorId: 'host-1',
      epoch: 1,
      snapshotRevision: 1,
      capabilities: ['playback.control'],
    });
    stubDisplayMedia();
    await startSystemAudioCapture();
    const forceStopSpy = vi.fn();
    bus.on('system-audio:force-stop', forceStopSpy);

    setState('room.context', {
      ...getState('room.context'),
      role: 'member',
      coordinatorId: 'peer-1',
      epoch: 2,
    });

    expect(forceStopSpy).not.toHaveBeenCalled();
    expect(isSystemAudioActive()).toBe(true);
    bus.emit('system-audio:stop');
  });

  it('force-stops a PRO publisher silently when its room session resets', async () => {
    setState('room.context', {
      kind: 'pro',
      roomId: '000001',
      role: 'member',
      coordinatorId: 'host-1',
      epoch: 1,
      snapshotRevision: 1,
      capabilities: ['playback.control'],
    });
    stubDisplayMedia();
    await startSystemAudioCapture();
    const forceStopSpy = vi.fn();
    bus.on('system-audio:force-stop', forceStopSpy);

    bus.emit('pro-system-audio:lease-lost', 'reset');

    expect(forceStopSpy).toHaveBeenCalledTimes(1);
    expect(proAudio.release).toHaveBeenCalledTimes(1);
    expect(isSystemAudioActive()).toBe(false);
  });

  it('restores playback when a live PRO lease is authoritatively revoked', async () => {
    setState('room.context', {
      kind: 'pro',
      roomId: '000001',
      role: 'member',
      coordinatorId: 'host-1',
      epoch: 1,
      snapshotRevision: 1,
      capabilities: ['playback.control'],
    });
    stubDisplayMedia();
    await startSystemAudioCapture();
    const stopSpy = vi.fn();
    const forceStopSpy = vi.fn();
    bus.on('system-audio:stop', stopSpy);
    bus.on('system-audio:force-stop', forceStopSpy);

    bus.emit('pro-system-audio:lease-lost', 'authoritative-revocation');

    expect(stopSpy).toHaveBeenCalledTimes(1);
    expect(forceStopSpy).not.toHaveBeenCalled();
    expect(isSystemAudioActive()).toBe(false);
  });

  it.each([
    ['device-limit', 'system_audio.device_limit_stopped'],
    ['duration-limit', 'system_audio.duration_limit_stopped'],
    ['owner-lost', 'system_audio.owner_only_stopped'],
    ['connection-lost', 'system_audio.connection_lost_stopped'],
  ] as const)(
    'names the reason when a PRO share ends without the sharer (%s)',
    async (reason, message) => {
      setState('room.context', {
        kind: 'pro',
        roomId: '000001',
        role: 'member',
        coordinatorId: 'host-1',
        epoch: 1,
        snapshotRevision: 1,
        capabilities: ['playback.control'],
      });
      stubDisplayMedia();
      await startSystemAudioCapture();
      const toastSpy = vi.fn();
      bus.on('ui:show-toast', toastSpy);

      bus.emit('pro-system-audio:lease-lost', reason);

      expect(isSystemAudioActive()).toBe(false);
      expect(toastSpy).toHaveBeenCalledTimes(1);
      expect(toastSpy).toHaveBeenCalledWith(t(message, { count: 4 }));
    },
  );

  it('blocks the native picker when another PRO participant already owns the share', async () => {
    setState('room.context', {
      kind: 'pro',
      roomId: '000001',
      role: 'member',
      coordinatorId: 'host-1',
      epoch: 1,
      snapshotRevision: 1,
      capabilities: ['playback.control'],
    });
    Object.assign(proAudio.view, {
      initialized: true,
      phase: 'live',
      generation: 7,
      ownerParticipantId: 'member-2',
      canStart: false,
    });
    proAudio.ownerName = 'Peer 2';
    const getDisplayMedia = stubDisplayMedia();
    const toastSpy = vi.fn();
    bus.on('ui:show-toast', toastSpy);

    await startSystemAudioCapture();

    expect(proAudio.acquire).not.toHaveBeenCalled();
    expect(getDisplayMedia).not.toHaveBeenCalled();
    expect(toastSpy).toHaveBeenCalledWith(t('system_audio.owner_active', { name: 'Peer 2' }));
  });

  it.each(['preparing', 'live'] as const)(
    'asks to wait, without naming this person, while the room still holds their own %s lease',
    async (phase) => {
      setProRoom();
      Object.assign(proAudio.view, { phase, isLocalOwner: true, canStart: false });
      proAudio.ownerName = 'Peer 1';
      const getDisplayMedia = stubDisplayMedia();
      const toasts = vi.fn();
      bus.on('ui:show-toast', toasts);

      await startSystemAudioCapture();

      expect(getDisplayMedia).not.toHaveBeenCalled();
      expect(toasts).toHaveBeenCalledExactlyOnceWith(t('system_audio.pro_releasing'));
    },
  );

  it('rechecks capacity after asynchronous audio initialization', async () => {
    setConnectedGuests(MAX_SYSTEM_AUDIO_DEVICES - 1);
    let resolveInit!: () => void;
    vi.mocked(initAudio).mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          resolveInit = resolve;
        }),
    );
    stubDisplayMedia();

    const startPromise = startSystemAudioCapture();
    await vi.waitFor(() => expect(initAudio).toHaveBeenCalledTimes(1));
    setConnectedGuests(MAX_SYSTEM_AUDIO_DEVICES);
    resolveInit();
    await startPromise;

    expect(lastDisplayCapture?.track.stop).toHaveBeenCalledTimes(1);
    expect(isSystemAudioActive()).toBe(false);
  });

  it('suspends a pending file broadcast before the native picker and resumes it on denial', async () => {
    let rejectPicker!: (error: Error) => void;
    const getDisplayMedia = stubDisplayMedia(
      () =>
        new Promise<MediaStream>((_resolve, reject) => {
          rejectPicker = reject;
        }),
    );

    const startPromise = startSystemAudioCapture();

    expect(transfer.beginPendingBroadcastSuspension).toHaveBeenCalledTimes(1);
    expect(
      transfer.beginPendingBroadcastSuspension.mock.invocationCallOrder[0] ??
        Number.MAX_SAFE_INTEGER,
    ).toBeLessThan(getDisplayMedia.mock.invocationCallOrder[0] ?? 0);
    expect(transfer.resumePendingBroadcastSuspension).not.toHaveBeenCalled();
    expect(transfer.discardPendingBroadcastSuspension).not.toHaveBeenCalled();

    rejectPicker(new DOMException('Permission denied', 'NotAllowedError'));
    await startPromise;

    expect(transport.stopAllMediaAsync).not.toHaveBeenCalled();
    expect(transfer.resumePendingBroadcastSuspension).toHaveBeenCalledOnce();
    expect(transfer.resumePendingBroadcastSuspension).toHaveBeenCalledWith(transfer.suspension);
    expect(transfer.discardPendingBroadcastSuspension).not.toHaveBeenCalled();
  });

  it('discards the suspended broadcast only after previous media teardown commits', async () => {
    let settleStop!: (stopped: boolean) => void;
    transport.stopAllMediaAsync.mockImplementationOnce(
      () =>
        new Promise<boolean>((resolve) => {
          settleStop = resolve;
        }),
    );
    stubDisplayMedia();

    const startPromise = startSystemAudioCapture();
    await vi.waitFor(() => expect(transport.stopAllMediaAsync).toHaveBeenCalledTimes(1));
    expect(transfer.beginPendingBroadcastSuspension).toHaveBeenCalledTimes(1);
    expect(transfer.discardPendingBroadcastSuspension).not.toHaveBeenCalled();
    expect(transfer.resumePendingBroadcastSuspension).not.toHaveBeenCalled();
    expect(transfer.holdCurrentFileTransfers).not.toHaveBeenCalled();

    settleStop(true);
    await startPromise;

    expect(transfer.discardPendingBroadcastSuspension).toHaveBeenCalledOnce();
    expect(transfer.discardPendingBroadcastSuspension).toHaveBeenCalledWith(transfer.suspension);
    expect(transfer.resumePendingBroadcastSuspension).not.toHaveBeenCalled();
    expect(transfer.cancelOutgoingFileTransfers).not.toHaveBeenCalled();
    expect(transfer.holdCurrentFileTransfers).toHaveBeenCalledOnce();
  });

  it('resumes the suspended broadcast when previous media teardown cannot commit', async () => {
    transport.stopAllMediaAsync.mockResolvedValueOnce(false);
    stubDisplayMedia();

    await startSystemAudioCapture();

    expect(transfer.beginPendingBroadcastSuspension).toHaveBeenCalledTimes(1);
    expect(transfer.resumePendingBroadcastSuspension).toHaveBeenCalledOnce();
    expect(transfer.resumePendingBroadcastSuspension).toHaveBeenCalledWith(transfer.suspension);
    expect(transfer.discardPendingBroadcastSuspension).not.toHaveBeenCalled();
    expect(transfer.cancelOutgoingFileTransfers).not.toHaveBeenCalled();
    expect(transfer.holdCurrentFileTransfers).not.toHaveBeenCalled();
    expect(isSystemAudioActive()).toBe(false);
  });

  it('does not resurrect a capture cancelled while previous media teardown is pending', async () => {
    let settleStop!: (stopped: boolean) => void;
    transport.stopAllMediaAsync.mockImplementationOnce(
      () =>
        new Promise<boolean>((resolve) => {
          settleStop = resolve;
        }),
    );
    stubDisplayMedia();
    const streamsReadySpy = vi.fn();
    bus.on('system-audio:streams-ready', streamsReadySpy);

    const startPromise = startSystemAudioCapture();
    await vi.waitFor(() => expect(transport.stopAllMediaAsync).toHaveBeenCalledTimes(1));
    bus.emit('system-audio:force-stop');
    settleStop(true);
    await startPromise;

    expect(lastDisplayCapture?.track.stop).toHaveBeenCalledTimes(1);
    expect(streamsReadySpy).not.toHaveBeenCalled();
    expect(isSystemAudioActive()).toBe(false);
  });

  it('rechecks standard coordinator authority after previous media teardown', async () => {
    const restoreSpy = preparePriorYouTubePlayback();
    let settleStop!: (stopped: boolean) => void;
    transport.stopAllMediaAsync.mockImplementationOnce(
      () =>
        new Promise<boolean>((resolve) => {
          settleStop = resolve;
        }),
    );
    stubDisplayMedia();
    const streamsReadySpy = vi.fn();
    bus.on('system-audio:streams-ready', streamsReadySpy);

    const startPromise = startSystemAudioCapture();
    await vi.waitFor(() => expect(transport.stopAllMediaAsync).toHaveBeenCalledTimes(1));
    setState('network.appRole', 'guest');
    setState('network.hostConn', {
      peer: 'host-1',
      open: true,
    } as DataConnection);
    setPlaybackIdle();
    settleStop(true);
    await startPromise;

    expect(lastDisplayCapture?.track.stop).toHaveBeenCalledTimes(1);
    expect(streamsReadySpy).not.toHaveBeenCalled();
    expect(restoreSpy).not.toHaveBeenCalled();
    expect(getState('playback.mode')).toBeNull();
    expect(getState('playback.activity')).toBe('idle');
    expect(transfer.discardPendingBroadcastSuspension).toHaveBeenCalledWith(transfer.suspension);
    expect(transfer.resumePendingBroadcastSuspension).not.toHaveBeenCalled();
    expect(isSystemAudioActive()).toBe(false);
  });

  it('does not restore old media after PRO publication authority is lost during teardown', async () => {
    setState('room.context', {
      kind: 'pro',
      roomId: '000001',
      role: 'member',
      coordinatorId: 'host-1',
      epoch: 1,
      snapshotRevision: 1,
      capabilities: ['playback.control'],
    });
    const restoreSpy = preparePriorYouTubePlayback();
    let settleStop!: (stopped: boolean) => void;
    transport.stopAllMediaAsync.mockImplementationOnce(
      () =>
        new Promise<boolean>((resolve) => {
          settleStop = resolve;
        }),
    );
    stubDisplayMedia();

    const startPromise = startSystemAudioCapture();
    await vi.waitFor(() => expect(transport.stopAllMediaAsync).toHaveBeenCalledTimes(1));
    proAudio.coordinatorCompatible = false;
    setPlaybackIdle();
    settleStop(true);
    await startPromise;

    expect(lastDisplayCapture?.track.stop).toHaveBeenCalledTimes(1);
    expect(proAudio.publish).not.toHaveBeenCalled();
    expect(proAudio.release).toHaveBeenCalledTimes(1);
    expect(restoreSpy).not.toHaveBeenCalled();
    expect(getState('playback.mode')).toBeNull();
    expect(getState('playback.activity')).toBe('idle');
    expect(isSystemAudioActive()).toBe(false);
  });

  it('restores a same-room paused YouTube checkpoint when capacity rejects after media STOP', async () => {
    const restoreSpy = preparePriorYouTubePlayback();
    setPlaybackYouTubePaused();
    setState('player.pausedAt', 5);
    transport.getTrackPosition.mockReturnValue(44.5);
    setConnectedGuests(MAX_SYSTEM_AUDIO_DEVICES - 1);
    let settleStop!: (stopped: boolean) => void;
    transport.stopAllMediaAsync.mockImplementationOnce(
      () =>
        new Promise<boolean>((resolve) => {
          settleStop = resolve;
        }),
    );
    stubDisplayMedia();

    const startPromise = startSystemAudioCapture();
    await vi.waitFor(() => expect(transport.stopAllMediaAsync).toHaveBeenCalledTimes(1));
    const peers = setConnectedGuests(MAX_SYSTEM_AUDIO_DEVICES);
    setPlaybackIdle();
    settleStop(true);
    await startPromise;

    expect(isSystemAudioActive()).toBe(false);
    expect(restoreSpy).toHaveBeenCalledTimes(1);
    expect(restoreSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        queueItemId: YOUTUBE_QUEUE_ITEM_ID,
        videoId: 'video-1',
        autoplay: false,
        positionSeconds: 44.5,
      }),
    );
    // YouTube restoration owns its dedicated room-wide command path; the
    // system-audio compensation must not manufacture a file PAUSE.
    for (const peer of peers) {
      expect(peer.conn?.send).not.toHaveBeenCalled();
    }
  });

  it('restores a same-room legacy file checkpoint to host and guests after rejection', async () => {
    const queueItemId = '70000000-0000-4000-8000-000000000002';
    const meta = {
      queueItemId,
      type: 'file',
      name: 'resident-race.mp3',
      title: 'Resident race',
      videoId: null,
      playlistId: null,
    } satisfies PlaylistItem;
    setState('playlist.items', [meta]);
    setState('playlist.currentQueueItemId', queueItemId);
    setPlaybackTrackMeta(meta);
    setPlaybackFilePlaying();
    setState('player.pausedAt', 5);
    transport.getTrackPosition.mockReturnValue(28.25);
    setConnectedGuests(MAX_SYSTEM_AUDIO_DEVICES - 1);
    let settleStop!: (stopped: boolean) => void;
    transport.stopAllMediaAsync.mockImplementationOnce(
      () =>
        new Promise<boolean>((resolve) => {
          settleStop = resolve;
        }),
    );
    stubDisplayMedia();

    const startPromise = startSystemAudioCapture();
    await vi.waitFor(() => expect(transport.stopAllMediaAsync).toHaveBeenCalledTimes(1));
    const peers = setConnectedGuests(MAX_SYSTEM_AUDIO_DEVICES);
    setState('player.pausedAt', 0);
    setPlaybackIdle();
    settleStop(true);
    await startPromise;

    expect(isSystemAudioActive()).toBe(false);
    expect(getState('playlist.currentQueueItemId')).toBe(queueItemId);
    expect(getState('player.currentTrackMeta')).toBe(meta);
    expect(getState('player.pausedAt')).toBe(28.25);
    expect(getState('playback.mode')).toBe('file');
    expect(getState('playback.activity')).toBe('paused');
    expect(transfer.resumePendingBroadcastSuspension).toHaveBeenCalledWith(transfer.suspension);
    expect(transfer.discardPendingBroadcastSuspension).not.toHaveBeenCalled();
    for (const peer of peers) {
      expect(peer.conn?.send).toHaveBeenCalledWith({
        type: 'pause',
        time: 28.25,
        queueItemId,
        reason: 'seek',
      });
    }
  });

  it('does not restore a rejected start after switching between standard rooms', async () => {
    setState('network.sessionCode', '111111');
    setState('network.myId', 'host-room-a');
    const restoreSpy = preparePriorYouTubePlayback();
    setConnectedGuests(MAX_SYSTEM_AUDIO_DEVICES - 1);
    let settleStop!: (stopped: boolean) => void;
    transport.stopAllMediaAsync.mockImplementationOnce(
      () =>
        new Promise<boolean>((resolve) => {
          settleStop = resolve;
        }),
    );
    stubDisplayMedia();

    const startPromise = startSystemAudioCapture();
    await vi.waitFor(() => expect(transport.stopAllMediaAsync).toHaveBeenCalledTimes(1));
    setState('network.sessionCode', '222222');
    setState('network.myId', 'host-room-b');
    setConnectedGuests(MAX_SYSTEM_AUDIO_DEVICES);
    setPlaybackIdle();
    settleStop(true);
    await startPromise;

    expect(isSystemAudioActive()).toBe(false);
    expect(restoreSpy).not.toHaveBeenCalled();
    expect(getState('playback.mode')).toBeNull();
    expect(getState('playback.activity')).toBe('idle');
  });

  it('releases a PRO lease when previous media teardown cannot commit', async () => {
    setState('room.context', {
      kind: 'pro',
      roomId: '000001',
      role: 'member',
      coordinatorId: 'host-1',
      epoch: 1,
      snapshotRevision: 1,
      capabilities: ['playback.control'],
    });
    transport.stopAllMediaAsync.mockResolvedValueOnce(false);
    stubDisplayMedia();

    await startSystemAudioCapture();

    expect(lastDisplayCapture?.track.stop).toHaveBeenCalledTimes(1);
    expect(proAudio.release).toHaveBeenCalledTimes(1);
    expect(proAudio.publish).not.toHaveBeenCalled();
    expect(isSystemAudioActive()).toBe(false);
  });

  it('does not resurrect a capture whose native picker resolves after stop', async () => {
    let resolvePicker!: (stream: MediaStream) => void;
    stubDisplayMedia(
      (stream) =>
        new Promise<MediaStream>((resolve) => {
          resolvePicker = () => resolve(stream);
        }),
    );

    const startPromise = startSystemAudioCapture();
    await Promise.resolve();
    bus.emit('system-audio:force-stop');
    resolvePicker(null as unknown as MediaStream);
    await startPromise;

    expect(lastDisplayCapture?.track.stop).toHaveBeenCalledTimes(1);
    expect(initAudio).not.toHaveBeenCalled();
    expect(isSystemAudioActive()).toBe(false);
  });

  it('stops an active share once the fifth device connects', async () => {
    setConnectedGuests(MAX_SYSTEM_AUDIO_DEVICES - 1);
    const restoreSpy = await startShareWithPriorYouTube();
    const toastSpy = vi.fn();
    bus.on('ui:show-toast', toastSpy);
    const peers = setConnectedGuests(MAX_SYSTEM_AUDIO_DEVICES);

    bus.emit('network:peer-connected', peers.at(-1)!.conn!);
    bus.emit('network:peer-connected', peers.at(-1)!.conn!);

    expect(isSystemAudioActive()).toBe(false);
    expect(restoreSpy).toHaveBeenCalledTimes(1);
    expect(toastSpy).toHaveBeenCalledTimes(1);
    expect(toastSpy).toHaveBeenCalledWith(
      t('system_audio.device_limit_stopped', { count: MAX_SYSTEM_AUDIO_DEVICES }),
    );
  });

  it('ends a remote standard-room host share after two hours', async () => {
    vi.useFakeTimers();
    const [remote] = setConnectedGuests(1);
    remote.connectionType = 'remote';
    stubDisplayMedia();
    const toastSpy = vi.fn();
    bus.on('ui:show-toast', toastSpy);
    await startSystemAudioCapture();
    toastSpy.mockClear();

    vi.advanceTimersByTime(SYSTEM_AUDIO_SHARE_LIMIT_MS);

    expect(isSystemAudioActive()).toBe(false);
    expect(toastSpy).toHaveBeenCalledWith(t('system_audio.duration_limit_stopped'));
  });

  it('keeps a LAN-only standard-room share active past two hours', async () => {
    vi.useFakeTimers();
    setConnectedGuests(1);
    stubDisplayMedia();

    await startSystemAudioCapture();
    vi.advanceTimersByTime(SYSTEM_AUDIO_SHARE_LIMIT_MS + 60_000);

    expect(isSystemAudioActive()).toBe(true);
  });

  it('does not end an old LAN share while a late LAN peer is briefly unresolved', async () => {
    vi.useFakeTimers();
    const [peer] = setConnectedGuests(1);
    stubDisplayMedia();
    await startSystemAudioCapture();
    vi.advanceTimersByTime(SYSTEM_AUDIO_SHARE_LIMIT_MS + 60_000);

    peer.connectionType = 'unknown';
    bus.emit('network:peer-connected', peer.conn!);
    peer.connectionType = 'local';
    bus.emit('orchestrator:peer-evaluated', peer.id);
    vi.advanceTimersByTime(SYSTEM_AUDIO_SHARE_LIMIT_MS + 60_000);

    expect(isSystemAudioActive()).toBe(true);
  });

  it('starts a fresh two-hour limit when an old LAN share gains a remote route', async () => {
    vi.useFakeTimers();
    const [peer] = setConnectedGuests(1);
    stubDisplayMedia();
    await startSystemAudioCapture();
    vi.advanceTimersByTime(SYSTEM_AUDIO_SHARE_LIMIT_MS + 60_000);

    peer.connectionType = 'remote';
    bus.emit('orchestrator:peer-evaluated', peer.id);
    vi.advanceTimersByTime(SYSTEM_AUDIO_SHARE_LIMIT_MS - 1);
    expect(isSystemAudioActive()).toBe(true);

    vi.advanceTimersByTime(1);
    expect(isSystemAudioActive()).toBe(false);
  });

  it('clears the metered timer after the last SFU peer disconnects even before route cleanup', async () => {
    vi.useFakeTimers();
    const [remote] = setConnectedGuests(1);
    remote.connectionType = 'remote';
    stubDisplayMedia();
    await startSystemAudioCapture();
    beginSystemAudioShareDelivery([remote]);
    expect(promoteSystemAudioPeerDeliveryToSfu(remote)).toBe(true);

    setState('network.connectedPeers', []);
    bus.emit('network:peer-disconnected', remote.id);
    vi.advanceTimersByTime(SYSTEM_AUDIO_SHARE_LIMIT_MS + 60_000);

    expect(isSystemAudioActive()).toBe(true);
  });

  it('keeps a PRO LAN-direct share active past its compatibility timestamp', async () => {
    vi.useFakeTimers();
    setProRoom();
    proAudio.publish.mockResolvedValueOnce({
      generation: 1,
      status: 'live',
      ownerParticipantId: 'member-1',
      claimExpiresAt: null,
      liveExpiresAt: Date.now() + SYSTEM_AUDIO_SHARE_LIMIT_MS,
      publication: {
        publicationId: 'publication-direct-1',
        transport: 'lan-direct',
        protocolVersion: 2,
      },
    });
    stubDisplayMedia();

    await startSystemAudioCapture();
    vi.advanceTimersByTime(SYSTEM_AUDIO_SHARE_LIMIT_MS + 60_000);

    expect(isSystemAudioActive()).toBe(true);
    expect(proAudio.release).not.toHaveBeenCalled();
  });

  it.each([
    ['3 hours fast', 3 * 3_600_000, true],
    ['3 hours slow', -3 * 3_600_000, true],
    ['3 hours fast and not measured yet', 3 * 3_600_000, false],
  ])(
    'ends a PRO share two hours after its start on a device clock %s',
    async (_label, skewMs, known) => {
      const serverStart = Date.now();
      vi.useFakeTimers({ now: serverStart + skewMs });
      bindProRoomServerClock(() => (known ? Date.now() - skewMs : null));
      onTestFinished(() => bindProRoomServerClock(() => null));
      setProRoom();
      proAudio.publish.mockResolvedValueOnce({
        generation: 1,
        status: 'live',
        ownerParticipantId: 'member-1',
        claimExpiresAt: null,
        liveExpiresAt: serverStart + SYSTEM_AUDIO_SHARE_LIMIT_MS,
        publication: {
          publicationId: 'publication-sfu-1',
          sessionId: 'session-sfu-1',
          track: { trackName: 'stereo' },
        },
      });
      stubDisplayMedia();
      await startSystemAudioCapture();
      const toasts: string[] = [];
      bus.on('ui:show-toast', (message) => toasts.push(String(message)));

      vi.advanceTimersByTime(SYSTEM_AUDIO_SHARE_LIMIT_MS - SYSTEM_AUDIO_SHARE_LIMIT_NOTICE_MS - 1);
      expect(toasts).toEqual([]);
      vi.advanceTimersByTime(1);
      expect(toasts).toEqual([t('system_audio.duration_limit_soon')]);
      vi.advanceTimersByTime(SYSTEM_AUDIO_SHARE_LIMIT_NOTICE_MS - 1);
      expect(isSystemAudioActive()).toBe(true);
      vi.advanceTimersByTime(1);
      expect(isSystemAudioActive()).toBe(false);
    },
  );

  it('starts the PRO two-hour host timer from authoritative SFU promotion state', async () => {
    vi.useFakeTimers();
    setProRoom();
    proAudio.publish.mockResolvedValueOnce({
      generation: 1,
      status: 'live',
      ownerParticipantId: 'member-1',
      claimExpiresAt: null,
      liveExpiresAt: Date.now() + SYSTEM_AUDIO_SHARE_LIMIT_MS,
      publication: {
        publicationId: 'publication-promoted-1',
        transport: 'lan-direct',
        protocolVersion: 2,
      },
    });
    stubDisplayMedia();
    await startSystemAudioCapture();
    vi.advanceTimersByTime(30 * 60_000);

    const promotedExpiresAt = Date.now() + SYSTEM_AUDIO_SHARE_LIMIT_MS;
    Object.assign(proAudio.view, {
      phase: 'live',
      generation: 1,
      ownerParticipantId: 'member-1',
      isLocalOwner: true,
      canStart: false,
      canStop: true,
      liveExpiresAt: promotedExpiresAt,
      publication: {
        publicationId: 'publication-promoted-1',
        sessionId: 'session-promoted-1',
        tracks: [],
      },
    });
    bus.emit(
      'pro-system-audio:state-changed',
      {
        roomCode: '000001',
        initialized: true,
        phase: 'live',
        generation: 1,
        ownerParticipantId: 'member-1',
        isLocalOwner: true,
        localRequestPending: false,
        canStart: false,
        canStop: true,
        claimExpiresAt: null,
        liveExpiresAt: promotedExpiresAt,
      },
      null,
    );

    vi.advanceTimersByTime(SYSTEM_AUDIO_SHARE_LIMIT_MS - 1);
    expect(isSystemAudioActive()).toBe(true);
    vi.advanceTimersByTime(1);
    expect(isSystemAudioActive()).toBe(false);
  });

  describe('the notice before the two-hour limit', () => {
    const NOTICE_AFTER_MS = SYSTEM_AUDIO_SHARE_LIMIT_MS - SYSTEM_AUDIO_SHARE_LIMIT_NOTICE_MS;
    function collectToasts(): string[] {
      const toasts: string[] = [];
      bus.on('ui:show-toast', (message) => toasts.push(String(message)));
      return toasts;
    }

    it('tells the standard-room host once, whatever changes in the room around it', async () => {
      vi.useFakeTimers();
      const [remote] = setConnectedGuests(1);
      remote.connectionType = 'remote';
      stubDisplayMedia();
      await startSystemAudioCapture();
      const toasts = collectToasts();

      vi.advanceTimersByTime(NOTICE_AFTER_MS - 1);
      bus.emit('orchestrator:peer-evaluated', remote.id);
      expect(toasts).toEqual([]);
      vi.advanceTimersByTime(1);
      expect(toasts).toEqual([t('system_audio.duration_limit_soon')]);
      expect(isSystemAudioActive()).toBe(true);

      bus.emit('orchestrator:peer-evaluated', remote.id);
      vi.advanceTimersByTime(SYSTEM_AUDIO_SHARE_LIMIT_NOTICE_MS - 1);
      bus.emit('orchestrator:peer-evaluated', remote.id);
      expect(toasts).toEqual([t('system_audio.duration_limit_soon')]);
    });

    it('says nothing when the last remote device left before it', async () => {
      vi.useFakeTimers();
      const [remote] = setConnectedGuests(1);
      remote.connectionType = 'remote';
      stubDisplayMedia();
      await startSystemAudioCapture();
      const toasts = collectToasts();
      vi.advanceTimersByTime(60 * 60_000);

      setState('network.connectedPeers', []);
      bus.emit('network:peer-disconnected', remote.id);
      vi.advanceTimersByTime(SYSTEM_AUDIO_SHARE_LIMIT_MS);

      expect(toasts).toEqual([]);
    });

    it('names no time that has passed when the computer slept through it', async () => {
      vi.useFakeTimers();
      const [remote] = setConnectedGuests(1);
      remote.connectionType = 'remote';
      stubDisplayMedia();
      await startSystemAudioCapture();
      const toasts = collectToasts();
      vi.setSystemTime(Date.now() + 3 * 60_000);
      vi.advanceTimersByTime(NOTICE_AFTER_MS);

      expect(toasts).toEqual([]);
    });

    function reportDeadline(liveExpiresAt: number, generation: number): void {
      Object.assign(proAudio.view, {
        phase: 'live',
        generation,
        isLocalOwner: true,
        liveExpiresAt,
        publication: {
          publicationId: `publication-${generation}`,
          sessionId: `session-${generation}`,
          tracks: [],
        },
      });
      bus.emit('pro-system-audio:state-changed', { ...proAudio.view } as never, null);
    }

    it('follows the PRO deadline, and a new deadline gets its own notice', async () => {
      vi.useFakeTimers();
      setProRoom();
      stubDisplayMedia();
      await startSystemAudioCapture();
      const toasts = collectToasts();
      const first = Date.now() + SYSTEM_AUDIO_SHARE_LIMIT_MS;
      reportDeadline(first, 1);
      vi.advanceTimersByTime(NOTICE_AFTER_MS);
      reportDeadline(first, 1);
      expect(toasts).toEqual([t('system_audio.duration_limit_soon')]);

      reportDeadline(Date.now() + SYSTEM_AUDIO_SHARE_LIMIT_MS, 2);
      vi.advanceTimersByTime(NOTICE_AFTER_MS);
      expect(toasts).toHaveLength(2);
    });

    describe('in a PRO room that knows the time of its server', () => {
      let serverStartMs: number;
      let correctionMs: number;

      async function shareInProRoom(): Promise<string[]> {
        vi.useFakeTimers();
        const startedAt = performance.now();
        serverStartMs = Date.now();
        correctionMs = 0;
        bindProRoomServerClock(() => serverStartMs + performance.now() - startedAt + correctionMs);
        onTestFinished(() => bindProRoomServerClock(() => null));
        setProRoom();
        stubDisplayMedia();
        await startSystemAudioCapture();
        return collectToasts();
      }

      it('tells the sharer in time when the clock of the device is set during the share', async () => {
        const toasts = await shareInProRoom();
        const deadline = serverStartMs + SYSTEM_AUDIO_SHARE_LIMIT_MS;
        reportDeadline(deadline, 1);
        vi.advanceTimersByTime(60 * 60_000);
        vi.setSystemTime(Date.now() + 3 * 3_600_000);
        reportDeadline(deadline, 1);

        vi.advanceTimersByTime(NOTICE_AFTER_MS - 60 * 60_000 - 1);
        expect(toasts).toEqual([]);
        vi.advanceTimersByTime(1);
        expect(toasts).toEqual([t('system_audio.duration_limit_soon')]);
        expect(isSystemAudioActive()).toBe(true);
      });

      it('repeats nothing when the time of the server is measured a little earlier after it', async () => {
        const toasts = await shareInProRoom();
        const deadline = serverStartMs + SYSTEM_AUDIO_SHARE_LIMIT_MS;
        reportDeadline(deadline, 1);
        vi.advanceTimersByTime(NOTICE_AFTER_MS);
        expect(toasts).toHaveLength(1);

        correctionMs = -2_000;
        reportDeadline(deadline, 1);
        vi.advanceTimersByTime(10_000);
        expect(toasts).toHaveLength(1);
      });

      it('names no five minutes when fewer are left', async () => {
        const toasts = await shareInProRoom();
        reportDeadline(serverStartMs + 3 * 60_000, 1);
        vi.advanceTimersByTime(3 * 60_000 - 1);
        expect(toasts).toEqual([]);
        expect(isSystemAudioActive()).toBe(true);
      });
    });
  });

  it('clears the two-hour timer when sharing stops earlier', async () => {
    vi.useFakeTimers();
    stubDisplayMedia();
    await startSystemAudioCapture();
    const toastSpy = vi.fn();
    bus.on('ui:show-toast', toastSpy);

    bus.emit('system-audio:stop');
    toastSpy.mockClear();
    vi.advanceTimersByTime(SYSTEM_AUDIO_SHARE_LIMIT_MS);

    expect(toastSpy).not.toHaveBeenCalled();
  });
});

// The media source picker stays open while a share gets ready and shows one
// preparing state in both room kinds. It reads the start attempt this module
// owns and waits for its one settlement; it holds no pending flag of its own.
describe('capture start pending and settlement', () => {
  type Settlement = Readonly<{ started: boolean }>;

  function observeSettlements(): ReturnType<typeof vi.fn<(event: Settlement) => void>> {
    const settled = vi.fn<(event: Settlement) => void>();
    bus.on('system-audio:start-settled', settled);
    return settled;
  }

  function observeToasts(): ReturnType<typeof vi.fn<(message: string) => void>> {
    const toasts = vi.fn<(message: string) => void>();
    bus.on('ui:show-toast', toasts);
    return toasts;
  }

  function invocationOf(spy: ReturnType<typeof vi.fn>, message: string): number {
    const index = spy.mock.calls.findIndex(([value]) => value === message);
    expect(index, `${message} was shown`).toBeGreaterThanOrEqual(0);
    return spy.mock.invocationCallOrder[index]!;
  }

  it('reports the start pending in the activation turn and settles once as not started when the picker is cancelled', async () => {
    let rejectPicker!: (error: Error) => void;
    const getDisplayMedia = stubDisplayMedia(
      () =>
        new Promise<MediaStream>((_resolve, reject) => {
          rejectPicker = reject;
        }),
    );
    const settled = observeSettlements();
    const toasts = observeToasts();

    const startPromise = startSystemAudioCapture();

    // Still inside the click: the native picker was asked for and the attempt
    // is visible to the picker's option before anything settles.
    expect(getDisplayMedia).toHaveBeenCalledTimes(1);
    expect(isSystemAudioCaptureStartPending()).toBe(true);
    expect(settled).not.toHaveBeenCalled();

    rejectPicker(new DOMException('Permission denied', 'NotAllowedError'));
    await startPromise;

    expect(settled).toHaveBeenCalledTimes(1);
    expect(settled).toHaveBeenCalledWith({ started: false });
    expect(isSystemAudioCaptureStartPending()).toBe(false);
    expect(toasts).toHaveBeenCalledWith(t('system_audio.capture_denied'));
    expect(transport.stopAllMediaAsync).not.toHaveBeenCalled();
  });

  it('settles as started only after the standard share is published', async () => {
    stubDisplayMedia();
    const streamsReady = vi.fn();
    bus.on('system-audio:streams-ready', streamsReady);
    const toasts = observeToasts();
    let atSettlement: Record<string, unknown> | null = null;
    const settled = vi.fn<(event: Settlement) => void>(() => {
      atSettlement = {
        active: isSystemAudioActive(),
        mode: getState('playback.mode'),
        pending: isSystemAudioCaptureStartPending(),
      };
    });
    bus.on('system-audio:start-settled', settled);

    await startSystemAudioCapture();

    expect(settled).toHaveBeenCalledTimes(1);
    expect(settled).toHaveBeenCalledWith({ started: true });
    const startedToast = invocationOf(toasts, t('system_audio.started'));
    expect(streamsReady.mock.invocationCallOrder[0]).toBeLessThan(startedToast);
    expect(startedToast).toBeLessThan(settled.mock.invocationCallOrder[0]!);
    // The share is on and the slot is already clear when the picker hears it.
    expect(atSettlement).toEqual({ active: true, mode: 'system-audio', pending: false });
    bus.emit('system-audio:stop');
  });

  it('keeps a PRO start pending through the lease, the publish and the commit', async () => {
    setProRoom();
    let resolveLease!: (state: unknown) => void;
    proAudio.acquire.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveLease = resolve;
        }),
    );
    const getDisplayMedia = stubDisplayMedia();
    const settled = observeSettlements();
    const toasts = observeToasts();

    const startPromise = startSystemAudioCapture();
    expect(proAudio.acquire).toHaveBeenCalledTimes(1);
    expect(getDisplayMedia).toHaveBeenCalledTimes(1);
    expect(isSystemAudioCaptureStartPending()).toBe(true);

    // Held only from here, so an earlier failure leaves no queued publish.
    let resolvePublish!: (state: unknown) => void;
    proAudio.publish.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolvePublish = resolve;
        }),
    );
    resolveLease({
      generation: 1,
      status: 'preparing',
      ownerParticipantId: 'member-1',
      claimExpiresAt: Date.now() + 45_000,
      liveExpiresAt: null,
      publication: null,
    });
    await vi.waitFor(() => expect(proAudio.publish).toHaveBeenCalledTimes(1));
    // Granted and captured is not yet shared: the room has no live commit.
    expect(isSystemAudioCaptureStartPending()).toBe(true);
    expect(settled).not.toHaveBeenCalled();

    resolvePublish({
      generation: 1,
      status: 'live',
      ownerParticipantId: 'member-1',
      claimExpiresAt: null,
      liveExpiresAt: Date.now() + SYSTEM_AUDIO_SHARE_LIMIT_MS,
      publication: { publicationId: 'publication-1', sessionId: 'session-1', tracks: [] },
    });
    await startPromise;

    expect(settled).toHaveBeenCalledTimes(1);
    expect(settled).toHaveBeenCalledWith({ started: true });
    expect(invocationOf(toasts, t('system_audio.started'))).toBeLessThan(
      settled.mock.invocationCallOrder[0]!,
    );
    expect(isSystemAudioCaptureStartPending()).toBe(false);
    bus.emit('system-audio:stop');
  });

  it('settles a PRO start as not started when publication fails', async () => {
    setProRoom();
    proAudio.publish.mockRejectedValueOnce(new Error('publish unavailable'));
    stubDisplayMedia();
    const settled = observeSettlements();
    const toasts = observeToasts();

    await startSystemAudioCapture();

    expect(settled).toHaveBeenCalledTimes(1);
    expect(settled).toHaveBeenCalledWith({ started: false });
    expect(toasts).toHaveBeenCalledWith(t('system_audio.pro_publish_failed'));
    expect(isSystemAudioCaptureStartPending()).toBe(false);
    expect(getState('playback.activity')).toBe('idle');
    expect(isSystemAudioActive()).toBe(false);
  });

  it.each(['lease', 'publish'] as const)(
    'says the start failed, without naming this person, when the %s fails and the lease is left over',
    async (step) => {
      setProRoom();
      proAudio.ownerName = 'Peer 1';
      const fail = async (): Promise<never> => {
        Object.assign(proAudio.view, { phase: 'preparing', isLocalOwner: true, canStart: false });
        throw new Error('network unavailable');
      };
      if (step === 'lease') proAudio.acquire.mockImplementationOnce(fail);
      else proAudio.publish.mockImplementationOnce(fail);
      stubDisplayMedia();
      const toasts = observeToasts();

      await startSystemAudioCapture();

      expect(toasts).toHaveBeenCalledExactlyOnceWith(t('system_audio.pro_publish_failed'));
    },
  );

  // The room holds the lease the press asked for as preparing until it hears
  // the release. A press on an option that already read ready again would
  // only meet that lease (the "Preparing to share system audio" toast) and
  // open nothing, so the start lasts until the room has answered.
  it.each([
    {
      ending: 'the share window is cancelled',
      stub: () =>
        stubDisplayMedia(() =>
          Promise.reject(new DOMException('Permission denied', 'NotAllowedError')),
        ),
      toast: 'system_audio.capture_denied' as const,
    },
    {
      ending: 'the picked surface has no audio',
      stub: () => stubDisplayMedia(undefined, undefined, { withoutAudio: true }),
      toast: 'system_audio.no_audio_track' as const,
    },
    {
      ending: 'the shared audio ends before the start',
      stub: () =>
        stubDisplayMedia((stream) => {
          lastDisplayCapture!.dispatchEnded();
          return Promise.resolve(stream);
        }),
      toast: null,
    },
  ])(
    'keeps a PRO start pending until the room answers its lease release when $ending',
    async ({ stub, toast }) => {
      setProRoom();
      let answerRelease!: () => void;
      proAudio.release.mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            answerRelease = () => resolve(null);
          }),
      );
      stub();
      const settled = observeSettlements();
      const toasts = observeToasts();

      const startPromise = startSystemAudioCapture();
      await vi.waitFor(() => expect(proAudio.release).toHaveBeenCalledTimes(1));

      // The message is already up; the start is not over yet.
      if (toast) expect(toasts).toHaveBeenCalledWith(t(toast));
      else expect(toasts).not.toHaveBeenCalled();
      expect(isSystemAudioCaptureStartPending()).toBe(true);
      expect(settled).not.toHaveBeenCalled();

      answerRelease();
      await startPromise;

      expect(settled).toHaveBeenCalledTimes(1);
      expect(settled).toHaveBeenCalledWith({ started: false });
      expect(isSystemAudioCaptureStartPending()).toBe(false);
      expect(isSystemAudioActive()).toBe(false);
    },
  );

  it('settles a PRO start that waits for its lease release once when a stop arrives meanwhile', async () => {
    setProRoom();
    let answerRelease!: () => void;
    proAudio.release.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          answerRelease = () => resolve(null);
        }),
    );
    stubDisplayMedia(() =>
      Promise.reject(new DOMException('Permission denied', 'NotAllowedError')),
    );
    const settled = observeSettlements();

    const startPromise = startSystemAudioCapture();
    await vi.waitFor(() => expect(proAudio.release).toHaveBeenCalledTimes(1));
    bus.emit('system-audio:force-stop');

    expect(settled).toHaveBeenCalledTimes(1);
    expect(settled).toHaveBeenCalledWith({ started: false });
    expect(isSystemAudioCaptureStartPending()).toBe(false);

    answerRelease();
    await startPromise;

    expect(settled).toHaveBeenCalledTimes(1);
  });

  it('settles once as not started when a stop supersedes the pending picker', async () => {
    let resolvePicker!: () => void;
    stubDisplayMedia(
      (stream) =>
        new Promise<MediaStream>((resolve) => {
          resolvePicker = () => resolve(stream);
        }),
    );
    const settled = observeSettlements();

    const startPromise = startSystemAudioCapture();
    bus.emit('system-audio:force-stop');

    // The stop clears the slot, so it settles the start, there and then.
    expect(settled).toHaveBeenCalledTimes(1);
    expect(settled).toHaveBeenCalledWith({ started: false });
    expect(isSystemAudioCaptureStartPending()).toBe(false);

    resolvePicker();
    await startPromise;

    expect(settled).toHaveBeenCalledTimes(1);
    expect(lastDisplayCapture?.track.stop).toHaveBeenCalledTimes(1);
    expect(initAudio).not.toHaveBeenCalled();
  });

  // Chromium says why a NotAllowedError happened only in its message.
  it.each([
    new DOMException('Permission denied by system', 'NotAllowedError'),
    new DOMException('Could not start video source', 'NotReadableError'),
    new DOMException('Requested device not found', 'NotFoundError'),
  ])('never calls a blocked or failed share window cancelled: $message', async (error) => {
    stubDisplayMedia(() => Promise.reject(error));
    const toasts = observeToasts();

    await startSystemAudioCapture();

    expect(toasts).toHaveBeenCalledExactlyOnceWith(t('system_audio.pro_publish_failed'));
  });

  it.each([
    { displaySurface: 'window', toast: 'system_audio.no_audio_window' as const },
    { displaySurface: 'browser', toast: 'system_audio.no_audio_track' as const },
    { displaySurface: 'monitor', toast: 'system_audio.no_audio_track' as const },
  ])(
    'tells what to do about a picked $displaySurface without audio',
    async ({ displaySurface, toast }) => {
      stubDisplayMedia(undefined, { displaySurface }, { withoutAudio: true });
      const toasts = observeToasts();

      await startSystemAudioCapture();

      expect(toasts).toHaveBeenCalledExactlyOnceWith(t(toast));
    },
  );

  it('settles as not started when the picked surface has no audio track', async () => {
    stubDisplayMedia(undefined, undefined, { withoutAudio: true });
    const settled = observeSettlements();
    const toasts = observeToasts();

    await startSystemAudioCapture();

    expect(toasts).toHaveBeenCalledWith(t('system_audio.no_audio_track'));
    expect(settled).toHaveBeenCalledTimes(1);
    expect(settled).toHaveBeenCalledWith({ started: false });
    expect(isSystemAudioCaptureStartPending()).toBe(false);
  });

  it('ignores a duplicate start without a second settle', async () => {
    let resolvePicker!: () => void;
    const getDisplayMedia = stubDisplayMedia(
      (stream) =>
        new Promise<MediaStream>((resolve) => {
          resolvePicker = () => resolve(stream);
        }),
    );
    const settled = observeSettlements();

    const firstStart = startSystemAudioCapture();
    await startSystemAudioCapture();

    expect(getDisplayMedia).toHaveBeenCalledTimes(1);
    expect(settled).not.toHaveBeenCalled();
    expect(isSystemAudioCaptureStartPending()).toBe(true);

    resolvePicker();
    await firstStart;

    expect(settled).toHaveBeenCalledTimes(1);
    expect(settled).toHaveBeenCalledWith({ started: true });
    bus.emit('system-audio:stop');
  });

  it('settles once as not started when the attempt throws and its listener stops the share', async () => {
    vi.mocked(initAudio).mockRejectedValueOnce(new Error('audio unavailable'));
    stubDisplayMedia();
    const settled = observeSettlements();
    const stopSpy = vi.fn();
    bus.on('system-audio:stop', stopSpy);

    bus.emit('system-audio:start');
    expect(isSystemAudioCaptureStartPending()).toBe(true);
    await vi.waitFor(() => expect(stopSpy).toHaveBeenCalledTimes(1));

    // The attempt settled its own slot; the stop that follows finds it clear.
    expect(settled).toHaveBeenCalledTimes(1);
    expect(settled).toHaveBeenCalledWith({ started: false });
    expect(isSystemAudioCaptureStartPending()).toBe(false);
  });

  // Owner decision 2026-11-17: once the share window returns a capture with
  // live audio, the picker closes and the play tab shows the share preparing
  // while the attempt goes on. The capture says when (start-captured) and
  // keeps the captured surface with its slot until the attempt settles.
  function observeCaptures(): ReturnType<typeof vi.fn<() => void>> {
    const captured = vi.fn<() => void>();
    bus.on('system-audio:start-captured', captured);
    return captured;
  }

  function preparingLease(): unknown {
    return {
      generation: 1,
      status: 'preparing',
      ownerParticipantId: 'member-1',
      claimExpiresAt: Date.now() + 45_000,
      liveExpiresAt: null,
      publication: null,
    };
  }

  it('reports the capture once it holds live audio, before the standard start stops the previous media, and clears it with the settlement', async () => {
    stubDisplayMedia(undefined, { displaySurface: 'browser' });
    const order: string[] = [];
    const captured = vi.fn(() => {
      order.push(
        `captured ${String(getSystemAudioCapturedStartSurface())} pending ${String(
          isSystemAudioCaptureStartPending(),
        )}`,
      );
    });
    bus.on('system-audio:start-captured', captured);
    transport.stopAllMediaAsync.mockImplementationOnce(async () => {
      order.push('previous media stopped');
      return true;
    });
    bus.on('system-audio:streams-ready', () => order.push('share on'));
    bus.on('system-audio:start-settled', ({ started }) => {
      order.push(`settled ${String(started)} ${String(getSystemAudioCapturedStartSurface())}`);
    });

    await startSystemAudioCapture();

    expect(captured).toHaveBeenCalledTimes(1);
    expect(order).toEqual([
      'captured browser pending true',
      'previous media stopped',
      'share on',
      'settled true null',
    ]);
    expect(getSystemAudioCapturedStartSurface()).toBeNull();
    bus.emit('system-audio:stop');
  });

  it('reports a PRO capture while its lease is unanswered and keeps it through the publish until the share is on', async () => {
    setProRoom();
    let resolveLease!: (state: unknown) => void;
    proAudio.acquire.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveLease = resolve;
        }),
    );
    stubDisplayMedia(undefined, { displaySurface: 'window' });
    const captured = observeCaptures();
    let surfaceAtSettlement: unknown = 'unread';
    const settled = vi.fn<(event: Settlement) => void>(() => {
      surfaceAtSettlement = getSystemAudioCapturedStartSurface();
    });
    bus.on('system-audio:start-settled', settled);

    const startPromise = startSystemAudioCapture();
    expect(getSystemAudioCapturedStartSurface()).toBeNull();
    await vi.waitFor(() => expect(captured).toHaveBeenCalledTimes(1));

    // Captured while the room has not answered the lease.
    expect(getSystemAudioCapturedStartSurface()).toBe('window');
    expect(isSystemAudioCaptureStartPending()).toBe(true);
    expect(transport.stopAllMediaAsync).not.toHaveBeenCalled();
    expect(proAudio.publish).not.toHaveBeenCalled();

    let resolvePublish!: (state: unknown) => void;
    proAudio.publish.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolvePublish = resolve;
        }),
    );
    resolveLease(preparingLease());
    await vi.waitFor(() => expect(proAudio.publish).toHaveBeenCalledTimes(1));

    // Claimed and publishing is not yet on.
    expect(getState('playback.mode')).toBe('system-audio');
    expect(getSystemAudioCapturedStartSurface()).toBe('window');
    expect(settled).not.toHaveBeenCalled();

    resolvePublish({
      generation: 1,
      status: 'live',
      ownerParticipantId: 'member-1',
      claimExpiresAt: null,
      liveExpiresAt: Date.now() + SYSTEM_AUDIO_SHARE_LIMIT_MS,
      publication: { publicationId: 'publication-1', sessionId: 'session-1', tracks: [] },
    });
    await startPromise;

    expect(settled).toHaveBeenCalledExactlyOnceWith({ started: true });
    expect(surfaceAtSettlement).toBeNull();
    expect(captured).toHaveBeenCalledTimes(1);
    bus.emit('system-audio:stop');
  });

  it.each([
    {
      ending: 'the share window is cancelled',
      stub: () =>
        stubDisplayMedia(() =>
          Promise.reject(new DOMException('Permission denied', 'NotAllowedError')),
        ),
    },
    {
      ending: 'the picked surface has no audio',
      stub: () => stubDisplayMedia(undefined, undefined, { withoutAudio: true }),
    },
    {
      ending: 'the shared audio ends before the start',
      stub: () =>
        stubDisplayMedia((stream) => {
          lastDisplayCapture!.dispatchEnded();
          return Promise.resolve(stream);
        }),
    },
  ])('reports no capture when $ending', async ({ stub }) => {
    stub();
    const captured = observeCaptures();
    const settled = observeSettlements();

    await startSystemAudioCapture();

    expect(settled).toHaveBeenCalledExactlyOnceWith({ started: false });
    expect(captured).not.toHaveBeenCalled();
    expect(getSystemAudioCapturedStartSurface()).toBeNull();
  });

  it('reports no capture for a share window that answers after a stop', async () => {
    let resolvePicker!: () => void;
    stubDisplayMedia(
      (stream) =>
        new Promise<MediaStream>((resolve) => {
          resolvePicker = () => resolve(stream);
        }),
    );
    const captured = observeCaptures();

    const startPromise = startSystemAudioCapture();
    bus.emit('system-audio:force-stop');
    resolvePicker();
    await startPromise;

    expect(captured).not.toHaveBeenCalled();
    expect(getSystemAudioCapturedStartSurface()).toBeNull();
    expect(lastDisplayCapture?.track.stop).toHaveBeenCalledTimes(1);
  });

  it('clears the reported capture before a stop settles the captured start', async () => {
    setProRoom();
    let resolveLease!: (state: unknown) => void;
    proAudio.acquire.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveLease = resolve;
        }),
    );
    stubDisplayMedia();
    const captured = observeCaptures();
    let surfaceAtSettlement: unknown = 'unread';
    const settled = vi.fn<(event: Settlement) => void>(() => {
      surfaceAtSettlement = getSystemAudioCapturedStartSurface();
    });
    bus.on('system-audio:start-settled', settled);

    const startPromise = startSystemAudioCapture();
    await vi.waitFor(() => expect(captured).toHaveBeenCalledTimes(1));
    expect(getSystemAudioCapturedStartSurface()).toBe('display');

    bus.emit('system-audio:force-stop');

    expect(settled).toHaveBeenCalledExactlyOnceWith({ started: false });
    expect(surfaceAtSettlement).toBeNull();
    expect(getSystemAudioCapturedStartSurface()).toBeNull();

    // The lease the stopped start asked for answers late: nothing more.
    resolveLease(preparingLease());
    await startPromise;

    expect(settled).toHaveBeenCalledTimes(1);
    expect(captured).toHaveBeenCalledTimes(1);
    expect(getSystemAudioCapturedStartSurface()).toBeNull();
    expect(isSystemAudioActive()).toBe(false);
  });

  // A newer choice before the capture's own STOP (a track choice, another
  // controller's change) supersedes the attempt: it can
  // only end once its wait returns. The play tab's title reads the surface
  // when the newer track's metadata arrives, so the capture stops reporting
  // it from the newer load on, while the attempt runs until it settles.
  /** The surface the title would read at each change of the track metadata. */
  function observeSurfaceAtTrackMeta(): unknown[] {
    const reads: unknown[] = [];
    bus.on('state:player.currentTrackMeta', () => {
      reads.push(getSystemAudioCapturedStartSurface());
    });
    return reads;
  }

  it('stops reporting a PRO capture once a newer load supersedes it while the lease is unanswered, and settles after the lease release', async () => {
    setProRoom();
    setPlaybackTrackMeta(fileMeta('night-drive.flac'));
    setPlaybackFilePlaying();
    let resolveLease!: (state: unknown) => void;
    proAudio.acquire.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveLease = resolve;
        }),
    );
    let answerRelease!: () => void;
    proAudio.release.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          answerRelease = () => resolve(null);
        }),
    );
    stubDisplayMedia();
    const captured = observeCaptures();
    const settled = observeSettlements();
    const forceStops = vi.fn();
    bus.on('system-audio:force-stop', forceStops);

    const startPromise = startSystemAudioCapture();
    await vi.waitFor(() => expect(captured).toHaveBeenCalledTimes(1));
    expect(getSystemAudioCapturedStartSurface()).toBe('display');
    const surfaceAtTrackMeta = observeSurfaceAtTrackMeta();

    // The newer load's teardown starts a new load epoch, then the newer track
    // takes the player. The capture holds no stream yet, so nothing stops it.
    stopAllMedia({ cancelInFlight: true, silent: true });
    setPlaybackTrackMeta(fileMeta('next-track.flac'));
    setPlaybackFilePlaying();

    expect(forceStops).not.toHaveBeenCalled();
    expect(surfaceAtTrackMeta).toEqual([null]);
    expect(getSystemAudioCapturedStartSurface()).toBeNull();
    // The attempt still waits for the room, so the picker's option stays
    // preparing, as it does for every PRO start until the room has answered.
    expect(isSystemAudioCaptureStartPending()).toBe(true);
    expect(settled).not.toHaveBeenCalled();

    // The lease answers: the attempt sees the newer load and releases it.
    resolveLease(preparingLease());
    await vi.waitFor(() => expect(proAudio.release).toHaveBeenCalledTimes(1));
    expect(transport.stopAllMediaAsync).not.toHaveBeenCalled();
    expect(getSystemAudioCapturedStartSurface()).toBeNull();
    expect(settled).not.toHaveBeenCalled();

    answerRelease();
    await startPromise;

    expect(settled).toHaveBeenCalledExactlyOnceWith({ started: false });
    expect(captured).toHaveBeenCalledTimes(1);
    expect(getSystemAudioCapturedStartSurface()).toBeNull();
    expect(getState('player.currentTrackMeta')?.name).toBe('next-track.flac');
    expect(getState('playback.mode')).toBe('file');
    expect(isSystemAudioActive()).toBe(false);
  });

  it.each(['in the share window', 'during audio initialization'] as const)(
    'starts the share when the queue moves on by itself %s, and not after a choice on top of it',
    async (stage) => {
      const nextQueueItemId = '00000000-0000-4000-8000-000000000002';
      const moveOn = async (byItself: boolean): Promise<void> => {
        const { playTrack } = await import('../../player/playlist.ts');
        const next = () => playTrack(nextQueueItemId);
        await (byItself ? runAutomaticLoad(next) : next());
      };
      for (const chosenAfterwards of [false, true]) {
        const restored = preparePriorYouTubePlayback();
        setState('playlist.items', [
          ...getState('playlist.items'),
          {
            queueItemId: nextQueueItemId,
            type: 'youtube',
            name: 'Next video',
            title: 'Next video',
            videoId: 'video-2',
            playlistId: null,
          },
        ]);
        let release!: () => void;
        const wait = new Promise<void>((resolve) => {
          release = resolve;
        });
        if (stage === 'in the share window') {
          stubDisplayMedia((stream) => wait.then(() => stream));
        } else {
          stubDisplayMedia();
          vi.mocked(initAudio).mockImplementationOnce(() => wait);
        }
        const settled = observeSettlements();
        transport.stopAllMediaAsync.mockClear();

        const startPromise = startSystemAudioCapture();
        if (stage === 'during audio initialization') {
          await vi.waitFor(() => expect(getSystemAudioCapturedStartSurface()).toBe('display'));
        }
        await moveOn(true);
        if (stage === 'during audio initialization') {
          expect(getSystemAudioCapturedStartSurface()).toBe('display');
        }
        if (chosenAfterwards) {
          await moveOn(false);
          await moveOn(true);
        }
        release();
        await startPromise;

        expect(settled).toHaveBeenCalledExactlyOnceWith({ started: !chosenAfterwards });
        expect(isSystemAudioActive()).toBe(!chosenAfterwards);
        // The share's own STOP ends the load the queue had begun.
        if (chosenAfterwards) expect(transport.stopAllMediaAsync).not.toHaveBeenCalled();
        else {
          expect(transport.stopAllMediaAsync).toHaveBeenCalledExactlyOnceWith({
            silent: true,
            cancelInFlight: true,
          });
          bus.emit('system-audio:stop');
          expect(restored).toHaveBeenCalledExactlyOnceWith(
            expect.objectContaining({ queueItemId: nextQueueItemId, videoId: 'video-2' }),
          );
        }
      }
    },
  );

  it('stops reporting a standard capture once a newer selection supersedes it during audio initialization', async () => {
    preparePriorYouTubePlayback();
    const successorQueueItemId = '00000000-0000-4000-8000-000000000002';
    const successorItem: PlaylistItem = {
      queueItemId: successorQueueItemId,
      type: 'youtube',
      name: 'New video',
      title: 'New video',
      videoId: 'video-2',
      playlistId: null,
    };
    setState('playlist.items', [...getState('playlist.items'), successorItem]);
    let finishInitialization!: () => void;
    vi.mocked(initAudio).mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          finishInitialization = resolve;
        }),
    );
    stubDisplayMedia();
    const captured = observeCaptures();
    const settled = observeSettlements();

    const startPromise = startSystemAudioCapture();
    await vi.waitFor(() => expect(initAudio).toHaveBeenCalledOnce());
    expect(captured).toHaveBeenCalledTimes(1);
    expect(getSystemAudioCapturedStartSurface()).toBe('display');
    const surfaceAtTrackMeta = observeSurfaceAtTrackMeta();

    // A click on the next video, through the real playlist entry point.
    const { playTrack } = await import('../../player/playlist.ts');
    await playTrack(successorQueueItemId);

    expect(getState('player.currentTrackMeta')?.videoId).toBe('video-2');
    expect(surfaceAtTrackMeta).toEqual([null]);
    expect(getSystemAudioCapturedStartSurface()).toBeNull();
    expect(isSystemAudioCaptureStartPending()).toBe(true);
    expect(settled).not.toHaveBeenCalled();

    finishInitialization();
    await startPromise;

    expect(settled).toHaveBeenCalledExactlyOnceWith({ started: false });
    expect(transport.stopAllMediaAsync).not.toHaveBeenCalled();
    expect(getSystemAudioCapturedStartSurface()).toBeNull();
    expect(getState('player.currentTrackMeta')?.videoId).toBe('video-2');
    expect(getState('playback.mode')).toBe('youtube');
  });

  it('keeps reporting a PRO capture after its own STOP until the share is on, and a newer load from then on clears it with the settlement', async () => {
    setProRoom();
    const actualTransport = await vi.importActual<typeof import('../../player/transport.ts')>(
      '../../player/transport.ts',
    );
    // The capture's own STOP starts a new load epoch, as in the app.
    transport.stopAllMediaAsync.mockImplementationOnce(actualTransport.stopAllMediaAsync);
    let resolvePublish!: (state: unknown) => void;
    proAudio.publish.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolvePublish = resolve;
        }),
    );
    stubDisplayMedia();
    const settled = observeSettlements();
    const surfaceAtTrackMeta = observeSurfaceAtTrackMeta();

    const startPromise = startSystemAudioCapture();
    await vi.waitFor(() => expect(proAudio.publish).toHaveBeenCalledTimes(1));

    // The share claimed the player and publishes; it is not on yet.
    expect(transport.stopAllMediaAsync).toHaveBeenCalledTimes(1);
    expect(getState('playback.mode')).toBe('system-audio');
    expect(surfaceAtTrackMeta).toEqual(['display']);
    expect(getSystemAudioCapturedStartSurface()).toBe('display');
    expect(settled).not.toHaveBeenCalled();

    // The capture holds the stream now, so a newer load force-stops it.
    stopAllMedia({ cancelInFlight: true, silent: true });

    expect(settled).toHaveBeenCalledExactlyOnceWith({ started: false });
    expect(getSystemAudioCapturedStartSurface()).toBeNull();
    expect(isSystemAudioActive()).toBe(false);

    resolvePublish(preparingLease());
    await startPromise;

    expect(settled).toHaveBeenCalledTimes(1);
    expect(getSystemAudioCapturedStartSurface()).toBeNull();
  });
  // A start that a stop, a newer playback choice, a room change or an ended
  // track supersedes ends without a toast, because the newer state is what
  // the person sees. Its info line names the reason, so a share that ends
  // this way leaves a line in a shared log instead of a gap (2026-11-18).
  /**
   * The superseded-start lines logged at info level, in order and with every
   * argument, so a row pins one line per ending and its exact reasons.
   */
  function observeSupersededStarts(): () => unknown[][] {
    const info = vi.spyOn(log, 'info');
    onTestFinished(() => info.mockRestore());
    return () =>
      info.mock.calls.filter(
        ([message]) =>
          typeof message === 'string' &&
          message.startsWith('[SystemAudio] Capture start superseded'),
      );
  }

  it('logs why a start ends quietly when a newer load arrives while the share window is open', async () => {
    const superseded = observeSupersededStarts();
    let resolvePicker!: () => void;
    stubDisplayMedia(
      (stream) =>
        new Promise<MediaStream>((resolve) => {
          resolvePicker = () => resolve(stream);
        }),
    );
    const settled = observeSettlements();

    const startPromise = startSystemAudioCapture();
    await Promise.resolve();
    // A newer load's teardown starts a new load epoch while the window is open.
    stopAllMedia({ cancelInFlight: true, silent: true });
    resolvePicker();
    await startPromise;

    expect(settled).toHaveBeenCalledExactlyOnceWith({ started: false });
    expect(lastDisplayCapture?.track.stop).toHaveBeenCalledTimes(1);
    expect(superseded()).toEqual([
      ['[SystemAudio] Capture start superseded after the share window:', 'newer playback'],
    ]);
  });

  // The shared source can end before the attempt attaches its listener, so
  // the window returns audio that has already ended. Nothing is committed
  // yet, so no stop runs and no toast shows: the line is all the log holds.
  it.each(['standard', 'PRO'] as const)(
    'logs why a %s start ends quietly when the share window returns audio that has already ended',
    async (room) => {
      const superseded = observeSupersededStarts();
      if (room === 'PRO') setProRoom();
      stubDisplayMedia((stream) => {
        lastDisplayCapture!.dispatchEnded();
        return Promise.resolve(stream);
      });
      const captured = observeCaptures();
      const settled = observeSettlements();
      const toasts = observeToasts();

      await startSystemAudioCapture();

      expect(settled).toHaveBeenCalledExactlyOnceWith({ started: false });
      expect(captured).not.toHaveBeenCalled();
      expect(toasts).not.toHaveBeenCalled();
      expect(proAudio.release).toHaveBeenCalledTimes(room === 'PRO' ? 1 : 0);
      expect(superseded()).toEqual([
        ['[SystemAudio] Capture start superseded after the share window:', 'track ended'],
      ]);
    },
  );

  // The window can also end without a capture after a stop or a newer load:
  // the person cancels it, or the browser cannot start the source. The start
  // ends without a toast, as when the window returns a capture then, and its
  // line carries the browser's error in place of the failure warning.
  it.each([
    {
      room: 'standard',
      ending: 'a newer load, then a source the browser cannot start',
      supersede: () => stopAllMedia({ cancelInFlight: true, silent: true }),
      failure: new DOMException('Could not start audio source', 'NotReadableError'),
      reason: 'newer playback',
    },
    {
      room: 'standard',
      ending: 'a stop, then a cancelled share window',
      supersede: () => bus.emit('system-audio:force-stop'),
      failure: new DOMException('Permission denied', 'NotAllowedError'),
      reason: 'stopped',
    },
    {
      room: 'PRO',
      ending: 'a newer load, then a source the browser cannot start',
      supersede: () => stopAllMedia({ cancelInFlight: true, silent: true }),
      failure: new DOMException('Could not start audio source', 'NotReadableError'),
      reason: 'newer playback',
    },
  ])('logs why a $room start ends quietly after $ending', async (row) => {
    const superseded = observeSupersededStarts();
    const warn = vi.spyOn(log, 'warn');
    onTestFinished(() => warn.mockRestore());
    if (row.room === 'PRO') setProRoom();
    let rejectPicker!: (error: unknown) => void;
    stubDisplayMedia(
      () =>
        new Promise<MediaStream>((_resolve, reject) => {
          rejectPicker = reject;
        }),
    );
    const settled = observeSettlements();
    const toasts = observeToasts();

    const startPromise = startSystemAudioCapture();
    await Promise.resolve();
    row.supersede();
    rejectPicker(row.failure);
    await startPromise;

    expect(settled).toHaveBeenCalledExactlyOnceWith({ started: false });
    expect(toasts).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalledWith(
      '[SystemAudio] getDisplayMedia denied or failed:',
      row.failure,
    );
    expect(proAudio.release).toHaveBeenCalledTimes(row.room === 'PRO' ? 1 : 0);
    expect(superseded()).toEqual([
      [
        '[SystemAudio] Capture start superseded after the share window was cancelled or failed:',
        row.reason,
        row.failure,
      ],
    ]);
  });

  it('logs why a PRO start ends quietly when a newer load arrives while the room lease is unanswered', async () => {
    const superseded = observeSupersededStarts();
    setProRoom();
    let resolveLease!: (state: unknown) => void;
    proAudio.acquire.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveLease = resolve;
        }),
    );
    stubDisplayMedia();
    const captured = observeCaptures();
    const settled = observeSettlements();

    const startPromise = startSystemAudioCapture();
    await vi.waitFor(() => expect(captured).toHaveBeenCalledTimes(1));
    stopAllMedia({ cancelInFlight: true, silent: true });
    resolveLease(preparingLease());
    await startPromise;

    expect(settled).toHaveBeenCalledExactlyOnceWith({ started: false });
    expect(proAudio.release).toHaveBeenCalledTimes(1);
    expect(superseded()).toEqual([
      ['[SystemAudio] Capture start superseded after the room lease:', 'newer playback'],
    ]);
  });

  it('logs a stop that supersedes a start while audio initializes', async () => {
    const superseded = observeSupersededStarts();
    let finishInitialization!: () => void;
    vi.mocked(initAudio).mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          finishInitialization = resolve;
        }),
    );
    stubDisplayMedia();
    const settled = observeSettlements();

    const startPromise = startSystemAudioCapture();
    await vi.waitFor(() => expect(initAudio).toHaveBeenCalledOnce());
    bus.emit('system-audio:force-stop');
    finishInitialization();
    await startPromise;

    expect(settled).toHaveBeenCalledExactlyOnceWith({ started: false });
    expect(superseded()).toEqual([
      ['[SystemAudio] Capture start superseded after audio setup:', 'stopped'],
    ]);
  });

  // The attempt's own STOP starts a new load epoch itself, so the stages from
  // there on leave the load epoch out: a stop reads "stopped" alone.
  it('logs a stop that supersedes a standard start while its own STOP is pending as stopped alone', async () => {
    const superseded = observeSupersededStarts();
    const actualTransport = await vi.importActual<typeof import('../../player/transport.ts')>(
      '../../player/transport.ts',
    );
    // The real STOP starts a new load epoch, as in the app, and a stop
    // arrives before the attempt hears it return.
    transport.stopAllMediaAsync.mockImplementationOnce(
      async (options?: Parameters<typeof actualTransport.stopAllMediaAsync>[0]) => {
        const stopped = await actualTransport.stopAllMediaAsync(options);
        bus.emit('system-audio:force-stop');
        return stopped;
      },
    );
    stubDisplayMedia();
    const settled = observeSettlements();
    const toasts = observeToasts();

    await startSystemAudioCapture();

    expect(transport.stopAllMediaAsync).toHaveBeenCalledTimes(1);
    expect(settled).toHaveBeenCalledExactlyOnceWith({ started: false });
    expect(toasts).not.toHaveBeenCalled();
    expect(isSystemAudioActive()).toBe(false);
    expect(superseded()).toEqual([
      ['[SystemAudio] Capture start superseded after stopping the previous media:', 'stopped'],
    ]);
  });

  it('logs a stop that supersedes a PRO start during publication, after its own STOP, as stopped alone', async () => {
    const superseded = observeSupersededStarts();
    setProRoom();
    const actualTransport = await vi.importActual<typeof import('../../player/transport.ts')>(
      '../../player/transport.ts',
    );
    // The capture's own STOP starts a new load epoch, as in the app.
    transport.stopAllMediaAsync.mockImplementationOnce(actualTransport.stopAllMediaAsync);
    let resolvePublish!: (state: unknown) => void;
    proAudio.publish.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolvePublish = resolve;
        }),
    );
    stubDisplayMedia();
    const settled = observeSettlements();

    const startPromise = startSystemAudioCapture();
    await vi.waitFor(() => expect(proAudio.publish).toHaveBeenCalledTimes(1));
    expect(transport.stopAllMediaAsync).toHaveBeenCalledTimes(1);
    bus.emit('system-audio:force-stop');
    // The room answers the publish after the stop.
    resolvePublish({
      generation: 1,
      status: 'live',
      ownerParticipantId: 'member-1',
      claimExpiresAt: null,
      liveExpiresAt: Date.now() + SYSTEM_AUDIO_SHARE_LIMIT_MS,
      publication: { publicationId: 'publication-1', sessionId: 'session-1', tracks: [] },
    });
    await startPromise;

    expect(settled).toHaveBeenCalledExactlyOnceWith({ started: false });
    expect(isSystemAudioActive()).toBe(false);
    expect(superseded()).toEqual([
      ['[SystemAudio] Capture start superseded during publication:', 'stopped'],
    ]);
  });

  // Two stages refuse, in the same check, a start that is no longer allowed,
  // and log the refusal on the same line. The device limit shows its own
  // toast, which the log does not hold, so the line names it; lost authority
  // reads "no longer allowed", with its own toast where it has one.
  it.each([
    {
      refusal: 'a fifth device connects while the share window is open',
      setup: () => setConnectedGuests(MAX_SYSTEM_AUDIO_DEVICES - 1),
      whileWindowOpen: () => setConnectedGuests(MAX_SYSTEM_AUDIO_DEVICES),
      whileStopping: null,
      line: ['[SystemAudio] Capture start superseded before audio setup:', 'device limit'],
      toast: () => t('system_audio.device_limit', { count: MAX_SYSTEM_AUDIO_DEVICES }),
    },
    {
      refusal: 'a fifth device connects while the previous media stops',
      setup: () => setConnectedGuests(MAX_SYSTEM_AUDIO_DEVICES - 1),
      whileWindowOpen: null,
      whileStopping: () => setConnectedGuests(MAX_SYSTEM_AUDIO_DEVICES),
      line: [
        '[SystemAudio] Capture start superseded after stopping the previous media:',
        'device limit',
      ],
      toast: () => t('system_audio.device_limit', { count: MAX_SYSTEM_AUDIO_DEVICES }),
    },
    {
      refusal: 'the host is no longer the coordinator when the share window returns',
      setup: () => undefined,
      whileWindowOpen: () => {
        setState('network.appRole', 'guest');
        setState('network.hostConn', { peer: 'successor-host', open: true } as DataConnection);
      },
      whileStopping: null,
      line: ['[SystemAudio] Capture start superseded before audio setup:', 'no longer allowed'],
      toast: null,
    },
    {
      refusal: "the PRO room's coordinator needs an update while the previous media stops",
      setup: () => setProRoom(),
      whileWindowOpen: null,
      whileStopping: () => {
        proAudio.coordinatorCompatible = false;
      },
      line: [
        '[SystemAudio] Capture start superseded after stopping the previous media:',
        'no longer allowed',
      ],
      toast: () => t('system_audio.pro_publish_failed'),
    },
  ])('names the refusal in its line when $refusal', async (row) => {
    const superseded = observeSupersededStarts();
    row.setup();
    let resolvePicker!: () => void;
    stubDisplayMedia(
      (stream) =>
        new Promise<MediaStream>((resolve) => {
          resolvePicker = () => resolve(stream);
        }),
    );
    const whileStopping = row.whileStopping;
    if (whileStopping) {
      transport.stopAllMediaAsync.mockImplementationOnce(async () => {
        whileStopping();
        return true;
      });
    }
    const settled = observeSettlements();
    const toasts = observeToasts();

    const startPromise = startSystemAudioCapture();
    await Promise.resolve();
    row.whileWindowOpen?.();
    resolvePicker();
    await startPromise;

    expect(transport.stopAllMediaAsync).toHaveBeenCalledTimes(whileStopping ? 1 : 0);
    expect(settled).toHaveBeenCalledExactlyOnceWith({ started: false });
    expect(isSystemAudioActive()).toBe(false);
    if (row.toast) expect(toasts).toHaveBeenCalledExactlyOnceWith(row.toast());
    else expect(toasts).not.toHaveBeenCalled();
    expect(superseded()).toEqual([row.line]);
  });
});

// RO-21 (2026-11-18): the press of this device's own PRO share holds the
// room's checkpoint re-apply on this device. Cancelling a participant-local
// re-apply that is preparing starts a new load epoch (the media endpoint's
// cancel), so the hold runs in the press's own turn, before the start reads the
// load epoch it later checks the capture against.
describe('the press and the PRO checkpoint re-apply hold', () => {
  it('holds the re-apply once in the press turn, before the lease attempt and before reading the load epoch, in a PRO room', async () => {
    setProRoom();
    proAudio.holdPlaybackRepair.mockImplementation(() => {
      // As the hold's cancel of a preparing re-apply does.
      newLoadEpoch();
    });
    const superseded = vi.spyOn(log, 'info');
    stubDisplayMedia();

    await startSystemAudioCapture();

    expect(proAudio.holdPlaybackRepair).toHaveBeenCalledOnce();
    expect(proAudio.holdPlaybackRepair.mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(beginLocalProSystemAudioLeaseAttempt).mock.invocationCallOrder[0] ?? 0,
    );
    expect(isSystemAudioActive()).toBe(true);
    expect(
      superseded.mock.calls.filter(([line]) =>
        String(line).startsWith('[SystemAudio] Capture start superseded'),
      ),
    ).toEqual([]);
  });

  it('holds nothing for a standard room press', async () => {
    stubDisplayMedia();

    await startSystemAudioCapture();

    expect(isSystemAudioActive()).toBe(true);
    expect(proAudio.holdPlaybackRepair).not.toHaveBeenCalled();
  });

  it('holds nothing for a PRO press the room refuses before the share window', async () => {
    setProRoom();
    Object.assign(proAudio.view, { phase: 'live', ownerParticipantId: 'member-2' });
    proAudio.ownerName = 'Another owner';
    const getDisplayMedia = stubDisplayMedia();

    await startSystemAudioCapture();

    expect(getDisplayMedia).not.toHaveBeenCalled();
    expect(proAudio.holdPlaybackRepair).not.toHaveBeenCalled();
  });
});
