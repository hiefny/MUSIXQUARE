/** @vitest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { configureSystemAudioCaptureActivityProbe } from '../../audio/system-audio-policy.ts';
import { MSG, PLAYBACK_STATE } from '../../core/constants.ts';
import { bus } from '../../core/events.ts';
import { getState, resetState, setState } from '../../core/state.ts';
import { clearAllManagedTimers } from '../../core/timers.ts';
import { createLazyFeatureLoadError } from '../../core/lazy-feature-failure.ts';
import { navigateHome } from '../../core/navigation.ts';
import { t } from '../../i18n/index.ts';
import { setActiveProRoomUploadQueue } from '../../pro-room/active-upload-queue.ts';
import type { ProRoomUploadQueue } from '../../pro-room/upload-queue.ts';
import * as peer from '../../network/peer.ts';
import {
  publishSignalingExhausted,
  publishSignalingExpired,
  publishSignalingReconnectAttempt,
  publishSignalingRecovered,
} from '../../network/signaling-health.ts';
import {
  claimPlaybackOwner,
  createSystemAudioTrackMeta,
  setPlaybackFilePlaying,
  setPlaybackSystemAudioPlaying,
  setPlaybackTrackMeta,
  updatePlaybackTrackTitle,
} from '../../player/ownership.ts';
import { initPlaylist } from '../../player/playlist.ts';
import type { DataConnection, PlaylistItem, RoomCapability } from '../../types/index.ts';
import { setRoomContext } from '../../rooms/authority.ts';
import { runBrowserCommand } from '../control-runtime.ts';
import { browserControls } from '../../control/browser.ts';
import * as youtubePlayer from '../../youtube/player.ts';
import {
  capabilitiesForProRoomRole,
  type ProRoomPermissionSet,
  type ProRoomRole,
} from '../../pro-room/contracts.ts';
import { hasPendingProRoomClaim } from '../../pro-room/claim-fragment.ts';
import * as proSetup from '../../pro-room/setup-flow.ts';
import { setPendingAutoJoinCode, setupSetGuestJoinError } from '../setup-shared.ts';
import { joinControlledRoom, leaveGuestSetup, startGuestFlow } from '../setup-guest.ts';
// Importing it also gives both setup flows the Back that the page has.
import { initPlayerControls } from '../player-controls.ts';
import { initSetup } from '../setup.ts';

vi.mock('../../core/invite-qr.ts', () => ({ preloadInviteQrEncoder: vi.fn() }));
vi.mock('../setup-host-invite.ts', () => ({
  resetHostInviteVisual: vi.fn(),
  finishHostInviteLoading: vi.fn(),
  revealHostInviteQr: vi.fn(async () => true),
}));
vi.mock('../setup-start.ts', () => ({ prepareSetupStartFromGesture: vi.fn() }));

vi.mock('../../network/standard-room-prerequisites.ts', () => ({
  scheduleStandardRoomPrerequisiteWarmup: vi.fn(),
}));

vi.mock('../../core/navigation.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../core/navigation.ts')>()),
  navigateHome: vi.fn(),
}));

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
  vi.mocked(navigateHome).mockClear();
  setActiveProRoomUploadQueue(null);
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
    vi.stubGlobal('matchMedia', () => ({
      matches: false,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }));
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

  /** The page as a browser with view transitions changes it: after the caller's own code. */
  function withViewTransitions() {
    Object.defineProperty(document, 'startViewTransition', {
      configurable: true,
      value: (update: () => void) => {
        const done = Promise.resolve().then(update);
        return { ready: done, finished: done, updateCallbackDone: done };
      },
    });
  }
  afterEach(() => void Reflect.deleteProperty(document, 'startViewTransition'));

  /** A code that no room answers, as the join screen shows it. */
  function failedJoin() {
    const close = vi.fn();
    setState('network.appRole', 'guest');
    setState('network.lastJoinCode', '555444');
    setState('network.hostConn', {
      open: false,
      peer: 'host',
      send: vi.fn(),
      close,
      on: vi.fn(),
    } satisfies DataConnection);
    document.querySelector<HTMLInputElement>('#setup-join-code')!.value = '555444';
    document.getElementById('btn-setup-host')!.remove();
    setupSetGuestJoinError('No room');
    return close;
  }

  it.each([false, true])(
    'creates a room after a failed join, cleaned up as by Back (view transitions: %s)',
    async (animated) => {
      if (animated) withViewTransitions();
      const close = failedJoin();
      let onCreate: unknown;
      vi.spyOn(peer, 'broadcastDeviceList').mockImplementation(() => {});
      vi.spyOn(peer, 'createHostSessionWithShortCode').mockImplementation(async () => {
        onCreate = {
          role: getState('network.appRole'),
          code: getState('network.lastJoinCode'),
          link: getState('network.hostConn'),
        };
        return '123456';
      });
      expect(await runBrowserCommand('getCapabilities', {})).toMatchObject({
        data: { commands: expect.arrayContaining(['room.create', 'room.join', 'room.leave']) },
      });
      expect(await runBrowserCommand('room.create', {})).toMatchObject({
        ok: true,
        data: { status: 'connected', role: 'host', roomCode: '123456' },
      });
      expect(close).toHaveBeenCalledOnce();
      expect(onCreate).toEqual({ role: 'host', code: '', link: null });
    },
  );

  it.each([false, true])(
    'joins a room after a failed creation, cleaned up as by Back (view transitions: %s)',
    async (animated) => {
      if (animated) withViewTransitions();
      vi.spyOn(peer, 'createHostSessionWithShortCode').mockRejectedValue(new Error('no server'));
      const cancel = vi.spyOn(peer, 'cancelPendingSessionSetup');
      const join = vi.spyOn(peer, 'joinSession').mockImplementation(() => {
        setState('network.isConnecting', true);
      });
      expect(await runBrowserCommand('room.create', {})).toMatchObject({ ok: false });
      document.getElementById('btn-setup-host')?.remove();
      expect(await runBrowserCommand('getCapabilities', {})).toMatchObject({
        data: { commands: expect.arrayContaining(['room.create', 'room.join', 'room.leave']) },
      });
      // A wrong argument leaves the failed screen as it is.
      expect(await runBrowserCommand('room.join', { code: '12' })).toMatchObject({ ok: false });
      expect(cancel).not.toHaveBeenCalled();
      expect(await runBrowserCommand('room.join', { code: '555444' })).toMatchObject({
        ok: true,
        data: { status: 'accepted' },
      });
      expect(cancel).toHaveBeenCalledOnce();
      expect(join).toHaveBeenCalledExactlyOnceWith('555444');
      expect(getState('network.appRole')).toBe('guest');
      expect(await runBrowserCommand('room.get', {})).toMatchObject({
        data: { status: 'joining' },
      });
      await vi.waitFor(() =>
        expect(document.getElementById('setup-join-area')!.style.display).toBe('flex'),
      );
      expect(document.getElementById('setup-code-area')!.style.display).toBe('none');
      expect(document.getElementById('btn-setup-host')).toBeNull();
    },
  );

  it.each([false, true])(
    'joins at once while YouTube still gets ready (view transitions: %s)',
    async (animated) => {
      if (animated) withViewTransitions();
      initSetup();
      let ready!: () => void;
      vi.spyOn(youtubePlayer, 'isYouTubePrimeReadyForGesture').mockReturnValue(false);
      vi.spyOn(youtubePlayer, 'waitForYouTubePrimeReady').mockReturnValue(
        new Promise((resolve) => {
          ready = resolve;
        }),
      );
      const join = vi.spyOn(peer, 'joinSession').mockImplementation(() => {
        setState('network.isConnecting', true);
      });
      expect(await runBrowserCommand('room.join', { code: '555444' })).toMatchObject({
        ok: true,
        data: { status: 'accepted' },
      });
      expect(join).toHaveBeenCalledExactlyOnceWith('555444');
      const start = () => document.querySelector<HTMLButtonElement>('#btn-setup-confirm');
      await vi.waitFor(() => expect(start()?.dataset.i18n).toBe('setup.joining'));
      ready?.();
      await Promise.resolve();
      // The end of the preparation leaves the buttons of the running join alone.
      expect(start()).toMatchObject({ disabled: true });
      expect(join).toHaveBeenCalledOnce();
      expect(await runBrowserCommand('room.get', {})).toMatchObject({
        data: { status: 'joining' },
      });
    },
  );

  it('tells why a join failed until the next attempt', async () => {
    initSetup();
    const join = vi.spyOn(peer, 'joinSession').mockImplementation(() => {
      setState('network.isConnecting', true);
    });
    const room = () => runBrowserCommand('room.get', {});
    const fail = (type: string) =>
      bus.emit('network:error', Object.assign(new Error('From the server'), { type }));
    expect(await room()).toMatchObject({ data: { status: 'setup', failureReason: null } });
    await runBrowserCommand('room.join', { code: '555444' });
    fail('peer-unavailable');
    const failed = { status: 'join-failed', failureReason: 'room-not-found' };
    expect(await room()).toMatchObject({ data: failed });
    expect(await runBrowserCommand('getState', {})).toMatchObject({ data: { room: failed } });
    await runBrowserCommand('room.join', { code: '555444' });
    expect(join).toHaveBeenCalledTimes(2);
    expect(await room()).toMatchObject({ data: { status: 'joining', failureReason: null } });
    fail('room-full');
    expect(await room()).toMatchObject({ data: { ...failed, failureReason: 'room-full' } });
  });

  it.each([
    [new Error('a surprise'), 'unknown', /^The room was not created\. Check room\.get and/],
    [
      Object.assign(new Error('no answer'), { type: 'server-error' }),
      'server-unavailable',
      /^The room was not created\. The room server did not answer\./,
    ],
    [
      Object.assign(new Error('SIGNALING_HOST_ADMISSION_TIMEOUT'), { type: 'network' }),
      'server-unavailable',
      /^The room was not created\. The room server did not answer\./,
    ],
    [
      createLazyFeatureLoadError('room-session', new Error('gone')),
      'reload-required',
      /^The room was not created\. The app has to load again first\. Use room\.leave/,
    ],
  ])('tells why a creation failed (%s)', async (error, failureReason, message) => {
    vi.spyOn(peer, 'createHostSessionWithShortCode').mockRejectedValue(error);
    expect(await runBrowserCommand('room.create', {})).toMatchObject({
      ok: false,
      error: { code: 'NOT_READY', message: expect.stringMatching(message) },
    });
    expect(await runBrowserCommand('room.get', {})).toMatchObject({
      data: { status: 'setup', failureReason },
    });
    const list = await runBrowserCommand('getCapabilities', {});
    const { commands } = (list as { data: { commands: string[] } }).data;
    expect(commands).toContain('room.leave');
    expect(commands.includes('room.create')).toBe(failureReason !== 'reload-required');
  });

  it.each([
    ['a Standard code', '555444', false],
    ['a Standard invite link', '555444', true],
    ['a PRO code', '000001', false],
    ['a PRO invite link', '000001', true],
  ])('offers no join while the screen has only Refresh (%s)', async (_label, code, invite) => {
    if (invite) {
      history.replaceState(null, '', '/' + code);
      setPendingAutoJoinCode(code);
    }
    initSetup();
    // The page opens the screen of an invite link a moment later.
    if (invite) startGuestFlow();
    const missing = createLazyFeatureLoadError('room-session', new Error('gone'));
    const join = vi.spyOn(peer, 'joinSession').mockImplementation(() => {
      setState('network.isConnecting', true);
      bus.emit('network:error', missing);
    });
    // The PRO flow leaves the explanation to its dialog, so the screen has no line about it.
    const enter = vi.spyOn(proSetup, 'enterProRoomFromSetup').mockResolvedValue('reload-required');
    const commands = async () => {
      const result = await runBrowserCommand('getCapabilities', {});
      if (!result.ok) throw Error('Expected the list');
      return (result.data as { commands: string[] }).commands;
    };
    await runBrowserCommand('room.join', { code });
    const confirm = () => document.getElementById('btn-setup-confirm');
    await vi.waitFor(() => expect(confirm()?.dataset.i18n).toBe('common.refresh'));
    expect(await runBrowserCommand('room.get', {})).toMatchObject({
      data: { status: 'join-failed', failureReason: 'reload-required' },
    });
    expect(await commands()).not.toContain('room.join');
    expect(await commands()).toContain('room.leave');
    expect(await runBrowserCommand('room.join', { code })).toMatchObject({
      ok: false,
      error: { code: 'FORBIDDEN' },
    });
    expect(join.mock.calls.length + enter.mock.calls.length).toBe(1);
    // Back opens the first screen, where a person can join again too.
    // On an invite link it loads the page again, so the next test needs the same reset.
    if (invite) return leaveGuestSetup();
    document.getElementById('btn-setup-back')!.click();
    expect(await runBrowserCommand('room.get', {})).toMatchObject({
      data: { status: 'setup', failureReason: null },
    });
    expect(await commands()).toContain('room.join');
  });

  it('leaves the screen of an invite link only through room.leave', async () => {
    failedJoin();
    setPendingAutoJoinCode('555444');
    document.getElementById('setup-auto-join-area')!.style.display = 'flex';
    setupSetGuestJoinError('No room', true);
    expect(await runBrowserCommand('room.create', {})).toMatchObject({
      ok: false,
      error: { code: 'FORBIDDEN' },
    });
    expect(await runBrowserCommand('room.leave', {})).toMatchObject({ ok: true });
  });

  it('gives up a join that waits for a person, and leaves a setup without a join alone', async () => {
    const leave = () => runBrowserCommand('room.leave', {});
    const commands = async () => {
      const result = await runBrowserCommand('getCapabilities', {});
      if (!result.ok) throw Error('Expected the list');
      return (result.data as { commands: string[] }).commands;
    };
    expect(await leave()).toMatchObject({ ok: false, error: { code: 'FORBIDDEN' } });
    expect(await commands()).not.toContain('room.leave');
    // The prompt for a password is open.
    setState('network.appRole', 'guest');
    document.body.insertAdjacentHTML(
      'beforeend',
      '<div id="dialog-overlay" aria-hidden="false"></div>',
    );
    expect(await commands()).toContain('room.leave');
    expect(await commands()).not.toContain('room.join');
    expect(navigateHome).not.toHaveBeenCalled();
    expect(await leave()).toEqual({
      ok: true,
      command: 'room.leave',
      data: { status: 'accepted' },
    });
    // Like Back on the setup screen, it keeps the address of an invite link in the history.
    expect(navigateHome).toHaveBeenCalledExactlyOnceWith(t('dialog.leaving_session'), {
      history: 'push',
    });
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

  it('tells whether this device still reaches the room server that admits new participants', async () => {
    const roomServer = async () => {
      const room = await runBrowserCommand('room.get', {});
      expect(room).toMatchObject({ data: { status: 'connected', roomCode: '123456' } });
      const state = await runBrowserCommand('getState', {});
      if (!room.ok || !state.ok) throw Error('Expected both snapshots');
      const { room: summary } = state.data as { room: unknown };
      expect(summary).toEqual(room.data);
      return (room.data as { roomServer: unknown }).roomServer;
    };
    expect(await roomServer()).toBe('connected');
    publishSignalingReconnectAttempt(1);
    expect(await roomServer()).toBe('reconnecting');
    publishSignalingExhausted();
    expect(await roomServer()).toBe('unavailable');
    publishSignalingRecovered();
    expect(await roomServer()).toBe('connected');
    publishSignalingExpired();
    expect(await roomServer()).toBe('expired');
    setState('setup.sessionStarted', false);
    expect(await runBrowserCommand('room.get', {})).toMatchObject({
      data: { roomCode: null, roomServer: null },
    });
  });

  it('leaves a session at once, but asks before it ends the room of others or an upload', async () => {
    const leave = (params = {}) => runBrowserCommand('room.leave', params);
    const refused = { ok: false, error: { code: 'CONFIRMATION_REQUIRED', retryable: false } };
    const accepted = { ok: true, data: { status: 'accepted' } };
    expect(await leave()).toMatchObject(refused);
    for (const params of [{ confirm: false }, { confirm: 1 }, { force: true }])
      expect(await leave(params)).toMatchObject({ ok: false, error: { code: 'INVALID_REQUEST' } });
    expect(navigateHome).not.toHaveBeenCalled();
    expect(await leave({ confirm: true })).toMatchObject(accepted);
    expect(navigateHome).toHaveBeenLastCalledWith(t('dialog.leaving_session'), {
      history: 'replace',
    });

    operatorGuest();
    expect(await leave()).toMatchObject(accepted);
    expect(navigateHome).toHaveBeenCalledTimes(2);

    setState('network.hostConn', null);
    setRoomContext({
      kind: 'pro',
      roomId: '012345',
      role: 'member',
      coordinatorId: null,
      epoch: 1,
      snapshotRevision: 1,
      capabilities: [],
    });
    const queue = { rows: [{ phase: 'uploading' }], subscribe: () => () => {} };
    setActiveProRoomUploadQueue(queue as unknown as ProRoomUploadQueue);
    expect(await leave()).toMatchObject(refused);
    expect(navigateHome).toHaveBeenCalledTimes(2);
    queue.rows = [];
    expect(await leave()).toMatchObject(accepted);
    expect(navigateHome).toHaveBeenCalledTimes(3);
  });

  it('names the role that a person has in a PRO room', async () => {
    const enter = (
      role: ProRoomRole,
      permissions: Partial<ProRoomPermissionSet> = {},
      status: 'confirmed' | 'pending' = 'confirmed',
    ) =>
      setRoomContext(
        {
          kind: 'pro',
          roomId: '012345',
          role: 'member',
          coordinatorId: null,
          epoch: 1,
          snapshotRevision: 1,
          capabilities: [
            ...capabilitiesForProRoomRole(role, {
              'media.add': false,
              'playback.control': false,
              'members.kick': false,
              'chat.notice': false,
              ...permissions,
            }),
          ],
        },
        status,
      );
    const role = async () => {
      const result = await runBrowserCommand('room.get', {});
      if (!result.ok) throw Error('Expected a snapshot');
      return (result.data as { role: unknown }).role;
    };
    enter('owner');
    expect(await role()).toBe('owner');
    enter('controller');
    expect(await role()).toBe('administrator');
    enter('controller', { 'playback.control': true, 'members.kick': true });
    expect(await role()).toBe('administrator');
    enter('member');
    expect(await role()).toBe('member');
    enter('owner', {}, 'pending');
    expect(await role()).toBeNull();
    setState('setup.sessionStarted', false);
    expect(await role()).toBe('idle');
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

  it('takes an option without a value as left out, and still refuses null or a wrong type', async () => {
    withPlaylist();
    const send = operatorGuest();
    const { playback, queue } = browserControls(async (name, params = {}) =>
      runBrowserCommand(name, params),
    );
    expect(await playback.playItem(second, { youtubeSubIndex: undefined })).toMatchObject({
      ok: true,
    });
    expect(send).toHaveBeenCalledExactlyOnceWith({
      type: MSG.REQUEST_TRACK_CHANGE,
      queueItemId: second,
    });
    const mode = { repeatMode: 'all', shuffleEnabled: false } as const;
    expect(await queue.setMode({ ...mode, baseRevision: undefined })).toMatchObject({ ok: true });
    send.mockClear();
    for (const params of [
      { queueItemId: second, youtubeSubIndex: null },
      { queueItemId: second, youtubeSubIndex: '1' },
      { queueItemId: second, playlist: 1 },
      { queueItemId: undefined, youtubeSubIndex: 1 },
    ])
      expect(await runBrowserCommand('playback.playItem', params)).toMatchObject({
        ok: false,
        error: { code: 'INVALID_REQUEST' },
      });
    expect(send).not.toHaveBeenCalled();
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

  it('uses the local sub-row action on the host', async () => {
    withPlaylist();
    const sub = vi.fn();
    bus.on('youtube:sub-seek', sub);
    for (const current of [first, second]) {
      setState('playlist.currentQueueItemId', current);
      expect(
        await runBrowserCommand('playback.playItem', { queueItemId: second, youtubeSubIndex: 0 }),
      ).toMatchObject({ ok: true });
      expect(sub).toHaveBeenLastCalledWith(second, 0);
    }
  });

  it('names the video of a YouTube playlist that plays now, by title, ID and index', async () => {
    withPlaylist();
    const read = async () => {
      const result = await runBrowserCommand('playback.get', {});
      if (!result.ok) throw Error('Expected a snapshot');
      const { queueItemId, title, youtubeVideoId, youtubeSubIndex } = result.data as Record<
        string,
        unknown
      >;
      return { queueItemId, title, youtubeVideoId, youtubeSubIndex };
    };
    const file = { queueItemId: first, title: first + '.wav' };
    expect(await read()).toEqual(file);

    // The row is selected before the player shows it: nothing of the other track mixes in.
    setPlaybackTrackMeta(fileItem(first));
    setState('youtube.currentSubIndex', 1);
    setState('playlist.currentQueueItemId', second);
    const row = { queueItemId: second, title: 'Test playlist' };
    expect(await read()).toEqual(row);

    setPlaybackTrackMeta(videoList);
    setState('youtube.currentSubIndex', 0);
    const video = { ...row, youtubeVideoId: 'VIDEO_ID_01', youtubeSubIndex: 0 };
    expect(await read()).toEqual(video);
    setState('youtube.currentSubIndex', 1);
    updatePlaybackTrackTitle('Second video');
    const next = {
      queueItemId: second,
      title: 'Second video',
      youtubeVideoId: 'VIDEO_ID_02',
      youtubeSubIndex: 1,
    };
    expect(await read()).toEqual(next);
    expect(await runBrowserCommand('getState', {})).toMatchObject({ data: { playback: next } });

    // An index whose ID is not known yet does not borrow the ID of the first video.
    setState('youtube.subItemsMap', {});
    expect(await read()).toEqual({ ...next, youtubeVideoId: undefined });

    // Everyone hears the share, so the selected row lends it no name.
    claimPlaybackOwner('system-audio', { currentTrackMeta: createSystemAudioTrackMeta('sharing') });
    expect(await read()).toEqual({ queueItemId: second, title: null });
    expect(await runBrowserCommand('playback.get', {})).toMatchObject({
      data: { mode: 'system-audio' },
    });

    claimPlaybackOwner('youtube', { currentTrackMeta: videoList });
    expect(await read()).toMatchObject({ title: 'Test playlist' });
    const single: PlaylistItem = { ...videoList, playlistId: null, name: 'VIDEO_ID_01' };
    setState('playlist.items', [fileItem(first), single]);
    setPlaybackTrackMeta({ ...single, title: 'Found title' });
    expect(await read()).toEqual({ ...video, title: 'Found title' });
    setState('playlist.currentQueueItemId', first);
    expect(await read()).toEqual(file);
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

// The expected lists are written by hand: read from the code they would follow its mistakes.
describe('browser controls allow every command by room, role and what plays', () => {
  const anywhere = ['getCapabilities', 'getState', 'room.get', 'settings.get', 'settings.theme'];
  const inRoom = [
    ...anywhere,
    'audio.channel',
    'audio.getEffects',
    'playback.get',
    'queue.get',
    'queue.getMode',
    'room.leave',
  ];
  const ownSound = ['audio.eq', 'audio.setEffects', 'audio.volume'];
  const playing = [
    'playback.next',
    'playback.pause',
    'playback.play',
    'playback.playItem',
    'playback.previous',
    'playback.seek',
  ];
  const adding = ['queue.add', 'queue.addFiles'];
  const editing = ['queue.remove', 'queue.setMode'];
  const everything = [...inRoom, ...ownSound, ...playing, ...adding, ...editing];
  const without = (commands: string[], ...gone: string[]) =>
    commands.filter((command) => !gone.includes(command));

  const setup = () => {
    vi.stubGlobal('RTCPeerConnection', class {});
    setState('setup.sessionStarted', false);
    setState('network.appRole', 'idle');
    setState('network.sessionCode', '');
    document.body.innerHTML =
      '<div class="active" id="setup-overlay"><button id="btn-setup-host"></button></div>';
  };
  const guest = (...capabilities: RoomCapability[]) => {
    operatorGuest();
    setState('network.isOperator', capabilities.length > 0);
    setState('network.standardRoomCapabilities', capabilities);
  };
  const pro = (
    role: ProRoomRole,
    allowed: (keyof ProRoomPermissionSet)[] = [],
    pending = false,
  ) => {
    const permissions = {
      'media.add': allowed.includes('media.add'),
      'playback.control': allowed.includes('playback.control'),
      'members.kick': allowed.includes('members.kick'),
      'chat.notice': allowed.includes('chat.notice'),
    };
    const capabilities: RoomCapability[] = [...capabilitiesForProRoomRole(role, permissions)];
    if (role === 'owner' || permissions['media.add']) capabilities.push('media.add');
    setRoomContext(
      {
        kind: 'pro',
        roomId: '012345',
        role: 'member',
        coordinatorId: null,
        epoch: 1,
        snapshotRevision: 1,
        capabilities,
      },
      pending ? 'pending' : 'confirmed',
    );
  };
  // Settings are shared unless a person turns that off.
  const keepOwnSettings = () => setState('audio.settingsSyncEnabled', false);

  const rows: [string, () => void, string[]][] = [
    ['the setup screen', setup, [...anywhere, 'room.create', 'room.join']],
    [
      'the setup screen of a browser without WebRTC',
      () => {
        setup();
        vi.stubGlobal('RTCPeerConnection', undefined);
      },
      [...anywhere, 'room.join'],
    ],
    [
      'the demo',
      () => {
        setup();
        setState('demo.active', true);
        setState('setup.sessionStarted', true);
      },
      anywhere,
    ],
    ['the host of a Standard room', () => {}, everything],
    ['a participant of a Standard room', () => guest(), inRoom],
    [
      'a participant of a Standard room with settings of their own',
      () => {
        guest();
        keepOwnSettings();
      },
      [...inRoom, ...ownSound],
    ],
    [
      'an administrator of a Standard room',
      () => guest('media.add', 'playback.control', 'effects.control', 'asset.upload'),
      without(everything, ...editing),
    ],
    [
      'an administrator whose host cannot be reached',
      () => {
        guest('media.add', 'playback.control', 'effects.control', 'asset.upload');
        setState('network.hostConn', null);
      },
      inRoom,
    ],
    ['the owner of a PRO room', () => pro('owner'), everything],
    [
      'an administrator of a PRO room without further permissions',
      () => pro('controller'),
      [...inRoom, ...ownSound],
    ],
    [
      'an administrator of a PRO room who manages media',
      () => pro('controller', ['media.add']),
      [...inRoom, ...ownSound, ...adding, ...editing],
    ],
    [
      'an administrator of a PRO room who controls playback',
      () => pro('controller', ['playback.control']),
      [...inRoom, ...ownSound, ...playing],
    ],
    ['a participant of a PRO room', () => pro('member'), inRoom],
    [
      'a participant of a PRO room with settings of their own',
      () => {
        pro('member');
        keepOwnSettings();
      },
      [...inRoom, ...ownSound],
    ],
    ['the owner of a PRO room while the account is checked', () => pro('owner', [], true), inRoom],
    [
      'the owner of a PRO room while another device shares system audio',
      () => {
        pro('owner');
        setPlaybackSystemAudioPlaying();
      },
      without(everything, ...playing, 'queue.remove'),
    ],
  ];

  const allowed = async () => {
    const result = await runBrowserCommand('getCapabilities', {});
    if (!result.ok) throw Error('Expected the list');
    return [...(result.data as { commands: string[] }).commands].sort();
  };

  it.each(rows)('allows exactly these on %s', async (_where, enter, expected) => {
    enter();
    expect(await allowed()).toEqual([...expected].sort());
    // A command outside the list is refused, whatever its arguments.
    const refused = [...everything, 'room.create', 'room.join'].filter(
      (command) => !expected.includes(command),
    );
    for (const command of refused) {
      const answer = await runBrowserCommand(command, {});
      const code =
        command === 'room.create' && typeof RTCPeerConnection !== 'function'
          ? 'WEBRTC_UNAVAILABLE'
          : 'FORBIDDEN';
      expect([command, answer]).toMatchObject([command, { ok: false, error: { code } }]);
    }
  });

  it('keeps the channel of the device that shares its system audio', async () => {
    const channel = vi.fn();
    bus.on('audio:set-channel-mode', channel);
    const left = () => runBrowserCommand('audio.channel', { channel: 'left' });
    setPlaybackSystemAudioPlaying();
    const restore = configureSystemAudioCaptureActivityProbe(() => true);
    try {
      expect(await allowed()).toEqual(
        without(everything, ...playing, 'queue.remove', 'audio.channel').sort(),
      );
      expect(await left()).toMatchObject({ ok: false, error: { code: 'FORBIDDEN' } });
      expect(channel).not.toHaveBeenCalled();
    } finally {
      restore();
    }
    expect(await left()).toMatchObject({ ok: true });
    expect(channel).toHaveBeenCalledExactlyOnceWith(-1);
  });
});

describe('browser controls reach the action that they name', () => {
  it('steps to the next and to the previous track', async () => {
    bus.clear();
    const steps: string[] = [];
    bus.on('playlist:next-track', () => steps.push('next'));
    bus.on('playlist:prev-track', () => steps.push('previous'));
    expect(await runBrowserCommand('playback.previous', {})).toMatchObject({ ok: true });
    expect(steps).toEqual(['previous']);
    expect(await runBrowserCommand('playback.next', {})).toMatchObject({ ok: true });
    expect(steps).toEqual(['previous', 'next']);
  });

  it('sets each repeat mode and the shuffle by name', async () => {
    const set = (repeatMode: string, shuffleEnabled: boolean) =>
      runBrowserCommand('queue.setMode', { repeatMode, shuffleEnabled });
    for (const [name, value] of [
      ['one', 2],
      ['all', 1],
      ['off', 0],
      ['one', 2],
    ] as const) {
      for (const shuffle of [true, false]) {
        expect(await set(name, shuffle)).toMatchObject({ ok: true });
        expect(getState('playlist.repeatMode')).toBe(value);
        expect(getState('playlist.isShuffle')).toBe(shuffle);
        expect(await runBrowserCommand('queue.getMode', {})).toMatchObject({
          data: { repeatMode: name, shuffleEnabled: shuffle },
        });
      }
    }
  });

  it.each([
    ['playback.play', false, true],
    ['playback.pause', true, false],
  ] as const)('%s names its target to the YouTube player', async (command, before, target) => {
    setState('playlist.items', [videoList]);
    setState('playlist.currentQueueItemId', second);
    claimPlaybackOwner('youtube', { currentTrackMeta: videoList });
    const toggle = vi.fn();
    bus.on('youtube:toggle-play', toggle);
    initPlayerControls();
    setState('playback.activity', target ? 'playing' : 'paused');
    bus.emit('ui:update-play-state', target);
    expect(await runBrowserCommand(command, {})).toMatchObject({ data: { status: 'unchanged' } });
    expect(toggle).not.toHaveBeenCalled();
    setState('playback.activity', before ? 'playing' : 'paused');
    expect(await runBrowserCommand(command, {})).toMatchObject({ data: { status: 'accepted' } });
    expect(toggle).toHaveBeenCalledExactlyOnceWith(target);
  });
});
