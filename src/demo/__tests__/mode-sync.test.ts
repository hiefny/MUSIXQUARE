/**
 * @vitest-environment jsdom
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MSG } from '../../core/constants.ts';
import { bus } from '../../core/events.ts';
import { resetState, setState } from '../../core/state.ts';
import { clearAllManagedTimers, getManagedTimer } from '../../core/timers.ts';
import { handleData } from '../../network/protocol.ts';
import { registerDemoProtocol } from './__helpers__/demo-protocol.ts';
import { markQueueAuthorityReady } from '../../network/queue-authority.ts';
import {
  isLocalFilePaused,
  setLocalFilePaused,
  setCurrentAudioBuffer,
} from '../../player/_state.ts';
import type { DataConnection } from '../../types/index.ts';
import { handleDemoProtocolMessage, initDemoMode } from '../mode.ts';

const mocks = vi.hoisted(() => ({
  play: vi.fn(
    async (_offset: number, _scheduleDelay = 0, _deadline?: number, _shouldApply?: () => boolean) =>
      true,
  ),
  pause: vi.fn(),
  stopAllMedia: vi.fn(),
  getTrackPosition: vi.fn(() => 12),
  getHostNow: vi.fn(() => 10_000),
  isClockCalibrated: vi.fn(() => true),
  broadcast: vi.fn(),
  safeSend: vi.fn(),
  prepareMediaSession: vi.fn(() => Promise.resolve()),
}));

vi.mock('../../player/transport.ts', () => ({
  fmtTime: (seconds: number) => String(seconds),
  getTrackPosition: mocks.getTrackPosition,
  getLocalFilePendingStartDeadlineMs: vi.fn(() => undefined),
  isLocalFileStartPending: vi.fn(() => false),
  pause: mocks.pause,
  play: mocks.play,
  stopAllMedia: mocks.stopAllMedia,
}));

vi.mock('../../network/shared-clock.ts', () => ({
  getHostNow: mocks.getHostNow,
  isClockCalibrated: mocks.isClockCalibrated,
}));

vi.mock('../../network/peer.ts', () => ({
  broadcast: mocks.broadcast,
  safeSend: mocks.safeSend,
}));

vi.mock('../../player/decode.ts', () => ({
  loadDemoFile: vi.fn(),
}));

vi.mock('../../player/media-session-loader.ts', () => ({
  prepareMediaSession: mocks.prepareMediaSession,
}));

vi.mock('../../audio/effects.ts', () => ({
  getAppliedRoomEffectsAuthority: vi.fn(() => null),
  applySettingsAsync: vi.fn(),
  syncRoomEffectsUI: vi.fn(),
}));

vi.mock('../../ui/dialog.ts', () => ({
  showDialog: vi.fn(),
}));

vi.mock('../../ui/setup-shared.ts', () => ({
  hideSetupOverlay: vi.fn(),
}));

vi.mock('../../ui/toast.ts', () => ({
  showLoader: vi.fn(),
  showToast: vi.fn(),
  updateLoader: vi.fn(),
}));

vi.mock('../../ui/dom.ts', () => ({
  beginBackSurfaceTransition: vi.fn(() => vi.fn()),
  restorePageFocus: vi.fn(),
  setDisabledKeepingFocus: vi.fn(),
  syncOverlayStateAfterExternalLock: vi.fn(),
  runWithoutViewTransitions: (callback: () => void) => callback(),
  updateOverlayOpenClass: vi.fn(),
}));

describe('demo playback sync bootstrap', () => {
  beforeEach(async () => {
    vi.useFakeTimers();
    resetState();
    bus.clear();
    clearAllManagedTimers();
    vi.clearAllMocks();
    setLocalFilePaused(false);
    vi.stubGlobal('matchMedia', () => ({
      matches: false,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }));
    mocks.getHostNow.mockReturnValue(10_000);
    mocks.isClockCalibrated.mockReturnValue(true);
    setCurrentAudioBuffer({ duration: 120 } as AudioBuffer);

    initDemoMode();
    registerDemoProtocol(handleDemoProtocolMessage);
  });

  afterEach(() => {
    setCurrentAudioBuffer(null);
    clearAllManagedTimers();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('clears a failed demo QR and ignores stale failures after the code changes', async () => {
    const container = document.createElement('div');
    container.id = 'demo-session-qr';
    document.body.append(container);
    const qr = (await import('qrcode')).default;
    const encode = vi.spyOn(qr, 'toString');
    try {
      setState('network.sessionCode', '123456');
      await vi.dynamicImportSettled();
      expect(container.querySelector('svg')).not.toBeNull();

      encode.mockRejectedValueOnce(new Error('QR unavailable'));
      setState('network.sessionCode', '234567');
      await vi.dynamicImportSettled();
      expect(container.querySelector('svg')).toBeNull();
      expect(container.firstElementChild?.getAttribute('data-i18n')).toBe('connect.qr_load_failed');

      setState('network.sessionCode', '123456');
      await vi.dynamicImportSettled();
      expect(container.querySelector('svg')).not.toBeNull();

      encode.mockRejectedValueOnce(new Error('Old QR unavailable'));
      setState('network.sessionCode', '234567');
      setState('network.sessionCode', '');
      await vi.dynamicImportSettled();
      expect(container.firstElementChild?.getAttribute('data-i18n')).toBe('connect.no_session');
    } finally {
      encode.mockRestore();
      container.remove();
    }
  });

  it('draws the demo QR when only the first encoder load fails', async () => {
    const container = document.createElement('div');
    container.id = 'demo-session-qr';
    document.body.append(container);
    // Fresh modules: an earlier test may have loaded the encoder.
    vi.resetModules();
    let attempts = 0;
    vi.doMock('qrcode', () => {
      attempts += 1;
      if (attempts === 1) throw new Error('chunk unavailable');
      return { default: { toString: async () => '<svg><path d="M0 0h1v1z"/></svg>' } };
    });
    try {
      const state = await import('../../core/state.ts');
      (await import('../mode.ts')).initDemoMode();
      state.setState('network.sessionCode', '123456');

      await vi.waitFor(() => expect(container.childElementCount).toBe(1));
      expect(container.querySelector('svg')).not.toBeNull();
      expect(attempts).toBe(2);
    } finally {
      vi.doUnmock('qrcode');
      vi.resetModules();
      container.remove();
    }
  });

  it('compensates late demo play delivery by the time since the shared start', async () => {
    const hostConn = { open: true, peer: 'host-1' } as DataConnection;
    const immediateSync = vi.fn();
    bus.on('sync:request-immediate-ping', immediateSync);

    setState('network.hostConn', hostConn);
    setState('network.appRole', 'guest');
    markQueueAuthorityReady(hostConn);
    setState('demo.active', true);

    await handleData(
      {
        type: MSG.DEMO_PLAY,
        index: 0,
        time: 42,
        hostStartAt: 8_650,
        hostPlayAt: 9_000,
      },
      hostConn,
    );

    expect(mocks.play).toHaveBeenCalledTimes(1);
    expect(mocks.play.mock.calls[0][0]).toBeCloseTo(43.35, 3);
    expect(mocks.play.mock.calls[0][1]).toBe(0);
    expect(immediateSync).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(250);

    expect(immediateSync).toHaveBeenCalledOnce();
  });

  it('asks the host for an immediate sync 250 ms after a guest demo start', async () => {
    const hostConn = { open: true, peer: 'host-1' } as DataConnection;
    const immediateSync = vi.fn();
    bus.on('sync:request-immediate-ping', immediateSync);

    setState('network.hostConn', hostConn);
    setState('network.appRole', 'guest');
    markQueueAuthorityReady(hostConn);
    setState('demo.active', true);

    await handleData(
      { type: MSG.DEMO_PLAY, index: 0, time: 42, hostStartAt: 10_200, hostPlayAt: 10_550 },
      hostConn,
    );

    expect(mocks.play).toHaveBeenCalledTimes(1);
    expect(getManagedTimer('demo-play-host-sync')).not.toBeNull();
    await vi.advanceTimersByTimeAsync(249);
    expect(immediateSync).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(immediateSync).toHaveBeenCalledOnce();
  });

  it.each([
    { hostNow: 10_000, calibrated: true, position: 42, delay: 0.2 },
    { hostNow: 10_300, calibrated: true, position: 42.1, delay: 0 },
    { hostNow: 99_999, calibrated: false, position: 42, delay: 0.2 },
  ])(
    'projects a shared demo start at host time $hostNow (calibrated: $calibrated)',
    async ({ hostNow, calibrated, position, delay }) => {
      const hostConn = { open: true, peer: 'host-1' } as DataConnection;
      mocks.getHostNow.mockReturnValue(hostNow);
      mocks.isClockCalibrated.mockReturnValue(calibrated);
      setState('network.hostConn', hostConn);
      setState('network.appRole', 'guest');
      markQueueAuthorityReady(hostConn);
      setState('demo.active', true);
      await handleData(
        { type: MSG.DEMO_PLAY, index: 0, time: 42, hostStartAt: 10_200, hostPlayAt: 10_550 },
        hostConn,
      );
      expect(mocks.play).toHaveBeenCalledTimes(1);
      expect(mocks.play.mock.calls[0][0]).toBeCloseTo(position, 6);
      expect(mocks.play.mock.calls[0][1]).toBeCloseTo(delay, 6);
    },
  );

  it('waits for the shared start when the demo play arrives early', async () => {
    const hostConn = { open: true, peer: 'host-1' } as DataConnection;
    mocks.getHostNow.mockReturnValue(8_800);

    setState('network.hostConn', hostConn);
    setState('network.appRole', 'guest');
    markQueueAuthorityReady(hostConn);
    setState('demo.active', true);

    await handleData(
      {
        type: MSG.DEMO_PLAY,
        index: 0,
        time: 42,
        hostStartAt: 9_000,
        hostPlayAt: 9_350,
      },
      hostConn,
    );

    expect(mocks.play).toHaveBeenCalledTimes(1);
    expect(mocks.play.mock.calls[0][0]).toBeCloseTo(42, 3);
    expect(mocks.play.mock.calls[0][1]).toBeCloseTo(0.2, 3);
  });

  it('gives only the local lead while the shared clock is uncalibrated', async () => {
    const hostConn = { open: true, peer: 'host-1' } as DataConnection;
    mocks.getHostNow.mockReturnValue(100_000);
    mocks.isClockCalibrated.mockReturnValue(false);

    setState('network.hostConn', hostConn);
    setState('network.appRole', 'guest');
    markQueueAuthorityReady(hostConn);
    setState('demo.active', true);

    await handleData(
      {
        type: MSG.DEMO_PLAY,
        index: 0,
        time: 42,
        hostStartAt: 9_000,
        hostPlayAt: 9_350,
      },
      hostConn,
    );

    expect(mocks.play).toHaveBeenCalledWith(42, 0.2, expect.any(Number), expect.any(Function));
    expect(mocks.getHostNow).not.toHaveBeenCalled();
  });

  // Survey OV-B02 stage 1: hostStartAt is required and hostPlayAt is ignored,
  // so whether the guest follows the host timeline depends only on the clock
  // calibration.
  it.each([
    { label: 'without hostPlayAt', extra: {} },
    { label: 'with a zero hostPlayAt', extra: { hostPlayAt: 0 } },
  ])('projects a shared demo start $label on the host timeline', async ({ extra }) => {
    const hostConn = { open: true, peer: 'host-1' } as DataConnection;
    mocks.getHostNow.mockReturnValue(10_300);
    setState('network.hostConn', hostConn);
    setState('network.appRole', 'guest');
    markQueueAuthorityReady(hostConn);
    setState('demo.active', true);

    await handleData(
      { type: MSG.DEMO_PLAY, index: 0, time: 42, hostStartAt: 10_200, ...extra },
      hostConn,
    );

    expect(mocks.play).toHaveBeenCalledTimes(1);
    expect(mocks.play.mock.calls[0][0]).toBeCloseTo(42.1, 6);
    expect(mocks.play.mock.calls[0][1]).toBe(0);
  });

  it('drops a demo play without a shared start from a host before 8.6.54', async () => {
    const hostConn = { open: true, peer: 'host-1' } as DataConnection;
    setState('network.hostConn', hostConn);
    setState('network.appRole', 'guest');
    markQueueAuthorityReady(hostConn);
    setState('demo.active', true);

    await handleData({ type: MSG.DEMO_PLAY, index: 0, time: 42, hostPlayAt: 9_000 }, hostConn);

    expect(mocks.play).not.toHaveBeenCalled();
    expect(mocks.pause).not.toHaveBeenCalled();
    expect(getManagedTimer('demo-play-host-sync')).toBeNull();
  });

  it.each([
    { position: 42, expected: 47.35, ended: false },
    { position: 118, expected: 120, ended: true },
  ])(
    'projects a demo command received after a long load (position $position)',
    async ({ position, expected, ended }) => {
      const hostConn = { open: true, peer: 'host-1' } as DataConnection;
      setState('network.hostConn', hostConn);
      setState('network.appRole', 'guest');
      markQueueAuthorityReady(hostConn);
      setState('demo.active', true);
      await handleData(
        { type: MSG.DEMO_PLAY, index: 0, time: position, hostStartAt: 4_650, hostPlayAt: 5_000 },
        hostConn,
      );
      if (ended) {
        expect(mocks.play).not.toHaveBeenCalled();
        expect(mocks.pause).toHaveBeenCalledWith(expected, expect.anything());
      } else expect(mocks.play.mock.calls[0][0]).toBeCloseTo(expected);
    },
  );

  it.each([MSG.DEMO_PLAY, MSG.DEMO_PAUSE])(
    'releases native local-pause suppression for authoritative %s',
    async (type) => {
      const hostConn = { open: true, peer: 'host-1' } as DataConnection;
      setState('network.hostConn', hostConn);
      setState('network.appRole', 'guest');
      markQueueAuthorityReady(hostConn);
      setState('demo.active', true);
      setLocalFilePaused(true);
      await handleData(
        { type, index: 0, time: 20, hostStartAt: 10_000, hostPlayAt: 10_350 },
        hostConn,
      );
      expect(isLocalFilePaused()).toBe(false);
    },
  );

  it('tells the sync recorder each demo PLAY and PAUSE from the host', async () => {
    const hostConn = { open: true, peer: 'host-1' } as DataConnection;
    setState('network.hostConn', hostConn);
    setState('network.appRole', 'guest');
    markQueueAuthorityReady(hostConn);
    setState('demo.active', true);
    const commands: unknown[] = [];
    const off = bus.on('sync:diagnostic-standard-command', (command) => commands.push(command));
    await handleData({ type: MSG.DEMO_PLAY, index: 0, time: 20, hostStartAt: 10_000 }, hostConn);
    await handleData({ type: MSG.DEMO_PAUSE, time: 21 }, hostConn);
    off();
    expect(commands).toEqual([
      { trackKey: 'demo:0', playing: true, positionSeconds: 20, hostStartAtMs: 10_000 },
      { trackKey: 'demo:0', playing: false, positionSeconds: 21 },
    ]);
  });

  it.each(['pause', 'play', 'connection', 'buffer', 'exit', 'local-pause'] as const)(
    'retires a waiting demo play after a newer %s owner',
    async (replacement) => {
      const hostConn = { open: true, peer: 'host-1' } as DataConnection;
      setState('network.hostConn', hostConn);
      setState('network.appRole', 'guest');
      markQueueAuthorityReady(hostConn);
      setState('demo.active', true);
      await handleData(
        { type: MSG.DEMO_PLAY, index: 0, time: 10, hostStartAt: 10_100, hostPlayAt: 10_450 },
        hostConn,
      );
      const isCurrent = mocks.play.mock.calls[0][3]!;
      expect(isCurrent()).toBe(true);
      if (replacement === 'pause') await handleData({ type: MSG.DEMO_PAUSE, time: 11 }, hostConn);
      if (replacement === 'play')
        await handleData(
          { type: MSG.DEMO_PLAY, index: 0, time: 30, hostStartAt: 10_100, hostPlayAt: 10_450 },
          hostConn,
        );
      if (replacement === 'connection')
        setState('network.hostConn', { open: true, peer: 'host-1' } as DataConnection);
      if (replacement === 'buffer') setCurrentAudioBuffer({ duration: 120 } as AudioBuffer);
      if (replacement === 'exit') await handleData({ type: MSG.DEMO_EXIT }, hostConn);
      if (replacement === 'local-pause') setLocalFilePaused(true);
      expect(isCurrent()).toBe(false);
    },
  );

  it('uses a monotonic transport deadline even when wall time has a large epoch', async () => {
    vi.setSystemTime(new Date('2026-09-19T00:00:00Z'));
    const hostConn = { open: true, peer: 'host-1' } as DataConnection;
    setState('network.hostConn', hostConn);
    setState('network.appRole', 'guest');
    markQueueAuthorityReady(hostConn);
    setState('demo.active', true);
    const monotonicNow = performance.now();
    await handleData(
      { type: MSG.DEMO_PLAY, index: 0, time: 10, hostStartAt: 10_100, hostPlayAt: 10_450 },
      hostConn,
    );
    expect(mocks.play.mock.calls[0][2]).toBeCloseTo(monotonicNow + 100, 3);
  });
});
