/**
 * @vitest-environment jsdom
 */
import { readdirSync, readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  applyAccountSession,
  setAccountAnonymous,
  setAccountLoading,
  setAccountUnavailable,
} from '../../account/state.ts';
import { createDefaultRoomEffectsState } from '../../core/room-effects.ts';
import { getState, resetState } from '../../core/state.ts';
import { t } from '../../i18n/index.ts';
import * as systemAudioSfu from '../../network/pro-system-audio-sfu.ts';
import type { QueueItemId } from '../../types/index.ts';
import { showLoader } from '../../ui/toast.ts';
import { ProRoomApiClient, ProRoomApiError, type ProRoomSignalingAccess } from '../api.ts';
import {
  PRO_ROOM_MAX_ASSET_BYTES,
  PRO_ROOM_QUOTA_BYTES,
  capabilitiesForProRoomRole,
  type ProRoomPlaybackCheckpoint,
  type ProRoomR2Source,
  type ProRoomSnapshot,
  type ProRoomSystemAudioState,
} from '../contracts.ts';
import { requestProRoomLeave } from '../lifecycle-hook.ts';
import {
  captureProRoomMediaHookSession,
  handleProRoomFiles,
  resolveProRoomPlaylistFile,
} from '../media-hooks.ts';
import { ProRoomMediaTransfer } from '../media-transfer.ts';
import { ServerProRoomNetworkBridge } from '../network-bridge.ts';
import * as serverClock from '../network-bridge.ts';
import {
  registerProPlaybackMediaEndpoint,
  type ProPlaybackPrepareResult,
} from '../playback-authority-hooks.ts';
import { joinProRoom, resumeProRoom } from '../runtime.ts';
import { installProClockSnapshotMocks } from './__helpers__/pro-clock-fixture.ts';
import { proHeartbeat } from './__helpers__/pro-heartbeat.ts';
import { acceptProRoomFrameWithoutSpread } from './__helpers__/pro-invalidation-spread.ts';
import { proSnapshot } from './__helpers__/pro-snapshot.ts';

/** The header as it stood after each header loader call: shown or not, and its text. */
const headerAfterLoaderCalls = vi.hoisted(() => [] as Array<{ loading: boolean; text: string }>);

vi.mock('../../ui/toast.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../ui/toast.ts')>();
  return {
    ...actual,
    // The real header loader, recorded call by call.
    showLoader: vi.fn((...args: Parameters<typeof actual.showLoader>) => {
      actual.showLoader(...args);
      headerAfterLoaderCalls.push({
        loading: document.getElementById('main-header')?.classList.contains('loading') === true,
        text: document.querySelector('.header-loading-text-content')?.textContent ?? '',
      });
    }),
  };
});

// jsdom replaces URL, so read sources by their repository paths (Vitest runs at the root).
const runtimeSource = readFileSync('src/pro-room/runtime.ts', 'utf8');

function entryBody(name: string, controllerMethod: string): string {
  const start = runtimeSource.indexOf(`export async function ${name}(`);
  const call = runtimeSource.indexOf(`controller.${controllerMethod}(`, start);
  if (start < 0 || call < 0) throw new Error(`Missing PRO runtime entry ${name}.`);
  return runtimeSource.slice(start, call);
}

const START_SCREEN_ENTRIES = [
  ['resumeProRoom', 'resume', 'options.signal'],
  ['joinProRoom', 'join', 'signal'],
  ['activateProRoom', 'activate', 'signal'],
  ['recoverProRoomOwner', 'recoverOwner', 'signal'],
  ['transferProRoomOwner', 'transferOwner', 'signal'],
] as const;

describe('PRO room deferred listener readiness', () => {
  it.each(START_SCREEN_ENTRIES)(
    'gates %s with its caller signal before its session controller can open transport',
    (entry, controllerMethod, signal) => {
      expect(entryBody(entry, controllerMethod)).toContain(
        `await prepareRoomSessionFeatures(${signal});`,
      );
    },
  );
});

/*
 * Owner request 2026-12-03 (App 9.0.852): a device entering a PRO room sat on
 * a room screen with nothing moving until its track download began. The header
 * loading bar now says 서버와 연결 중... (pro.connecting_server) from the entry
 * until the room is usable: it hands over to the download loader, or closes as
 * soon as the room needs no download here, when the entry fails, or when the
 * device leaves. A later reconnect, a background return, a Standard room and
 * the demo never show it.
 */

