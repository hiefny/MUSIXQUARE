/**
 * @vitest-environment jsdom
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bus } from '../../core/events.ts';
import { getState, resetState, setState } from '../../core/state.ts';
import { clearAllManagedTimers, getManagedTimer } from '../../core/timers.ts';
import type { DataConnection, PeerInstance } from '../../types/index.ts';
import { registerProRoomSignalingReconnectHandler } from '../../pro-room/lifecycle-hook.ts';
import { t } from '../../i18n/index.ts';

const mocks = vi.hoisted(() => ({
  createTransportPeer: vi.fn(),
  fetchWithCapability: vi.fn(),
  getRuntimeTransportConfig: vi.fn(),
  prepareRoomSessionFeatures: vi.fn((_signal?: AbortSignal) => Promise.resolve()),
  returnToRoomStart: vi.fn((code: unknown, options: { fallback: () => void }) => {
    if (typeof code === 'string' && /^\d{6}$/.test(code)) return true;
    options.fallback();
    return false;
  }),
  scheduleDocumentReload: vi.fn(),
  showDialog: vi.fn(async (): Promise<{ action: string }> => ({ action: 'cancel' })),
  showToast: vi.fn(),
}));

vi.mock('../../core/capability.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../core/capability.ts')>();
  return { ...actual, fetchWithCapability: mocks.fetchWithCapability };
});

vi.mock('../transport/index.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../transport/index.ts')>();
  return { ...actual, createTransportPeer: mocks.createTransportPeer };
});

vi.mock('../transport/config.ts', () => ({
  getRuntimeTransportConfig: mocks.getRuntimeTransportConfig,
}));

vi.mock('../room-session-feature-loader.ts', () => ({
  prepareRoomSessionFeatures: mocks.prepareRoomSessionFeatures,
}));

vi.mock('../../core/session-reset.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../core/session-reset.ts')>();
  return { ...actual, scheduleDocumentReload: mocks.scheduleDocumentReload };
});

vi.mock('../../core/navigation.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../core/navigation.ts')>();
  return { ...actual, returnToRoomStart: mocks.returnToRoomStart };
});

vi.mock('../../ui/dialog.ts', () => ({ showDialog: mocks.showDialog }));
vi.mock('../../ui/toast.ts', () => ({ showToast: mocks.showToast }));

import { readJoinedRoom, rememberJoinedRoom } from '../../core/navigation.ts';
import { getPeer, setPeer } from '../peer-state.ts';
import { __standardRoomPrerequisitesForTests } from '../standard-room-prerequisites.ts';
import {
  claimGuestDirectSystemAudioRoute,
  getGuestSystemAudioShareRoute,
} from '../system-audio-delivery.ts';
import {
  cancelPendingSessionSetup,
  createHostSessionWithShortCode,
  joinSession,
  leaveSession,
  recoverPeerAfterBackground,
  retryPeerSignalingConnection,
} from '../peer.ts';

type Deferred<T> = {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (reason?: unknown) => void;
};

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

type FiringPeer = PeerInstance & {
  fire: (event: string, ...args: unknown[]) => void;
  destroy: ReturnType<typeof vi.fn>;
  reconnect: ReturnType<typeof vi.fn>;
  recoverAfterBackground: ReturnType<typeof vi.fn>;
  setRtcConfiguration: ReturnType<typeof vi.fn>;
};

function makePeer(
  id: string,
  initiallyOpen: boolean,
  recommendedPeerOpenTimeoutMs?: number,
): FiringPeer {
  const handlers = new Map<string, Set<(...args: never[]) => void>>();
  const peer = {
    id,
    open: initiallyOpen,
    destroyed: false,
    disconnected: false,
    ...(recommendedPeerOpenTimeoutMs === undefined ? {} : { recommendedPeerOpenTimeoutMs }),
    connect: vi.fn(),
    reconnect: vi.fn(),
    recoverAfterBackground: vi.fn(() => ({ status: 'not-applicable' as const })),
    setRtcConfiguration: vi.fn(),
    destroy: vi.fn(() => {
      peer.destroyed = true;
      peer.open = false;
      // Deliberately emit nothing. Cancellation must settle independently of
      // adapter-specific destroy/error behaviour.
    }),
    on: vi.fn((event: string, callback: (...args: never[]) => void) => {
      const callbacks = handlers.get(event) ?? new Set();
      callbacks.add(callback);
      handlers.set(event, callbacks);
    }),
    off: vi.fn((event: string, callback: (...args: never[]) => void) => {
      handlers.get(event)?.delete(callback);
    }),
    fire(event: string, ...args: unknown[]) {
      if (event === 'open') peer.open = true;
      if (event === 'disconnected') peer.disconnected = true;
      for (const callback of [...(handlers.get(event) ?? [])]) {
        callback(...(args as never[]));
      }
    },
  };
  return peer as unknown as FiringPeer;
}

async function waitForTransportCalls(count: number): Promise<void> {
  await vi.waitFor(() => expect(mocks.createTransportPeer).toHaveBeenCalledTimes(count));
}

beforeEach(() => {
  __standardRoomPrerequisitesForTests.reset();
  clearAllManagedTimers();
  resetState();
  setPeer(null);
  bus.clear();
  vi.clearAllMocks();
  setState('network.appRole', 'host');
  setState('setup.sessionStarted', false);
  mocks.getRuntimeTransportConfig.mockReturnValue({
    provider: 'cloudflare' as const,
    signalingUrl: 'https://signal.example.test/api/rooms',
    signalingFallbackUrl: 'wss://signal-alt.example.test/api/rooms',
  });
  mocks.fetchWithCapability.mockResolvedValue(
    Response.json({
      provider: 'test',
      iceServers: [{ urls: 'turn:turn.example.test:3478' }],
    }),
  );
});

afterEach(() => {
  registerProRoomSignalingReconnectHandler(null);
  setState('setup.sessionStarted', false);
  cancelPendingSessionSetup();
  clearAllManagedTimers();
  vi.useRealTimers();
  setPeer(null);
});

describe('network initialization ownership', () => {
  it('honors a bounded transport peer-open recommendation for Standard HTTP fallback', async () => {
    vi.useFakeTimers();
    const peer = makePeer('HTTP-FALLBACK-HOST', false, 25_000);
    mocks.createTransportPeer.mockResolvedValueOnce(peer);

    const session = createHostSessionWithShortCode(1);
    const sessionResult = session.catch((error: unknown) => error);
    await waitForTransportCalls(1);

    await vi.advanceTimersByTimeAsync(15_000);
    expect(peer.destroy).not.toHaveBeenCalled();
    expect(getManagedTimer('peer-open-timeout')).not.toBeNull();

    await vi.advanceTimersByTimeAsync(4_000);
    expect(peer.destroy).not.toHaveBeenCalled();
    peer.fire('open', peer.id);

    await expect(sessionResult).resolves.toMatch(/^\d{6}$/);
    expect(getManagedTimer('peer-open-timeout')).toBeNull();
  });

  it('clamps peer-open recommendations and leaves ordinary setup at 15 seconds', async () => {
    vi.useFakeTimers();
    const ordinaryPeer = makePeer('ORDINARY-HOST', false);
    const oversizedPeer = makePeer('OVERSIZED-HINT-HOST', false, 60_000);
    mocks.createTransportPeer
      .mockResolvedValueOnce(ordinaryPeer)
      .mockResolvedValueOnce(oversizedPeer);

    const ordinary = createHostSessionWithShortCode(1);
    const ordinaryResult = ordinary.catch((error: unknown) => error);
    await waitForTransportCalls(1);
    await vi.advanceTimersByTimeAsync(15_000);
    await expect(ordinaryResult).resolves.toMatchObject({ message: 'PEER_OPEN_TIMEOUT' });

    const oversized = createHostSessionWithShortCode(1);
    const oversizedResult = oversized.catch((error: unknown) => error);
    await waitForTransportCalls(2);
    await vi.advanceTimersByTimeAsync(24_000);
    expect(oversizedPeer.destroy).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1_000);
    await expect(oversizedResult).resolves.toMatchObject({ message: 'PEER_OPEN_TIMEOUT' });
  });

  it('waits for the room listener graph before creating a signaling transport', async () => {
    const roomFeaturesReady = deferred<void>();
    mocks.prepareRoomSessionFeatures.mockReturnValueOnce(roomFeaturesReady.promise);
    const peer = makePeer('ROOM-FEATURE-READY', true);
    mocks.createTransportPeer.mockResolvedValueOnce(peer);

    const session = createHostSessionWithShortCode(1);
    await Promise.resolve();
    expect(mocks.createTransportPeer).not.toHaveBeenCalled();

    roomFeaturesReady.resolve();
    await waitForTransportCalls(1);
    await expect(session).resolves.toMatch(/^\d{6}$/);
  });

  it('settles setup cancellation while the shared room feature import is still loading', async () => {
    mocks.prepareRoomSessionFeatures.mockImplementationOnce(
      (signal?: AbortSignal) =>
        new Promise<void>((_resolve, reject) => {
          signal?.addEventListener('abort', () => reject(signal.reason), { once: true });
        }),
    );

    const session = createHostSessionWithShortCode(1);
    await vi.waitFor(() => expect(mocks.prepareRoomSessionFeatures).toHaveBeenCalledOnce());
    expect(mocks.prepareRoomSessionFeatures).toHaveBeenCalledWith(expect.any(AbortSignal));

    cancelPendingSessionSetup();

    await expect(session).rejects.toThrow('NETWORK_INIT_CANCELLED');
    expect(mocks.createTransportPeer).not.toHaveBeenCalled();
  });

  it('returns a claimed Cloudflare host code before TURN settles and keeps RTC gated', async () => {
    const pendingTurn = deferred<Response>();
    mocks.fetchWithCapability.mockReturnValueOnce(pendingTurn.promise);
    const peer = makePeer('PARALLEL-HOST', true);
    mocks.createTransportPeer.mockResolvedValueOnce(peer);

    let codeReturned = false;
    const session = createHostSessionWithShortCode(1).then((code) => {
      codeReturned = true;
      return code;
    });

    await waitForTransportCalls(1);
    await expect(session).resolves.toMatch(/^\d{6}$/);
    expect(codeReturned).toBe(true);
    expect(peer.setRtcConfiguration).not.toHaveBeenCalled();
    expect(mocks.createTransportPeer.mock.calls[0]?.[1]).toMatchObject({
      provider: 'cloudflare',
      signalingFallbackUrl: 'wss://signal-alt.example.test/api/rooms',
      deferRtcUntilConfigured: true,
    });

    pendingTurn.resolve(
      Response.json({
        provider: 'test',
        iceServers: [{ urls: 'turn:turn.example.test:3478' }],
      }),
    );

    await vi.waitFor(() =>
      expect(peer.setRtcConfiguration).toHaveBeenCalledWith(
        expect.objectContaining({
          iceServers: expect.arrayContaining([
            expect.objectContaining({ urls: 'turn:turn.example.test:3478' }),
          ]),
        }),
        expect.any(Number),
      ),
    );
  });

  it('does not publish a code when signaling closes in the peer-open publication race', async () => {
    const pendingTurn = deferred<Response>();
    mocks.fetchWithCapability.mockReturnValueOnce(pendingTurn.promise);
    const peer = makePeer('CLOSED-DURING-PEER-OPEN', false);
    mocks.createTransportPeer.mockResolvedValueOnce(peer);
    const ready = vi.fn();
    bus.on('network:peer-ready', ready);

    const session = createHostSessionWithShortCode(1);
    await waitForTransportCalls(1);
    peer.fire('open', peer.id);
    peer.open = false;
    peer.fire('disconnected');

    await expect(session).rejects.toThrow('PEER_NOT_OPEN_AFTER_PREREQUISITES');
    pendingTurn.resolve(
      Response.json({
        provider: 'test',
        iceServers: [{ urls: 'turn:turn.example.test:3478' }],
      }),
    );
    await new Promise<void>((resolve) => setTimeout(resolve, 0));

    expect(ready).not.toHaveBeenCalled();
    expect(getState('network.myId')).toBeNull();
    expect(peer.destroy).toHaveBeenCalled();
    expect(peer.setRtcConfiguration).not.toHaveBeenCalled();
  });

  it('installs TURN as soon as it settles but still waits for Cloudflare peer-open', async () => {
    const pendingTurn = deferred<Response>();
    mocks.fetchWithCapability.mockReturnValueOnce(pendingTurn.promise);
    const peer = makePeer('TURN-FIRST-HOST', false);
    mocks.createTransportPeer.mockResolvedValueOnce(peer);

    let codeReturned = false;
    const session = createHostSessionWithShortCode(1).then((code) => {
      codeReturned = true;
      return code;
    });
    await waitForTransportCalls(1);

    pendingTurn.resolve(
      Response.json({
        provider: 'test',
        iceServers: [{ urls: 'turn:turn.example.test:3478' }],
      }),
    );
    await vi.waitFor(() => expect(peer.setRtcConfiguration).toHaveBeenCalledOnce());
    expect(codeReturned).toBe(false);

    peer.fire('open', peer.id);
    await expect(session).resolves.toMatch(/^\d{6}$/);
  });

  it('keeps an already-published code and releases the gate with STUN when TURN rejects', async () => {
    const rejection = new Error('TURN_REQUEST_FAILED');
    mocks.fetchWithCapability.mockRejectedValue(rejection);
    const peer = makePeer('TURN-REJECTED-HOST', true);
    mocks.createTransportPeer.mockResolvedValueOnce(peer);
    const ready = vi.fn();
    bus.on('network:peer-ready', ready);

    const session = createHostSessionWithShortCode(1);
    await waitForTransportCalls(1);
    await expect(session).resolves.toMatch(/^\d{6}$/);

    await vi.waitFor(() => expect(peer.setRtcConfiguration).toHaveBeenCalledOnce());

    expect(getManagedTimer('peer-open-timeout')).toBeNull();
    expect(peer.destroy).not.toHaveBeenCalled();
    expect(ready).toHaveBeenCalledOnce();
    expect(peer.setRtcConfiguration).toHaveBeenCalledWith(
      {
        iceServers: [
          { urls: 'stun:stun.l.google.com:19302' },
          { urls: 'stun:stun.cloudflare.com:3478' },
        ],
        bundlePolicy: 'max-bundle',
      },
      undefined,
    );
  });

  it('does not install late TURN or publish a code after setup cancellation', async () => {
    const pendingTurn = deferred<Response>();
    mocks.fetchWithCapability.mockReturnValueOnce(pendingTurn.promise);
    const peer = makePeer('CANCELLED-BEFORE-TURN', false);
    mocks.createTransportPeer.mockResolvedValueOnce(peer);
    const ready = vi.fn();
    bus.on('network:peer-ready', ready);

    const session = createHostSessionWithShortCode(1);
    await waitForTransportCalls(1);
    cancelPendingSessionSetup();

    await expect(session).rejects.toThrow('NETWORK_INIT_CANCELLED');
    pendingTurn.resolve(
      Response.json({
        provider: 'test',
        iceServers: [{ urls: 'turn:turn.example.test:3478' }],
      }),
    );
    await new Promise<void>((resolve) => setTimeout(resolve, 0));

    expect(peer.setRtcConfiguration).not.toHaveBeenCalled();
    expect(ready).not.toHaveBeenCalled();
    expect(peer.destroy).toHaveBeenCalledOnce();
  });

  it('does not install late TURN on a host cancelled after its code was published', async () => {
    const pendingTurn = deferred<Response>();
    mocks.fetchWithCapability.mockReturnValueOnce(pendingTurn.promise);
    const peer = makePeer('CANCELLED-AFTER-CODE', true);
    mocks.createTransportPeer.mockResolvedValueOnce(peer);

    await expect(createHostSessionWithShortCode(1)).resolves.toMatch(/^\d{6}$/);
    expect(peer.setRtcConfiguration).not.toHaveBeenCalled();

    cancelPendingSessionSetup();
    pendingTurn.resolve(
      Response.json({
        provider: 'test',
        iceServers: [{ urls: 'turn:turn.example.test:3478' }],
      }),
    );
    await new Promise<void>((resolve) => setTimeout(resolve, 0));

    expect(peer.setRtcConfiguration).not.toHaveBeenCalled();
    expect(peer.destroy).toHaveBeenCalledOnce();
    expect(getPeer()).toBeNull();
  });

  it('lets a new host supersede a published code without late-configuring the stale peer', async () => {
    const pendingTurn = deferred<Response>();
    mocks.fetchWithCapability.mockReturnValueOnce(pendingTurn.promise);
    const stalePeer = makePeer('SUPERSEDED-HOST', true);
    const currentPeer = makePeer('CURRENT-HOST', true);
    mocks.createTransportPeer.mockResolvedValueOnce(stalePeer).mockResolvedValueOnce(currentPeer);

    const staleSession = createHostSessionWithShortCode(1);
    await waitForTransportCalls(1);
    await expect(staleSession).resolves.toMatch(/^\d{6}$/);
    expect(stalePeer.setRtcConfiguration).not.toHaveBeenCalled();

    const currentSession = createHostSessionWithShortCode(1);
    await waitForTransportCalls(2);
    await expect(currentSession).resolves.toMatch(/^\d{6}$/);
    expect(currentPeer.setRtcConfiguration).not.toHaveBeenCalled();

    pendingTurn.resolve(
      Response.json({
        provider: 'test',
        iceServers: [{ urls: 'turn:turn.example.test:3478' }],
      }),
    );

    await vi.waitFor(() => expect(currentPeer.setRtcConfiguration).toHaveBeenCalledOnce());
    expect(mocks.fetchWithCapability).toHaveBeenCalledOnce();
    expect(stalePeer.setRtcConfiguration).not.toHaveBeenCalled();
    expect(stalePeer.destroy).toHaveBeenCalled();
  });

  it('fails safe if the exact published peer cannot release its deferred RTC gate', async () => {
    const pendingTurn = deferred<Response>();
    mocks.fetchWithCapability.mockReturnValueOnce(pendingTurn.promise);
    const peer = makePeer('BROKEN-LATE-SETTER', true);
    const setterError = new Error('RTC_CONFIGURATION_SET_FAILED');
    peer.setRtcConfiguration.mockImplementation(() => {
      throw setterError;
    });
    mocks.createTransportPeer.mockResolvedValueOnce(peer);
    const errors = vi.fn();
    bus.on('network:error', errors);

    await expect(createHostSessionWithShortCode(1)).resolves.toMatch(/^\d{6}$/);
    pendingTurn.resolve(
      Response.json({
        provider: 'test',
        iceServers: [{ urls: 'turn:turn.example.test:3478' }],
      }),
    );

    await vi.waitFor(() => expect(errors).toHaveBeenCalledWith(setterError));
    expect(peer.destroy).toHaveBeenCalledOnce();
    expect(getPeer()).toBeNull();
  });

  it('reuses one page-scoped TURN request after id-taken without configuring the stale peer', async () => {
    const pendingTurn = deferred<Response>();
    mocks.fetchWithCapability.mockReturnValueOnce(pendingTurn.promise);
    const takenPeer = makePeer('TAKEN-HOST', false);
    const acceptedPeer = makePeer('ACCEPTED-HOST', true);
    mocks.createTransportPeer.mockResolvedValueOnce(takenPeer).mockResolvedValueOnce(acceptedPeer);

    const session = createHostSessionWithShortCode(2);
    await waitForTransportCalls(1);
    takenPeer.fire('error', { type: 'id-taken', message: 'ID_TAKEN' });
    await waitForTransportCalls(2);
    await expect(session).resolves.toMatch(/^\d{6}$/);
    expect(acceptedPeer.setRtcConfiguration).not.toHaveBeenCalled();

    pendingTurn.resolve(
      Response.json({
        provider: 'test',
        iceServers: [{ urls: 'turn:turn.example.test:3478' }],
      }),
    );

    await vi.waitFor(() => expect(acceptedPeer.setRtcConfiguration).toHaveBeenCalledOnce());
    expect(mocks.fetchWithCapability).toHaveBeenCalledOnce();
    expect(takenPeer.setRtcConfiguration).not.toHaveBeenCalled();
    expect(takenPeer.destroy).toHaveBeenCalledOnce();
  });

  it('keeps PeerJS host creation TURN-first and does not request the Cloudflare RTC gate', async () => {
    mocks.getRuntimeTransportConfig.mockReturnValue({
      provider: 'peerjs' as const,
      peerJsServer: { host: 'peer.example.test' },
    });
    const pendingTurn = deferred<Response>();
    mocks.fetchWithCapability.mockReturnValueOnce(pendingTurn.promise);
    const peer = makePeer('PEERJS-HOST', true);
    mocks.createTransportPeer.mockResolvedValueOnce(peer);

    const session = createHostSessionWithShortCode(1);
    await Promise.resolve();
    expect(mocks.createTransportPeer).not.toHaveBeenCalled();

    pendingTurn.resolve(
      Response.json({
        provider: 'test',
        iceServers: [{ urls: 'turn:turn.example.test:3478' }],
      }),
    );
    await expect(session).resolves.toMatch(/^\d{6}$/);

    expect(mocks.createTransportPeer.mock.calls[0]?.[1]).toEqual(
      expect.objectContaining({
        provider: 'peerjs',
        config: expect.objectContaining({
          iceServers: expect.arrayContaining([
            expect.objectContaining({ urls: 'turn:turn.example.test:3478' }),
          ]),
        }),
      }),
    );
    expect(mocks.createTransportPeer.mock.calls[0]?.[1]).not.toHaveProperty(
      'deferRtcUntilConfigured',
    );
    expect(mocks.createTransportPeer.mock.calls[0]?.[1]).not.toHaveProperty('signalingFallbackUrl');
    expect(peer.setRtcConfiguration).not.toHaveBeenCalled();
  });

  it('keeps a Cloudflare guest TURN-first and never enables the host RTC gate', async () => {
    const pendingTurn = deferred<Response>();
    mocks.fetchWithCapability.mockReturnValueOnce(pendingTurn.promise);
    const peer = makePeer('CLOUDFLARE-GUEST', false);
    mocks.createTransportPeer.mockResolvedValueOnce(peer);
    setState('network.appRole', 'guest');

    joinSession('123456');
    await vi.waitFor(() => expect(mocks.fetchWithCapability).toHaveBeenCalledOnce());
    expect(mocks.createTransportPeer).not.toHaveBeenCalled();

    pendingTurn.resolve(
      Response.json({
        provider: 'test',
        iceServers: [{ urls: 'turn:turn.example.test:3478' }],
      }),
    );
    await waitForTransportCalls(1);

    expect(mocks.createTransportPeer.mock.calls[0]?.[0]).toBeNull();
    expect(mocks.createTransportPeer.mock.calls[0]?.[1]).toMatchObject({
      signalingFallbackUrl: 'wss://signal-alt.example.test/api/rooms',
    });
    expect(mocks.createTransportPeer.mock.calls[0]?.[1]).not.toHaveProperty(
      'deferRtcUntilConfigured',
    );
    expect(peer.setRtcConfiguration).not.toHaveBeenCalled();
    cancelPendingSessionSetup();
  });

  it('keeps an idle ordinary host on the in-place signaling recovery surface', async () => {
    vi.useFakeTimers();
    const peer = makePeer('STANDARD-HOST', true);
    mocks.createTransportPeer.mockResolvedValueOnce(peer);
    const sessionCode = await createHostSessionWithShortCode(1);
    setState('network.sessionCode', sessionCode);
    setState('setup.sessionStarted', true);

    expect(mocks.createTransportPeer).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({
        deferRtcUntilConfigured: true,
        config: expect.objectContaining({
          iceServers: expect.not.arrayContaining([
            expect.objectContaining({ urls: 'turn:turn.example.test:3478' }),
          ]),
        }),
      }),
    );
    await vi.waitFor(() =>
      expect(peer.setRtcConfiguration).toHaveBeenCalledWith(
        expect.objectContaining({
          iceServers: expect.arrayContaining([
            expect.objectContaining({ urls: 'turn:turn.example.test:3478' }),
          ]),
        }),
        expect.any(Number),
      ),
    );

    peer.fire('disconnected');
    expect(getState('network.signalingHealth').status).toBe('reconnecting');
    await vi.advanceTimersByTimeAsync(5_000);

    expect(getState('network.signalingHealth').status).toBe('reconnecting');
    expect(mocks.showDialog).not.toHaveBeenCalled();
    expect(mocks.showToast).not.toHaveBeenCalled();
  });

  async function hostOnTheInviteScreen(): Promise<{ peer: FiringPeer; code: string }> {
    vi.useFakeTimers();
    const peer = makePeer('INVITING-HOST', true);
    mocks.createTransportPeer.mockResolvedValueOnce(peer);
    const code = await createHostSessionWithShortCode(1);
    setState('network.sessionCode', code);
    expect(getState('setup.sessionStarted')).toBe(false);
    return { peer, code };
  }

  it('keeps the room of a host on the invite screen through a signaling loss', async () => {
    const { peer, code } = await hostOnTheInviteScreen();

    peer.fire('disconnected');
    await vi.advanceTimersByTimeAsync(7_000);
    expect(getState('network.signalingHealth').status).toBe('reconnecting');
    expect(peer.reconnect).toHaveBeenCalledTimes(3);
    peer.disconnected = false;
    peer.fire('open', peer.id);
    expect(getState('network.signalingHealth').status).toBe('recovered');
    await vi.advanceTimersByTimeAsync(60_000);

    expect(mocks.showDialog).not.toHaveBeenCalled();
    expect(mocks.scheduleDocumentReload).not.toHaveBeenCalled();
    expect(getState('network.sessionCode')).toBe(code);
    expect(getPeer()).toBe(peer);
  });

  it('gives the invite screen the same browser hints, retry and end as a started room', async () => {
    const { peer } = await hostOnTheInviteScreen();
    const markUnavailable = vi.fn(() => true);
    peer.markSignalingUnavailable = markUnavailable;
    window.dispatchEvent(new Event('offline'));
    expect(markUnavailable).toHaveBeenCalledOnce();

    peer.fire('disconnected');
    await vi.advanceTimersByTimeAsync(38_000);
    expect(getState('network.signalingHealth').status).toBe('exhausted');
    expect(peer.reconnect).toHaveBeenCalledTimes(5);
    window.dispatchEvent(new Event('online'));
    expect(peer.reconnect).toHaveBeenCalledTimes(6);
    await vi.advanceTimersByTimeAsync(37_000);
    expect(retryPeerSignalingConnection()).toBe(true);
    expect(peer.reconnect).toHaveBeenCalledTimes(11);

    cancelPendingSessionSetup();
    expect(getState('network.signalingHealth').status).toBe('healthy');
    await vi.advanceTimersByTimeAsync(300_000);
    expect(peer.reconnect).toHaveBeenCalledTimes(11);
    expect(mocks.showDialog).not.toHaveBeenCalled();
  });

  it('publishes bounded partial signaling recovery and briefly reports success', async () => {
    vi.useFakeTimers();
    const peer = makePeer('STANDARD-HOST', true);
    mocks.createTransportPeer.mockResolvedValueOnce(peer);
    await createHostSessionWithShortCode(1);
    setState('setup.sessionStarted', true);
    setState('network.connectedPeers', [
      {
        id: 'guest-1',
        slot: 1,
        label: 'Guest',
        joinOrder: 1,
        status: 'connected',
        isOp: false,
        preloadedQueueItemIds: new Set(),
        isDataTarget: true,
        connectionType: 'local',
        lastHeartbeat: Date.now(),
        conn: { open: true } as DataConnection,
      },
    ]);

    peer.fire('disconnected');
    expect(getState('network.signalingHealth')).toMatchObject({
      status: 'reconnecting',
      attempt: 1,
      maxAttempts: 5,
    });

    peer.disconnected = false;
    peer.fire('open', peer.id);
    expect(getState('network.signalingHealth').status).toBe('recovered');

    await vi.advanceTimersByTimeAsync(4_000);
    expect(getState('network.signalingHealth').status).toBe('healthy');
    expect(mocks.showDialog).not.toHaveBeenCalled();
  });

  it('keeps a host-only playing session active while signaling reconnects', async () => {
    vi.useFakeTimers();
    const peer = makePeer('STANDARD-HOST', true);
    mocks.createTransportPeer.mockResolvedValueOnce(peer);
    await createHostSessionWithShortCode(1);
    setState('setup.sessionStarted', true);
    setState('playback.activity', 'playing');

    peer.fire('disconnected');
    await vi.advanceTimersByTimeAsync(5_000);

    expect(getState('network.signalingHealth')).toMatchObject({
      status: 'reconnecting',
      maxAttempts: 5,
    });
    expect(mocks.showDialog).not.toHaveBeenCalled();
  });

  it.each([
    ['member', 'loading'],
    ['member', 'playing'],
    ['member', 'receiving-system-audio'],
    ['operator', 'loading'],
    ['operator', 'playing'],
    ['operator', 'receiving-system-audio'],
  ] as const)(
    'preserves a %s data channel during signaling loss while %s',
    async (role, activity) => {
      vi.useFakeTimers();
      const peer = makePeer('STANDARD-GUEST', true);
      mocks.createTransportPeer.mockResolvedValueOnce(peer);
      await createHostSessionWithShortCode(1);
      const hostConn = { open: true } as DataConnection;
      setState('setup.sessionStarted', true);
      setState('network.appRole', 'guest');
      setState('network.isOperator', role === 'operator');
      setState('network.hostConn', hostConn);
      setState('playback.activity', activity === 'loading' ? 'pending' : 'playing');
      setState('systemAudio.isReceiving', activity === 'receiving-system-audio');
      const stopMedia = vi.fn();
      const stopSystemAudio = vi.fn();
      bus.on('player:stop-all-media', stopMedia);
      bus.on('system-audio:force-stop', stopSystemAudio);

      peer.fire('disconnected');
      await vi.advanceTimersByTimeAsync(38_000);

      expect(getState('network.signalingHealth').status).toBe('exhausted');
      expect(getState('network.hostConn')).toBe(hostConn);
      expect(getState('playback.activity')).toBe(activity === 'loading' ? 'pending' : 'playing');
      expect(getState('systemAudio.isReceiving')).toBe(activity === 'receiving-system-audio');
      expect(stopMedia).not.toHaveBeenCalled();
      expect(stopSystemAudio).not.toHaveBeenCalled();
      expect(mocks.showDialog).not.toHaveBeenCalled();
    },
  );

  it('restarts exhausted host signaling on foreground return without an online event', async () => {
    vi.useFakeTimers();
    const peer = makePeer('STANDARD-HOST', true);
    mocks.createTransportPeer.mockResolvedValueOnce(peer);
    const sessionCode = await createHostSessionWithShortCode(1);
    setState('network.sessionCode', sessionCode);
    setState('setup.sessionStarted', true);
    setState('playback.activity', 'playing');
    const stopMedia = vi.fn();
    bus.on('player:stop-all-media', stopMedia);

    peer.fire('disconnected');
    await vi.advanceTimersByTimeAsync(38_000);
    expect(peer.reconnect).toHaveBeenCalledTimes(5);
    expect(getState('network.signalingHealth').status).toBe('exhausted');

    recoverPeerAfterBackground(60_000);
    expect(peer.reconnect).toHaveBeenCalledTimes(6);
    expect(getState('network.signalingHealth').status).toBe('reconnecting');
    expect(getState('network.sessionCode')).toBe(sessionCode);
    expect(getState('playback.activity')).toBe('playing');
    expect(stopMedia).not.toHaveBeenCalled();
    expect(peer.destroy).not.toHaveBeenCalled();

    // A second hint must not reset the already active bounded retry flight.
    recoverPeerAfterBackground(60_000);
    expect(peer.reconnect).toHaveBeenCalledTimes(6);
    await vi.advanceTimersByTimeAsync(38_000);
    expect(peer.reconnect).toHaveBeenCalledTimes(10);
    expect(getState('network.signalingHealth').status).toBe('exhausted');

    for (const hiddenMs of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
      recoverPeerAfterBackground(hiddenMs);
    }
    expect(peer.reconnect).toHaveBeenCalledTimes(10);
    setState('setup.sessionStarted', false);
    setState('network.sessionCode', '');
    recoverPeerAfterBackground(60_000);
    expect(peer.reconnect).toHaveBeenCalledTimes(10);
    expect(mocks.showDialog).not.toHaveBeenCalled();
  });

  it('cancels pending retry and grace on room expiry without stopping surviving guest playback', async () => {
    vi.useFakeTimers();
    const peer = makePeer('EXPIRED-GUEST', true);
    let expired = false;
    peer.getSignalingRecoveryBlockReason = () => (expired ? 'room-expired' : null);
    peer.recoverAfterBackground.mockReturnValue({ status: 'monitoring' });
    mocks.createTransportPeer.mockResolvedValueOnce(peer);
    await createHostSessionWithShortCode(1);
    setState('setup.sessionStarted', true);
    setState('network.appRole', 'guest');
    const hostConn = { open: true, close: vi.fn() } as unknown as DataConnection;
    setState('network.hostConn', hostConn);
    setState('playback.activity', 'playing');
    setState('systemAudio.isReceiving', true);
    const stopMedia = vi.fn();
    const stopSystemAudio = vi.fn();
    bus.on('player:stop-all-media', stopMedia);
    bus.on('system-audio:force-stop', stopSystemAudio);

    peer.fire('disconnected');
    await vi.advanceTimersByTimeAsync(1_000);
    expect(peer.reconnect).toHaveBeenCalledOnce();
    expect(getManagedTimer('peer-signaling-reconnect')).not.toBeNull();
    expect(getManagedTimer('peer-disconnect-grace')).not.toBeNull();
    expired = true;
    peer.fire('signaling-recovery-blocked');

    expect(getState('network.signalingHealth').status).toBe('expired');
    expect(getManagedTimer('peer-signaling-reconnect')).toBeNull();
    expect(getManagedTimer('peer-disconnect-grace')).toBeNull();
    expect(retryPeerSignalingConnection()).toBe(false);
    recoverPeerAfterBackground(60_000);
    peer.fire('open');
    peer.fire('disconnected');
    window.dispatchEvent(new Event('online'));
    await vi.advanceTimersByTimeAsync(60_000);

    expect(peer.reconnect).toHaveBeenCalledOnce();
    expect(getState('network.signalingHealth').status).toBe('expired');
    expect(getManagedTimer('peer-disconnect-grace')).toBeNull();
    expect(getState('network.hostConn')).toBe(hostConn);
    expect(getState('playback.activity')).toBe('playing');
    expect(getState('systemAudio.isReceiving')).toBe(true);
    expect(hostConn.close).not.toHaveBeenCalled();
    expect(peer.destroy).not.toHaveBeenCalled();
    expect(stopMedia).not.toHaveBeenCalled();
    expect(stopSystemAudio).not.toHaveBeenCalled();
    expect(mocks.showDialog).not.toHaveBeenCalled();
  });

  it('keeps an expired admission stopped across peer events and background recovery, and ignores a stale predecessor event', async () => {
    vi.useFakeTimers();
    const peer = makePeer('EXPIRED-HOST', true);
    mocks.createTransportPeer.mockResolvedValueOnce(peer);
    await createHostSessionWithShortCode(1);
    setState('setup.sessionStarted', true);
    peer.getSignalingRecoveryBlockReason = () => 'room-expired';
    peer.fire('signaling-recovery-blocked');
    peer.fire('disconnected');
    // These browser hints return before their expiry check here: no active
    // Standard coordinator is set (network.sessionCode is empty). The real
    // provider never reports expiry for a host either (it returns null while
    // it owns a host room), so the host-only expiry checks in peer.ts's
    // online/offline handlers are defensive and not exercised by this test.
    window.dispatchEvent(new Event('online'));
    window.dispatchEvent(new Event('offline'));
    recoverPeerAfterBackground(60_000);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(peer.reconnect).not.toHaveBeenCalled();
    expect(getState('network.signalingHealth').status).toBe('expired');

    const replacement = makePeer('FRESH-HOST', true);
    mocks.createTransportPeer.mockResolvedValueOnce(replacement);
    await createHostSessionWithShortCode(1);
    peer.fire('signaling-recovery-blocked');
    expect(getState('network.signalingHealth').status).toBe('healthy');
    replacement.fire('disconnected');
    await vi.advanceTimersByTimeAsync(1_000);
    expect(replacement.reconnect).toHaveBeenCalledOnce();
  });

  it('re-evaluates a signaling-loss check that skipped a stale-open guest connection', async () => {
    const stopMedia = vi.fn();
    const stopSystemAudio = vi.fn();
    bus.on('player:stop-all-media', stopMedia);
    bus.on('system-audio:force-stop', stopSystemAudio);
    vi.useFakeTimers();
    const peer = makePeer('STANDARD-GUEST', true);
    peer.recoverAfterBackground.mockReturnValue({ status: 'monitoring' });
    mocks.createTransportPeer.mockResolvedValueOnce(peer);
    await createHostSessionWithShortCode(1);
    setState('setup.sessionStarted', true);
    setState('network.appRole', 'guest');
    setState('network.hostConn', { open: true } as DataConnection);

    peer.fire('disconnected');
    await vi.advanceTimersByTimeAsync(5_000);
    expect(mocks.showDialog).not.toHaveBeenCalled();
    expect(stopMedia).not.toHaveBeenCalled();
    expect(stopSystemAudio).not.toHaveBeenCalled();

    expect(recoverPeerAfterBackground(60_000)).toEqual({ status: 'monitoring' });
    expect(peer.recoverAfterBackground).toHaveBeenCalledWith(60_000);
    setState('network.hostConn', null);
    await vi.advanceTimersByTimeAsync(5_000);

    expect(mocks.showDialog).toHaveBeenCalledOnce();
    expect(stopMedia).toHaveBeenCalledWith({ cancelInFlight: true, clearBuffer: true });
    expect(stopSystemAudio).toHaveBeenCalledOnce();
  });

  it('cancels the generic signaling-loss dialog when foreground recovery closes the guest RTC', async () => {
    vi.useFakeTimers();
    const peer = makePeer('STANDARD-GUEST', true);
    peer.recoverAfterBackground.mockReturnValue({ status: 'stale-connection-closed' });
    mocks.createTransportPeer.mockResolvedValueOnce(peer);
    await createHostSessionWithShortCode(1);
    setState('setup.sessionStarted', true);
    setState('network.appRole', 'guest');
    setState('network.hostConn', { open: true } as DataConnection);

    peer.fire('disconnected');
    expect(recoverPeerAfterBackground(60_000)).toEqual({
      status: 'stale-connection-closed',
    });
    setState('network.hostConn', null);
    await vi.advanceTimersByTimeAsync(5_000);

    expect(mocks.showDialog).not.toHaveBeenCalled();
  });

  it('publishes exhaustion after the fifth unsuccessful signaling attempt', async () => {
    vi.useFakeTimers();
    const peer = makePeer('STANDARD-HOST', true);
    mocks.createTransportPeer.mockResolvedValueOnce(peer);
    await createHostSessionWithShortCode(1);
    setState('setup.sessionStarted', true);
    setState('network.connectedPeers', [
      {
        id: 'guest-1',
        slot: 1,
        label: 'Guest',
        joinOrder: 1,
        status: 'connected',
        isOp: false,
        preloadedQueueItemIds: new Set(),
        isDataTarget: true,
        connectionType: 'local',
        lastHeartbeat: Date.now(),
        conn: { open: true } as DataConnection,
      },
    ]);

    peer.fire('disconnected');
    await vi.advanceTimersByTimeAsync(38_000);

    expect(peer.reconnect).toHaveBeenCalledTimes(5);
    expect(getState('network.signalingHealth')).toEqual({
      status: 'exhausted',
      attempt: 0,
      maxAttempts: 5,
    });
    expect(mocks.showDialog).not.toHaveBeenCalled();
  });

  it('never reports exhaustion while the last signaling attempt can still succeed', async () => {
    const { peer } = await playingStandardHostRecordingReconnects();
    const statuses: string[] = [];
    bus.on('state:network.signalingHealth', () =>
      statuses.push(getState('network.signalingHealth').status),
    );

    peer.fire('disconnected');
    await vi.advanceTimersByTimeAsync(30_000);
    expect(peer.reconnect).toHaveBeenCalledTimes(5);
    await vi.advanceTimersByTimeAsync(7_000);
    peer.disconnected = false;
    peer.fire('open', peer.id);
    await vi.advanceTimersByTimeAsync(60_000);

    expect(statuses).not.toContain('exhausted');
    expect(statuses.slice(-2)).toEqual(['recovered', 'healthy']);
    expect(peer.reconnect).toHaveBeenCalledTimes(5);
  });

  async function playingStandardHostRecordingReconnects(): Promise<{
    peer: FiringPeer;
    reconnectTimes: number[];
  }> {
    vi.useFakeTimers();
    const peer = makePeer('STANDARD-HOST', true);
    mocks.createTransportPeer.mockResolvedValueOnce(peer);
    setState('network.sessionCode', await createHostSessionWithShortCode(1));
    setState('setup.sessionStarted', true);
    setState('playback.activity', 'playing');
    const reconnectTimes: number[] = [];
    peer.reconnect.mockImplementation(() => reconnectTimes.push(Date.now()));
    return { peer, reconnectTimes };
  }

  it('reconnects signaling 1, 3, 7, 15 and 30 s after a drop, then publishes exhaustion once the last one ran out', async () => {
    const { peer, reconnectTimes } = await playingStandardHostRecordingReconnects();
    const start = Date.now();

    peer.fire('disconnected');
    expect(getState('network.signalingHealth')).toEqual({
      status: 'reconnecting',
      attempt: 1,
      maxAttempts: 5,
    });
    const attempts: number[] = [];
    for (const step of [1_000, 2_000, 4_000, 8_000]) {
      await vi.advanceTimersByTimeAsync(step);
      attempts.push(getState('network.signalingHealth').attempt);
    }
    await vi.advanceTimersByTimeAsync(14_999);
    expect(getState('network.signalingHealth').status).toBe('reconnecting');
    await vi.advanceTimersByTimeAsync(1);

    expect(reconnectTimes.map((time) => time - start)).toEqual([
      1_000, 3_000, 7_000, 15_000, 30_000,
    ]);
    expect(attempts).toEqual([2, 3, 4, 5]);
    await vi.advanceTimersByTimeAsync(7_999);
    expect(getState('network.signalingHealth').status).toBe('reconnecting');
    await vi.advanceTimersByTimeAsync(1);
    expect(getState('network.signalingHealth')).toEqual({
      status: 'exhausted',
      attempt: 0,
      maxAttempts: 5,
    });
  });

  it('keeps trying quietly every 30 to 60 s after exhaustion until the host is admitted', async () => {
    const { peer, reconnectTimes } = await playingStandardHostRecordingReconnects();
    const errors = vi.fn();
    bus.on('network:error', errors);
    peer.fire('disconnected');
    await vi.advanceTimersByTimeAsync(38_000);
    const statuses: string[] = [];
    bus.on('state:network.signalingHealth', () =>
      statuses.push(getState('network.signalingHealth').status),
    );
    reconnectTimes.splice(0);
    const exhaustedAt = Date.now();

    const random = vi.spyOn(Math, 'random').mockReturnValue(0);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(reconnectTimes.map((time) => time - exhaustedAt)).toEqual([]);
    random.mockReturnValue(1);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(reconnectTimes).toHaveLength(1);
    peer.fire('error', Object.assign(new Error('SERVICE_MAINTENANCE'), { type: 'network' }));
    await vi.advanceTimersByTimeAsync(600_000);
    random.mockRestore();
    expect(reconnectTimes.length).toBeGreaterThanOrEqual(10);
    expect(statuses).toEqual([]);
    expect(errors).not.toHaveBeenCalled();
    expect(mocks.showDialog).not.toHaveBeenCalled();
    expect(mocks.showToast).not.toHaveBeenCalled();

    peer.disconnected = false;
    peer.fire('open', peer.id);
    expect(statuses).toEqual(['recovered']);
    const settled = reconnectTimes.length;
    await vi.advanceTimersByTimeAsync(600_000);
    expect(reconnectTimes).toHaveLength(settled);
    expect(getManagedTimer('peer-signaling-reconnect')).toBeNull();
  });

  it.each(['id-taken', 'app-update-required'])(
    'stops the quiet retries once the server refuses them with %s, until someone asks again',
    async (type) => {
      const { peer, reconnectTimes } = await playingStandardHostRecordingReconnects();
      peer.fire('disconnected');
      await vi.advanceTimersByTimeAsync(100_000);
      peer.fire('error', Object.assign(new Error('REFUSED'), { type }));
      reconnectTimes.splice(0);
      await vi.advanceTimersByTimeAsync(300_000);
      expect(reconnectTimes).toEqual([]);
      expect(getState('network.signalingHealth').status).toBe('exhausted');

      expect(retryPeerSignalingConnection()).toBe(true);
      expect(reconnectTimes).toHaveLength(1);
      await vi.advanceTimersByTimeAsync(37_000 + 60_000);
      expect(reconnectTimes.length).toBeGreaterThan(5);
    },
  );

  it('ends the quiet retries with the session', async () => {
    const { peer } = await playingStandardHostRecordingReconnects();
    peer.fire('disconnected');
    await vi.advanceTimersByTimeAsync(38_000);
    expect(getManagedTimer('peer-signaling-reconnect')).not.toBeNull();
    leaveSession();
    await vi.advanceTimersByTimeAsync(300_000);
    expect(peer.reconnect).toHaveBeenCalledTimes(5);
  });

  async function exhaustedStandardGuest(): Promise<{ peer: FiringPeer; hostConn: DataConnection }> {
    vi.useFakeTimers();
    const peer = makePeer('STANDARD-GUEST', true);
    mocks.createTransportPeer.mockResolvedValueOnce(peer);
    await createHostSessionWithShortCode(1);
    const hostConn = { open: true, close: vi.fn() } as unknown as DataConnection;
    setState('setup.sessionStarted', true);
    setState('network.appRole', 'guest');
    setState('network.hostConn', hostConn);
    peer.fire('disconnected');
    await vi.advanceTimersByTimeAsync(38_000);
    expect(peer.reconnect).toHaveBeenCalledTimes(5);
    expect(getState('network.signalingHealth').status).toBe('exhausted');
    return { peer, hostConn };
  }

  it.each([
    ['an online event', () => window.dispatchEvent(new Event('online'))],
    ['a foreground return', () => recoverPeerAfterBackground(1_000)],
  ])('brings an exhausted guest back within 3 s of %s', async (_name, hint) => {
    const { peer } = await exhaustedStandardGuest();
    hint();
    expect(peer.reconnect).toHaveBeenCalledTimes(5);
    await vi.advanceTimersByTimeAsync(3_000);
    expect(peer.reconnect).toHaveBeenCalledTimes(6);
    expect(getState('network.signalingHealth').status).toBe('exhausted');
    await vi.advanceTimersByTimeAsync(60_000);
    expect(peer.reconnect.mock.calls.length).toBeGreaterThan(6);
  });

  it('does not revive a guest whose host connection ended', async () => {
    const { peer, hostConn } = await exhaustedStandardGuest();
    (hostConn as { open: boolean }).open = false;
    window.dispatchEvent(new Event('online'));
    recoverPeerAfterBackground(60_000);
    await vi.advanceTimersByTimeAsync(300_000);
    expect(peer.reconnect).toHaveBeenCalledTimes(5);
  });

  it.each([
    ['a manual retry', () => expect(retryPeerSignalingConnection()).toBe(true)],
    ['an online event', () => window.dispatchEvent(new Event('online'))],
    ['a foreground return', () => recoverPeerAfterBackground(60_000)],
  ])('restarts exhausted host signaling at attempt 1 after %s', async (_name, hint) => {
    const { peer, reconnectTimes } = await playingStandardHostRecordingReconnects();
    peer.fire('disconnected');
    await vi.advanceTimersByTimeAsync(38_000);
    expect(getState('network.signalingHealth').status).toBe('exhausted');
    reconnectTimes.length = 0;
    const restart = Date.now();

    hint();
    // The hint itself is attempt 1; the second attempt is already scheduled.
    expect(getState('network.signalingHealth')).toEqual({
      status: 'reconnecting',
      attempt: 2,
      maxAttempts: 5,
    });
    await vi.advanceTimersByTimeAsync(36_999);
    expect(getState('network.signalingHealth').status).toBe('reconnecting');
    await vi.advanceTimersByTimeAsync(1);

    expect(reconnectTimes.map((time) => time - restart)).toEqual([0, 2_000, 6_000, 14_000, 29_000]);
    expect(getState('network.signalingHealth').status).toBe('exhausted');
    expect(peer.destroy).not.toHaveBeenCalled();
    expect(mocks.showDialog).not.toHaveBeenCalled();
  });

  it('keeps ordinary-room signaling reconnect independent of the PRO ticket hook', async () => {
    const peer = makePeer('STANDARD-HOST', true);
    mocks.createTransportPeer.mockResolvedValueOnce(peer);
    const prepareFreshTicket = vi.fn(async () => true);
    registerProRoomSignalingReconnectHandler(prepareFreshTicket);
    await createHostSessionWithShortCode(1);
    vi.useFakeTimers();

    peer.fire('disconnected');
    await vi.advanceTimersByTimeAsync(1_000);

    expect(peer.reconnect).toHaveBeenCalledOnce();
    expect(prepareFreshTicket).not.toHaveBeenCalled();
  });

  it('surfaces a guest peer initialization error exactly once', async () => {
    const pendingPeer = makePeer('GUEST-INIT', false);
    const errors = vi.fn();
    bus.on('network:error', errors);
    setState('network.appRole', 'guest');
    mocks.createTransportPeer.mockResolvedValueOnce(pendingPeer);

    joinSession('HOST01');
    await waitForTransportCalls(1);
    await vi.waitFor(() => expect(getPeer()).toBe(pendingPeer));

    pendingPeer.fire('error', {
      type: 'socket-error',
      message: 'SIGNALING_START_FAILED',
    });

    await vi.waitFor(() => expect(errors).toHaveBeenCalledTimes(1));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(errors).toHaveBeenCalledTimes(1);
    expect(errors.mock.calls[0][0]).toMatchObject({
      type: 'socket-error',
      message: 'SIGNALING_START_FAILED',
    });
    expect(getState('network.isConnecting')).toBe(false);
    expect(pendingPeer.destroy).toHaveBeenCalledOnce();
  });

  it('tells one reason when the signaling server knows no such room', async () => {
    vi.useFakeTimers();
    const peer = makePeer('GUEST-A', true);
    const conn = { open: false, on: vi.fn(), off: vi.fn(), close: vi.fn() };
    peer.connect = vi.fn(() => conn) as unknown as FiringPeer['connect'];
    mocks.createTransportPeer.mockResolvedValueOnce(peer);
    const errors = vi.fn();
    bus.on('network:error', errors);
    setState('network.appRole', 'guest');

    joinSession('HOST01');
    await vi.advanceTimersByTimeAsync(1_000);
    expect(peer.connect).toHaveBeenCalledOnce();
    // PeerJS reports it on the peer, not on the connection that waits.
    const unknownRoom = Object.assign(new Error('no peer'), { type: 'peer-unavailable' });
    peer.fire('error', unknownRoom);
    await vi.advanceTimersByTimeAsync(60_000);

    expect(errors).toHaveBeenCalledExactlyOnceWith(unknownRoom);
    expect(conn.close).toHaveBeenCalledExactlyOnceWith('transport-error');
  });

  it('settles peer-open immediately when setup cancellation clears its timeout', async () => {
    const pendingPeer = makePeer('HOST-A', false);
    mocks.createTransportPeer.mockResolvedValueOnce(pendingPeer);

    const init = createHostSessionWithShortCode(1);
    await waitForTransportCalls(1);
    await vi.waitFor(() => expect(getPeer()).toBe(pendingPeer));

    claimGuestDirectSystemAudioRoute();
    cancelPendingSessionSetup();

    await expect(init).rejects.toThrow('NETWORK_INIT_CANCELLED');
    expect(pendingPeer.destroy).toHaveBeenCalled();
    expect(getPeer()).toBeNull();
    expect(getGuestSystemAudioShareRoute()).toBe('unselected');
  });

  it('invalidates a pending peer-open when the session is left', async () => {
    const pendingPeer = makePeer('HOST-LEAVE', false);
    mocks.createTransportPeer.mockResolvedValueOnce(pendingPeer);

    const init = createHostSessionWithShortCode(1);
    await waitForTransportCalls(1);
    await vi.waitFor(() => expect(getPeer()).toBe(pendingPeer));

    claimGuestDirectSystemAudioRoute();
    leaveSession();

    await expect(init).rejects.toThrow('NETWORK_INIT_CANCELLED');
    expect(pendingPeer.destroy).toHaveBeenCalled();
    expect(getPeer()).toBeNull();
    expect(getState('network.appRole')).toBe('idle');
    expect(getGuestSystemAudioShareRoute()).toBe('unselected');
  });

  it('lets a new host init supersede an older peer-open without an explicit cancel', async () => {
    const peerA = makePeer('HOST-A', false);
    const peerB = makePeer('HOST-B', true);
    mocks.createTransportPeer.mockResolvedValueOnce(peerA).mockResolvedValueOnce(peerB);

    const initA = createHostSessionWithShortCode(1);
    const initAResult = initA.catch((error: unknown) => error);
    await waitForTransportCalls(1);
    await vi.waitFor(() => expect(getPeer()).toBe(peerA));

    const initB = createHostSessionWithShortCode(1);
    await waitForTransportCalls(2);

    await expect(initAResult).resolves.toMatchObject({ message: 'NETWORK_INIT_CANCELLED' });
    await expect(initB).resolves.toMatch(/^\d{6}$/);
    expect(peerA.destroy).toHaveBeenCalled();
    expect(getPeer()).toBe(peerB);
    expect(getState('network.myId')).toBe('HOST-B');
  });

  it('does not let an old peer reconnect timer act on its replacement', async () => {
    vi.useFakeTimers();
    const peerA = makePeer('HOST-A', true);
    const peerB = makePeer('HOST-B', true);
    mocks.createTransportPeer.mockResolvedValueOnce(peerA).mockResolvedValueOnce(peerB);

    const firstCode = await createHostSessionWithShortCode(1);
    setState('network.sessionCode', firstCode);
    setState('setup.sessionStarted', true);
    peerA.fire('disconnected');

    await createHostSessionWithShortCode(1);
    setState('network.sessionCode', '654321');
    setState('setup.sessionStarted', true);
    peerB.disconnected = true;
    await vi.advanceTimersByTimeAsync(1_000);

    expect(getPeer()).toBe(peerB);
    expect(peerA.reconnect).not.toHaveBeenCalled();
    expect(peerB.reconnect).not.toHaveBeenCalled();
  });

  it('does not let an old peer grace timer evaluate its replacement', async () => {
    vi.useFakeTimers();
    const peerA = makePeer('HOST-A', true);
    const peerB = makePeer('HOST-B', true);
    mocks.createTransportPeer.mockResolvedValueOnce(peerA).mockResolvedValueOnce(peerB);

    const firstCode = await createHostSessionWithShortCode(1);
    setState('network.sessionCode', firstCode);
    setState('setup.sessionStarted', true);
    peerA.fire('disconnected');

    await createHostSessionWithShortCode(1);
    setState('network.sessionCode', '654321');
    setState('setup.sessionStarted', true);

    // Let A's reconnect timer expire while B is healthy, then disconnect only
    // B before A's grace period expires. A's grace must not evaluate B.
    await vi.advanceTimersByTimeAsync(1_000);
    peerB.disconnected = true;
    setState('network.appRole', 'guest');
    setState('network.hostConn', null);
    await vi.advanceTimersByTimeAsync(4_000);

    expect(getPeer()).toBe(peerB);
    expect(mocks.showDialog).not.toHaveBeenCalled();
  });

  it.each([true, false])(
    'preserves a replacement peer retry budget when the old PRO ticket settles to %s',
    async (ticketReady) => {
      vi.useFakeTimers();
      const peerA = makePeer('PRO-A', true);
      const peerB = makePeer('STANDARD-B', true);
      const oldTicket = deferred<boolean>();
      const prepareFreshTicket = vi.fn(() => oldTicket.promise);
      registerProRoomSignalingReconnectHandler(prepareFreshTicket);
      mocks.createTransportPeer.mockResolvedValueOnce(peerA).mockResolvedValueOnce(peerB);

      await createHostSessionWithShortCode(1);
      setState('network.sessionCode', '000001');
      setState('setup.sessionStarted', true);
      peerA.fire('disconnected');
      await vi.advanceTimersByTimeAsync(1_000);
      expect(prepareFreshTicket).toHaveBeenCalledOnce();

      // Leave while the old credential request is in flight, then start a new
      // room whose independent reconnect flight has already consumed one try.
      leaveSession();
      setState('network.appRole', 'host');
      const newCode = await createHostSessionWithShortCode(1);
      setState('network.sessionCode', newCode);
      setState('setup.sessionStarted', true);
      peerB.fire('disconnected');
      await vi.advanceTimersByTimeAsync(1_000);
      expect(peerB.reconnect).toHaveBeenCalledOnce();
      expect(getState('network.signalingHealth').attempt).toBe(2);

      oldTicket.resolve(ticketReady);
      await vi.advanceTimersByTimeAsync(2_000);

      expect(getPeer()).toBe(peerB);
      expect(peerA.reconnect).not.toHaveBeenCalled();
      expect(peerB.reconnect).toHaveBeenCalledTimes(2);
      expect(getState('network.signalingHealth').attempt).toBe(3);
      await vi.advanceTimersByTimeAsync(27_000);
      expect(peerB.reconnect).toHaveBeenCalledTimes(5);
      await vi.advanceTimersByTimeAsync(8_000);
      expect(getState('network.signalingHealth').status).toBe('exhausted');
    },
  );

  it('does not let host A publish after cancellation and host B succeeds', async () => {
    const lateA = deferred<PeerInstance>();
    const peerA = makePeer('HOST-A', true);
    const peerB = makePeer('HOST-B', true);
    const ready = vi.fn();
    bus.on('network:peer-ready', ready);
    mocks.createTransportPeer
      .mockImplementationOnce(() => lateA.promise)
      .mockResolvedValueOnce(peerB);

    const initA = createHostSessionWithShortCode(1);
    await waitForTransportCalls(1);

    cancelPendingSessionSetup();
    setState('network.appRole', 'host');
    const initB = createHostSessionWithShortCode(1);
    await waitForTransportCalls(2);
    await expect(initB).resolves.toMatch(/^\d{6}$/);

    lateA.resolve(peerA);
    await expect(initA).rejects.toThrow('NETWORK_INIT_CANCELLED');

    expect(peerA.destroy).toHaveBeenCalledOnce();
    expect(getPeer()).toBe(peerB);
    expect(getState('network.myId')).toBe('HOST-B');
    expect(ready).toHaveBeenCalledTimes(1);
    expect(ready).toHaveBeenCalledWith('HOST-B');
  });
});

describe('lost-session dialog', () => {
  async function loseGuestSession(action: string, code = '123456'): Promise<void> {
    vi.useFakeTimers();
    mocks.showDialog.mockResolvedValueOnce({ action });
    const peer = makePeer('STANDARD-GUEST', true);
    mocks.createTransportPeer.mockResolvedValueOnce(peer);
    await createHostSessionWithShortCode(1);
    setState('setup.sessionStarted', true);
    setState('network.appRole', 'guest');
    setState('network.lastJoinCode', code);
    setState('network.hostConn', null);

    peer.fire('disconnected');
    await vi.advanceTimersByTimeAsync(5_000);
    expect(mocks.showDialog).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(0);
  }

  it('offers Go back on the left of Restart', async () => {
    await loseGuestSession('superseded');

    expect(mocks.showDialog).toHaveBeenCalledWith(
      expect.objectContaining({
        title: t('network.disconnected'),
        buttonText: t('dialog.session_lost_btn'),
        secondaryText: t('dialog.go_back'),
      }),
    );
    expect(mocks.scheduleDocumentReload).not.toHaveBeenCalled();
    expect(mocks.returnToRoomStart).not.toHaveBeenCalled();
  });

  // Owner decision (2026-10-29, item 8): the body says what Restart does.
  // A guest with a room code goes back to that room's start screen and joins
  // it again; anyone else reloads into a new session. The same predicate
  // picks the body and the action, so the two never disagree.
  it('tells a guest with a room code that Restart joins this room again', async () => {
    await loseGuestSession('superseded', '123456');

    expect(mocks.showDialog).toHaveBeenCalledWith(
      expect.objectContaining({ message: t('dialog.session_lost_guest_msg') }),
    );
  });

  it.each(['', '12345', '../x'])(
    'keeps the new-session body for a guest whose code %j cannot return to a room',
    async (code) => {
      await loseGuestSession('superseded', code);

      expect(mocks.showDialog).toHaveBeenCalledWith(
        expect.objectContaining({ message: t('dialog.session_lost_msg') }),
      );
    },
  );

  it('keeps the new-session body for a host, whose Restart reloads', async () => {
    vi.useFakeTimers();
    mocks.showDialog.mockResolvedValueOnce({ action: 'ok' });
    const peer = makePeer('STANDARD-HOST', true);
    mocks.createTransportPeer.mockResolvedValueOnce(peer);
    await createHostSessionWithShortCode(1);
    setState('setup.sessionStarted', true);
    setState('network.appRole', 'host');
    // A host without a room code cannot recover signaling in place.
    setState('network.sessionCode', '');
    // A host never returns to a room's start screen, even with a code it joined before.
    setState('network.lastJoinCode', '123456');
    setState('network.connectedPeers', []);

    peer.fire('disconnected');
    await vi.advanceTimersByTimeAsync(5_000);
    await vi.advanceTimersByTimeAsync(0);

    expect(mocks.showDialog).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ message: t('dialog.session_lost_msg') }),
    );
    expect(mocks.returnToRoomStart).toHaveBeenCalledExactlyOnceWith('', expect.anything());
    expect(mocks.scheduleDocumentReload).toHaveBeenCalledExactlyOnceWith(
      t('dialog.refreshing_session'),
    );
  });

  it.each(['secondary', 'back'])(
    'leaves for the home screen when it closes as %s',
    async (action) => {
      rememberJoinedRoom('123456');
      await loseGuestSession(action);

      expect(readJoinedRoom()).toBe('');
      expect(mocks.scheduleDocumentReload).toHaveBeenCalledExactlyOnceWith(
        t('dialog.leaving_session'),
      );
      expect(mocks.returnToRoomStart).not.toHaveBeenCalled();
    },
  );

  it("returns a guest to its room's start screen on Restart", async () => {
    await loseGuestSession('ok', '123456');

    expect(mocks.returnToRoomStart).toHaveBeenCalledExactlyOnceWith(
      '123456',
      expect.objectContaining({ message: t('dialog.refreshing_session'), reconnect: true }),
    );
    expect(mocks.scheduleDocumentReload).not.toHaveBeenCalled();
  });

  it('reloads into a new session on Restart when the guest has no room code', async () => {
    await loseGuestSession('ok', '');

    expect(mocks.scheduleDocumentReload).toHaveBeenCalledExactlyOnceWith(
      t('dialog.refreshing_session'),
    );
  });
});
