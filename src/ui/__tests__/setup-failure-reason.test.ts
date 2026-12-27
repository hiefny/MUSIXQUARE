/** @vitest-environment jsdom */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createLazyFeatureLoadError } from '../../core/lazy-feature-failure.ts';
import { ProRoomApiError } from '../../pro-room/api-error.ts';
import { setupFailureReason } from '../setup-failure-reason.ts';

const typed = (type: string) => Object.assign(new Error('From the server'), { type });
const answer = (status: number | null) => Object.assign(new Event('error'), { status });

afterEach(() => vi.restoreAllMocks());

describe('the reason of a failed join or creation', () => {
  it.each([
    [typed('peer-unavailable'), 'room-not-found'],
    [typed('room-full'), 'room-full'],
    [typed('room-password-rate-limited'), 'rate-limited'],
    [typed('network'), 'server-unavailable'],
    [typed('server-error'), 'server-unavailable'],
    [typed('a type of tomorrow'), 'unknown'],
    [new Error('HOST_UNREACHABLE'), 'host-unreachable'],
    [Object.assign(new Error('HOST_AWAY'), { type: 'peer-unavailable' }), 'host-unreachable'],
    [new Error('PEER_OPEN_TIMEOUT'), 'server-unavailable'],
    [answer(null), 'server-unavailable'],
    [answer(503), 'server-unavailable'],
    [answer(429), 'rate-limited'],
    [new ProRoomApiError('ROOM_NOT_FOUND', 404), 'room-not-found'],
    [new ProRoomApiError('ROOM_FULL', 409), 'room-full'],
    [new ProRoomApiError('RATE_LIMITED', 429, 60), 'rate-limited'],
    [new ProRoomApiError('NETWORK_ERROR'), 'server-unavailable'],
    [new ProRoomApiError('SERVICE_MAINTENANCE', 503), 'server-unavailable'],
    [new ProRoomApiError('PIN_REQUIRED', 401), 'unknown'],
    [new Error('PRO_SIGNALING_START_FAILED'), 'server-unavailable'],
    [createLazyFeatureLoadError('room-session', new Error('gone')), 'reload-required'],
    [
      new Error('NETWORK_INIT_FAILED', {
        cause: createLazyFeatureLoadError('room-session', new Error('gone')),
      }),
      'reload-required',
    ],
    ['a text', 'unknown'],
    [undefined, 'unknown'],
  ])('names %s as %s', (error, reason) => {
    expect(setupFailureReason(error)).toBe(reason);
  });

  it('names the network when this device reports none and no server answered', () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    for (const error of [
      typed('network'),
      answer(null),
      new Error('HOST_UNREACHABLE'),
      new ProRoomApiError('NETWORK_ERROR'),
    ])
      expect(setupFailureReason(error)).toBe('network-unavailable');
    expect(setupFailureReason(typed('peer-unavailable'))).toBe('room-not-found');
    expect(setupFailureReason(new ProRoomApiError('ROOM_FULL', 409))).toBe('room-full');
  });
});