const ROOM_CODE = '000001';
const ROOM_EPOCH = 4;
const LISTENER_PARTICIPANT = 'participant_entry_01';
const OWNER_PARTICIPANT = 'participant_entry_02';
const PRESENCE_ID = 'presence_entry_0001';
/** The same listener's presence after its tab re-entered the room. */
const PRESENCE_REENTERED = 'presence_entry_0002';
const FILE_ITEM = '52000000-0000-4000-8000-000000000001' as QueueItemId;
const VIDEO_ITEM = '52000000-0000-4000-8000-000000000002' as QueueItemId;
const VIDEO_ID = 'dQw4w9WgXcQ';
const TRACK = new File(['play'], 'entry-track.flac', { type: 'audio/flac' });
const TRACK_SOURCE: ProRoomR2Source = {
  kind: 'pro-r2',
  assetId: 'asset_entry_000001',
  version: 1,
  byteLength: TRACK.size,
  mime: 'audio/flac',
};

type RoomPlayback = 'idle' | 'file playing' | 'file paused' | 'video playing';

function playbackOf(kind: RoomPlayback): ProRoomPlaybackCheckpoint {
  const queueItemId = kind === 'idle' ? null : kind === 'video playing' ? VIDEO_ITEM : FILE_ITEM;
  return {
    coordinatorEpoch: ROOM_EPOCH,
    revision: kind === 'idle' ? 0 : 3,
    state: kind === 'idle' ? 'idle' : kind === 'file paused' ? 'paused' : 'playing',
    queueItemId,
    positionSeconds: kind === 'idle' ? 0 : 12,
    youtubeVideoId: kind === 'video playing' ? VIDEO_ID : null,
    youtubeSubIndex: kind === 'video playing' ? 0 : null,
    updatedAtMs: Date.now() - 1_000,
  };
}

/** A room with one file and one video, entered by a listener; the owner's device shares. */
function roomSnapshot(
  kind: RoomPlayback,
  overrides: { revision?: number; presenceIncarnationId?: string } = {},
): ProRoomSnapshot {
  const listener = {
    memberId: 'member_entry_000001',
    memberDisplayNumber: 1,
    isAuthenticated: true,
    participantId: LISTENER_PARTICIPANT,
    displayName: 'Joining listener',
    role: 'member' as const,
    capabilities: [...capabilitiesForProRoomRole('member')],
  };
  const playback = playbackOf(kind);
  return proSnapshot({
    roomCode: ROOM_CODE,
    status: 'active',
    runtime: 'awake',
    revision: overrides.revision ?? 5,
    playlistRevision: 2,
    effectsRevision: 0,
    queueModeRevision: 0,
    playlist: [
      { queueItemId: FILE_ITEM, name: TRACK.name, source: TRACK_SOURCE },
      {
        queueItemId: VIDEO_ITEM,
        name: 'Entry video',
        source: { kind: 'youtube', videoId: VIDEO_ID },
      },
    ],
    currentQueueItemId: playback.queueItemId,
    playback,
    presence: {
      coordinatorEpoch: ROOM_EPOCH,
      revision: 1,
      participants: [
        { ...listener, devicePlatform: 'other', joinedAtMs: 2 },
        {
          ...listener,
          memberId: 'member_entry_000002',
          memberDisplayNumber: 0,
          participantId: OWNER_PARTICIPANT,
          displayName: 'Room owner',
          role: 'owner',
          capabilities: [...capabilitiesForProRoomRole('owner')],
          devicePlatform: 'other',
          joinedAtMs: 1,
        },
      ],
    },
    quota: {
      limitBytes: PRO_ROOM_QUOTA_BYTES,
      perAssetLimitBytes: PRO_ROOM_MAX_ASSET_BYTES,
      usedBytes: TRACK_SOURCE.byteLength,
      reservedBytes: 0,
    },
    viewer: { ...listener, presenceIncarnationId: overrides.presenceIncarnationId ?? PRESENCE_ID },
    administrators: [
      {
        memberId: 'member_entry_000002',
        memberDisplayNumber: 0,
        isAuthenticated: true,
        displayName: 'Room owner',
        role: 'owner',
        permissions: {
          'media.add': true,
          'playback.control': true,
          'members.kick': true,
          'chat.notice': true,
        },
        inheritedPermissions: ['media.add', 'playback.control', 'members.kick', 'chat.notice'],
        onlineDeviceCount: 1,
      },
    ],
  });
}

