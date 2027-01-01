/**
 * @vitest-environment jsdom
 *
 * Recovery contracts:
 * - The demo snapshot must round-trip transfer.meta — loadDemoFile
 *   overwrites it with the demo track's meta, and without restore the host's
 *   recovery blob-matcher fails post-demo (guests FILE_WAIT forever).
 * - A host track command arriving while a guest's demo load is in flight must
 *   be queued and re-dispatched after the load so it cannot be lost to the
 *   demo.loading guard.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MSG } from '../../core/constants.ts';
import { bus } from '../../core/events.ts';
import { getState, resetState, setState } from '../../core/state.ts';
import { clearAllManagedTimers, setManagedTimer } from '../../core/timers.ts';
import { getDisplayedLanguage, setLanguageMode, t } from '../../i18n/index.ts';
import { syncRoomEffectsUI } from '../../audio/effects.ts';
import { showDialog } from '../../ui/dialog.ts';
import { isAnyOverlayShown } from '../../ui/dom.ts';
import { handleData } from '../../network/protocol.ts';
import { registerDemoProtocol } from './__helpers__/demo-protocol.ts';
import { markQueueAuthorityReady } from '../../network/queue-authority.ts';
import { beginFileRequest, isFileRequestOpen } from '../../network/file-request-authority.ts';
import {
  STANDARD_ROOM_FULL_PERMISSIONS,
  STANDARD_ROOM_OWNER_PRODUCT_CAPABILITIES,
  standardRoomCapabilities,
} from '../../network/standard-room-authority.ts';
import { getCurrentAudioBuffer, setCurrentAudioBuffer } from '../../player/_state.ts';
import { rememberGuestFilePause } from '../../player/guest-file-pause.ts';
import type { LargeAudioTrack } from '../../player/file-playback-resource.ts';
import {
  setPlaybackFilePaused,
  setPlaybackFilePlaying,
  setPlaybackIdle,
  claimPlaybackOwner,
  setPlaybackTrackMeta,
  setPlaybackYouTubePlaying,
} from '../../player/ownership.ts';
import { initDemoModeLoader } from '../loader.ts';
import { DEMO_TRACKS } from '../tracks.ts';
import type { ConnectedPeer, DataConnection, RoomCapability } from '../../types/index.ts';

const mocks = vi.hoisted(() => ({
  play: vi.fn(
    async (
      _offset: number,
      _scheduleDelay = 0,
      _deadline?: number,
      _shouldApply?: () => boolean,
      _recovery?: { timing?: string; onRecoveredStarted?: () => void | Promise<void> },
    ) => true,
  ),
  pause: vi.fn(),
  stopAllMedia: vi.fn(),
  getTrackPosition: vi.fn(() => 12),
  getLocalFilePendingStartDeadlineMs: vi.fn<() => number | undefined>(() => undefined),
  isLocalFileStartPending: vi.fn(() => false),
  getHostNow: vi.fn(() => 10_000),
  broadcast: vi.fn(),
  // Like the real helper, report a send that left this endpoint.
  safeSend: vi.fn(() => true),
  loadDemoFile: vi.fn(),
  prepareMediaSession: vi.fn(() => Promise.resolve()),
  showLoader: vi.fn(),
  showToast: vi.fn(),
  updateLoader: vi.fn(),
  getSystemAudioReplacedPlayback:
    vi.fn<typeof import('../../audio/system-capture.ts').getSystemAudioReplacedPlayback>(),
}));

vi.mock('../../player/transport.ts', () => ({
  fmtTime: vi.fn((seconds: number) => `fmt:${Math.floor(seconds)}`),
  getTrackPosition: mocks.getTrackPosition,
  getLocalFilePendingStartDeadlineMs: mocks.getLocalFilePendingStartDeadlineMs,
  isLocalFileStartPending: mocks.isLocalFileStartPending,
  isFilePipelineBusyForPlay: vi.fn(() => false),
  pause: mocks.pause,
  play: mocks.play,
  seekTo: vi.fn(),
  stopAllMedia: mocks.stopAllMedia,
}));

vi.mock('../../network/shared-clock.ts', () => ({
  getHostNow: mocks.getHostNow,
  isClockCalibrated: vi.fn(() => true),
}));

vi.mock('../../network/peer.ts', () => ({
  broadcast: mocks.broadcast,
  safeSend: mocks.safeSend,
}));

vi.mock('../../player/decode.ts', () => ({
  loadDemoFile: mocks.loadDemoFile,
}));

vi.mock('../../player/media-session-loader.ts', () => ({
  prepareMediaSession: mocks.prepareMediaSession,
}));

vi.mock('../../audio/effects.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../audio/effects.ts')>();
  return {
    getAppliedRoomEffectsAuthority: actual.getAppliedRoomEffectsAuthority,
    applySettingsAsync: vi.fn(),
    syncRoomEffectsUI: vi.fn(actual.syncRoomEffectsUI),
  };
});

vi.mock('../../audio/system-capture.ts', () => ({
  getSystemAudioReplacedPlayback: mocks.getSystemAudioReplacedPlayback,
}));

vi.mock('../../ui/dialog.ts', () => ({
  showDialog: vi.fn(),
}));

vi.mock('../../ui/setup-shared.ts', () => ({
  hideSetupOverlay: vi.fn(),
}));

vi.mock('../../ui/toast.ts', () => ({
  showLoader: mocks.showLoader,
  showToast: mocks.showToast,
  updateLoader: mocks.updateLoader,
}));

vi.mock('../../ui/dom.ts', () => ({
  beginBackSurfaceTransition: vi.fn(() => vi.fn()),
  restorePageFocus: vi.fn(),
  setDisabledKeepingFocus: (button: HTMLButtonElement, disabled: boolean) => {
    button.disabled = disabled;
  },
  syncOverlayStateAfterExternalLock: vi.fn(),
  isAnyOverlayShown: vi.fn(() => false),
  runWithoutViewTransitions: (callback: () => void) => callback(),
  updateOverlayOpenClass: vi.fn(),
}));

/** Manually resolvable XHR stand-in for fetchDemoBlob. */
class FakeXHR {
  static pending: FakeXHR[] = [];
  status = 200;
  response: Blob = new Blob(['demo-bytes']);
  responseType = '';
  timeout = 0;
  onprogress: ((e: unknown) => void) | null = null;
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  ontimeout: (() => void) | null = null;
  onabort: (() => void) | null = null;
  url = '';
  open(_method: string, url: string): void {
    this.url = url;
  }
  setRequestHeader(): void {}
  send(): void {
    FakeXHR.pending.push(this);
  }
  abort(): void {
    this.onabort?.();
  }
  resolveOk(): void {
    this.onload?.();
  }
  failNetwork(): void {
    this.onerror?.();
  }
}

async function flush(ms = 1): Promise<void> {
  await vi.advanceTimersByTimeAsync(ms);
}

function installLargeResident() {
  const queueItemId = '91111111-1111-4111-8111-111111111111';
  const blob = new Blob(['large-song']);
  const item = {
    queueItemId,
    type: 'file' as const,
    name: 'long-song.mp3',
    videoId: null,
    playlistId: null,
  };
  const dispose = vi.fn();
  const resource: LargeAudioTrack = {
    kind: 'large-audio',
    duration: 3_600,
    sampleRate: 48_000,
    numberOfChannels: 2,
    length: 172_800_000,
    bufferedPcmBytes: 0,
    prepare: vi.fn(async () => {}),
    createPlayback: vi.fn(() => {
      throw new Error('Playback is mocked by the demo harness');
    }),
    dispose,
  };
  setState('network.appRole', 'host');
  setState('setup.sessionStarted', true);
  setState('playlist.items', [item]);
  setState('playlist.currentQueueItemId', queueItemId);
  setState('files.current', {
    queueItemId,
    indexHint: 0,
    name: item.name,
    sessionId: 77,
    blob,
    mime: 'audio/mpeg',
    size: blob.size,
  });
  setCurrentAudioBuffer(resource);
  setPlaybackFilePlaying();
  return { resource, dispose };
}

type SendingConnection = DataConnection & { send: ReturnType<typeof vi.fn> };

/** A live Standard host with one guest link whose peer holds `roomCapabilities`. */
function startStandardHostWithPeer(
  peer: string,
  roomCapabilities: readonly RoomCapability[],
  isOp = true,
): SendingConnection {
  const conn = { open: true, peer, send: vi.fn() } as unknown as SendingConnection;
  setState('network.appRole', 'host');
  setState('setup.sessionStarted', true);
  setState('network.sessionCode', '123456');
  setState('network.activeHostConnByPeerId', new Map([[peer, conn]]));
  setState('network.connectedPeers', [
    { id: peer, conn, isOp, roomCapabilities: [...roomCapabilities] } as unknown as ConnectedPeer,
  ]);
  return conn;
}

/** Report this page hidden until the returned spy is restored. */
function hidePage() {
  return vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
}

