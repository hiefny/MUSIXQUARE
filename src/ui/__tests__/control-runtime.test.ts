/** @vitest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { configureSystemAudioCaptureActivityProbe } from '../../audio/system-audio-policy.ts';
import { MSG, PLAYBACK_STATE } from '../../core/constants.ts';
import { bus } from '../../core/events.ts';
import { getState, resetState, setState } from '../../core/state.ts';
import { clearAllManagedTimers } from '../../core/timers.ts';
import * as peer from '../../network/peer.ts';
import { setPlaybackFilePlaying, setPlaybackSystemAudioPlaying } from '../../player/ownership.ts';
import { initPlaylist } from '../../player/playlist.ts';
import type { DataConnection, PlaylistItem } from '../../types/index.ts';
import { runBrowserCommand } from '../control-runtime.ts';
import { hasPendingProRoomClaim } from '../../pro-room/claim-fragment.ts';
import { setPendingAutoJoinCode, setupSetGuestJoinError } from '../setup-shared.ts';
import { joinControlledRoom } from '../setup-guest.ts';

vi.mock('../../core/invite-qr.ts', () => ({ preloadInviteQrEncoder: vi.fn() }));
vi.mock('../setup-host-invite.ts', () => ({
  resetHostInviteVisual: vi.fn(),
  finishHostInviteLoading: vi.fn(),
  revealHostInviteQr: vi.fn(async () => true),
}));
vi.mock('../setup-start.ts', () => ({ prepareSetupStartFromGesture: vi.fn() }));

vi.mock('../../player/decode.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../player/decode.ts')>()),
  loadAndBroadcastFile: vi.fn(),
}));

const first = '00000000-0000-4000-8000-000000000001';
const second = '00000000-0000-4000-8000-000000000002';
const fileItem = (queueItemId: string): PlaylistItem => ({
  queueItemId,
  name: queueItemId + '.wav',
  type: 'file',
  videoId: null,
  playlistId: null,
});
const videoList: PlaylistItem = {
  queueItemId: second,
  name: 'Test playlist',
  type: 'youtube',
  videoId: 'VIDEO_ID_01',
  playlistId: 'PL_test',
};

function withPlaylist() {
  setState('playlist.items', [fileItem(first), videoList]);
  setState('youtube.subItemsMap', {
    PL_test: { ids: ['VIDEO_ID_01', 'VIDEO_ID_02'], titles: ['a', 'b'], manifestComplete: true },
  });
}

function operatorGuest() {
  const send = vi.fn();
  setState('network.appRole', 'guest');
  setState('network.hostConn', {
    open: true,
    peer: 'host',
    send,
    close: vi.fn(),
    on: vi.fn(),
  } satisfies DataConnection);
  setState('network.isOperator', true);
  setState('network.standardRoomCapabilities', ['playback.control', 'queue.mutate']);
  return send;
}

beforeEach(() => {
  resetState();
  bus.clear();
  initPlaylist();
  setState('setup.sessionStarted', true);
  setState('network.appRole', 'host');
  setState('network.sessionCode', '123456');
  setState('playlist.items', [fileItem(first), fileItem(second)]);
  setState('playlist.currentQueueItemId', first);
});

afterEach(() => {
  clearAllManagedTimers();
  bus.clear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
  setPendingAutoJoinCode(null);
  history.replaceState(null, '', '/');
});

describe('browser controls observe setup and connection transitions', () => {
  beforeEach(() => {
    vi.stubGlobal('RTCPeerConnection', class {});
    setState('setup.sessionStarted', false);
    setState('network.appRole', 'idle');
    setState('network.sessionCode', '');
    document.body.innerHTML = `
      <div class="active" id="setup-overlay">
        <div id="setup-actions"><button id="btn-setup-host"></button></div>
        <div id="setup-code-area"><span id="setup-host-error" hidden></span></div>
        <div id="setup-join-area" style="display:flex"><input id="setup-join-code">
          <span id="setup-guest-error" hidden></span></div>
        <div id="setup-auto-join-area" style="display:none">
          <span id="setup-auto-join-error" hidden></span></div>
      </div>`;
  });

  it('allows a failed room.create to retry once while blocking overlapping and successful creates', async () => {
    let finishRetry!: (code: string) => void;
    const retry = new Promise<string>((resolve) => {
      finishRetry = resolve;
    });
    const create = vi
      .spyOn(peer, 'createHostSessionWithShortCode')
      .mockRejectedValueOnce(new Error('signaling unavailable'))
      .mockReturnValueOnce(retry);
    vi.spyOn(peer, 'broadcastDeviceList').mockImplementation(() => {});
    const start = () => runBrowserCommand('room.create', {});
    expect(await start()).toMatchObject({ ok: false, error: { code: 'NOT_READY' } });
    expect(await runBrowserCommand('getCapabilities', {})).toMatchObject({
      data: { commands: expect.arrayContaining(['room.create']) },
    });
    const secondAttempt = start();
    expect(await start()).toMatchObject({ ok: false, error: { code: 'FORBIDDEN' } });
    finishRetry('123456');
    expect(await secondAttempt).toMatchObject({
      ok: true,
      data: { role: 'host', roomCode: '123456' },
    });
    expect(await start()).toMatchObject({ ok: false, error: { code: 'FORBIDDEN' } });
    expect(create).toHaveBeenCalledTimes(2);
  });

  it('reports only a visible failed join, not a local typo or a stale line after Back', async () => {
    const room = () => runBrowserCommand('room.get', {});
    setState('network.appRole', 'guest');
    const input = document.querySelector<HTMLInputElement>('#setup-join-code')!;
    input.value = '123';
    setupSetGuestJoinError('Incomplete code', false, true);
    expect(await room()).toMatchObject({ data: { status: 'setup' } });
    input.value = '123456';
    setupSetGuestJoinError('Unavailable');
    expect(await room()).toMatchObject({ data: { status: 'join-failed' } });
    document.getElementById('setup-join-area')!.style.display = 'none';
    expect(await room()).toMatchObject({ data: { status: 'setup' } });
    document.getElementById('setup-auto-join-area')!.style.display = 'flex';
    setPendingAutoJoinCode('123456');
    setupSetGuestJoinError('Invite unavailable', true);
    expect(await room()).toMatchObject({ data: { status: 'join-failed' } });
    setState('network.appRole', 'idle');
    expect(await room()).toMatchObject({ data: { status: 'setup' } });
  });

  it('keeps Standard setup usable on an unbound claim tab without allowing any PRO claim consumption', async () => {
    history.replaceState(null, '', '/#pro-recovery=synthetic');
    expect(hasPendingProRoomClaim()).toBe(true);
    expect(await runBrowserCommand('getCapabilities', {})).toMatchObject({
      data: { commands: expect.arrayContaining(['room.create', 'room.join']) },
    });
    expect(await runBrowserCommand('room.join', { code: '000001' })).toMatchObject({
      ok: false,
      error: { code: 'FORBIDDEN' },
    });
    expect(joinControlledRoom('000001')).toBe(false);
    expect(hasPendingProRoomClaim()).toBe(true);
    setPendingAutoJoinCode('000001');
    expect(await runBrowserCommand('room.get', {})).toMatchObject({
      data: { status: 'interaction-required' },
    });
    expect(await runBrowserCommand('room.create', {})).toMatchObject({
      ok: false,
      error: { code: 'FORBIDDEN' },
    });
  });
});

describe('browser controls use the same room authority as the playlist', () => {
  it('stops reporting connected as soon as the Standard host link closes', async () => {
    operatorGuest();
    expect(await runBrowserCommand('room.get', {})).toMatchObject({
      data: { status: 'connected' },
    });
    setState('network.hostConn', null);
    expect(await runBrowserCommand('getState', {})).toMatchObject({
      data: { room: { status: 'disconnected', role: 'guest' } },
    });
    expect(await runBrowserCommand('playback.playItem', { queueItemId: second })).toMatchObject({
      ok: false,
      error: { code: 'FORBIDDEN' },
    });
    operatorGuest();
    expect(await runBrowserCommand('room.get', {})).toMatchObject({
      data: { status: 'connected' },
    });
  });

  it('rejects unavailable controls, missing IDs and invalid effect patches without changing state', async () => {
    // The listed track is still arriving.
    setPlaybackFilePlaying();
    setState('playback.lifecycle', PLAYBACK_STATE.DOWNLOADING);
    expect(await runBrowserCommand('playback.play', {})).toMatchObject({
      ok: false,
      error: { code: 'NOT_READY' },
    });
    expect(await runBrowserCommand('queue.remove', { queueItemId: 'unknown' })).toMatchObject({
      ok: false,
      error: { code: 'NOT_FOUND' },
    });
    const effects = await runBrowserCommand('audio.getEffects', {});
    expect(
      await runBrowserCommand('audio.setEffects', { effects: { unsupported: true } }),
    ).toMatchObject({ ok: false, error: { code: 'INVALID_REQUEST' } });
    expect(await runBrowserCommand('audio.getEffects', {})).toEqual(effects);
    setState('playlist.items', []);
    expect(await runBrowserCommand('playback.previous', {})).toMatchObject({
      ok: false,
      error: { code: 'NO_MEDIA' },
    });
  });
  it('asks the host to select a track without changing the operator guest’s playback', async () => {
    const send = operatorGuest();
    setPlaybackFilePlaying();
    setState('player.startedAt', 123);
    const local = vi.fn();
    bus.on('playlist:play-track', local);
    await expect(
      runBrowserCommand('playback.playItem', { queueItemId: second }),
    ).resolves.toMatchObject({
      ok: true,
      data: { status: 'accepted' },
    });
    expect(send).toHaveBeenCalledExactlyOnceWith({
      type: MSG.REQUEST_TRACK_CHANGE,
      queueItemId: second,
    });
    expect(local).not.toHaveBeenCalled();
    expect(getState('playlist.currentQueueItemId')).toBe(first);
    expect(getState('player.startedAt')).toBe(123);
  });

  it('requests an exact YouTube sub-item through the host and reports a failed send', async () => {
    withPlaylist();
    const send = operatorGuest();
    const select = () =>
      runBrowserCommand('playback.playItem', { queueItemId: second, youtubeSubIndex: 1 });
    expect(await select()).toMatchObject({ ok: true });
    expect(send).toHaveBeenCalledExactlyOnceWith({
      type: MSG.REQUEST_YOUTUBE_SUB_SEEK,
      queueItemId: second,
      subIdx: 1,
    });
    send.mockImplementation(() => {
      throw new Error('connection closed');
    });
    expect(await select()).toMatchObject({ ok: false, error: { code: 'NOT_READY' } });
    expect(getState('playlist.currentQueueItemId')).toBe(first);
  });

  it('rejects a sub-index outside the known playlist before dispatching to the host', async () => {
    withPlaylist();
    const send = operatorGuest();
    const local = vi.fn();
    bus.on('playlist:play-track', local);
    for (const youtubeSubIndex of [-1, 0.5, 2, 5000]) {
      expect(
        await runBrowserCommand('playback.playItem', { queueItemId: second, youtubeSubIndex }),
      ).toMatchObject({ ok: false, error: { code: 'INVALID_REQUEST' } });
    }
    expect(send).not.toHaveBeenCalled();
    expect(local).not.toHaveBeenCalled();
  });

  it('keeps unresolved playlists with the playback owner and rejects indices beyond the global bound', async () => {
    withPlaylist();
    setState('youtube.subItemsMap', {});
    const send = operatorGuest();
    const request = (youtubeSubIndex: number) =>
      runBrowserCommand('playback.playItem', { queueItemId: second, youtubeSubIndex });
    expect(await request(5000)).toMatchObject({ ok: false, error: { code: 'INVALID_REQUEST' } });
    expect(send).not.toHaveBeenCalled();
    expect(await request(1)).toMatchObject({ ok: true });
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('uses the local sub-row action with the current-row flag on the host', async () => {
    withPlaylist();
    const sub = vi.fn();
    bus.on('youtube:sub-seek', sub);
    for (const current of [first, second]) {
      setState('playlist.currentQueueItemId', current);
      expect(
        await runBrowserCommand('playback.playItem', { queueItemId: second, youtubeSubIndex: 0 }),
      ).toMatchObject({ ok: true });
      expect(sub).toHaveBeenLastCalledWith(second, 0, current === second);
    }
  });

  it('keeps deletion locked while sharing system audio without locking repeat and shuffle', async () => {
    const items = [first, second].map((id) => ({
      ...fileItem(id),
      file: new File(['audio'], id + '.wav'),
    }));
    setState('playlist.items', items);
    setPlaybackSystemAudioPlaying();
    const restore = configureSystemAudioCaptureActivityProbe(() => true);
    const stopped = vi.fn();
    bus.on('system-audio:force-stop', stopped);
    try {
      const capabilities = await runBrowserCommand('getCapabilities', {});
      const remove = await runBrowserCommand('queue.remove', { queueItemId: first });
      expect(remove).toMatchObject({ ok: false, error: { code: 'FORBIDDEN' } });
      expect(capabilities).toMatchObject({
        data: { commands: expect.not.arrayContaining(['queue.remove']) },
      });
      expect(capabilities).toMatchObject({
        data: { commands: expect.arrayContaining(['queue.setMode']) },
      });
      expect(getState('playlist.items')).toEqual(items);
      expect(getState('playlist.currentQueueItemId')).toBe(first);
      expect(stopped).not.toHaveBeenCalled();
      await expect(
        runBrowserCommand('queue.setMode', {
          repeatMode: 'all',
          shuffleEnabled: false,
        }),
      ).resolves.toMatchObject({ ok: true });
      expect(getState('playlist.repeatMode')).toBe(1);
    } finally {
      restore();
    }
  });
});