function signalingAccess(presenceIncarnationId = PRESENCE_ID): ProRoomSignalingAccess {
  return {
    ticket: `v1.${'a'.repeat(32)}.${'B'.repeat(43)}` as ProRoomSignalingAccess['ticket'],
    expiresAtMs: Date.now() + 60_000,
    role: 'member',
    coordinatorEpoch: ROOM_EPOCH,
    presenceIncarnationId,
    ticketSequence: 1,
    pendingPlaybackTransition: null,
  };
}

function idleShare(): ProRoomSystemAudioState {
  return {
    generation: 0,
    status: 'idle',
    ownerParticipantId: null,
    claimExpiresAt: null,
    liveExpiresAt: null,
    publication: null,
  };
}

function liveShare(): ProRoomSystemAudioState {
  return {
    generation: 1,
    status: 'live',
    ownerParticipantId: OWNER_PARTICIPANT,
    claimExpiresAt: null,
    liveExpiresAt: Date.now() + 60_000,
    publication: {
      publicationId: 'publication_00001',
      sessionId: 'session_000000001',
      track: { trackName: 'audio-stereo', mid: '0' },
    },
  };
}

function invalidation() {
  return {
    type: 'pro-server-event' as const,
    version: 1 as const,
    roomCode: ROOM_CODE,
    coordinatorEpoch: ROOM_EPOCH,
    event: { type: 'pro-room-invalidated', roomRevision: 6, playlistRevision: 2 },
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((settle, fail) => {
    resolve = settle;
    reject = fail;
  });
  return { promise, resolve, reject };
}

/** One event-loop turn, for the room's promise chains and zero-delay timers. */
const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

function header(): { loading: boolean; text: string } {
  return {
    loading: document.getElementById('main-header')?.classList.contains('loading') === true,
    text: document.querySelector('.header-loading-text-content')?.textContent ?? '',
  };
}

const connecting = () => ({ loading: true, text: t('pro.connecting_server') });
const downloading = (percent = 0) => ({
  loading: true,
  text: `${t('transfer.receiving')} ${percent}%`,
});

/** How many times a header loader opened with the connecting text. */
function connectingOpens(): number {
  return vi
    .mocked(showLoader)
    .mock.calls.filter(
      ([show, text]) =>
        show && (typeof text === 'function' ? text() : text) === t('pro.connecting_server'),
    ).length;
}

function setVisibility(state: DocumentVisibilityState): void {
  Object.defineProperty(document, 'visibilityState', { configurable: true, value: state });
  document.dispatchEvent(new Event('visibilitychange'));
}

/** Every production module under src/ (locale dictionaries aside) whose text has `needle`. */
function productionModulesNaming(needle: string): string[] {
  return readdirSync('src', { recursive: true, encoding: 'utf8' })
    .map((path) => `src/${path.replaceAll('\\', '/')}`)
    .filter(
      (path) =>
        path.endsWith('.ts') && !path.includes('/__tests__/') && !path.startsWith('src/i18n/'),
    )
    .filter((path) => readFileSync(path, 'utf8').includes(needle))
    .sort();
}

describe('PRO room entry connecting loader', { concurrent: false }, () => {
  const restoreSpies: Array<{ mockRestore(): void }> = [];
  /** What the room's next entry and heartbeats answer. */
  let room: ProRoomSnapshot;
  let socketOpen = false;
  /** While set, the server clock this device waits for stays out until it settles. */
  let clockGate: ReturnType<typeof deferred<boolean>> | null = null;
  /** While set, the track's R2 body stays out until it settles. */
  let downloadGate: ReturnType<typeof deferred<File>> | null = null;

  const createSession = () => vi.mocked(ProRoomApiClient.prototype.createSession);
  const enterPresence = () => vi.mocked(ProRoomApiClient.prototype.enterPresence);
  const heartbeat = () => vi.mocked(ProRoomApiClient.prototype.heartbeat);
  const ticket = () => vi.mocked(ProRoomApiClient.prototype.createSignalingTicket);
  const connect = () => vi.mocked(ServerProRoomNetworkBridge.prototype.connect);
  const download = () => vi.mocked(ProRoomMediaTransfer.prototype.download);

  function useRoom(kind: RoomPlayback): ProRoomSnapshot {
    room = roomSnapshot(kind);
    return room;
  }

  const join = () => joinProRoom({ code: ROOM_CODE, pin: '12345678' });

  beforeEach(() => {
    resetState();
    vi.mocked(showLoader).mockClear();
    headerAfterLoaderCalls.length = 0;
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
    document.body.innerHTML = `
      <header id="main-header">
        <div id="header-progress-bg"></div>
        <div id="header-progress"></div>
        <div id="header-loading-text"><span class="header-loading-text-content"></span></div>
      </header>
    `;
    socketOpen = false;
    clockGate = null;
    downloadGate = null;
    useRoom('file playing');

    restoreSpies.push(
      ...installProClockSnapshotMocks(serverClock, { retainSuccessfulAcquisition: true }),
      vi
        .spyOn(ServerProRoomNetworkBridge.prototype, 'waitForFreshClockCalibration')
        .mockImplementation(() => clockGate?.promise ?? Promise.resolve(true)),
      vi.spyOn(ProRoomApiClient.prototype, 'createSession').mockImplementation(async () => room),
      vi.spyOn(ProRoomApiClient.prototype, 'enterPresence').mockImplementation(async () => room),
      vi
        .spyOn(ProRoomApiClient.prototype, 'createSignalingTicket')
        .mockImplementation(async () => signalingAccess()),
      vi
        .spyOn(ProRoomApiClient.prototype, 'heartbeat')
        .mockImplementation(async () => proHeartbeat(room)),
      vi.spyOn(ProRoomApiClient.prototype, 'getSettingsSync').mockResolvedValue({
        schemaVersion: 1,
        view: 'settings-sync',
        roomCode: ROOM_CODE,
        revision: 0,
        updatedAtMs: 1,
        masterVolume: 1,
        effects: createDefaultRoomEffectsState(),
      }),
      vi.spyOn(ProRoomApiClient.prototype, 'getQueueMode').mockResolvedValue({
        schemaVersion: 1,
        view: 'queue-mode',
        roomCode: ROOM_CODE,
        revision: 0,
        playlistRevision: 2,
        updatedAtMs: 1,
        repeatMode: 0,
        shuffleEnabled: false,
        shuffleOrder: [],
      }),
      vi.spyOn(ProRoomApiClient.prototype, 'getSystemAudioState').mockResolvedValue(idleShare()),
      vi.spyOn(ProRoomApiClient.prototype, 'reportMediaDuration').mockResolvedValue(undefined),
      vi.spyOn(ProRoomApiClient.prototype, 'closePresenceOnUnload').mockResolvedValue(undefined),
      vi.spyOn(ProRoomApiClient.prototype, 'closeSessionFenced').mockResolvedValue(undefined),
      vi.spyOn(ServerProRoomNetworkBridge.prototype, 'connect').mockImplementation(async () => {
        socketOpen = true;
      }),
      vi.spyOn(ServerProRoomNetworkBridge.prototype, 'disconnect').mockImplementation(() => {
        socketOpen = false;
      }),
      vi
        .spyOn(ServerProRoomNetworkBridge.prototype, 'connected', 'get')
        .mockImplementation(() => socketOpen),
      vi.spyOn(systemAudioSfu, 'subscribeProSystemAudioSfu').mockResolvedValue(undefined),
      vi.spyOn(systemAudioSfu, 'stopProSystemAudioSfuSubscriber').mockImplementation(() => {}),
      vi.spyOn(ProRoomMediaTransfer.prototype, 'download').mockImplementation(async function (
        this: ProRoomMediaTransfer,
        input,
      ) {
        const cached = this.cache.get(input.source, input.name);
        if (cached) return cached;
        const file = await new Promise<File>((resolve, reject) => {
          if (!downloadGate) {
            resolve(TRACK);
            return;
          }
          downloadGate.promise.then(resolve, reject);
          input.signal?.addEventListener(
            'abort',
            () => reject(new DOMException('Aborted', 'AbortError')),
            { once: true },
          );
        });
        this.cache.put(input.source, file);
        input.onProgress?.(1);
        return file;
      }),
    );

    // The player's side of a PRO checkpoint: a room file comes through the
    // room's own file resolution, as playTrack asks for it; a video needs none.
    registerProPlaybackMediaEndpoint({
      async prepare(request): Promise<ProPlaybackPrepareResult> {
        if (request.queueItemId !== FILE_ITEM) {
          return {
            status: 'ready',
            authority: request.authority,
            queueItemId: request.queueItemId,
            mediaKind: 'youtube',
            durationSeconds: 180,
            youtubeSubIndex: request.youtubeSubIndex ?? null,
            youtubeVideoId: request.youtubeVideoId ?? null,
          };
        }
        const file = await (resolveProRoomPlaylistFile(request.queueItemId) ?? null);
        return file
          ? {
              status: 'ready',
              authority: request.authority,
              queueItemId: request.queueItemId,
              mediaKind: 'file',
              durationSeconds: 180,
              youtubeSubIndex: null,
              youtubeVideoId: null,
            }
          : {
              status: 'failed',
              authority: request.authority,
              queueItemId: request.queueItemId,
              reason: 'media-unavailable',
            };
      },
      commit: async (request) => ({ status: 'applied', authority: request.authority }),
      cancel: () => undefined,
    });
  });

  afterEach(async () => {
    clockGate?.resolve(false);
    downloadGate?.resolve(TRACK);
    requestProRoomLeave();
    await vi.waitFor(() => expect(getState('room.context').kind).toBe('standard'));
    await settle();
    // Back to a first read that is still open: only an unavailable account loads again.
    setAccountAnonymous(false);
    setAccountUnavailable();
    setAccountLoading();
    registerProPlaybackMediaEndpoint(null);
    for (const spy of restoreSpies.splice(0).reverse()) spy.mockRestore();
    resetState();
    document.body.innerHTML = '';
  });

  it('says it is connecting from the Start tap, past the first snapshot, until the track download takes over with no empty bar between them', async () => {
    const entry = deferred<ProRoomSnapshot>();
    createSession().mockImplementationOnce(() => entry.promise);
    clockGate = deferred<boolean>();
    downloadGate = deferred<File>();

    const joining = join();
    await vi.waitFor(() => expect(createSession()).toHaveBeenCalledOnce());
    // The room's first snapshot has not arrived: nothing is projected yet.
    expect(getState('playlist.items')).toEqual([]);
    expect(header()).toEqual(connecting());

    entry.resolve(room);
    await joining;
    // The Start screen gives way here. The playlist is drawn, and the playing
    // file still waits for the server clock: the header says why.
    expect(getState('playlist.items').map((item) => item.queueItemId)).toEqual([
      FILE_ITEM,
      VIDEO_ITEM,
    ]);
    expect(header()).toEqual(connecting());

    clockGate.resolve(true);
    await vi.waitFor(() => expect(download()).toHaveBeenCalledOnce());
    expect(header()).toEqual(downloading());

    downloadGate.resolve(TRACK);
    await vi.waitFor(() => expect(header().loading).toBe(false));

    const firstConnecting = headerAfterLoaderCalls.findIndex(
      ({ text }) => text === t('pro.connecting_server'),
    );
    const firstDownloading = headerAfterLoaderCalls.findIndex(
      ({ text }) => text === downloading().text,
    );
    expect(firstConnecting).toBeGreaterThanOrEqual(0);
    expect(firstDownloading).toBeGreaterThan(firstConnecting);
    // The bar never emptied between the two loaders or during the download,
    expect(headerAfterLoaderCalls.slice(firstConnecting, -1).every(({ loading }) => loading)).toBe(
      true,
    );
    // and the connecting text never came back over or after the download.
    expect(headerAfterLoaderCalls.slice(firstDownloading).map(({ text }) => text)).not.toContain(
      t('pro.connecting_server'),
    );
    expect(connectingOpens()).toBe(1);
  });

  it('hands a paused file over to its download the same way', async () => {
    useRoom('file paused');
    downloadGate = deferred<File>();

    await join();
    await vi.waitFor(() => expect(download()).toHaveBeenCalledOnce());
    expect(header()).toEqual(downloading());
    download().mock.calls[0]![0].onProgress?.(0.42);
    expect(header()).toEqual(downloading(42));
    // The file still has to be checked and taken over after its last byte.
    download().mock.calls[0]![0].onProgress?.(1);
    expect(header()).toEqual(downloading(99));
    downloadGate.resolve(TRACK);
    await vi.waitFor(() => expect(header().loading).toBe(false));

    const states = headerAfterLoaderCalls.map(({ text }) => text);
    expect(states.indexOf(downloading().text)).toBeGreaterThan(
      states.indexOf(t('pro.connecting_server')),
    );
    expect(connectingOpens()).toBe(1);
  });

  it('starts downloading the room file on a signed-in entry while account attachment is still in flight, keeping queue mutations closed', async () => {
    const attachGate = deferred<ProRoomSnapshot>();
    const attach = vi
      .spyOn(ProRoomApiClient.prototype, 'attachCurrentAccount')
      .mockImplementation(() => attachGate.promise);
    const renewLease = vi
      .spyOn(ProRoomApiClient.prototype, 'renewCurrentAccountLease')
      .mockResolvedValue({ leaseExpiresAtMs: Date.now() + 120_000 });
    const reconfigure = vi
      .spyOn(ServerProRoomNetworkBridge.prototype, 'reconfigure')
      .mockResolvedValue(undefined);
    restoreSpies.push(attach, renewLease, reconfigure);

    applyAccountSession({
      configured: true,
      authenticated: true,
      account: { nickname: 'Joining listener', profileComplete: true },
      statsScope: 'a'.repeat(43),
    });
    downloadGate = deferred<File>();

    await join();
    await vi.waitFor(() => expect(attach).toHaveBeenCalledOnce());
    // Account attachment is still pending, so account-bound mutation hooks stay closed,
    expect(captureProRoomMediaHookSession()).toBeNull();
    expect(handleProRoomFiles([new File(['new'], 'new.flac')])).toBe(false);
    // while the room's persistent file download starts at once and takes over the header loader.
    await vi.waitFor(() => expect(download()).toHaveBeenCalledOnce());
    expect(header()).toEqual(downloading());

    downloadGate.resolve(TRACK);
    await vi.waitFor(() => expect(header().loading).toBe(false));
    attachGate.resolve(room);
    await vi.waitFor(() => expect(captureProRoomMediaHookSession()).not.toBeNull());
    expect(connectingOpens()).toBe(1);
  });

  it.each(['idle', 'video playing'] as const)(
    'closes with the first snapshot when the entered room is %s and needs no download here',
    async (kind) => {
      const entered = useRoom(kind);
      const entry = deferred<ProRoomSnapshot>();
      createSession().mockImplementationOnce(() => entry.promise);

      const joining = join();
      await vi.waitFor(() => expect(createSession()).toHaveBeenCalledOnce());
      expect(header()).toEqual(connecting());

      entry.resolve(entered);
      await joining;
      // Closed before the Start screen gives way, so the room screen never shows it,
      expect(header().loading).toBe(false);
      // and nothing reopens it while the room settles.
      await vi.waitFor(() => expect(heartbeat()).toHaveBeenCalled());
      await settle();
      expect(header().loading).toBe(false);
      expect(download()).not.toHaveBeenCalled();
      expect(connectingOpens()).toBe(1);
    },
  );

  it('stays up while a playing room waits past its first clock, and hands over when a later heartbeat brings the clock', async () => {
    clockGate = deferred<boolean>();
    await join();
    expect(header()).toEqual(connecting());

    // No clock in time for the entry's restore or the first heartbeat's.
    clockGate.resolve(false);
    await vi.waitFor(() => expect(heartbeat()).toHaveBeenCalled());
    await settle();
    expect(download()).not.toHaveBeenCalled();
    expect(header()).toEqual(connecting());

    // A later heartbeat (here one answering a room invalidation) has the clock.
    clockGate = null;
    acceptProRoomFrameWithoutSpread(invalidation());
    await vi.waitFor(() => expect(download()).toHaveBeenCalledOnce());
    await vi.waitFor(() => expect(header().loading).toBe(false));
    expect(connectingOpens()).toBe(1);
    expect(headerAfterLoaderCalls.slice(0, -1).every(({ loading }) => loading)).toBe(true);
  });

  /*
   * Found after App 9.0.852 (2026-12-03): when the clock missed the entry's
   * restore and the first heartbeat's, nothing was scheduled, so the track
   * download waited for the next presence heartbeat, 15 s on, behind the
   * connecting loader. The first clock sample now starts it.
   */
  it('starts the track download at the first clock sample after the entry and first heartbeat restores missed the clock, with no heartbeat of its own', async () => {
    const clockWaits = () =>
      vi.mocked(ServerProRoomNetworkBridge.prototype.waitForFreshClockCalibration);
    clockGate = deferred<boolean>();
    downloadGate = deferred<File>();
    await join();
    expect(header()).toEqual(connecting());
    // The entry's restore and the first heartbeat's both wait for the clock.
    await vi.waitFor(() => expect(heartbeat()).toHaveBeenCalledOnce());
    await vi.waitFor(() => expect(clockWaits()).toHaveBeenCalledTimes(2));

    // Both waits run out with no clock; the first sample is still on its way.
    const missed = clockGate;
    clockGate = deferred<boolean>();
    missed.resolve(false);
    await settle();
    expect(download()).not.toHaveBeenCalled();
    expect(header()).toEqual(connecting());

    // It arrives long before the next presence heartbeat.
    clockGate.resolve(true);
    await vi.waitFor(() => expect(download()).toHaveBeenCalledOnce());
    expect(header()).toEqual(downloading());
    expect(heartbeat()).toHaveBeenCalledOnce();
    downloadGate.resolve(TRACK);
    await vi.waitFor(() => expect(header().loading).toBe(false));
    expect(connectingOpens()).toBe(1);
  });

  it('closes when the room moves on to a video before this device starts its download', async () => {
    clockGate = deferred<boolean>();
    await join();
    expect(header()).toEqual(connecting());

    // Someone switched the room to the video; the next snapshot says so.
    const moved = roomSnapshot('video playing', { revision: 6 });
    room = { ...moved, playback: { ...moved.playback, revision: 4 } };
    acceptProRoomFrameWithoutSpread(invalidation());
    await vi.waitFor(() => expect(header().loading).toBe(false));

    clockGate.resolve(true);
    await settle();
    expect(download()).not.toHaveBeenCalled();
    expect(header().loading).toBe(false);
    expect(connectingOpens()).toBe(1);
  });

  it('closes when a system-audio share is live in the room, which replaces the file download', async () => {
    vi.mocked(ProRoomApiClient.prototype.getSystemAudioState).mockResolvedValue(liveShare());
    clockGate = deferred<boolean>();

    await join();
    await vi.waitFor(() => expect(header().loading).toBe(false));
    clockGate.resolve(true);
    await settle();
    expect(download()).not.toHaveBeenCalled();
    expect(header().loading).toBe(false);
    expect(connectingOpens()).toBe(1);
  });

  it('closes when the room refuses the entry', async () => {
    const entry = deferred<ProRoomSnapshot>();
    createSession().mockImplementationOnce(() => entry.promise);

    const joining = join();
    await vi.waitFor(() => expect(createSession()).toHaveBeenCalledOnce());
    expect(header()).toEqual(connecting());

    entry.reject(new ProRoomApiError('ROOM_FULL', 409));
    await expect(joining).rejects.toMatchObject({ code: 'ROOM_FULL' });
    expect(header().loading).toBe(false);
  });

  it('closes when the realtime socket does not open after the room let the device in', async () => {
    const socket = deferred<void>();
    connect().mockImplementationOnce(() => socket.promise);

    const joining = join();
    await vi.waitFor(() => expect(connect()).toHaveBeenCalledOnce());
    expect(header()).toEqual(connecting());

    socket.reject(new Error('PRO_SIGNALING_START_FAILED'));
    await expect(joining).rejects.toThrow('PRO_SIGNALING_START_FAILED');
    expect(getState('room.context').kind).toBe('standard');
    expect(header().loading).toBe(false);
  });

  it('closes when the device leaves the room before its track download starts', async () => {
    clockGate = deferred<boolean>();
    await join();
    expect(header()).toEqual(connecting());

    requestProRoomLeave();
    await vi.waitFor(() => expect(getState('room.context').kind).toBe('standard'));
    expect(header().loading).toBe(false);

    clockGate.resolve(true);
    await settle();
    expect(download()).not.toHaveBeenCalled();
    expect(header().loading).toBe(false);
  });

  it("shows on a cookie resume, the Start tap's first try after a reload", async () => {
    const entry = deferred<ProRoomSnapshot>();
    enterPresence().mockImplementationOnce(() => entry.promise);
    downloadGate = deferred<File>();

    const resuming = resumeProRoom(ROOM_CODE);
    await vi.waitFor(() => expect(enterPresence()).toHaveBeenCalledOnce());
    expect(header()).toEqual(connecting());

    entry.resolve(room);
    await resuming;
    await vi.waitFor(() => expect(header()).toEqual(downloading()));
    downloadGate.resolve(TRACK);
    await vi.waitFor(() => expect(header().loading).toBe(false));
    expect(connectingOpens()).toBe(1);
  });

  it('does not show again when the room re-enters in place after the presence expired', async () => {
    await join();
    await vi.waitFor(() => expect(download()).toHaveBeenCalledOnce());
    await vi.waitFor(() => expect(header().loading).toBe(false));
    expect(connectingOpens()).toBe(1);

    // The presence lapsed: the next heartbeat is refused and the tab re-enters
    // the room in place, with a new presence, and goes on with its track.
    const reentered = roomSnapshot('file playing', {
      revision: 6,
      presenceIncarnationId: PRESENCE_REENTERED,
    });
    heartbeat().mockRejectedValueOnce(new ProRoomApiError('PRESENCE_EXPIRED', 409));
    enterPresence().mockResolvedValueOnce(reentered);
    ticket().mockResolvedValueOnce(signalingAccess(PRESENCE_REENTERED));
    room = reentered;
    acceptProRoomFrameWithoutSpread(invalidation());

    await vi.waitFor(() => expect(enterPresence()).toHaveBeenCalledOnce());
    await vi.waitFor(() => expect(getState('room.context').snapshotRevision).toBe(6));
    await settle();
    await vi.waitFor(() => expect(header().loading).toBe(false));
    expect(getState('room.context').kind).toBe('pro');
    expect(connectingOpens()).toBe(1);
    expect(download()).toHaveBeenCalledOnce();
  });

  it('does not show on a background return to a room that is already loaded', async () => {
    await join();
    await vi.waitFor(() => expect(download()).toHaveBeenCalledOnce());
    await vi.waitFor(() => expect(header().loading).toBe(false));
    expect(connectingOpens()).toBe(1);

    const heartbeatsBefore = heartbeat().mock.calls.length;
    setVisibility('hidden');
    setVisibility('visible');
    await vi.waitFor(() => expect(heartbeat().mock.calls.length).toBeGreaterThan(heartbeatsBefore));
    await settle();
    expect(connectingOpens()).toBe(1);
    expect(header().loading).toBe(false);
  });

  it('opens only from the PRO Start-screen entries, so a Standard room or the demo never shows it', () => {
    // Only the PRO runtime names the copy: no Standard room, demo or player
    // module can open it.
    expect(productionModulesNaming("'pro.connecting_server'")).toEqual(['src/pro-room/runtime.ts']);
    expect(runtimeSource.match(/t\('pro\.connecting_server'\)/gu)).toHaveLength(1);
    // The runtime opens it in one place, the Start-screen entry wrapper, which
    // the five entries the PRO setup flow calls use, and nothing else does.
    expect(runtimeSource.match(/openEntryConnectingLoader\(/gu)).toHaveLength(2);
    expect(runtimeSource.match(/enterFromStartScreen\(/gu)).toHaveLength(
      START_SCREEN_ENTRIES.length + 1,
    );
    for (const [entry, controllerMethod] of START_SCREEN_ENTRIES) {
      expect(entryBody(entry, controllerMethod), entry).toContain('enterFromStartScreen(');
    }
  });
});