describe('demo recovery pins (DEMO-1 / DEMO-4)', () => {
  beforeEach(async () => {
    vi.useFakeTimers();
    resetState();
    bus.clear();
    clearAllManagedTimers();
    vi.clearAllMocks();
    mocks.pause.mockReset();
    mocks.getTrackPosition.mockReturnValue(12);
    mocks.getLocalFilePendingStartDeadlineMs.mockReturnValue(undefined);
    mocks.isLocalFileStartPending.mockReturnValue(false);
    mocks.play.mockImplementation(async () => {
      setPlaybackFilePlaying();
      return true;
    });
    FakeXHR.pending = [];
    vi.stubGlobal('XMLHttpRequest', FakeXHR);
    // jsdom has no matchMedia; without this initDemoMode falls back to a
    // window resize listener and the demo layout-refresh resize dispatches
    // re-enter setDemoDomActive recursively.
    vi.stubGlobal(
      'matchMedia',
      vi.fn(() => ({
        matches: false,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      })),
    );
    delete document.body.dataset.demoBound;
    document.body.innerHTML = `
      <button class="active" data-demo-step="1" aria-pressed="true"></button>
      <button data-demo-step="2" aria-pressed="false"></button>
      <button data-demo-step="3" aria-pressed="false"></button>
    `;
    // Simulate the real loadDemoFile side effects the snapshot must defend
    // against: buffer publish + transfer.meta overwrite (decode.ts).
    mocks.loadDemoFile.mockImplementation(async (_file: File, meta: { name?: string }) => {
      setCurrentAudioBuffer({ duration: 120 } as AudioBuffer);
      setState('transfer.meta', { name: meta?.name || 'demo.m4a', indexHint: 0 });
    });
    // Real stopAllMedia releases playback to idle — the restore policy
    // depends on it.
    mocks.stopAllMedia.mockImplementation(() => {
      setState('player.pausedAt', 0);
      setPlaybackIdle();
    });

    const { handleDemoProtocolMessage, initDemoMode } = await import('../mode.ts');
    initDemoMode();
    registerDemoProtocol(handleDemoProtocolMessage);
  });

  afterEach(() => {
    bus.emit('demo:authority-reset');
    setCurrentAudioBuffer(null);
    clearAllManagedTimers();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('keeps demo step styling and pressed state aligned after a step click', () => {
    const steps = [...document.querySelectorAll<HTMLElement>('[data-demo-step]')];

    steps[1]?.click();

    expect(steps.map((step) => step.classList.contains('active'))).toEqual([false, true, false]);
    expect(steps.map((step) => step.getAttribute('aria-pressed'))).toEqual([
      'false',
      'true',
      'false',
    ]);
  });

  it('names the place for the chosen role, the bass one included', () => {
    for (const [mode, key] of [
      [-1, 'role.left_placement'],
      [0, 'role.center_placement'],
      [1, 'role.right_placement'],
      [2, 'role.subwoofer_placement'],
    ] as const) {
      bus.emit('demo:set-role', mode);
      expect(mocks.showToast).toHaveBeenLastCalledWith(t(key));
    }
  });

  describe('first-run prompt', () => {
    beforeEach(() => {
      localStorage.clear();
      vi.mocked(showDialog).mockResolvedValue({ action: 'secondary' } as never);
      setState('network.appRole', 'host');
    });

    async function startRoom(): Promise<void> {
      setState('setup.sessionStarted', true);
      await flush(700);
    }

    it('asks a new host who has not started anything', async () => {
      await startRoom();
      expect(showDialog).toHaveBeenCalledOnce();
    });

    it.each([
      ['a window is open', () => void vi.mocked(isAnyOverlayShown).mockReturnValueOnce(true)],
      ['a track is listed', () => void installLargeResident()],
      ['media is playing', () => setPlaybackFilePlaying()],
      [
        'a text field has the focus',
        () => {
          document.body.insertAdjacentHTML('beforeend', '<input id="typing" />');
          document.getElementById('typing')!.focus();
        },
      ],
    ])('stays away when %s, and asks at the next room start', async (_name, occupy) => {
      setState('setup.sessionStarted', true);
      occupy();
      await flush(700);
      expect(showDialog).not.toHaveBeenCalled();

      document.getElementById('typing')?.remove();
      setState('playlist.items', []);
      setPlaybackIdle();
      setState('setup.sessionStarted', false);
      await startRoom();
      expect(showDialog).toHaveBeenCalledOnce();
    });
  });

  describe('while the demo track is on its way', () => {
    const credit = () => document.querySelector('.demo-track-artist')!.textContent;
    const progress = (xhr: FakeXHR, loaded: number, total: number) =>
      xhr.onprogress?.({ lengthComputable: total > 0, loaded, total });

    beforeEach(() => {
      document.body.insertAdjacentHTML('beforeend', '<div class="demo-track-artist"></div>');
      setState('network.appRole', 'host');
      setState('setup.sessionStarted', true);
    });

    it('shows the download in the demo header, then the artist again', async () => {
      bus.emit('demo:enter');
      await flush();
      const loading = t('transfer.demo_loading_short');
      expect(credit()).toBe(loading);
      progress(FakeXHR.pending[0]!, 500, 0);
      expect(credit()).toBe(loading);
      progress(FakeXHR.pending[0]!, 430, 1_000);
      expect(credit()).toBe(`${loading} 43%`);
      expect(document.querySelector('.demo-track-percent')!.textContent).toBe(' 43%');

      FakeXHR.pending[0]!.resolveOk();
      await flush();
      expect(credit()).toBe(`© ${DEMO_TRACKS[0]!.artist}`);
      // The next track is fetched ahead without a word.
      progress(FakeXHR.pending[1]!, 100, 1_000);
      expect(credit()).toBe(`© ${DEMO_TRACKS[0]!.artist}`);
    });

    it('writes the percentage the way the language does', async () => {
      const show = async (language: string): Promise<void> => {
        setLanguageMode(language);
        await vi.waitFor(() => expect(getDisplayedLanguage()).toBe(language));
      };
      try {
        await show('tr');
        bus.emit('demo:enter');
        await flush();
        progress(FakeXHR.pending[0]!, 430, 1_000);
        expect(document.querySelector('.demo-track-percent')!.textContent).toBe(' %43');
      } finally {
        await show('en');
      }
    });

    it('shows how far a track fetched ahead has come when the host moves on to it', async () => {
      bus.emit('demo:enter');
      await flush();
      FakeXHR.pending[0]!.resolveOk();
      await flush();
      bus.emit('demo:next-track');
      await flush();
      expect(FakeXHR.pending).toHaveLength(2);
      progress(FakeXHR.pending[1]!, 700, 1_000);
      expect(credit()).toBe(`${t('transfer.demo_loading_short')} 70%`);
      bus.emit('demo:request-exit');
      expect(credit()).toBe(`© ${DEMO_TRACKS[1]!.artist}`);
    });

    it('ends a silent download after 30 s, not one that keeps arriving', async () => {
      bus.emit('demo:enter');
      await flush();
      const xhr = FakeXHR.pending[0]!;
      expect(xhr.timeout).toBe(30_000);
      // XMLHttpRequest counts its timeout from the start of the request.
      await flush(25_000);
      progress(xhr, 200, 1_000);
      expect(xhr.timeout).toBeGreaterThanOrEqual(55_000);
      expect(xhr.timeout).toBeLessThanOrEqual(55_010);
    });

    it('says that the demo could not be loaded, without the browser error', async () => {
      bus.emit('demo:enter');
      await flush();
      FakeXHR.pending[0]!.failNetwork();
      await flush();
      expect(mocks.showToast).toHaveBeenLastCalledWith(t('transfer.demo_load_fail'));
      expect(t('transfer.demo_load_fail')).not.toMatch(/[:：]/u);
    });

    it.each([
      ['a YouTube video', () => setPlaybackYouTubePlaying(), true],
      ['a system audio share', () => claimPlaybackOwner('system-audio'), true],
      ['nothing the toast is about', () => setPlaybackIdle(), false],
    ])('keeps the toast about what stopped after %s', async (_name, start, stopped) => {
      start();
      bus.emit('demo:enter');
      await flush();
      FakeXHR.pending[0]!.resolveOk();
      await flush();
      expect(mocks.showToast.mock.calls).toEqual([
        [t(stopped ? 'demo.external_playback_stopped' : 'transfer.demo_loaded')],
      ]);
    });
  });

  it('refuses to enter the standard-room demo inside a PRO room', async () => {
    setState('network.appRole', 'host');
    setState('network.sessionCode', '000001');
    setState('setup.sessionStarted', true);
    setState('room.context', {
      kind: 'pro',
      roomId: '000001',
      role: 'member',
      coordinatorId: null,
      epoch: 1,
      snapshotRevision: 1,
      capabilities: ['playback.control'],
    });

    bus.emit('demo:enter');
    await flush();

    expect(getState('demo.active')).toBe(false);
    expect(getState('demo.loading')).toBe(false);
    expect(FakeXHR.pending).toHaveLength(0);
    expect(mocks.stopAllMedia).not.toHaveBeenCalled();
    expect(mocks.broadcast).not.toHaveBeenCalled();
  });

  it('refuses demo:enter emitted by a guest in a standard room and shows the host-only toast', async () => {
    setState('network.appRole', 'guest');
    setState('network.hostConn', { open: true, peer: 'host-1' } as DataConnection);
    setState('setup.sessionStarted', true);

    bus.emit('demo:enter');
    await flush();

    expect(getState('demo.active')).toBe(false);
    expect(getState('demo.loading')).toBe(false);
    expect(FakeXHR.pending).toHaveLength(0);
    expect(mocks.stopAllMedia).not.toHaveBeenCalled();
    expect(mocks.broadcast).not.toHaveBeenCalled();
    expect(mocks.showToast).toHaveBeenCalledWith(t('demo.host_only_exit'));
  });

  it('proxies demo:enter to the host when a guest has room.configure capability', async () => {
    const hostConn = { open: true, peer: 'host-1' } as DataConnection;
    setState('network.appRole', 'guest');
    setState('network.hostConn', hostConn);
    setState('setup.sessionStarted', true);
    setState('network.isOperator', true);
    setState('network.standardRoomCapabilities', ['room.configure']);

    bus.emit('demo:enter');
    await flush();

    expect(getState('demo.active')).toBe(false);
    expect(mocks.safeSend).toHaveBeenCalledWith(hostConn, { type: MSG.REQUEST_DEMO_ENTER });
    expect(mocks.showToast).not.toHaveBeenCalled();
  });

  it.each([
    { name: 'points a first-time host to Media after Later', action: 'cancel', listed: false },
    { name: 'gives no hint when a track was added meanwhile', action: 'cancel', listed: true },
    { name: 'gives no hint when the host takes the demo', action: 'ok', listed: false },
  ] as const)('$name', async ({ action, listed }) => {
    localStorage.clear();
    const { initDemoMode } = await import('../mode.ts');
    initDemoMode({ suppressFirstRunPrompt: false });
    vi.mocked(showDialog).mockResolvedValueOnce({ action });
    // A long translation keeps its toast up longer than two seconds.
    mocks.showToast.mockReturnValueOnce(2650);
    const reveal = vi.fn();
    bus.on('ui:reveal-media-source', reveal);
    setState('network.appRole', 'host');
    setState('setup.sessionStarted', true);
    await flush(700);
    expect(showDialog).toHaveBeenCalledOnce();
    expect(reveal).not.toHaveBeenCalled();
    if (listed) {
      setState('playlist.items', [
        {
          queueItemId: '91111111-1111-4111-8111-111111111111',
          type: 'file',
          name: 'added.mp3',
          videoId: null,
          playlistId: null,
        },
      ]);
    }

    // Not while the toast still shows.
    await flush(2640);
    expect(reveal).not.toHaveBeenCalled();
    await flush(20);
    mocks.showToast.mockReset();
    if (action === 'cancel' && !listed) {
      expect(reveal).toHaveBeenCalledExactlyOnceWith({ focus: false });
    } else {
      expect(reveal).not.toHaveBeenCalled();
    }
  });

  it('proxies demo:request-exit to the host when a guest has room.configure capability', async () => {
    const hostConn = { open: true, peer: 'host-1' } as DataConnection;
    setState('network.appRole', 'guest');
    setState('network.hostConn', hostConn);
    setState('setup.sessionStarted', true);
    setState('network.isOperator', true);
    setState('network.standardRoomCapabilities', ['room.configure']);

    bus.emit('demo:request-exit');
    await flush();

    expect(mocks.safeSend).toHaveBeenCalledWith(hostConn, { type: MSG.REQUEST_DEMO_EXIT });
    expect(mocks.showToast).toHaveBeenCalledWith(t('demo.try_later_toast'));
  });

  it('blocks an operator without room.configure from proxying demo:enter and demo:request-exit', async () => {
    const hostConn = { open: true, peer: 'host-1' } as DataConnection;
    setState('network.appRole', 'guest');
    setState('network.hostConn', hostConn);
    setState('setup.sessionStarted', true);
    setState('network.isOperator', true);
    setState('network.standardRoomCapabilities', [
      'media.add',
      'playback.control',
      'members.manage',
    ]);

    bus.emit('demo:enter');
    await flush();

    expect(getState('demo.active')).toBe(false);
    expect(mocks.safeSend).not.toHaveBeenCalled();
    expect(mocks.showToast).toHaveBeenCalledWith(t('demo.host_only_exit'));

    // The room's demo is the host's to end: this guest's way out is leaving
    // the room, through the leave confirmation (owner policy 2026-10-28).
    mocks.showToast.mockClear();
    const leave = vi.fn();
    bus.on('ui:request-leave-session', leave);
    bus.emit('demo:request-exit');
    await flush();

    expect(mocks.safeSend).not.toHaveBeenCalled();
    expect(mocks.showToast).not.toHaveBeenCalled();
    expect(leave).toHaveBeenCalledOnce();
  });

  it('accepts REQUEST_DEMO_ENTER and REQUEST_DEMO_EXIT on the host from a verified owner peer', async () => {
    const peerConn = { open: true, peer: 'peer-owner' } as DataConnection;
    setState('network.appRole', 'host');
    setState('setup.sessionStarted', true);
    setState('network.sessionCode', '123456');
    const activeConns = new Map<string, DataConnection>();
    activeConns.set('peer-owner', peerConn);
    setState('network.activeHostConnByPeerId', activeConns);
    setState('network.connectedPeers', [
      {
        id: 'peer-owner',
        conn: peerConn,
        isOp: true,
        roomCapabilities: ['room.configure'],
      } as any,
    ]);

    await handleData({ type: MSG.REQUEST_DEMO_ENTER }, peerConn);
    await flush();

    expect(getState('demo.active')).toBe(true);
    expect(mocks.broadcast).toHaveBeenCalledWith(
      expect.objectContaining({ type: MSG.DEMO_ENTER, index: 0 }),
    );

    mocks.broadcast.mockClear();
    await handleData({ type: MSG.REQUEST_DEMO_EXIT }, peerConn);
    await flush(500);

    expect(getState('demo.active')).toBe(false);
    expect(mocks.broadcast).toHaveBeenCalledWith({ type: MSG.DEMO_EXIT });
  });

  it('drops REQUEST_DEMO_ENTER on the host from an unauthorized peer', async () => {
    const peerConn = { open: true, peer: 'peer-guest' } as DataConnection;
    setState('network.appRole', 'host');
    setState('setup.sessionStarted', true);
    setState('network.sessionCode', '123456');
    const activeConns = new Map<string, DataConnection>();
    activeConns.set('peer-guest', peerConn);
    setState('network.activeHostConnByPeerId', activeConns);
    setState('network.connectedPeers', [
      {
        id: 'peer-guest',
        conn: peerConn,
        isOp: false,
        roomCapabilities: [],
      } as any,
    ]);

    await handleData({ type: MSG.REQUEST_DEMO_ENTER }, peerConn);
    await flush();

    expect(getState('demo.active')).toBe(false);
    expect(mocks.broadcast).not.toHaveBeenCalled();
  });

  it('drops REQUEST_DEMO_ENTER and REQUEST_DEMO_EXIT on the host from an operator peer lacking room.configure', async () => {
    const peerConn = { open: true, peer: 'peer-operator' } as DataConnection;
    setState('network.appRole', 'host');
    setState('setup.sessionStarted', true);
    setState('network.sessionCode', '123456');
    const activeConns = new Map<string, DataConnection>();
    activeConns.set('peer-operator', peerConn);
    setState('network.activeHostConnByPeerId', activeConns);
    setState('network.connectedPeers', [
      {
        id: 'peer-operator',
        conn: peerConn,
        isOp: true,
        roomCapabilities: ['media.add', 'playback.control', 'members.manage'],
      } as any,
    ]);

    await handleData({ type: MSG.REQUEST_DEMO_ENTER }, peerConn);
    await flush();

    expect(getState('demo.active')).toBe(false);
    expect(mocks.broadcast).not.toHaveBeenCalled();

    await handleData({ type: MSG.REQUEST_DEMO_EXIT }, peerConn);
    await flush();

    expect(mocks.broadcast).not.toHaveBeenCalled();
  });

  it('refuses REQUEST_DEMO_ENTER on a hidden Standard host, says why and keeps the room playing, then enters once shown', async () => {
    installLargeResident();
    const peerConn = startStandardHostWithPeer(
      'peer-owner',
      STANDARD_ROOM_OWNER_PRODUCT_CAPABILITIES,
    );
    const visibility = hidePage();
    try {
      await handleData({ type: MSG.REQUEST_DEMO_ENTER }, peerConn);
      await flush();

      // The room keeps its track: no demo, no stop, no DEMO_ENTER for the guests.
      expect(getState('demo.active')).toBe(false);
      expect(getState('demo.loading')).toBe(false);
      expect(FakeXHR.pending).toHaveLength(0);
      expect(mocks.stopAllMedia).not.toHaveBeenCalled();
      expect(mocks.broadcast).not.toHaveBeenCalled();
      expect(getState('playback.activity')).toBe('playing');
      expect(peerConn.send).toHaveBeenCalledExactlyOnceWith({
        type: MSG.HOST_COMMAND_REJECTED,
        reason: 'host-hidden',
        command: MSG.REQUEST_DEMO_ENTER,
      });

      // Shown again, the host takes the same request as before.
      visibility.mockReturnValue('visible');
      await handleData({ type: MSG.REQUEST_DEMO_ENTER }, peerConn);
      await flush();

      expect(getState('demo.active')).toBe(true);
      expect(mocks.broadcast).toHaveBeenCalledWith(
        expect.objectContaining({ type: MSG.DEMO_ENTER, index: 0 }),
      );
      expect(peerConn.send).toHaveBeenCalledOnce();
    } finally {
      visibility.mockRestore();
    }
  });

  it('lets a hidden Standard host end the demo for a verified owner peer, putting the room track back paused', async () => {
    installLargeResident();
    const peerConn = startStandardHostWithPeer(
      'peer-owner',
      STANDARD_ROOM_OWNER_PRODUCT_CAPABILITIES,
    );
    await handleData({ type: MSG.REQUEST_DEMO_ENTER }, peerConn);
    await flush();
    FakeXHR.pending[0]?.resolveOk();
    await flush(50);
    expect(getState('demo.active')).toBe(true);
    const starts = mocks.play.mock.calls.length;
    mocks.broadcast.mockClear();

    const visibility = hidePage();
    try {
      await handleData({ type: MSG.REQUEST_DEMO_EXIT }, peerConn);
      await flush(50);
    } finally {
      visibility.mockRestore();
    }

    expect(peerConn.send).not.toHaveBeenCalled();
    expect(getState('demo.active')).toBe(false);
    expect(mocks.broadcast).toHaveBeenCalledWith({ type: MSG.DEMO_EXIT });
    // Leaving starts nothing: the room's track comes back paused, a paused
    // seek for the guests, as a pause the hidden host also takes.
    expect(mocks.play).toHaveBeenCalledTimes(starts);
    expect(getState('playback.mode')).toBe('file');
    expect(getState('playback.activity')).toBe('paused');
    expect(mocks.broadcast).toHaveBeenCalledWith(
      expect.objectContaining({ type: MSG.PAUSE, reason: 'seek' }),
    );
  });

  it.each([
    ['a member', false, []],
    ['a full administrator', true, standardRoomCapabilities(STANDARD_ROOM_FULL_PERMISSIONS)],
  ] as const)(
    'drops REQUEST_DEMO_ENTER from %s on a hidden Standard host without a word, as when visible',
    async (_who, isOp, capabilities) => {
      const peerConn = startStandardHostWithPeer('peer-guest', capabilities, isOp);
      const visibility = hidePage();
      try {
        await handleData({ type: MSG.REQUEST_DEMO_ENTER }, peerConn);
        await flush();
      } finally {
        visibility.mockRestore();
      }

      expect(getState('demo.active')).toBe(false);
      expect(mocks.broadcast).not.toHaveBeenCalled();
      expect(peerConn.send).not.toHaveBeenCalled();
    },
  );

  it('keeps nothing pending on a guest while its demo entry request is out, so a refusal has nothing to undo', async () => {
    const hostConn = { open: true, peer: 'host-1' } as DataConnection;
    setState('network.appRole', 'guest');
    setState('network.hostConn', hostConn);
    setState('setup.sessionStarted', true);
    setState('network.isOperator', true);
    setState('network.standardRoomCapabilities', [...STANDARD_ROOM_OWNER_PRODUCT_CAPABILITIES]);

    bus.emit('demo:enter');
    await flush(1_000);

    // The guest enters only on the host's DEMO_ENTER. A hidden host answers
    // HOST_COMMAND_REJECTED instead, which host-presence shows as a toast.
    expect(mocks.safeSend).toHaveBeenCalledExactlyOnceWith(hostConn, {
      type: MSG.REQUEST_DEMO_ENTER,
    });
    expect(getState('demo.active')).toBe(false);
    expect(getState('demo.loading')).toBe(false);
    expect(FakeXHR.pending).toHaveLength(0);
    expect(mocks.showLoader).not.toHaveBeenCalled();
    expect(mocks.stopAllMedia).not.toHaveBeenCalled();

    // The next press asks again.
    bus.emit('demo:enter');
    expect(mocks.safeSend).toHaveBeenCalledTimes(2);
  });

  it('tears down an in-flight standard demo when the room becomes PRO', async () => {
    setState('network.appRole', 'host');
    setState('setup.sessionStarted', true);

    bus.emit('demo:enter');
    await flush();
    expect(mocks.prepareMediaSession).toHaveBeenCalledOnce();
    expect(getState('demo.active')).toBe(true);
    expect(getState('demo.loading')).toBe(true);
    expect(FakeXHR.pending).toHaveLength(1);

    mocks.stopAllMedia.mockClear();
    mocks.broadcast.mockClear();
    setState('room.context', {
      kind: 'pro',
      roomId: '000001',
      role: 'member',
      coordinatorId: null,
      epoch: 1,
      snapshotRevision: 1,
      capabilities: [],
    });
    await flush();

    expect(getState('demo.active')).toBe(false);
    expect(getState('demo.loading')).toBe(false);
    expect(mocks.stopAllMedia).toHaveBeenCalledTimes(1);
    expect(mocks.broadcast).not.toHaveBeenCalled();
    expect(syncRoomEffectsUI).not.toHaveBeenCalled();
  });

  it('keeps a superseded decode success from mutating a re-entered demo generation', async () => {
    setState('network.appRole', 'host');
    setState('setup.sessionStarted', true);

    let resolveFirstDecode!: () => void;
    mocks.loadDemoFile
      .mockImplementationOnce(
        () =>
          new Promise<void>((resolve) => {
            resolveFirstDecode = resolve;
          }),
      )
      .mockImplementationOnce(async (_file: File, meta: { name?: string }) => {
        setCurrentAudioBuffer({ duration: 222 } as AudioBuffer);
        setState('transfer.meta', { name: meta?.name || 'demo-b.m4a', indexHint: 0 });
      });

    bus.emit('demo:enter');
    await flush();
    FakeXHR.pending[0]?.resolveOk();
    await flush(20);
    expect(mocks.loadDemoFile).toHaveBeenCalledTimes(1);

    // Exit A while decodeAudioData is still outstanding, then immediately
    // create B. The browser may settle A only after B is fully interactive.
    bus.emit('demo:request-exit');
    bus.emit('demo:enter');
    await flush(20);
    FakeXHR.pending.at(-1)?.resolveOk();
    await flush(50);

    expect(mocks.loadDemoFile).toHaveBeenCalledTimes(2);
    expect(getState('demo.active')).toBe(true);
    expect(getState('demo.loading')).toBe(false);
    expect(getCurrentAudioBuffer()?.duration).toBe(222);
    expect(mocks.play).toHaveBeenCalledTimes(1);

    const toastCountAfterB = mocks.showToast.mock.calls.length;
    const loaderHideCountAfterB = mocks.showLoader.mock.calls.filter(
      ([visible]) => !visible,
    ).length;
    const broadcastCountAfterB = mocks.broadcast.mock.calls.length;

    resolveFirstDecode();
    await flush(50);

    expect(getState('demo.active')).toBe(true);
    expect(getState('demo.loading')).toBe(false);
    expect(getCurrentAudioBuffer()?.duration).toBe(222);
    expect(mocks.play).toHaveBeenCalledTimes(1);
    expect(mocks.showToast).toHaveBeenCalledTimes(toastCountAfterB);
    expect(mocks.showLoader.mock.calls.filter(([visible]) => !visible)).toHaveLength(
      loaderHideCountAfterB,
    );
    expect(mocks.broadcast).toHaveBeenCalledTimes(broadcastCountAfterB);
    bus.emit('demo:request-exit');
    await flush(50);
  });

  it('keeps a superseded decode failure from exiting or alarming a re-entered demo', async () => {
    setState('network.appRole', 'host');
    setState('setup.sessionStarted', true);

    let rejectFirstDecode!: (error: Error) => void;
    mocks.loadDemoFile
      .mockImplementationOnce(
        () =>
          new Promise<void>((_resolve, reject) => {
            rejectFirstDecode = reject;
          }),
      )
      .mockImplementationOnce(async (_file: File, meta: { name?: string }) => {
        setCurrentAudioBuffer({ duration: 333 } as AudioBuffer);
        setState('transfer.meta', { name: meta?.name || 'demo-b.m4a', indexHint: 0 });
      });

    bus.emit('demo:enter');
    await flush();
    FakeXHR.pending[0]?.resolveOk();
    await flush(20);
    expect(mocks.loadDemoFile).toHaveBeenCalledTimes(1);

    bus.emit('demo:request-exit');
    bus.emit('demo:enter');
    await flush(20);
    FakeXHR.pending.at(-1)?.resolveOk();
    await flush(50);

    expect(mocks.loadDemoFile).toHaveBeenCalledTimes(2);
    expect(getState('demo.active')).toBe(true);
    expect(getCurrentAudioBuffer()?.duration).toBe(333);
    expect(mocks.play).toHaveBeenCalledTimes(1);

    const toastCountAfterB = mocks.showToast.mock.calls.length;
    const loaderHideCountAfterB = mocks.showLoader.mock.calls.filter(
      ([visible]) => !visible,
    ).length;
    const broadcastCountAfterB = mocks.broadcast.mock.calls.length;

    rejectFirstDecode(new Error('late decode failure from generation A'));
    await flush(50);

    expect(getState('demo.active')).toBe(true);
    expect(getState('demo.loading')).toBe(false);
    expect(getCurrentAudioBuffer()?.duration).toBe(333);
    expect(mocks.play).toHaveBeenCalledTimes(1);
    expect(mocks.showToast).toHaveBeenCalledTimes(toastCountAfterB);
    expect(mocks.showLoader.mock.calls.filter(([visible]) => !visible)).toHaveLength(
      loaderHideCountAfterB,
    );
    expect(mocks.broadcast).toHaveBeenCalledTimes(broadcastCountAfterB);
    bus.emit('demo:request-exit');
    await flush(50);
  });

  it('restores transfer.meta with the file blob on demo exit (DEMO-4 pair invariant)', async () => {
    const preBlob = new Blob(['real-song-bytes']);
    const queueItemId = '11111111-1111-4111-8111-111111111111';
    setState('network.appRole', 'host');
    setState('setup.sessionStarted', true);
    setState('playlist.items', [
      {
        queueItemId,
        type: 'file',
        name: 'song.mp3',
        videoId: null,
        playlistId: null,
      },
    ]);
    setState('playlist.currentQueueItemId', queueItemId);
    setState('transfer.meta', { name: 'song.mp3', queueItemId, indexHint: 0, sessionId: 7 });
    setState('files.current', {
      queueItemId,
      indexHint: 0,
      name: 'song.mp3',
      sessionId: 7,
      blob: preBlob,
      mime: 'audio/mpeg',
      size: preBlob.size,
    });
    setCurrentAudioBuffer({ duration: 200 } as AudioBuffer);
    setState('player.pausedAt', 5);
    mocks.getTrackPosition.mockReturnValue(71.5);
    setPlaybackFilePlaying();

    bus.emit('demo:enter');
    await flush();
    expect(FakeXHR.pending.length).toBeGreaterThan(0);
    FakeXHR.pending[0].resolveOk();
    await flush(50);

    expect(getState('demo.active')).toBe(true);
    // loadDemoFile overwrote the pair half:
    expect(getState('transfer.meta')?.name).not.toBe('song.mp3');

    mocks.broadcast.mockClear();
    bus.emit('demo:request-exit');
    await flush(50);

    expect(getState('demo.active')).toBe(false);
    expect(getState('files.current')?.blob).toBe(preBlob);
    expect(getState('files.current')?.queueItemId).toBe(queueItemId);
    expect(getState('transfer.meta')).toMatchObject({
      name: 'song.mp3',
      queueItemId,
      indexHint: 0,
      sessionId: 7,
    });
    expect(getState('player.pausedAt')).toBe(71.5);
    expect(getState('playback.mode')).toBe('file');
    expect(getState('playback.activity')).toBe('paused');
    expect(mocks.broadcast).toHaveBeenCalledWith({
      type: MSG.PAUSE,
      time: 71.5,
      queueItemId,
      reason: 'seek',
    });
  });

  it('preserves a bounded decoder across demo playback and releases it after the restored track is replaced', async () => {
    const { resource, dispose } = installLargeResident();
    bus.emit('demo:enter');
    await flush();
    expect(dispose).not.toHaveBeenCalled();
    FakeXHR.pending[0]?.resolveOk();
    await flush(50);
    expect(getCurrentAudioBuffer()).not.toBe(resource);
    expect(dispose).not.toHaveBeenCalled();

    bus.emit('demo:request-exit');
    await flush(50);
    expect(getCurrentAudioBuffer()).toBe(resource);
    expect(getState('playback.activity')).toBe('paused');
    expect(dispose).not.toHaveBeenCalled();

    setCurrentAudioBuffer({ duration: 30 } as AudioBuffer);
    expect(dispose).toHaveBeenCalledExactlyOnceWith();
  });

  it.each(['authority-reset', 'selected-successor'] as const)(
    'releases a captured bounded decoder when demo exit discards it after %s',
    async (reason) => {
      const { resource, dispose } = installLargeResident();
      bus.emit('demo:enter');
      await flush();
      FakeXHR.pending[0]?.resolveOk();
      await flush(50);
      expect(dispose).not.toHaveBeenCalled();

      if (reason === 'selected-successor') {
        setState('playlist.currentQueueItemId', null);
        bus.emit('demo:request-exit');
      } else {
        bus.emit('demo:authority-reset');
      }
      await flush(50);
      expect(getCurrentAudioBuffer()).not.toBe(resource);
      expect(dispose).toHaveBeenCalledExactlyOnceWith();
      bus.emit('demo:authority-reset');
      setCurrentAudioBuffer(null);
      expect(dispose).toHaveBeenCalledExactlyOnceWith();
    },
  );

  it('restores the captured bounded decoder after demo loading fails', async () => {
    const { resource, dispose } = installLargeResident();
    bus.emit('demo:enter');
    await flush();
    FakeXHR.pending[0]?.failNetwork();
    await flush(50);
    expect(getState('demo.active')).toBe(false);
    expect(getCurrentAudioBuffer()).toBe(resource);
    expect(dispose).not.toHaveBeenCalled();
    setCurrentAudioBuffer(null);
    expect(dispose).toHaveBeenCalledExactlyOnceWith();
  });

  it('clears synthetic demo track metadata when no prior media can be restored', async () => {
    setState('network.appRole', 'host');
    setState('setup.sessionStarted', true);

    expect(getState('player.currentTrackMeta')).toBeNull();
    expect(getState('playback.mode')).toBeNull();

    bus.emit('demo:enter');
    await flush();
    FakeXHR.pending[0]?.resolveOk();
    await flush(50);

    expect(getState('player.currentTrackMeta')).toMatchObject({
      title: DEMO_TRACKS[0]?.title,
      artist: DEMO_TRACKS[0]?.artist,
    });

    bus.emit('demo:request-exit');
    await flush(50);

    expect(getState('demo.active')).toBe(false);
    expect(getState('player.currentTrackMeta')).toBeNull();
    expect(getState('playback.mode')).toBeNull();
    expect(getState('playback.activity')).toBe('idle');
  });

  it('preserves successor metadata published over an idle demo snapshot', async () => {
    const successor = {
      queueItemId: '21111111-1111-4111-8111-111111111118',
      type: 'file' as const,
      name: 'successor.mp3',
      title: 'Successor',
      artist: 'Next artist',
      videoId: null,
      playlistId: null,
    };
    setState('network.appRole', 'host');
    setState('setup.sessionStarted', true);

    bus.emit('demo:enter');
    await flush();
    FakeXHR.pending[0]?.resolveOk();
    await flush(50);

    setPlaybackTrackMeta(successor);
    bus.emit('demo:request-exit');
    await flush(50);

    expect(getState('demo.active')).toBe(false);
    expect(getState('player.currentTrackMeta')).toBe(successor);
    expect(getState('playback.activity')).toBe('idle');
  });

  it('does not restore or publish a resident file over a selected successor', async () => {
    const predecessorId = '11111111-1111-4111-8111-111111111119';
    const successorId = '21111111-1111-4111-8111-111111111119';
    const predecessorBlob = new Blob(['predecessor']);
    const predecessor = {
      queueItemId: predecessorId,
      type: 'file' as const,
      name: 'predecessor.mp3',
      title: 'Predecessor',
      videoId: null,
      playlistId: null,
    };
    const successor = {
      queueItemId: successorId,
      type: 'file' as const,
      name: 'successor.mp3',
      title: 'Successor',
      videoId: null,
      playlistId: null,
    };
    setState('network.appRole', 'host');
    setState('setup.sessionStarted', true);
    setState('playlist.items', [predecessor, successor]);
    setState('playlist.currentQueueItemId', predecessorId);
    setState('files.current', {
      queueItemId: predecessorId,
      indexHint: 0,
      name: predecessor.name,
      sessionId: 8,
      blob: predecessorBlob,
      mime: 'audio/mpeg',
      size: predecessorBlob.size,
    });
    setState('transfer.meta', {
      queueItemId: predecessorId,
      indexHint: 0,
      name: predecessor.name,
      sessionId: 8,
    });
    setCurrentAudioBuffer({ duration: 180 } as AudioBuffer);
    setPlaybackTrackMeta(predecessor);
    setPlaybackFilePlaying();
    mocks.getTrackPosition.mockReturnValue(63);

    bus.emit('demo:enter');
    await flush();
    FakeXHR.pending[0]?.resolveOk();
    await flush(50);

    setState('playlist.currentQueueItemId', successorId);
    setPlaybackTrackMeta(successor);
    mocks.broadcast.mockClear();
    bus.emit('demo:request-exit');
    await flush(50);

    expect(getState('playlist.currentQueueItemId')).toBe(successorId);
    expect(getState('player.currentTrackMeta')).toEqual(successor);
    expect(getState('playback.activity')).toBe('idle');
    expect(mocks.broadcast).not.toHaveBeenCalledWith(
      expect.objectContaining({
        type: MSG.PAUSE,
        queueItemId: predecessorId,
      }),
    );
  });

  it('does not restore a resident host file after authority is lost behind the exit curtain', async () => {
    const queueItemId = '11111111-1111-4111-8111-111111111120';
    const blob = new Blob(['resident-authority']);
    const meta = {
      queueItemId,
      type: 'file' as const,
      name: 'resident-authority.mp3',
      title: 'Resident authority',
      videoId: null,
      playlistId: null,
    };
    setState('network.appRole', 'host');
    setState('setup.sessionStarted', true);
    setState('playlist.items', [meta]);
    setState('playlist.currentQueueItemId', queueItemId);
    setState('files.current', {
      queueItemId,
      indexHint: 0,
      name: meta.name,
      sessionId: 9,
      blob,
      mime: 'audio/mpeg',
      size: blob.size,
    });
    setState('transfer.meta', {
      queueItemId,
      indexHint: 0,
      name: meta.name,
      sessionId: 9,
    });
    setCurrentAudioBuffer({ duration: 180 } as AudioBuffer);
    setPlaybackTrackMeta(meta);
    setPlaybackFilePlaying();
    mocks.getTrackPosition.mockReturnValue(66);

    bus.emit('demo:enter');
    await flush();
    FakeXHR.pending[0]?.resolveOk();
    await flush(50);

    document.body.innerHTML = `
      <div id="demo-overlay" class="active"></div>
      <div id="demo-curtain" style="opacity: 0"></div>
    `;
    const curtain = document.getElementById('demo-curtain') as HTMLElement & {
      animate: (keyframes: Keyframe[], options: KeyframeAnimationOptions) => Animation;
    };
    const exitAnimation = {
      cancel: vi.fn(),
      onfinish: null as (() => void) | null,
      oncancel: null as (() => void) | null,
    } as unknown as Animation;
    Object.defineProperty(curtain, 'animate', {
      configurable: true,
      value: vi.fn(() => exitAnimation),
    });

    mocks.broadcast.mockClear();
    bus.emit('demo:request-exit');
    await flush(20);
    expect(exitAnimation.onfinish).toBeTypeOf('function');

    setState('network.appRole', 'guest');
    exitAnimation.onfinish?.call(exitAnimation, new Event('finish') as AnimationPlaybackEvent);
    await flush(20);

    expect(getCurrentAudioBuffer()).toBeNull();
    expect(getState('player.pausedAt')).toBe(0);
    expect(getState('playback.mode')).toBeNull();
    expect(getState('playback.activity')).toBe('idle');
    expect(getState('player.currentTrackMeta')?.queueItemId).not.toBe(queueItemId);
    expect(mocks.broadcast).not.toHaveBeenCalledWith(
      expect.objectContaining({
        type: MSG.PAUSE,
        time: 66,
        queueItemId,
      }),
    );
  });

  it('does not reopen the demo overlay when entry fails before its curtain covers the page', async () => {
    setState('network.appRole', 'host');
    setState('setup.sessionStarted', true);
    document.body.innerHTML = `
      <div id="demo-overlay" aria-hidden="true"></div>
      <div id="demo-curtain" style="opacity: 0"></div>
    `;
    const curtain = document.getElementById('demo-curtain')!;
    const entryAnimation = {
      cancel: vi.fn(),
      onfinish: null,
      oncancel: null,
    } as unknown as Animation;
    Object.defineProperty(curtain, 'animate', {
      configurable: true,
      value: vi.fn(() => entryAnimation),
    });

    bus.emit('demo:enter');
    await flush();
    const staleFinish = entryAnimation.onfinish;
    expect(staleFinish).toBeTypeOf('function');
    FakeXHR.pending[0]?.failNetwork();
    await flush(20);
    expect(getState('demo.active')).toBe(false);

    staleFinish?.call(entryAnimation, new Event('finish') as AnimationPlaybackEvent);
    await flush(50);

    expect(document.getElementById('demo-overlay')?.classList.contains('active')).toBe(false);
    expect(document.getElementById('demo-overlay')?.getAttribute('aria-hidden')).toBe('true');
    expect(document.body.classList.contains('mode-demo')).toBe(false);
    expect(document.body.classList.contains('demo-chrome-hiding')).toBe(false);
    expect(curtain.style.opacity).toBe('0');
    expect(entryAnimation.cancel).toHaveBeenCalled();
  });

  it('initializes demo effect controls from the live audio settings', async () => {
    setState('network.appRole', 'host');
    setState('setup.sessionStarted', true);
    setState('audio.reverbMix', 0.35);
    setState('audio.virtualBass', 60);
    setState('audio.exciter', true);
    setState('audio.eqValues', [5, 3, 0, 4, 6]);
    setState('audio.stereoWidth', 1.2);

    bus.emit('demo:enter');

    // Entry is synchronous up to the demo-track fetch. These flags must match
    // before the user can paint a stale all-off controls frame.
    expect(getState('demo.reverbOn')).toBe(true);
    expect(getState('demo.bassBoostOn')).toBe(true);
    expect(getState('demo.trebleBoostOn')).toBe(true);
    expect(getState('demo.surroundOn')).toBe(true);

    await flush();
    FakeXHR.pending[0]?.resolveOk();
    await flush(50);
    bus.emit('demo:request-exit');
    await flush(50);
  });

  it('keeps an effect the host turns on to the host, with no second demo entry', async () => {
    setState('network.appRole', 'host');
    setState('setup.sessionStarted', true);
    bus.emit('demo:enter');
    await flush();
    FakeXHR.pending[0]?.resolveOk();
    await flush();
    mocks.broadcast.mockClear();

    setState('audio.virtualBass', 0.6);
    await flush(60);

    expect(getState('demo.bassBoostOn')).toBe(true);
    expect(mocks.broadcast).not.toHaveBeenCalledWith(
      expect.objectContaining({ type: MSG.DEMO_ENTER }),
    );
  });

  it.each(['load-failure', 'authority-reset'] as const)(
    'releases demo visualizer presentation after %s',
    async (exit) => {
      const released = vi.fn(() => {
        expect(getState('demo.active')).toBe(false);
        expect(document.body.classList.contains('mode-demo')).toBe(false);
      });
      bus.on('visualizer:refresh-presentation', released);
      setState('network.appRole', 'host');
      setState('setup.sessionStarted', true);

      bus.emit('demo:enter');

      expect(getState('demo.active')).toBe(true);

      await flush();
      if (exit === 'load-failure') FakeXHR.pending[0]?.failNetwork();
      else bus.emit('demo:authority-reset');
      await flush(50);

      expect(released).toHaveBeenCalledOnce();
    },
  );

  it('maps combined bass and treble boosts to the advanced V-shaped EQ', async () => {
    setState('network.appRole', 'host');
    setState('setup.sessionStarted', true);
    setState('audio.eqValues', [0, 0, 0, 0, 0]);
    const eqUpdates: Array<[number, number, boolean | undefined]> = [];
    const effectUpdates: Array<[string, string, number, boolean | undefined]> = [];
    bus.on('audio:set-eq', (band, value, isPreview) => eqUpdates.push([band, value, isPreview]));
    bus.on('audio:update-effect', (type, param, value, isPreview) =>
      effectUpdates.push([type, param, value, isPreview]),
    );

    bus.emit('demo:enter');
    await flush();
    bus.emit('demo:toggle-bass');
    bus.emit('demo:toggle-treble');

    expect(eqUpdates.slice(-5)).toEqual([
      [0, 5, true],
      [1, 3, true],
      [2, 0, true],
      [3, 4, true],
      [4, 6, false],
    ]);
    expect(effectUpdates.slice(-2)).toEqual([
      ['vbass', 'mix', 60, true],
      ['exciter', 'mix', 1, true],
    ]);

    FakeXHR.pending[0]?.resolveOk();
    await flush(50);
    bus.emit('demo:request-exit');
    await flush(50);
  });

  it.each([
    { name: "the room's own equalizer", entry: [8, -4, 0, 5, 0], off: [8, -4, 0, 5, 0] },
    { name: 'a flat one over a demo preset', entry: [5, 3, 0, -2, -3], off: [0, 0, 0, 0, 0] },
    {
      name: 'the one an administrator chose meanwhile',
      entry: [8, -4, 0, 5, 0],
      changed: [1, 2, 3, 2, 1],
      off: [1, 2, 3, 2, 1],
    },
  ])('switching a tone boost off again returns to $name', async ({ entry, changed, off }) => {
    setState('network.appRole', 'host');
    setState('setup.sessionStarted', true);
    setState('audio.eqValues', entry);
    // Stand in for the effects owner, which commits each value.
    bus.on('audio:update-effect', (type, _param, value) => {
      if (type === 'vbass') setState('audio.virtualBass', value / 100);
      if (type === 'exciter') setState('audio.exciter', value > 0);
    });
    bus.on('audio:set-eq', (band, value) => {
      const next = [...getState('audio.eqValues')];
      next[band] = value;
      setState('audio.eqValues', next);
    });
    bus.emit('demo:enter');
    await flush();
    FakeXHR.pending[0]?.resolveOk();
    await flush(50);
    if (changed) {
      setState('audio.eqValues', changed);
      await flush(50);
    }

    for (const toggle of ['demo:toggle-bass', 'demo:toggle-treble'] as const) {
      bus.emit(toggle);
      await flush(50);
      expect(getState('audio.eqValues')).not.toEqual(off);
      bus.emit(toggle);
      await flush(50);
      expect(getState('audio.eqValues')).toEqual(off);
    }

    bus.emit('demo:request-exit');
    await flush(50);
    expect(getState('audio.eqValues')).toEqual(off);
  });

  it('shows treble as off when another device returns the room to its own equalizer', async () => {
    setState('network.appRole', 'host');
    setState('setup.sessionStarted', true);
    setState('audio.eqValues', [8, -4, 0, 5, 0]);
    const exciterUpdates: number[] = [];
    bus.on('audio:update-effect', (type, _param, value) => {
      if (type === 'exciter') exciterUpdates.push(value);
    });
    bus.emit('demo:enter');
    await flush();
    FakeXHR.pending[0]?.resolveOk();
    await flush(50);

    setState('audio.exciter', true);
    setState('audio.eqValues', [0, -2, 0, 4, 6]);
    await flush(50);
    expect(getState('demo.trebleBoostOn')).toBe(true);

    setState('audio.exciter', false);
    setState('audio.eqValues', [8, -4, 0, 5, 0]);
    await flush(50);
    expect(getState('demo.trebleBoostOn')).toBe(false);

    bus.emit('demo:toggle-bass');
    expect(exciterUpdates).toEqual([0]);

    bus.emit('demo:request-exit');
    await flush(50);
  });

  it('commits role and effect settings on a normal demo exit', async () => {
    setState('network.appRole', 'host');
    setState('setup.sessionStarted', true);
    setState('audio.channelMode', 0);
    setState('audio.reverbMix', 0);
    setState('audio.eqValues', [0, 0, 0, 0, 0]);
    setState('audio.stereoWidth', 1);
    setState('audio.virtualBass', 0);
    setState('audio.exciter', false);

    bus.emit('demo:enter');
    await flush();
    FakeXHR.pending[0]?.resolveOk();
    await flush(50);

    setState('audio.channelMode', 1);
    setState('audio.reverbMix', 0.35);
    setState('audio.eqValues', [5, 3, 0, 4, 6]);
    setState('audio.stereoWidth', 1.2);
    setState('audio.virtualBass', 60);
    setState('audio.exciter', true);

    bus.emit('demo:request-exit');
    await flush(50);

    expect(getState('audio.channelMode')).toBe(1);
    expect(getState('audio.reverbMix')).toBe(0.35);
    expect(getState('audio.eqValues')).toEqual([5, 3, 0, 4, 6]);
    expect(getState('audio.stereoWidth')).toBe(1.2);
    expect(getState('audio.virtualBass')).toBe(60);
    expect(getState('audio.exciter')).toBe(true);
    expect(syncRoomEffectsUI).not.toHaveBeenCalled();
  });

  it('restores role and effect settings when demo entry fails', async () => {
    setState('network.appRole', 'host');
    setState('setup.sessionStarted', true);
    setState('audio.channelMode', -1);
    setState('audio.reverbMix', 0.1);
    setState('audio.eqValues', [1, 2, 3, 2, 1]);
    setState('audio.stereoWidth', 1.05);
    setState('audio.virtualBass', 20);
    setState('audio.exciter', false);

    bus.emit('demo:enter');
    await flush();
    setState('audio.channelMode', 1);
    setState('audio.reverbMix', 0.35);
    setState('audio.eqValues', [5, 3, 0, 4, 6]);
    setState('audio.stereoWidth', 1.2);
    setState('audio.virtualBass', 60);
    setState('audio.exciter', true);
    FakeXHR.pending[0]?.failNetwork();
    await flush(50);

    expect(getState('demo.active')).toBe(false);
    expect(getState('audio.channelMode')).toBe(-1);
    expect(getState('audio.reverbMix')).toBe(0.1);
    expect(getState('audio.eqValues')).toEqual([1, 2, 3, 2, 1]);
    expect(getState('audio.stereoWidth')).toBe(1.05);
    expect(getState('audio.virtualBass')).toBe(20);
    expect(getState('audio.exciter')).toBe(false);
  });

  it.each(['entry-failure', 'host-disconnect'] as const)(
    'projects restored reverb and EQ into settings after %s',
    async (reason) => {
      const hostConn = { open: true, peer: 'host-1' } as DataConnection;
      setState('network.appRole', reason === 'host-disconnect' ? 'guest' : 'host');
      setState('setup.sessionStarted', true);
      if (reason === 'host-disconnect') {
        setState('network.hostConn', hostConn);
        markQueueAuthorityReady(hostConn);
      }
      setState('audio.reverbMix', 0.1);
      setState('audio.reverbDecay', 2.5);
      setState('audio.reverbPreDelay', 0.03);
      setState('audio.reverbLowCut', 11);
      setState('audio.reverbHighCut', 22);
      setState('audio.eqValues', [1, 2, 3, 2, 1]);

      if (reason === 'host-disconnect') {
        await handleData(
          {
            type: MSG.DEMO_ENTER,
            index: 0,
            reverbOn: false,
            bassBoostOn: false,
            trebleBoostOn: false,
            surroundOn: false,
          },
          hostConn,
        );
        await flush();
        FakeXHR.pending[0]?.resolveOk();
        await flush(50);
      } else {
        bus.emit('demo:enter');
        await flush();
      }
      expect(getState('demo.active')).toBe(true);
      setState('audio.reverbMix', 0.35);
      setState('audio.reverbDecay', 5);
      setState('audio.reverbPreDelay', 0.08);
      setState('audio.reverbLowCut', 33);
      setState('audio.reverbHighCut', 44);
      setState('audio.eqValues', [5, 3, 0, 4, 6]);
      const reverbParam = vi.fn();
      const reverbPreset = vi.fn();
      const eqBand = vi.fn();
      const eqPreset = vi.fn();
      bus.on('ui:sync-reverb-param', reverbParam);
      bus.on('ui:sync-reverb-preset', reverbPreset);
      bus.on('ui:sync-eq-band', eqBand);
      bus.on('ui:sync-eq-preset', eqPreset);

      if (reason === 'host-disconnect') setState('network.hostConn', null);
      else FakeXHR.pending[0]?.failNetwork();
      await flush(50);

      expect(getState('demo.active')).toBe(false);
      expect(getState('audio.reverbMix')).toBe(0.1);
      expect(getState('audio.eqValues')).toEqual([1, 2, 3, 2, 1]);
      expect(reverbParam.mock.calls).toEqual([
        ['mix', 10],
        ['decay', 2.5],
        ['predelay', 0.03],
        ['lowcut', 11],
        ['highcut', 22],
      ]);
      expect(reverbPreset).toHaveBeenCalledExactlyOnceWith('advanced');
      expect(eqBand.mock.calls).toEqual([
        [0, 1],
        [1, 2],
        [2, 3],
        [3, 2],
        [4, 1],
      ]);
      expect(eqPreset).toHaveBeenCalledExactlyOnceWith('advanced');
    },
  );

  it.each(['standard', 'pro'] as const)(
    'does not restore interrupted-demo effects over a successor %s session behind the exit curtain',
    async (kind) => {
      const hostConn = { open: true, peer: 'host-1' } as DataConnection;
      setState('network.appRole', 'guest');
      setState('setup.sessionStarted', true);
      setState('network.hostConn', hostConn);
      markQueueAuthorityReady(hostConn);
      setState('audio.reverbMix', 0.1);
      setState('audio.eqValues', [1, 2, 3, 2, 1]);
      await handleData(
        {
          type: MSG.DEMO_ENTER,
          index: 0,
          reverbOn: false,
          bassBoostOn: false,
          trebleBoostOn: false,
          surroundOn: false,
        },
        hostConn,
      );
      await flush();
      FakeXHR.pending[0]?.resolveOk();
      await flush(50);

      document.body.innerHTML = `
        <div id="demo-overlay" class="active"></div>
        <div id="demo-curtain" style="opacity: 0"></div>
      `;
      const exitAnimation = {
        cancel: vi.fn(),
        onfinish: null as (() => void) | null,
        oncancel: null as (() => void) | null,
      } as unknown as Animation;
      Object.defineProperty(document.getElementById('demo-curtain')!, 'animate', {
        configurable: true,
        value: vi.fn(() => exitAnimation),
      });

      setState('network.hostConn', null);
      expect(getState('demo.active')).toBe(false);
      expect(exitAnimation.onfinish).toBeTypeOf('function');
      if (kind === 'standard') {
        setState('network.hostConn', { open: true, peer: 'host-2' } as DataConnection);
      } else {
        setState('room.context', {
          kind: 'pro',
          roomId: '000002',
          role: 'member',
          coordinatorId: null,
          epoch: 2,
          snapshotRevision: 1,
          capabilities: [],
        });
      }
      setState('audio.reverbMix', 0.6);
      setState('audio.eqValues', [-1, -2, 0, 2, 4]);
      vi.mocked(syncRoomEffectsUI).mockClear();

      exitAnimation.onfinish?.call(exitAnimation, new Event('finish') as AnimationPlaybackEvent);
      await flush(20);

      expect(getState('audio.reverbMix')).toBe(0.6);
      expect(getState('audio.eqValues')).toEqual([-1, -2, 0, 2, 4]);
      expect(syncRoomEffectsUI).not.toHaveBeenCalled();
    },
  );

  it('keeps the newest applied host effects during an in-flight guest load', async () => {
    const hostConn = { open: true, peer: 'host-1' } as DataConnection;
    setState('network.hostConn', hostConn);
    setState('network.appRole', 'guest');
    markQueueAuthorityReady(hostConn);
    const flags = { reverbOn: false, bassBoostOn: false, trebleBoostOn: false, surroundOn: false };
    await handleData({ type: MSG.DEMO_ENTER, index: 0, ...flags }, hostConn);
    await flush();
    expect(getState('demo.loading')).toBe(true);
    setState('audio.reverbMix', 0.4);
    await handleData({ type: MSG.DEMO_ENTER, index: 0, ...flags, reverbOn: true }, hostConn);
    FakeXHR.pending[0].resolveOk();
    await flush(50);
    expect(getState('demo.loading')).toBe(false);
    expect(getState('demo.reverbOn')).toBe(true);
    bus.emit('demo:authority-reset');
    await flush(300);
  });

  it.each([false, true])(
    'projects applied effects instead of divergent host demo flags (guest settings sync: %s)',
    async (settingsSyncEnabled) => {
      const effects =
        await vi.importActual<typeof import('../../audio/effects.ts')>('../../audio/effects.ts');
      effects.resetSettingsSyncAuthorityForTests();
      effects.initEffectsHandlers();
      const hostConn = { open: true, peer: 'host-1', send: vi.fn() } as unknown as DataConnection;
      setState('network.hostConn', hostConn);
      setState('network.appRole', 'guest');
      setState('setup.sessionStarted', true);
      markQueueAuthorityReady(hostConn);
      effects.setSettingsSyncEnabled(settingsSyncEnabled);
      document.body.insertAdjacentHTML(
        'beforeend',
        ['reverb', 'bass', 'treble', 'surround']
          .map((effect) => `<button data-demo-effect="${effect}"></button>`)
          .join(''),
      );
      const expectEffectControls = (enabled: boolean) => {
        expect(getState('demo.reverbOn')).toBe(enabled);
        expect(getState('demo.bassBoostOn')).toBe(enabled);
        expect(getState('demo.trebleBoostOn')).toBe(enabled);
        expect(getState('demo.surroundOn')).toBe(enabled);
        for (const button of document.querySelectorAll('[data-demo-effect]')) {
          expect(button.getAttribute('aria-pressed')).toBe(String(enabled));
          expect(button.classList.contains('active')).toBe(enabled);
        }
      };
      // An OFF guest retains its own flat effects. An ON guest follows the
      // retained flat authority while an OFF host experiments with its audio.
      const settings = effects.captureRoomSettingsSyncState();
      const canonicalSettings = settingsSyncEnabled
        ? settings
        : {
            ...settings,
            effects: {
              ...settings.effects,
              reverb: { ...settings.effects.reverb, mixPercent: 40 },
              virtualBass: { strengthPercent: 60 },
              virtualTreble: { enabled: true },
              virtualSurround: { widthPercent: 120 },
            },
          };
      await handleData(
        {
          type: MSG.SETTINGS_SYNC_SNAPSHOT,
          version: 1,
          epoch: 0,
          sequence: 1,
          settings: canonicalSettings,
        },
        hostConn,
      );
      const hostFlags = {
        reverbOn: true,
        bassBoostOn: true,
        trebleBoostOn: true,
        surroundOn: true,
      };
      await handleData({ type: MSG.DEMO_ENTER, index: 0, ...hostFlags }, hostConn);
      await flush();
      expectEffectControls(false);
      FakeXHR.pending[0]!.resolveOk();
      await flush(50);
      // The same-track flags-only path is also used after host effect edits.
      await handleData({ type: MSG.DEMO_ENTER, index: 0, ...hostFlags }, hostConn);
      await flush(50);

      expect(effects.captureRoomSettingsSyncState()).toEqual(settings);
      expect(getState('audio.settingsSyncEnabled')).toBe(settingsSyncEnabled);
      expectEffectControls(false);

      // A settings snapshot arriving after DEMO_ENTER still owns the audio
      // and its controls. An OFF follower applies it only after opting in.
      const enabledSettings = {
        ...settings,
        effects: {
          ...settings.effects,
          reverb: { ...settings.effects.reverb, mixPercent: 40 },
          virtualBass: { strengthPercent: 60 },
          virtualTreble: { enabled: true },
          virtualSurround: { widthPercent: 120 },
        },
      };
      const latestSnapshot = {
        type: MSG.SETTINGS_SYNC_SNAPSHOT,
        version: 1,
        epoch: 0,
        sequence: 2,
        settings: enabledSettings,
      };
      await handleData(latestSnapshot, hostConn);
      await flush(50);
      expectEffectControls(settingsSyncEnabled);
      if (!settingsSyncEnabled) {
        effects.setSettingsSyncEnabled(true);
        await handleData(latestSnapshot, hostConn);
        await flush(50);
      }
      expectEffectControls(true);
      effects.setSettingsSyncEnabled(false);
      await handleData(
        {
          type: MSG.DEMO_ENTER,
          index: 0,
          reverbOn: false,
          bassBoostOn: false,
          trebleBoostOn: false,
          surroundOn: false,
        },
        hostConn,
      );
      await flush(50);
      expectEffectControls(true);
      await handleData({ type: MSG.DEMO_EXIT }, hostConn);
      await handleData({ type: MSG.DEMO_ENTER, index: 0, ...hostFlags }, hostConn);
      await flush();
      expectEffectControls(true);
    },
  );

  it('re-dispatches a host track advance that arrived during an in-flight guest load (DEMO-1)', async () => {
    const hostConn = { open: true, peer: 'host-1' } as DataConnection;
    setState('network.hostConn', hostConn);
    setState('network.appRole', 'guest');
    markQueueAuthorityReady(hostConn);

    const flags = { reverbOn: false, bassBoostOn: false, trebleBoostOn: false, surroundOn: false };

    // Host says: enter demo, track 0. Guest starts loading (XHR held open).
    await handleData({ type: MSG.DEMO_ENTER, index: 0, ...flags }, hostConn);
    await flush();
    expect(getState('demo.loading')).toBe(true);
    expect(FakeXHR.pending.length).toBe(1);

    // Host advances to track 1 while the guest is still loading track 0; both
    // messages must survive the demo.loading guard.
    await handleData({ type: MSG.DEMO_ENTER, index: 1, ...flags }, hostConn);
    await handleData(
      { type: MSG.DEMO_PLAY, index: 1, time: 0, hostStartAt: 10_000, hostPlayAt: 10_350 },
      hostConn,
    );

    // Track 0 load finishes → the queued index must re-dispatch a load of 1.
    FakeXHR.pending[0].resolveOk();
    await flush(50);
    const followUp = FakeXHR.pending.find((x, i) => i > 0 && x.onload !== null);
    expect(followUp).toBeDefined();
    followUp!.resolveOk();
    await flush(50);

    expect(getState('demo.currentTrackIndex')).toBe(1);
    expect(getCurrentAudioBuffer()).not.toBeNull();
    // The pending DEMO_PLAY applied once the right track landed.
    expect(mocks.play).toHaveBeenCalled();
  });

  it('tears down demo authority without restoring old-room media afterward', async () => {
    const oldQueueItemId = '11111111-1111-4111-8111-111111111111';
    const newQueueItemId = '22222222-2222-4222-8222-222222222222';
    const oldBlob = new Blob(['old-room']);
    setState('network.appRole', 'host');
    setState('setup.sessionStarted', true);
    setState('playlist.items', [
      {
        queueItemId: oldQueueItemId,
        type: 'file',
        name: 'old.mp3',
        videoId: null,
        playlistId: null,
      },
    ]);
    setState('playlist.currentQueueItemId', oldQueueItemId);
    setState('files.current', {
      queueItemId: oldQueueItemId,
      indexHint: 0,
      name: 'old.mp3',
      sessionId: 9,
      blob: oldBlob,
      mime: 'audio/mpeg',
      size: oldBlob.size,
    });
    setCurrentAudioBuffer({ duration: 200 } as AudioBuffer);
    setPlaybackFilePaused();

    bus.emit('demo:enter');
    await flush(50);
    FakeXHR.pending[0]?.resolveOk();
    await flush(50);
    expect(getState('demo.active')).toBe(true);

    setState('network.appRole', 'guest');
    bus.emit('demo:authority-reset');
    setState('playlist.items', [
      {
        queueItemId: newQueueItemId,
        type: 'file',
        name: 'new.mp3',
        videoId: null,
        playlistId: null,
      },
    ]);
    setState('playlist.currentQueueItemId', newQueueItemId);
    setState('files.current', null);
    setState('transfer.meta', null);
    setCurrentAudioBuffer(null);
    await flush(500);

    expect(getState('demo.active')).toBe(false);
    expect(getState('playlist.currentQueueItemId')).toBe(newQueueItemId);
    expect(getState('files.current')).toBeNull();
    expect(getState('transfer.meta')).toBeNull();
    expect(getCurrentAudioBuffer()).toBeNull();
    expect(getState('player.currentTrackMeta')).toBeNull();
  });

  it('keeps DEMO_TRACKS non-trivial so the advance scenario stays meaningful', () => {
    expect(DEMO_TRACKS.length).toBeGreaterThan(1);
  });

  it.each([false, true])(
    'preserves newest guest track when an older load fails (already active: %s)',
    async (alreadyActive) => {
      const hostConn = { open: true, peer: 'host-1' } as DataConnection;
      setState('network.hostConn', hostConn);
      setState('network.appRole', 'guest');
      markQueueAuthorityReady(hostConn);
      const enter = (index: number) =>
        handleData(
          {
            type: MSG.DEMO_ENTER,
            index,
            reverbOn: false,
            bassBoostOn: false,
            trebleBoostOn: false,
            surroundOn: false,
          },
          hostConn,
        );
      await enter(0);
      await flush();
      if (alreadyActive) {
        FakeXHR.pending[0].resolveOk();
        await flush(50);
        await enter(1);
        await flush();
      }
      const failingIndex = alreadyActive ? 1 : 0;
      const nextIndex = failingIndex + 1;
      await enter(nextIndex);
      await handleData(
        { type: MSG.DEMO_PLAY, index: nextIndex, time: 0, hostStartAt: 10_000, hostPlayAt: 10_350 },
        hostConn,
      );
      FakeXHR.pending.find((xhr) => xhr.url === DEMO_TRACKS[failingIndex].url)!.failNetwork();
      await flush(50);
      expect(getState('demo.active')).toBe(true);
      const latest = FakeXHR.pending.find((xhr) => xhr.url === DEMO_TRACKS[nextIndex].url);
      expect(latest).toBeDefined();
      latest!.resolveOk();
      await flush(50);
      expect(getState('demo.currentTrackIndex')).toBe(nextIndex);
      expect(mocks.play).toHaveBeenCalled();
      bus.emit('demo:authority-reset');
      await flush();
    },
  );

  it.each(['EncodingError', 'AudioContextNotRunningError'] as const)(
    'retries a failed cached preload appropriately for %s',
    async (name) => {
      setState('network.appRole', 'host');
      setState('setup.sessionStarted', true);
      bus.emit('demo:enter');
      await flush();
      FakeXHR.pending[0].resolveOk();
      await flush(50);
      FakeXHR.pending.find((xhr) => xhr.url === DEMO_TRACKS[1].url)!.resolveOk();
      await flush();
      mocks.loadDemoFile.mockRejectedValueOnce(
        new DOMException('native decoder/output failure', name),
      );
      setPlaybackIdle();
      bus.emit('player:ended');
      await flush(50);
      expect(getCurrentAudioBuffer()).toBeNull();
      expect(mocks.showToast).toHaveBeenLastCalledWith(t('transfer.demo_load_fail'));
      const attempts = mocks.loadDemoFile.mock.calls.length;
      bus.emit('demo:toggle-play');
      await flush(50);
      if (name === 'EncodingError') {
        expect(mocks.loadDemoFile).toHaveBeenCalledTimes(attempts);
        expect(FakeXHR.pending.filter((xhr) => xhr.url === DEMO_TRACKS[1].url)).toHaveLength(2);
      } else {
        expect(mocks.loadDemoFile).toHaveBeenCalledTimes(attempts + 1);
        expect(FakeXHR.pending.filter((xhr) => xhr.url === DEMO_TRACKS[1].url)).toHaveLength(1);
      }
      bus.emit('demo:authority-reset');
      await flush();
    },
  );

  it('applies the latest paused position after guest decode resets its position', async () => {
    const hostConn = { open: true, peer: 'host-1' } as DataConnection;
    setState('network.hostConn', hostConn);
    setState('network.appRole', 'guest');
    markQueueAuthorityReady(hostConn);
    const transport = await vi.importActual<typeof import('../../player/transport.ts')>(
      '../../player/transport.ts',
    );
    mocks.pause.mockImplementation(transport.pause);
    mocks.loadDemoFile.mockImplementationOnce(async () => {
      setCurrentAudioBuffer({ duration: 120 } as AudioBuffer);
      setState('player.pausedAt', 0);
      setPlaybackFilePaused();
    });
    await handleData(
      {
        type: MSG.DEMO_ENTER,
        index: 0,
        reverbOn: false,
        bassBoostOn: false,
        trebleBoostOn: false,
        surroundOn: false,
      },
      hostConn,
    );
    await flush();
    await handleData(
      { type: MSG.DEMO_PLAY, index: 0, time: 0, hostStartAt: 10_000, hostPlayAt: 10_350 },
      hostConn,
    );
    await handleData({ type: MSG.DEMO_PAUSE, time: 70 }, hostConn);
    FakeXHR.pending[0].resolveOk();
    await flush(50);
    expect(getState('player.pausedAt')).toBe(70);
    expect(mocks.play).not.toHaveBeenCalled();
    bus.emit('demo:authority-reset');
    await flush();
  });

  it.each([false, true])(
    'bounds a guest fetch retry and preserves pending play (second failure: %s)',
    async (failsAgain) => {
      const hostConn = { open: true, peer: 'host-1' } as DataConnection;
      setState('network.hostConn', hostConn);
      setState('network.appRole', 'guest');
      markQueueAuthorityReady(hostConn);
      await handleData(
        {
          type: MSG.DEMO_ENTER,
          index: 0,
          reverbOn: false,
          bassBoostOn: false,
          trebleBoostOn: false,
          surroundOn: false,
        },
        hostConn,
      );
      await handleData(
        { type: MSG.DEMO_PLAY, index: 0, time: 0, hostStartAt: 10_000, hostPlayAt: 10_350 },
        hostConn,
      );
      await flush();
      FakeXHR.pending[0].failNetwork();
      await flush(50);
      expect(FakeXHR.pending.filter((xhr) => xhr.url === DEMO_TRACKS[0].url)).toHaveLength(2);
      if (failsAgain) FakeXHR.pending[1].failNetwork();
      else FakeXHR.pending[1].resolveOk();
      await flush(50);
      expect(getState('demo.active')).toBe(!failsAgain);
      expect(FakeXHR.pending.filter((xhr) => xhr.url === DEMO_TRACKS[0].url)).toHaveLength(2);
      expect(mocks.play).toHaveBeenCalledTimes(failsAgain ? 0 : 1);
    },
  );

  it('moves to the player tab only once the curtain covers the page', async () => {
    setState('network.appRole', 'host');
    setState('setup.sessionStarted', true);
    document.body.innerHTML = `
      <div id="demo-overlay" aria-hidden="true"></div>
      <div id="demo-curtain" style="opacity: 0"></div>
    `;
    const cover = { cancel: vi.fn(), onfinish: null } as unknown as Animation;
    Object.defineProperty(document.getElementById('demo-curtain')!, 'animate', {
      configurable: true,
      value: vi.fn(() => cover),
    });
    const switchTab = vi.fn();
    bus.on('ui:switch-tab', switchTab);

    bus.emit('demo:enter');
    await flush();
    expect(switchTab).not.toHaveBeenCalled();

    cover.onfinish?.call(cover, new Event('finish') as AnimationPlaybackEvent);
    expect(switchTab.mock.calls).toEqual([['play']]);
    expect(document.getElementById('demo-overlay')!.classList.contains('active')).toBe(true);
  });

  describe("a guest in the host's demo", () => {
    let hostConn: DataConnection;
    let play: HTMLButtonElement;

    beforeEach(() => {
      play = document.createElement('button');
      play.setAttribute('data-demo-play', '');
      play.addEventListener('click', () => bus.emit('demo:toggle-play'));
      document.body.append(play);
      hostConn = { open: true, peer: 'host-1' } as DataConnection;
      setState('network.hostConn', hostConn);
      setState('network.appRole', 'guest');
      markQueueAuthorityReady(hostConn);
    });

    const receive = async (message: Record<string, unknown>): Promise<void> => {
      await handleData(message, hostConn);
      await flush();
    };
    const enter = (index: number) =>
      receive({
        type: MSG.DEMO_ENTER,
        index,
        reverbOn: false,
        bassBoostOn: false,
        trebleBoostOn: false,
        surroundOn: false,
      });
    const hostPlay = (index: number) =>
      receive({ type: MSG.DEMO_PLAY, index, time: 0, hostStartAt: 10_000 });
    const requestsFor = (index: number) =>
      FakeXHR.pending.filter((xhr) => xhr.url === DEMO_TRACKS[index]!.url);
    /** Fail the running request and its one automatic retry. */
    const failLoad = async (index: number): Promise<void> => {
      requestsFor(index).at(-1)!.failNetwork();
      await flush(50);
      requestsFor(index).at(-1)!.failNetwork();
      await flush(50);
    };
    const load = async (index: number): Promise<void> => {
      requestsFor(index).at(-1)!.resolveOk();
      await flush(50);
    };
    const failureToasts = () =>
      mocks.showToast.mock.calls.filter(([text]) => text === t('transfer.demo_load_fail'));

    it("hears that play and next are the host's, instead of nothing", async () => {
      await enter(0);
      expect(play.disabled).toBe(true);
      await load(0);
      mocks.showToast.mockClear();
      expect(play.disabled).toBe(false);
      expect(play.getAttribute('aria-disabled')).toBe('true');

      play.click();
      bus.emit('demo:next-track');

      expect(mocks.showToast.mock.calls).toEqual([
        [t('demo.host_only_exit')],
        [t('demo.host_only_exit')],
      ]);
      expect(getState('demo.currentTrackIndex')).toBe(0);
      // The end of the track is not a press.
      bus.emit('player:ended');
      expect(mocks.showToast).toHaveBeenCalledTimes(2);
    });

    it('is told once when a later track does not load, and its play button tries again', async () => {
      await enter(0);
      await load(0);
      await enter(1);
      await failLoad(1);
      expect(failureToasts()).toHaveLength(1);
      expect(getState('demo.active')).toBe(true);

      // The host starts the track: the load is tried again, without a second toast.
      await hostPlay(1);
      await failLoad(1);
      expect(failureToasts()).toHaveLength(1);
      expect(play.disabled).toBe(false);
      expect(play.getAttribute('aria-disabled')).toBe('false');

      play.click();
      await flush();
      await failLoad(1);
      expect(failureToasts()).toHaveLength(2);

      expect(mocks.play).not.toHaveBeenCalled();
      play.click();
      await flush();
      await load(1);
      expect(mocks.play).toHaveBeenCalledOnce();
      expect(play.getAttribute('aria-disabled')).toBe('true');
    });

    it.each(['playing', 'paused'] as const)(
      'goes back into a %s demo with the tour button after its own load failed',
      async (state) => {
        initDemoModeLoader();
        await enter(0);
        await hostPlay(0);
        await failLoad(0);
        expect(getState('demo.active')).toBe(false);
        if (state === 'paused') await receive({ type: MSG.DEMO_PAUSE, time: 70 });
        expect(getState('demo.active')).toBe(false);
        // The button shows this one.
        expect(getState('demo.hostActive')).toBe(true);
        mocks.showToast.mockClear();

        bus.emit('demo:enter');
        await flush();
        expect(getState('demo.active')).toBe(true);
        await load(0);

        expect(mocks.showToast).not.toHaveBeenCalledWith(t('demo.host_only_exit'));
        expect(mocks.play).toHaveBeenCalledTimes(state === 'playing' ? 1 : 0);
        if (state === 'paused') expect(getState('player.pausedAt')).toBe(70);
      },
    );

    it.each(['exit', 'connection'] as const)(
      'stays out of a demo that is over (%s)',
      async (end) => {
        initDemoModeLoader();
        await enter(0);
        await failLoad(0);
        if (end === 'exit') await receive({ type: MSG.DEMO_EXIT });
        else setState('network.hostConn', { open: true, peer: 'host-1' } as DataConnection);
        expect(getState('demo.hostActive')).toBe(false);
        mocks.showToast.mockClear();

        bus.emit('demo:enter');
        await flush();

        expect(getState('demo.active')).toBe(false);
        expect(mocks.showToast.mock.calls).toEqual([[t('demo.host_only_exit')]]);
      },
    );

    it('has nothing to go into after a pause alone, and the button says so', async () => {
      initDemoModeLoader();
      await receive({ type: MSG.DEMO_PAUSE, time: 70 });
      expect(getState('demo.hostActive')).toBe(false);
      mocks.showToast.mockClear();

      bus.emit('demo:enter');
      await flush();

      expect(getState('demo.active')).toBe(false);
      expect(mocks.showToast.mock.calls).toEqual([[t('demo.host_only_exit')]]);
    });

    it('is told when the host ends the demo, not when the connection is lost', async () => {
      await enter(0);
      await load(0);
      mocks.showToast.mockClear();
      await receive({ type: MSG.DEMO_EXIT });
      expect(mocks.showToast.mock.calls).toEqual([[t('demo.host_ended')]]);
      // No demo is open here any more.
      await receive({ type: MSG.DEMO_EXIT });
      expect(mocks.showToast).toHaveBeenCalledTimes(1);

      await enter(0);
      await load(0);
      setState('network.hostConn', null);
      await flush();
      expect(getState('demo.active')).toBe(false);
      expect(mocks.showToast).not.toHaveBeenCalledWith(t('demo.host_only_exit'));
      expect(
        mocks.showToast.mock.calls.filter(([text]) => text === t('demo.host_ended')),
      ).toHaveLength(1);
    });

    it('keeps the answer to its own request when the demo ends', async () => {
      setState('network.isOperator', true);
      setState('network.standardRoomCapabilities', [...STANDARD_ROOM_OWNER_PRODUCT_CAPABILITIES]);
      await enter(0);
      await load(0);
      mocks.showToast.mockClear();

      bus.emit('demo:request-exit');
      await receive({ type: MSG.DEMO_EXIT });

      expect(getState('demo.active')).toBe(false);
      expect(mocks.showToast.mock.calls).toEqual([[t('demo.try_later_toast')]]);
    });
  });

  it('does not retry an aborted guest fetch after exit', async () => {
    const hostConn = { open: true, peer: 'host-1' } as DataConnection;
    setState('network.hostConn', hostConn);
    setState('network.appRole', 'guest');
    markQueueAuthorityReady(hostConn);
    await handleData(
      {
        type: MSG.DEMO_ENTER,
        index: 0,
        reverbOn: false,
        bassBoostOn: false,
        trebleBoostOn: false,
        surroundOn: false,
      },
      hostConn,
    );
    await flush();
    await handleData({ type: MSG.DEMO_EXIT }, hostConn);
    await flush(50);
    expect(getState('demo.active')).toBe(false);
    expect(FakeXHR.pending).toHaveLength(1);
    expect(mocks.play).not.toHaveBeenCalled();
  });

  it('publishes host playback once only after an owned output recovery succeeds', async () => {
    setState('network.appRole', 'host');
    setState('setup.sessionStarted', true);
    mocks.play.mockResolvedValueOnce(false);
    bus.emit('demo:enter');
    await flush();
    FakeXHR.pending[0].resolveOk();
    await flush(50);
    expect(
      mocks.broadcast.mock.calls.filter(([frame]) => frame.type === MSG.DEMO_PLAY),
    ).toHaveLength(0);
    const recovery = mocks.play.mock.calls[0][4]!;
    expect(recovery.timing).toBe('canonical-rebase');
    expect(mocks.play.mock.calls[0][3]!()).toBe(true);
    setPlaybackFilePlaying();
    await recovery.onRecoveredStarted!();
    await recovery.onRecoveredStarted!();
    // Old-version removal train 2 (OV-F05): DEMO_PLAY carries only the shared
    // start; every guest at or above the 787 floor ignores hostPlayAt.
    expect(mocks.broadcast.mock.calls.filter(([frame]) => frame.type === MSG.DEMO_PLAY)).toEqual([
      [{ type: MSG.DEMO_PLAY, index: 0, time: 12, hostStartAt: 10_000 }],
    ]);
  });

  it.each(['pause', 'exit', 'replacement-buffer', 'connection'] as const)(
    'does not publish delayed host recovery after %s',
    async (replacement) => {
      setState('network.appRole', 'host');
      setState('setup.sessionStarted', true);
      mocks.play.mockResolvedValueOnce(false);
      bus.emit('demo:enter');
      await flush();
      FakeXHR.pending[0].resolveOk();
      await flush(50);
      const call = mocks.play.mock.calls[0];
      if (replacement === 'pause') {
        setPlaybackFilePlaying();
        bus.emit('demo:toggle-play');
      }
      if (replacement === 'exit') bus.emit('demo:request-exit');
      if (replacement === 'replacement-buffer')
        setCurrentAudioBuffer({ duration: 120 } as AudioBuffer);
      if (replacement === 'connection')
        setState('network.hostConn', { open: true, peer: 'new-host' } as DataConnection);
      expect(call[3]!()).toBe(false);
      setPlaybackFilePlaying();
      await call[4]!.onRecoveredStarted!();
      expect(
        mocks.broadcast.mock.calls.filter(([frame]) => frame.type === MSG.DEMO_PLAY),
      ).toHaveLength(0);
    },
  );

  it.each([false, true])(
    'shares a 200ms start only when demo guests are connected (%s)',
    async (hasGuest) => {
      vi.setSystemTime(10_000);
      setState('network.appRole', 'host');
      setState('setup.sessionStarted', true);
      if (hasGuest) {
        setState('network.connectedPeers', [{ conn: { open: true } } as any]);
        mocks.getLocalFilePendingStartDeadlineMs.mockImplementation(() => performance.now() + 200);
      }
      bus.emit('demo:enter');
      await flush();
      expect(mocks.play).not.toHaveBeenCalled();
      FakeXHR.pending[0].resolveOk();
      await flush(50);

      expect(mocks.play.mock.calls[0]?.[1]).toBe(hasGuest ? 0.2 : 0);
      const frame = mocks.broadcast.mock.calls.find(
        ([message]) => message.type === MSG.DEMO_PLAY,
      )?.[0];
      expect(frame).toMatchObject({ hostStartAt: hasGuest ? 10_200 : 10_000 });
      expect(frame).not.toHaveProperty('hostPlayAt');
    },
  );

  it('retires the previous source before advancing while the next download is pending', async () => {
    const index = 1;
    setState('network.appRole', 'host');
    setState('setup.sessionStarted', true);
    bus.emit('demo:enter');
    await flush();
    FakeXHR.pending[0].resolveOk();
    await flush(50);
    expect(getState('playback.activity')).toBe('playing');
    mocks.play.mockClear();
    mocks.broadcast.mockClear();
    mocks.pause.mockClear();
    bus.emit('demo:next-track');

    expect(getState('demo.currentTrackIndex')).toBe(index);
    expect(getState('demo.loading')).toBe(true);
    expect(getState('playback.activity')).toBe('paused');
    expect(mocks.pause).toHaveBeenCalledWith(0, expect.anything());
    expect(mocks.play).not.toHaveBeenCalled();
    expect(mocks.broadcast).toHaveBeenCalledWith(
      expect.objectContaining({ type: MSG.DEMO_ENTER, index }),
    );
    const conn = { open: true, peer: 'late-guest' } as DataConnection;
    bus.emit('network:peer-connected', conn);
    expect(mocks.safeSend).not.toHaveBeenCalledWith(
      conn,
      expect.objectContaining({ type: MSG.DEMO_PLAY }),
    );
    expect(mocks.safeSend).toHaveBeenCalledWith(
      conn,
      expect.objectContaining({ type: MSG.DEMO_PAUSE }),
    );
    FakeXHR.pending.find((request) => request.url === DEMO_TRACKS[index].url)!.resolveOk();
    await flush(50);
    expect(mocks.play).toHaveBeenCalledOnce();
    expect(mocks.broadcast).toHaveBeenCalledWith(
      expect.objectContaining({ type: MSG.DEMO_PLAY, index }),
    );
  });

  it('keeps a faster decoded guest silent until the host publishes its shared start', async () => {
    const hostConn = { open: true, peer: 'host-1' } as DataConnection;
    setState('network.hostConn', hostConn);
    setState('network.appRole', 'guest');
    markQueueAuthorityReady(hostConn);
    await handleData(
      {
        type: MSG.DEMO_ENTER,
        index: 0,
        reverbOn: false,
        bassBoostOn: false,
        trebleBoostOn: false,
        surroundOn: false,
      },
      hostConn,
    );
    await flush();
    FakeXHR.pending[0].resolveOk();
    await flush(50);
    expect(getCurrentAudioBuffer()).not.toBeNull();
    expect(getState('demo.loading')).toBe(false);
    expect(getState('playback.activity')).not.toBe('playing');
    expect(mocks.play).not.toHaveBeenCalled();
    await handleData(
      {
        type: MSG.DEMO_PLAY,
        index: 0,
        time: 0,
        hostStartAt: 10_200,
        hostPlayAt: 10_550,
      },
      hostConn,
    );
    expect(mocks.play).toHaveBeenCalledWith(0, 0.2, expect.any(Number), expect.any(Function));
    expect(mocks.play).toHaveBeenCalledOnce();
  });

  it('keeps manual synchronization offsets across demo entry, track changes and exit', async () => {
    setState('network.appRole', 'host');
    setState('setup.sessionStarted', true);
    setState('sync.localOffset', 9.999);
    bus.emit('demo:enter');
    await flush();
    FakeXHR.pending[0].resolveOk();
    await flush(50);
    expect(getState('sync.localOffset')).toBe(9.999);
    setState('sync.localOffset', -7.5);
    bus.emit('demo:next-track');
    expect(getState('sync.localOffset')).toBe(-7.5);
    bus.emit('demo:request-exit');
    await flush(500);
    expect(getState('sync.localOffset')).toBe(-7.5);
  });

  it('rejects guest next-track commands', () => {
    setState('network.appRole', 'guest');
    setState('network.hostConn', { open: true, peer: 'host-1' } as DataConnection);
    setState('demo.active', true);
    setCurrentAudioBuffer({ duration: 120 } as AudioBuffer);
    bus.emit('demo:next-track');
    expect(FakeXHR.pending).toHaveLength(0);
    expect(mocks.play).not.toHaveBeenCalled();
    expect(mocks.broadcast).not.toHaveBeenCalled();
  });

  it('rejects host next-track commands when demo is inactive or already loading', () => {
    setState('network.appRole', 'host');
    setState('setup.sessionStarted', true);
    bus.emit('demo:next-track');
    setState('demo.active', true);
    setState('demo.loading', true);
    bus.emit('demo:next-track');
    expect(FakeXHR.pending).toHaveLength(0);
    expect(mocks.play).not.toHaveBeenCalled();
    expect(mocks.broadcast).not.toHaveBeenCalled();
  });

  describe('play button after the demo', () => {
    const fileId = '11111111-1111-4111-8111-111111111121';
    const youtubeId = '11111111-1111-4111-8111-111111111122';
    const fileItem = {
      queueItemId: fileId,
      type: 'file' as const,
      name: 'song.mp3',
      videoId: null,
      playlistId: null,
    };
    const youtubeItem = {
      queueItemId: youtubeId,
      type: 'youtube' as const,
      name: 'Video',
      videoId: 'FAKEVID0001',
      playlistId: null,
    };
    const listItem = {
      ...youtubeItem,
      videoId: 'FAKEVID0011',
      playlistId: 'PLfakelist0000001',
    };
    let states: boolean[];

    beforeEach(() => {
      states = [];
      document.body.insertAdjacentHTML(
        'beforeend',
        '<button id="play-btn" aria-disabled="true"></button>',
      );
      const button = document.getElementById('play-btn')!;
      bus.on('ui:play-btn-state', (enabled) => {
        states.push(enabled);
        button.setAttribute('aria-disabled', String(!enabled));
      });
      // The real loader reports the decoded demo track as ready (decode.ts).
      mocks.loadDemoFile.mockImplementation(async () => {
        setCurrentAudioBuffer({ duration: 120 } as AudioBuffer);
        bus.emit('ui:play-btn-state', true);
      });
    });

    function startHost(): void {
      setState('network.appRole', 'host');
      setState('setup.sessionStarted', true);
    }

    function loadHostFile(): void {
      setState('playlist.items', [fileItem]);
      setState('playlist.currentQueueItemId', fileId);
      const blob = new Blob(['song']);
      setState('files.current', {
        queueItemId: fileId,
        indexHint: 0,
        name: fileItem.name,
        sessionId: 7,
        blob,
        mime: 'audio/mpeg',
        size: blob.size,
      });
      setCurrentAudioBuffer({ duration: 200 } as AudioBuffer);
      setPlaybackTrackMeta(fileItem);
      setPlaybackFilePaused();
      bus.emit('ui:play-btn-state', true);
    }

    /** The seventh video of a playlist row at 1:13. The stop loses both values. */
    function loadHostVideo(activity: 'playing' | 'paused'): void {
      setState('playlist.items', [listItem]);
      setState('playlist.currentQueueItemId', youtubeId);
      setState('youtube.currentSubIndex', 6);
      mocks.getTrackPosition.mockReturnValue(73);
      setPlaybackTrackMeta(listItem);
      setState('playback.mode', 'youtube');
      setState('playback.activity', activity);
      bus.emit('ui:play-btn-state', true);
      mocks.stopAllMedia.mockImplementation(() => {
        setState('player.pausedAt', 0);
        setState('youtube.currentSubIndex', -1);
        mocks.getTrackPosition.mockReturnValue(0);
        setPlaybackIdle();
      });
    }

    /** Stand in for the YouTube owner, which reports its load in the same call. */
    function watchRoomRestore() {
      const restore = vi.fn(({ queueItemId }: { queueItemId: string }) => {
        const row = getState('playlist.items').find((item) => item.queueItemId === queueItemId);
        setPlaybackTrackMeta(row ?? null);
        setState('playback.mode', 'youtube');
        setState('playback.activity', 'paused');
        bus.emit('ui:play-btn-state', true);
      });
      bus.on('youtube:restore-room-playback', restore);
      return restore;
    }

    async function loadDemo(): Promise<void> {
      await flush();
      FakeXHR.pending[0]!.resolveOk();
      await flush(50);
      expect(getState('demo.active')).toBe(true);
      expect(states.at(-1)).toBe(true);
    }

    async function runHostDemo(): Promise<void> {
      bus.emit('demo:enter');
      await loadDemo();
    }

    /** A guest of a host whose playlist is empty, taken into the demo. */
    async function runGuestDemo(capabilities: RoomCapability[] | null): Promise<DataConnection> {
      const hostConn = { open: true, peer: 'host-1' } as DataConnection;
      setState('network.hostConn', hostConn);
      setState('network.appRole', 'guest');
      setState('network.isOperator', capabilities !== null);
      setState('network.standardRoomCapabilities', capabilities);
      if (capabilities) bus.emit('ui:play-btn-state', true);
      markQueueAuthorityReady(hostConn);
      const flags = {
        reverbOn: false,
        bassBoostOn: false,
        trebleBoostOn: false,
        surroundOn: false,
      };
      await handleData({ type: MSG.DEMO_ENTER, index: 0, ...flags }, hostConn);
      await loadDemo();
      return hostConn;
    }

    /** Keep the exit curtain closing until the returned callback covers the page. */
    function holdExitCurtain(): () => Promise<void> {
      document.body.insertAdjacentHTML(
        'beforeend',
        '<div id="demo-overlay" class="active"></div><div id="demo-curtain"></div>',
      );
      const animation = { cancel: vi.fn(), onfinish: null, oncancel: null } as unknown as Animation;
      Object.defineProperty(document.getElementById('demo-curtain')!, 'animate', {
        configurable: true,
        value: vi.fn(() => animation),
      });
      return async () => {
        expect(animation.onfinish).toBeTypeOf('function');
        animation.onfinish!.call(animation, new Event('finish') as AnimationPlaybackEvent);
        await flush(20);
      };
    }

    it('is unavailable again in a room with nothing loaded', async () => {
      startHost();
      await runHostDemo();

      bus.emit('demo:request-exit');
      await flush(50);

      expect(states.at(-1)).toBe(false);
    });

    it('is unavailable again when a later demo track fails to load before the exit', async () => {
      startHost();
      await runHostDemo();
      mocks.loadDemoFile.mockRejectedValueOnce(new Error('decode failed'));
      FakeXHR.pending.find((xhr) => xhr.url === DEMO_TRACKS[1].url)!.resolveOk();
      setPlaybackIdle();
      bus.emit('player:ended');
      await flush(50);
      expect(getCurrentAudioBuffer()).toBeNull();

      bus.emit('demo:request-exit');
      await flush(50);

      expect(states.at(-1)).toBe(false);
    });

    it.each([
      { name: 'stays available after a playlist played to its end', available: true },
      { name: 'stays unavailable when Play was unavailable with tracks listed', available: false },
    ])('$name', async ({ available }) => {
      startHost();
      setState('playlist.items', [fileItem]);
      bus.emit('ui:play-btn-state', available);
      await runHostDemo();

      bus.emit('demo:request-exit');
      await flush(50);

      expect(getState('playlist.currentQueueItemId')).toBeNull();
      expect(states.at(-1)).toBe(available);
    });

    it.each([
      { type: 'file', item: fileItem },
      { type: 'youtube', item: youtubeItem },
    ])(
      'is available when a $type track was added to an empty playlist during the demo',
      async ({ item }) => {
        startHost();
        await runHostDemo();
        setState('playlist.items', [item]);

        bus.emit('demo:request-exit');
        await flush(50);

        expect(getState('playlist.currentQueueItemId')).toBeNull();
        expect(states.at(-1)).toBe(true);
      },
    );

    it.each([
      { name: 'joined a list whose Play was unavailable', items: [fileItem, youtubeItem] },
      { name: 'replaced the only listed track', items: [youtubeItem] },
    ])('is available when an added track $name during the demo', async ({ items }) => {
      startHost();
      setState('playlist.items', [fileItem]);
      await runHostDemo();
      setState('playlist.items', items);

      bus.emit('demo:request-exit');
      await flush(50);

      expect(getState('playlist.currentQueueItemId')).toBeNull();
      expect(states.at(-1)).toBe(true);
    });

    it('stays unavailable when only a removal changed a list whose Play was unavailable', async () => {
      startHost();
      setState('playlist.items', [fileItem, youtubeItem]);
      await runHostDemo();
      setState('playlist.items', [youtubeItem]);

      bus.emit('demo:request-exit');
      await flush(50);

      expect(states.at(-1)).toBe(false);
    });

    it('is available from the exit on when a track was added next to a loaded file', async () => {
      startHost();
      loadHostFile();
      await runHostDemo();
      setState('playlist.items', [fileItem, youtubeItem]);
      const coverPage = holdExitCurtain();

      bus.emit('demo:request-exit');
      expect(states.at(-1)).toBe(true);
      await coverPage();

      expect(getState('playback.activity')).toBe('paused');
      expect(states.at(-1)).toBe(true);
    });

    it('is unavailable when the playlist was emptied during the demo', async () => {
      startHost();
      setState('playlist.items', [fileItem]);
      bus.emit('ui:play-btn-state', true);
      await runHostDemo();
      setState('playlist.items', []);

      bus.emit('demo:request-exit');
      await flush(50);

      expect(states.at(-1)).toBe(false);
    });

    it('is available with a file that was put back', async () => {
      startHost();
      loadHostFile();
      await runHostDemo();

      bus.emit('demo:request-exit');
      await flush(50);

      expect(getState('playback.activity')).toBe('paused');
      expect(states.at(-1)).toBe(true);
    });

    it.each([
      { name: 'a loaded file', ready: true },
      { name: 'a file that was still loading', ready: false },
    ])('is available when the room deselected $name during the demo', async ({ ready }) => {
      startHost();
      loadHostFile();
      if (!ready) {
        setCurrentAudioBuffer(null);
        setState('files.current', null);
        bus.emit('ui:play-btn-state', false);
      }
      await runHostDemo();
      // The end of the playlist, reached by a guest's Next, leaves this state.
      setPlaybackIdle();
      setCurrentAudioBuffer(null);
      setPlaybackTrackMeta(null);
      setState('playlist.currentQueueItemId', null);
      setState('files.current', null);
      // The tour's own play button loads the demo track again.
      bus.emit('demo:toggle-play');
      await flush(50);
      expect(getState('player.currentTrackMeta')).not.toBeNull();

      bus.emit('demo:request-exit');
      await flush(50);

      expect(getState('playlist.items')).toEqual([fileItem]);
      expect(getState('playlist.currentQueueItemId')).toBeNull();
      expect(getState('player.currentTrackMeta')).toBeNull();
      expect(states.at(-1)).toBe(true);
    });

    it('stays available from the exit until a captured file is put back', async () => {
      startHost();
      loadHostFile();
      await runHostDemo();
      const coverPage = holdExitCurtain();
      states.length = 0;

      bus.emit('demo:request-exit');
      expect(states).toEqual([true]);
      await coverPage();

      expect(getState('playback.activity')).toBe('paused');
      expect(states).toEqual([true, true]);
    });

    it('is unavailable when the captured file cannot be put back', async () => {
      startHost();
      loadHostFile();
      await runHostDemo();
      setState('playlist.items', []);

      bus.emit('demo:request-exit');
      await flush(50);

      expect(getState('files.current')).toBeNull();
      expect(states.at(-1)).toBe(false);
    });

    it('keeps a file that was still loading selected, for the next press to load', async () => {
      startHost();
      loadHostFile();
      setCurrentAudioBuffer(null);
      setState('files.current', null);
      bus.emit('ui:play-btn-state', false);
      await runHostDemo();

      bus.emit('demo:request-exit');
      await flush(50);

      expect(getState('playlist.currentQueueItemId')).toBe(fileId);
      expect(getState('player.currentTrackMeta')).toEqual(fileItem);
      expect(getState('playback.mode')).toBeNull();
      expect(states.at(-1)).toBe(true);
    });

    it('is available with another file chosen during a demo that replaced a file', async () => {
      startHost();
      loadHostFile();
      await runHostDemo();
      const other = { ...fileItem, queueItemId: youtubeId, name: 'next.mp3' };
      setState('playlist.items', [fileItem, other]);
      setState('playlist.currentQueueItemId', other.queueItemId);

      bus.emit('demo:request-exit');
      await flush(50);

      expect(getState('playlist.currentQueueItemId')).toBe(other.queueItemId);
      expect(getState('player.currentTrackMeta')).toEqual(other);
      expect(states.at(-1)).toBe(true);
    });

    it('shows the selected track of a stopped room again', async () => {
      startHost();
      loadHostFile();
      setPlaybackIdle();
      await runHostDemo();

      bus.emit('demo:request-exit');
      await flush(50);

      expect(getState('player.currentTrackMeta')).toEqual(fileItem);
      expect(getState('playback.mode')).toBeNull();
      expect(states.at(-1)).toBe(true);
    });

    it.each([
      { name: 'another track was chosen', items: [fileItem, youtubeItem], selected: youtubeId },
      { name: 'the track was removed', items: [youtubeItem], selected: null },
    ])('does not show the old title of a stopped room when $name', async ({ items, selected }) => {
      startHost();
      loadHostFile();
      setPlaybackIdle();
      await runHostDemo();
      setState('playlist.items', items);
      setState('playlist.currentQueueItemId', selected);

      bus.emit('demo:request-exit');
      await flush(50);

      expect(getState('player.currentTrackMeta')).toBeNull();
    });

    it("keeps a guest's unfinished file selected and retires its waits", async () => {
      const hostConn = { open: true, peer: 'host-1' } as DataConnection;
      setState('network.hostConn', hostConn);
      setState('playlist.items', [fileItem]);
      setState('playlist.currentQueueItemId', fileId);
      setPlaybackTrackMeta(fileItem);
      setState('playback.lifecycle', 'DOWNLOADING');
      setState('transfer.state', 'RECEIVING');
      setState('playback.mode', 'file');
      setState('playback.activity', 'pending');
      const late = vi.fn();
      for (const id of ['prepareWatchdog', 'chunkWatchdog', 'remote-share-wait-timeout'])
        setManagedTimer(id, late, 15_000);
      await runGuestDemo(null);
      await flush(20_000);
      expect(late).not.toHaveBeenCalled();

      await handleData({ type: MSG.DEMO_EXIT }, getState('network.hostConn')!);
      await flush(50);

      expect(getState('playlist.currentQueueItemId')).toBe(fileId);
      expect(getState('player.currentTrackMeta')).toEqual(fileItem);
      expect(getState('playback.mode')).toBeNull();
      expect(states.at(-1)).toBe(false);
    });

    it.each([
      { name: 'was arriving', lifecycle: 'DOWNLOADING' as const },
      { name: 'was asked for and had not answered yet', lifecycle: 'IDLE' as const },
    ])('lets a guest ask again after the demo for a file that $name', async ({ lifecycle }) => {
      const hostConn = { open: true, peer: 'host-1' } as DataConnection;
      setState('playlist.items', [fileItem]);
      setState('playlist.currentQueueItemId', fileId);
      setState('playback.lifecycle', lifecycle);
      beginFileRequest(hostConn, fileId);

      await runGuestDemo(null);

      expect(isFileRequestOpen(hostConn, fileId)).toBe(false);
    });

    it.each([
      { name: 'before', hostFirst: true },
      { name: 'after', hostFirst: false },
    ])(
      "stands at the host's position when it arrives $name a guest's exit",
      async ({ hostFirst }) => {
        loadHostFile();
        // The host's stop at entry reached this guest first.
        setState('player.pausedAt', 0);
        mocks.getTrackPosition.mockReturnValue(0);
        await runGuestDemo(null);
        const coverPage = holdExitCurtain();
        // What the PAUSE handler writes for the host's position (playback.ts).
        const hostPosition = () => setState('player.pausedAt', 66);

        await handleData({ type: MSG.DEMO_EXIT }, getState('network.hostConn')!);
        if (hostFirst) hostPosition();
        await coverPage();
        if (!hostFirst) hostPosition();

        expect(getState('playback.activity')).toBe('paused');
        expect(getState('player.pausedAt')).toBe(66);
      },
    );

    /** This device shares its system audio over the media that is loaded now. */
    function shareSystemAudio(positionSeconds: number): void {
      mocks.getSystemAudioReplacedPlayback.mockReturnValue({
        room: { kind: 'standard', roomId: null, epoch: 0, standardPeerId: null },
        playback: {
          mode: getState('playback.mode'),
          activity: getState('playback.activity'),
        },
        positionSeconds,
        currentTrackMeta: getState('player.currentTrackMeta'),
        claimedSystemAudioTrackMeta: null,
        selectedDuringShare: getState('playlist.currentQueueItemId'),
        queueItemId: getState('playlist.currentQueueItemId'),
        subIndex: getState('youtube.currentSubIndex'),
      });
      bus.on('system-audio:force-stop', () => {
        mocks.getSystemAudioReplacedPlayback.mockReturnValue(null);
      });
      setState('player.pausedAt', 0);
      setState('youtube.currentSubIndex', -1);
      setPlaybackTrackMeta(null);
      setState('playback.mode', 'system-audio');
      setState('playback.activity', 'playing');
      mocks.getTrackPosition.mockReturnValue(0);
    }

    it('is available with the file a share had replaced, paused where it was', async () => {
      startHost();
      loadHostFile();
      const buffer = getCurrentAudioBuffer();
      shareSystemAudio(73);
      await runHostDemo();
      mocks.broadcast.mockClear();

      bus.emit('demo:request-exit');
      await flush(50);

      expect(getState('playback.mode')).toBe('file');
      expect(getState('playback.activity')).toBe('paused');
      expect(getState('player.pausedAt')).toBe(73);
      expect(getState('player.currentTrackMeta')).toEqual(fileItem);
      expect(getState('files.current')?.queueItemId).toBe(fileId);
      expect(getCurrentAudioBuffer()).toBe(buffer);
      expect(mocks.broadcast).toHaveBeenCalledWith({
        type: MSG.PAUSE,
        time: 73,
        queueItemId: fileId,
        reason: 'seek',
      });
      expect(states.at(-1)).toBe(true);
    });

    it('is available with the video a share had replaced, asked back paused', async () => {
      const restore = watchRoomRestore();
      startHost();
      loadHostVideo('playing');
      shareSystemAudio(73);
      await runHostDemo();

      bus.emit('demo:request-exit');
      await flush(50);

      expect(restore).toHaveBeenCalledOnce();
      expect(restore).toHaveBeenCalledWith(
        expect.objectContaining({
          queueItemId: youtubeId,
          autoplay: false,
          positionSeconds: 73,
          subIndex: 6,
        }),
      );
      expect(getState('playback.mode')).toBe('youtube');
      expect(states.at(-1)).toBe(true);
    });

    it.each([
      { name: 'as it listened to the share', mode: 'system-audio' as const, hostPause: null },
      { name: 'after the share had ended', mode: null, hostPause: null },
      { name: 'after the host said where it paused', mode: null, hostPause: 73 },
    ])(
      'brings back the file a guest held when the demo began $name',
      async ({ mode, hostPause }) => {
        loadHostFile();
        const buffer = getCurrentAudioBuffer();
        setState('player.pausedAt', 0);
        setState('playback.mode', mode);
        setState('playback.activity', mode ? 'playing' : 'idle');
        const hostConn = await runGuestDemo(null);
        const coverPage = holdExitCurtain();

        await handleData({ type: MSG.DEMO_EXIT }, hostConn);
        if (hostPause !== null) rememberGuestFilePause(fileId, hostPause);
        await coverPage();

        expect(getState('playback.mode')).toBe('file');
        expect(getState('playback.activity')).toBe('paused');
        expect(getState('player.pausedAt')).toBe(hostPause ?? 0);
        expect(getState('player.currentTrackMeta')).toEqual(fileItem);
        expect(getState('files.current')?.queueItemId).toBe(fileId);
        expect(getCurrentAudioBuffer()).toBe(buffer);
        expect(mocks.broadcast).not.toHaveBeenCalledWith(
          expect.objectContaining({ type: MSG.PAUSE }),
        );
      },
    );

    it.each([
      { name: 'available with a track selected', items: [youtubeItem], available: true },
      { name: 'unavailable with an empty playlist', items: [], available: false },
    ])(
      'is $name after a demo ended a share with nothing loaded before it',
      async ({ items, available }) => {
        const restore = watchRoomRestore();
        startHost();
        setState('playlist.items', items);
        setState('playlist.currentQueueItemId', items[0]?.queueItemId ?? null);
        shareSystemAudio(0);
        await runHostDemo();

        bus.emit('demo:request-exit');
        await flush(50);

        expect(getState('playback.mode')).toBeNull();
        expect(getState('playlist.currentQueueItemId')).toBe(items[0]?.queueItemId ?? null);
        expect(getState('player.currentTrackMeta')).toBeNull();
        expect(restore).not.toHaveBeenCalled();
        expect(states.at(-1)).toBe(available);
      },
    );

    it.each(['playing', 'paused'] as const)(
      'is available with the video that was %s before the demo, asked back paused',
      async (activity) => {
        const restore = watchRoomRestore();
        startHost();
        loadHostVideo(activity);
        await runHostDemo();
        states.length = 0;

        bus.emit('demo:request-exit');
        await flush(50);

        expect(restore).toHaveBeenCalledOnce();
        expect(restore).toHaveBeenCalledWith({
          queueItemId: youtubeId,
          videoId: 'FAKEVID0011',
          playlistId: 'PLfakelist0000001',
          name: 'Video',
          autoplay: false,
          positionSeconds: 73,
          subIndex: 6,
        });
        // Nothing is written over what the load reports.
        expect(getState('playback.mode')).toBe('youtube');
        expect(getState('player.currentTrackMeta')).toEqual(listItem);
        expect(states).toEqual([true, true]);
      },
    );

    it('shows a video chosen during the demo instead, from its start', async () => {
      const restore = watchRoomRestore();
      startHost();
      loadHostVideo('playing');
      await runHostDemo();
      const other = { ...youtubeItem, queueItemId: fileId, videoId: 'FAKEVID0002' };
      setState('playlist.items', [other]);
      setState('playlist.currentQueueItemId', other.queueItemId);

      bus.emit('demo:request-exit');
      await flush(50);

      expect(restore).toHaveBeenCalledOnce();
      expect(restore).toHaveBeenCalledWith(
        expect.objectContaining({
          queueItemId: other.queueItemId,
          videoId: 'FAKEVID0002',
          playlistId: null,
          autoplay: false,
          positionSeconds: 0,
          subIndex: 0,
        }),
      );
      expect(getState('playlist.currentQueueItemId')).toBe(other.queueItemId);
    });

    it('is available with a file chosen during the demo, which a press loads', async () => {
      const restore = watchRoomRestore();
      startHost();
      loadHostVideo('playing');
      await runHostDemo();
      setState('playlist.items', [fileItem]);
      setState('playlist.currentQueueItemId', fileId);

      bus.emit('demo:request-exit');
      await flush(50);

      expect(restore).not.toHaveBeenCalled();
      expect(getState('playlist.currentQueueItemId')).toBe(fileId);
      expect(getState('player.currentTrackMeta')).toEqual(fileItem);
      expect(getState('playback.mode')).toBeNull();
      expect(states.at(-1)).toBe(true);
    });

    it.each([
      { name: 'nothing is selected any more', selected: null },
      { name: 'the selected row is gone', selected: youtubeId },
    ])('never selects a removed video again when $name', async ({ selected }) => {
      const restore = watchRoomRestore();
      startHost();
      loadHostVideo('playing');
      await runHostDemo();
      setState('playlist.items', [fileItem]);
      setState('playlist.currentQueueItemId', selected);

      bus.emit('demo:request-exit');
      await flush(50);

      expect(restore).not.toHaveBeenCalled();
      expect(getState('playlist.currentQueueItemId')).toBeNull();
      expect(states.at(-1)).toBe(true);
    });

    it('leaves the video to the host on a guest', async () => {
      const restore = watchRoomRestore();
      loadHostVideo('playing');
      await runGuestDemo(['playback.control']);
      const resident = { name: 'kept' };
      setState('transfer.meta', resident);

      const hostConn = getState('network.hostConn')!;
      await handleData({ type: MSG.DEMO_EXIT }, hostConn);
      await flush(50);

      expect(getState('demo.active')).toBe(false);
      expect(restore).not.toHaveBeenCalled();
      expect(getState('playlist.currentQueueItemId')).toBe(youtubeId);
      expect(getState('transfer.meta')).toEqual(resident);
      expect(getState('player.currentTrackMeta')).toBeNull();
      expect(states.at(-1)).toBe(true);
    });

    it.each(['authority-reset', 'lost-authority', 'pro-room', 'newer-video'] as const)(
      'asks no video back after %s',
      async (change) => {
        const restore = watchRoomRestore();
        startHost();
        loadHostVideo('playing');
        await runHostDemo();
        const coverPage = holdExitCurtain();
        if (change === 'pro-room') {
          setState('room.context', {
            kind: 'pro',
            roomId: '000001',
            role: 'member',
            coordinatorId: null,
            epoch: 1,
            snapshotRevision: 1,
            capabilities: ['playback.control'],
          });
        } else {
          bus.emit(change === 'authority-reset' ? 'demo:authority-reset' : 'demo:request-exit');
        }
        expect(getState('demo.active')).toBe(false);
        if (change === 'lost-authority') setState('network.appRole', 'guest');
        if (change === 'newer-video') {
          setState('playback.mode', 'youtube');
          setState('playback.activity', 'playing');
        }
        await coverPage();

        expect(restore).not.toHaveBeenCalled();
      },
    );

    it('asks no video back when a new demo starts before the restore', async () => {
      const restore = watchRoomRestore();
      startHost();
      loadHostVideo('playing');
      await runHostDemo();
      const coverPage = holdExitCurtain();
      bus.emit('demo:request-exit');
      const stop = bus.on('ui:seek-reset', () => {
        stop();
        bus.emit('demo:enter');
      });
      await coverPage();

      expect(getState('demo.active')).toBe(true);
      expect(restore).not.toHaveBeenCalled();
    });

    it('keeps the state of a track that became ready just before the exit', async () => {
      startHost();
      await runHostDemo();
      setPlaybackTrackMeta(fileItem);
      bus.emit('ui:play-btn-state', true);
      states.length = 0;

      bus.emit('demo:request-exit');
      await flush(50);

      expect(getState('player.currentTrackMeta')).toEqual(fileItem);
      expect(states).toEqual([]);
    });

    it.each(['file', 'youtube'] as const)(
      'keeps the state of a %s that became ready behind the exit curtain',
      async (mode) => {
        startHost();
        await runHostDemo();
        const coverPage = holdExitCurtain();
        bus.emit('demo:request-exit');
        expect(states.at(-1)).toBe(false);

        setPlaybackTrackMeta(mode === 'file' ? fileItem : youtubeItem);
        setState('playback.mode', mode);
        setState('playback.activity', 'playing');
        bus.emit('ui:play-btn-state', true);
        await coverPage();

        expect(getState('playback.mode')).toBe(mode);
        expect(states.at(-1)).toBe(true);
      },
    );

    it('is available for the listed track when the host loses its authority behind the exit curtain', async () => {
      startHost();
      loadHostFile();
      await runHostDemo();
      const coverPage = holdExitCurtain();
      bus.emit('demo:request-exit');
      setState('network.appRole', 'guest');
      await coverPage();

      expect(getCurrentAudioBuffer()).toBeNull();
      expect(states.at(-1)).toBe(true);
    });

    it('is available for the listed track after an authority reset, which puts no media back', async () => {
      startHost();
      loadHostFile();
      await runHostDemo();

      bus.emit('demo:authority-reset');
      await flush(50);

      expect(getCurrentAudioBuffer()).toBeNull();
      expect(states.at(-1)).toBe(true);
    });

    it('leaves nothing of the demo in a PRO room and keeps the state the room writes', async () => {
      startHost();
      setState('playlist.items', [fileItem]);
      bus.emit('ui:play-btn-state', true);
      await runHostDemo();
      const coverPage = holdExitCurtain();
      setState('room.context', {
        kind: 'pro',
        roomId: '000001',
        role: 'member',
        coordinatorId: null,
        epoch: 1,
        snapshotRevision: 1,
        capabilities: ['playback.control'],
      });
      expect(getState('demo.active')).toBe(false);
      expect(states.at(-1)).toBe(false);

      bus.emit('ui:play-btn-state', true);
      await coverPage();
      expect(states.at(-1)).toBe(true);
    });

    it.each([
      { name: 'no permission', capabilities: null, available: false },
      { name: 'playback permission', capabilities: ['playback.control'], available: true },
      { name: 'only media permission', capabilities: ['media.add'], available: false },
    ] satisfies Array<{ name: string; capabilities: RoomCapability[] | null; available: boolean }>)(
      'follows the permission of a guest with $name',
      async ({ capabilities, available }) => {
        const hostConn = await runGuestDemo(capabilities);

        await handleData({ type: MSG.DEMO_EXIT }, hostConn);
        await flush(50);

        expect(getState('demo.active')).toBe(false);
        expect(states.at(-1)).toBe(available);
      },
    );

    it.each([
      { name: 'without playback permission', capabilities: null, available: false },
      { name: 'with playback permission', capabilities: ['playback.control'], available: true },
    ] satisfies Array<{ name: string; capabilities: RoomCapability[] | null; available: boolean }>)(
      'follows the permission of a guest $name when a track was added during the demo',
      async ({ capabilities, available }) => {
        const hostConn = await runGuestDemo(capabilities);
        setState('playlist.items', [fileItem]);

        await handleData({ type: MSG.DEMO_EXIT }, hostConn);
        await flush(50);

        expect(states.at(-1)).toBe(available);
      },
    );

    it('keeps a playback permission granted to a guest during the demo', async () => {
      const hostConn = await runGuestDemo(null);
      setState('network.isOperator', true);
      setState('network.standardRoomCapabilities', ['playback.control']);
      bus.emit('ui:play-btn-state', true);

      await handleData({ type: MSG.DEMO_EXIT }, hostConn);
      await flush(50);

      expect(states.at(-1)).toBe(true);
    });

    it('is unavailable to a guest whose host is gone', async () => {
      await runGuestDemo(null);

      setState('network.hostConn', null);
      await flush(50);

      expect(getState('demo.active')).toBe(false);
      expect(states.at(-1)).toBe(false);
    });
  });
});
