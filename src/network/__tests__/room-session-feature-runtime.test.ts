import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  capture: vi.fn(),
  host: vi.fn(),
  guest: vi.fn(),
  sfu: vi.fn(),
  pro: vi.fn(),
  uplink: vi.fn(),
  activityStats: vi.fn(),
  prepareMediaSession: vi.fn(() => Promise.resolve()),
  localOutputRejoin: vi.fn(),
  sharingActionMotion: vi.fn(),
  signaling: { loaded: false },
  warn: vi.fn(),
}));

vi.mock('../../core/log.ts', () => ({ log: { warn: mocks.warn } }));
vi.mock('../transport/cloudflare-signaling.ts', () => {
  mocks.signaling.loaded = true;
  return { createCloudflarePeer: vi.fn() };
});
vi.mock('../../audio/system-capture.ts', () => ({
  registerSystemCaptureListeners: mocks.capture,
}));
vi.mock('../system-audio-host.ts', () => ({
  registerSystemAudioHostListeners: mocks.host,
}));
vi.mock('../system-audio-guest.ts', () => ({
  registerSystemAudioGuestListeners: mocks.guest,
}));
vi.mock('../system-audio-sfu.ts', () => ({
  registerSystemAudioSfuListeners: mocks.sfu,
}));
vi.mock('../../pro-room/system-audio-service.ts', () => ({
  registerProSystemAudioServiceListeners: mocks.pro,
}));
vi.mock('../operator-file-uplink.ts', () => ({
  initStandardOperatorFileUplink: mocks.uplink,
}));
vi.mock('../../account/activity-stats.ts', () => ({
  initAccountActivityStats: mocks.activityStats,
}));
vi.mock('../../player/media-session-loader.ts', () => ({
  prepareMediaSession: mocks.prepareMediaSession,
}));
vi.mock('../../player/local-output-rejoin.ts', () => ({
  initLocalOutputRejoin: mocks.localOutputRejoin,
}));
vi.mock('../../ui/sharing-action-motion-port.ts', () => ({
  registerSharingActionMotion: mocks.sharingActionMotion,
}));

beforeEach(() => {
  vi.resetModules();
  vi.clearAllMocks();
});

describe('room session feature runtime initialization policy', () => {
  it('brings the signaling transport along, so a room that opens waits for no other download', async () => {
    await import('../room-session-feature-runtime.ts');

    expect(mocks.signaling.loaded).toBe(true);
  });

  it('keeps protocol listeners ready when an optional enhancement throws', async () => {
    mocks.localOutputRejoin.mockImplementationOnce(() => {
      throw new Error('unsupported local output rejoin');
    });

    await expect(import('../room-session-feature-runtime.ts')).resolves.toBeDefined();

    expect(mocks.capture).toHaveBeenCalledOnce();
    expect(mocks.host).toHaveBeenCalledOnce();
    expect(mocks.guest).toHaveBeenCalledOnce();
    expect(mocks.sfu).toHaveBeenCalledOnce();
    expect(mocks.pro).toHaveBeenCalledOnce();
    expect(mocks.uplink).toHaveBeenCalledOnce();
    expect(mocks.activityStats).toHaveBeenCalledOnce();
    expect(mocks.prepareMediaSession).toHaveBeenCalledOnce();
    expect(mocks.localOutputRejoin).toHaveBeenCalledOnce();
    expect(mocks.sharingActionMotion).toHaveBeenCalledOnce();
    expect(mocks.warn).toHaveBeenCalledWith(
      '[RoomSession] Optional LocalOutputRejoin initialization failed',
      expect.any(Error),
    );
  });

  it('keeps room entry available if the optional sharing action UI cannot initialize', async () => {
    mocks.sharingActionMotion.mockImplementationOnce(() => {
      throw new Error('presentation initialization failed');
    });

    await expect(import('../room-session-feature-runtime.ts')).resolves.toBeDefined();

    expect(mocks.capture).toHaveBeenCalledOnce();
    expect(mocks.host).toHaveBeenCalledOnce();
    expect(mocks.guest).toHaveBeenCalledOnce();
    expect(mocks.sfu).toHaveBeenCalledOnce();
    expect(mocks.pro).toHaveBeenCalledOnce();
    expect(mocks.warn).toHaveBeenCalledWith(
      '[RoomSession] Optional SharingActionMotion initialization failed',
      expect.any(Error),
    );
  });

  it('fails closed when a protocol-critical listener cannot initialize', async () => {
    mocks.host.mockImplementationOnce(() => {
      throw new Error('critical listener failed');
    });

    await expect(import('../room-session-feature-runtime.ts')).rejects.toThrow(
      'critical listener failed',
    );

    expect(mocks.guest).not.toHaveBeenCalled();
    expect(mocks.prepareMediaSession).not.toHaveBeenCalled();
  });
});
