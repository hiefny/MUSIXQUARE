/** @vitest-environment jsdom */
import { afterEach, beforeAll, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import type { Mock } from 'vitest';
import { configureSystemAudioCaptureActivityProbe } from '../../audio/system-audio-policy.ts';
import { MSG } from '../../core/constants.ts';
import { bus } from '../../core/events.ts';
import { getState, resetState, setState } from '../../core/state.ts';
import { clearAllManagedTimers } from '../../core/timers.ts';
import { handleHostIncomingConnection } from '../../network/host.ts';
import { handleData } from '../../network/protocol.ts';
import { verifyPeerCapability } from '../../rooms/authority.ts';
import type { DataConnection } from '../../types/index.ts';
import { setYouTubePlayer, type YouTubePlayerInstance } from '../../youtube/_state.ts';
import { initYouTube } from '../../youtube/player.ts';
import {
  isStandardHostManualOffsetTransactionPending,
  prepareStandardHostManualOffsetRuntimeForTests,
  requestUserStandardHostManualOffsetTransaction,
  resetStandardHostManualOffsetTransaction,
} from '../../youtube/standard-host-manual-offset-gate.ts';
import { loadAndBroadcastFile } from '../decode.ts';
import { claimPlaybackOwner, setPlaybackYouTubePaused } from '../ownership.ts';
import { initPlayback } from '../playback.ts';
import { initPlaylist, playNextTrack, playPrevTrack, playTrack } from '../playlist.ts';

vi.mock('../../core/log.ts', () => ({
  log: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));
vi.mock('../../ui/toast.ts', () => ({ showToast: vi.fn() }));
// Decoding is downstream of the selection and FILE_PREPARE under test. The
// asynchronous boundary exercised here is the real iframe seek verifier.
vi.mock('../decode.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../decode.ts')>()),
  loadAndBroadcastFile: vi.fn(async () => false),
}));

const PREVIOUS_ID = '11111111-1111-4111-8111-111111111111';
const CURRENT_ID = '22222222-2222-4222-8222-222222222222';
const NEXT_ID = '33333333-3333-4333-8333-333333333333';
const BOOTSTRAP_ID = '12345678-1234-4abc-8def-1234567890ab';
const MEMBER_ID = 'peer:operator-device';

type FiringConn = DataConnection & {
  send: Mock<(data: unknown) => void>;
  close: Mock<() => void>;
  fire: (event: string, ...args: unknown[]) => void;
};

function connectOperator(peer = 'operator-device'): FiringConn {
  const handlers = new Map<string, Array<(...args: unknown[]) => void>>();
  const conn = {
    peer,
    open: true,
    send: vi.fn<(data: unknown) => void>(),
    close: vi.fn(() => {
      conn.open = false;
      conn.fire('close');
    }),
    on(event: string, listener: (...args: unknown[]) => void) {
      const listeners = handlers.get(event) ?? [];
      listeners.push(listener);
      handlers.set(event, listeners);
    },
    fire(event: string, ...args: unknown[]) {
      for (const listener of [...(handlers.get(event) ?? [])]) listener(...args);
    },
  } as unknown as FiringConn;
  handleHostIncomingConnection(conn);
  conn.fire('open');
  conn.fire('data', { type: MSG.JOIN_BOOTSTRAP_HELLO, version: 1, bootstrapId: BOOTSTRAP_ID });
  conn.fire('data', { type: MSG.JOIN_BOOTSTRAP_APPLIED, version: 1, bootstrapId: BOOTSTRAP_ID });
  expect(getState('network.connectedPeers').find((peer) => peer.conn === conn)?.status).toBe(
    'connected',
  );
  bus.emit('network:grant-standard-room-administrator', { memberId: `peer:${peer}` });
  expect(verifyPeerCapability(conn, 'playback.control')).toBe(true);
  return conn;
}

function beginPhysicalSeek() {
  let state = 2;
  // Stay below the real previous-button restart threshold so PREV navigates
  // to the preceding queue row rather than restarting this YouTube item.
  let position = 1;
  let pendingTarget = position;
  const player = {
    getCurrentTime: vi.fn(() => position),
    getDuration: vi.fn(() => 120),
    getPlayerState: vi.fn(() => state),
    getPlaylistIndex: vi.fn(() => -1),
    getVideoData: vi.fn(() => ({ video_id: 'video-a', title: 'Current YouTube' })),
    seekTo: vi.fn((target: number) => {
      pendingTarget = target;
      state = 3;
    }),
    pauseVideo: vi.fn(),
    stopVideo: vi.fn(),
  } as unknown as YouTubePlayerInstance;
  setYouTubePlayer(player);
  requestUserStandardHostManualOffsetTransaction(player, 0.25, 'committed');
  expect(player.seekTo).toHaveBeenCalledWith(1.25, true);
  expect(isStandardHostManualOffsetTransactionPending()).toBe(true);
  return {
    async finish() {
      // The iframe now reports the commanded physical position. The production
      // verifier, not a test callback or deferred Promise, releases navigation.
      position = pendingTarget;
      state = 2;
      await vi.advanceTimersByTimeAsync(700);
      expect(isStandardHostManualOffsetTransactionPending()).toBe(false);
    },
  };
}

beforeAll(async () => {
  await prepareStandardHostManualOffsetRuntimeForTests();
  initPlaylist();
  initPlayback();
  initYouTube();
});

beforeEach(() => {
  resetStandardHostManualOffsetTransaction();
  clearAllManagedTimers();
  resetState();
  vi.clearAllMocks();
  vi.useFakeTimers();
  vi.setSystemTime(1_700_000_000_000);
  setState('network.appRole', 'host');
  setState('network.myId', 'host-device');
  setState('network.sessionCode', '123456');
  setState('setup.sessionStarted', true);
  setState('player.isFirstTrackLoad', false);
  setState('playlist.items', [
    {
      queueItemId: PREVIOUS_ID,
      type: 'file',
      name: 'Previous.wav',
      file: new File([new Uint8Array([1])], 'Previous.wav', { type: 'audio/wav' }),
      videoId: null,
      playlistId: null,
    },
    {
      queueItemId: CURRENT_ID,
      type: 'youtube',
      name: 'Current YouTube',
      videoId: 'video-a',
      playlistId: null,
    },
    {
      queueItemId: NEXT_ID,
      type: 'file',
      name: 'Next.wav',
      file: new File([new Uint8Array([2])], 'Next.wav', { type: 'audio/wav' }),
      videoId: null,
      playlistId: null,
    },
  ]);
  setState('playlist.currentQueueItemId', CURRENT_ID);
  setState('youtube.currentSubIndex', -1);
  setPlaybackYouTubePaused();
});

afterEach(() => {
  resetStandardHostManualOffsetTransaction();
  setYouTubePlayer(null);
  clearAllManagedTimers();
  vi.useRealTimers();
});

const requests = [
  {
    label: 'track selection',
    type: MSG.REQUEST_TRACK_CHANGE,
    queueItemId: NEXT_ID,
    target: NEXT_ID,
  },
  { label: 'next', type: MSG.REQUEST_NEXT_TRACK, queueItemId: CURRENT_ID, target: NEXT_ID },
  { label: 'previous', type: MSG.REQUEST_PREV_TRACK, queueItemId: CURRENT_ID, target: PREVIOUS_ID },
];

describe.each(requests)('operator $label during the host iframe seek', (request) => {
  async function deferRequest(conn: FiringConn) {
    const seek = beginPhysicalSeek();
    await handleData({ type: request.type, queueItemId: request.queueItemId }, conn);
    expect(getState('playlist.currentQueueItemId')).toBe(CURRENT_ID);
    expect(getState('youtube.currentSubIndex')).toBe(-1);
    expect(loadAndBroadcastFile).not.toHaveBeenCalled();
    expect(isStandardHostManualOffsetTransactionPending()).toBe(true);
    return seek;
  }

  it('drops the deferred request after the host revokes playback authority', async () => {
    const conn = connectOperator();
    const seek = await deferRequest(conn);
    bus.emit('network:revoke-standard-room-administrator', { memberId: MEMBER_ID });
    expect(verifyPeerCapability(conn, 'playback.control')).toBe(false);
    expect(getState('playlist.currentQueueItemId')).toBe(CURRENT_ID);
    expect(getState('playback.mode')).toBe('youtube');
    expect(getState('youtube.currentSubIndex')).toBe(-1);
    expect(isStandardHostManualOffsetTransactionPending()).toBe(true);

    await seek.finish();

    expect(getState('playlist.currentQueueItemId')).toBe(CURRENT_ID);
    expect(loadAndBroadcastFile).not.toHaveBeenCalled();
    expect(conn.send.mock.calls.map(([frame]) => frame)).not.toContainEqual(
      expect.objectContaining({ type: MSG.FILE_PREPARE }),
    );
  });

  it('does not carry an old request onto a newly authorized connection with the same peer ID', async () => {
    const conn = connectOperator();
    const seek = await deferRequest(conn);
    const replacement = connectOperator();
    expect(conn.close).toHaveBeenCalledOnce();
    expect(verifyPeerCapability(conn, 'playback.control')).toBe(false);
    expect(verifyPeerCapability(replacement, 'playback.control')).toBe(true);
    expect(getState('playlist.currentQueueItemId')).toBe(CURRENT_ID);
    expect(getState('playback.mode')).toBe('youtube');
    expect(getState('youtube.currentSubIndex')).toBe(-1);
    expect(isStandardHostManualOffsetTransactionPending()).toBe(true);

    await seek.finish();

    expect(getState('playlist.currentQueueItemId')).toBe(CURRENT_ID);
    expect(loadAndBroadcastFile).not.toHaveBeenCalled();
    expect(replacement.send.mock.calls.map(([frame]) => frame)).not.toContainEqual(
      expect.objectContaining({ type: MSG.FILE_PREPARE }),
    );
  });

  it('executes once after the physical seek settles while the same operator remains authorized', async () => {
    const conn = connectOperator();
    const seek = await deferRequest(conn);

    await seek.finish();

    expect(getState('playlist.currentQueueItemId')).toBe(request.target);
    expect(loadAndBroadcastFile).toHaveBeenCalledOnce();
    expect(vi.mocked(loadAndBroadcastFile).mock.calls[0]?.[1]).toBe(request.target);
    expect(conn.send.mock.calls.map(([frame]) => frame)).toContainEqual(
      expect.objectContaining({ type: MSG.FILE_PREPARE, queueItemId: request.target }),
    );
  });
});

describe('operator requests while the host shares system audio', () => {
  const requestId = '44444444-4444-4444-8444-444444444444';
  const rows = () => getState('playlist.items').map((item) => item.queueItemId);
  const sent = (conn: FiringConn) => conn.send.mock.calls.map(([frame]) => frame);
  let endShare: ReturnType<typeof vi.fn<() => void>>;

  beforeEach(() => {
    claimPlaybackOwner('system-audio');
    endShare = vi.fn<() => void>();
    bus.on('system-audio:force-stop', endShare);
    onTestFinished(configureSystemAudioCaptureActivityProbe(() => true));
    onTestFinished(() => bus.off('system-audio:force-stop', endShare));
  });

  function expectShareKept(): void {
    expect(endShare).not.toHaveBeenCalled();
    expect(loadAndBroadcastFile).not.toHaveBeenCalled();
    expect(getState('playlist.currentQueueItemId')).toBe(CURRENT_ID);
    expect(rows()).toEqual([PREVIOUS_ID, CURRENT_ID, NEXT_ID]);
  }

  it.each([
    { type: MSG.REQUEST_TRACK_CHANGE, queueItemId: NEXT_ID },
    { type: MSG.REQUEST_NEXT_TRACK, queueItemId: CURRENT_ID },
    { type: MSG.REQUEST_PREV_TRACK, queueItemId: CURRENT_ID },
    { type: MSG.REQUEST_PLAY, queueItemId: CURRENT_ID },
    { type: MSG.REQUEST_YOUTUBE_PLAY, queueItemId: CURRENT_ID },
    { type: MSG.REQUEST_YOUTUBE_SUB_SEEK, queueItemId: CURRENT_ID, subIdx: 0 },
  ])('keeps the share and tells the operator for $type', async (request) => {
    const conn = connectOperator();

    await handleData(request, conn);
    await vi.advanceTimersByTimeAsync(1_000);

    expectShareKept();
    expect(sent(conn)).toContainEqual({
      type: MSG.OPERATOR_TOAST,
      i18nKey: 'system_audio.sharing',
    });
  });

  it('does not start the first row for an operator while nothing is selected', async () => {
    setState('playlist.currentQueueItemId', null);
    const conn = connectOperator();

    await handleData({ type: MSG.REQUEST_PLAY, queueItemId: PREVIOUS_ID }, conn);
    await vi.advanceTimersByTimeAsync(1_000);

    expect(endShare).not.toHaveBeenCalled();
    expect(getState('playlist.currentQueueItemId')).toBeNull();
    expect(sent(conn)).toContainEqual({
      type: MSG.OPERATOR_TOAST,
      i18nKey: 'system_audio.sharing',
    });
  });

  it.each([
    { type: MSG.REQUEST_PLAYLIST_REMOVE, queueItemIds: [CURRENT_ID] },
    { type: MSG.REQUEST_PLAYLIST_REORDER, queueItemId: NEXT_ID, beforeQueueItemId: PREVIOUS_ID },
    { type: MSG.REQUEST_PLAYLIST_SWITCH, slot: 1 },
    {
      type: MSG.REQUEST_PLAYLIST_TRANSFER,
      queueItemIds: [CURRENT_ID],
      targetSlots: [1],
      mode: 'move' as const,
    },
  ])('refuses $type and gives the reason', async (request) => {
    const conn = connectOperator();

    await handleData({ ...request, requestId, baseRevision: getState('playlist.revision') }, conn);

    expectShareKept();
    const settled = sent(conn).filter(
      (frame) =>
        (frame as { type?: string }).type === MSG.OPERATOR_QUEUE_MUTATION_RESULT &&
        (frame as { phase?: string }).phase === 'settled',
    );
    expect(settled).toEqual([
      expect.objectContaining({ requestId, outcome: 'rejected', code: 'system-audio' }),
    ]);
  });

  it('refuses a selection kept behind the iframe seek when the share started meanwhile', async () => {
    setPlaybackYouTubePaused();
    const probe = vi.fn(() => false);
    onTestFinished(configureSystemAudioCaptureActivityProbe(probe));
    const conn = connectOperator();
    const seek = beginPhysicalSeek();
    await handleData({ type: MSG.REQUEST_TRACK_CHANGE, queueItemId: NEXT_ID }, conn);

    probe.mockReturnValue(true);
    await seek.finish();

    expectShareKept();
  });
});

it('retains only the latest authorized navigation during the real iframe wait', async () => {
  const conn = connectOperator();
  const seek = beginPhysicalSeek();
  await handleData({ type: MSG.REQUEST_NEXT_TRACK, queueItemId: CURRENT_ID }, conn);
  await handleData({ type: MSG.REQUEST_PREV_TRACK, queueItemId: CURRENT_ID }, conn);

  await seek.finish();

  expect(getState('playlist.currentQueueItemId')).toBe(PREVIOUS_ID);
  expect(loadAndBroadcastFile).toHaveBeenCalledOnce();
  expect(vi.mocked(loadAndBroadcastFile).mock.calls[0]?.[1]).toBe(PREVIOUS_ID);
});

it('keeps a later host-local selection when the earlier requester loses authority', async () => {
  const conn = connectOperator();
  const seek = beginPhysicalSeek();
  await handleData({ type: MSG.REQUEST_PREV_TRACK, queueItemId: CURRENT_ID }, conn);
  await playTrack(NEXT_ID);
  bus.emit('network:revoke-standard-room-administrator', { memberId: MEMBER_ID });

  await seek.finish();

  expect(getState('playlist.currentQueueItemId')).toBe(NEXT_ID);
  expect(loadAndBroadcastFile).toHaveBeenCalledOnce();
  expect(vi.mocked(loadAndBroadcastFile).mock.calls[0]?.[1]).toBe(NEXT_ID);
});

describe('quick presses of Next and Previous over a slow link', () => {
  const FIRST_ID = '55555555-5555-4555-8555-555555555555';
  const LAST_ID = '66666666-6666-4666-8666-666666666666';
  const selected = () => getState('playlist.currentQueueItemId');
  let operator: FiringConn;
  /** One press on a device that still shows `shown`. */
  const press = (type: string, shown: string | null, stepId?: number, conn = operator) =>
    handleData({ type, queueItemId: shown, ...(stepId === undefined ? {} : { stepId }) }, conn);

  beforeEach(() => {
    const file = (queueItemId: string) => ({
      queueItemId,
      type: 'file' as const,
      name: `${queueItemId}.wav`,
      file: new File([new Uint8Array([1])], `${queueItemId}.wav`, { type: 'audio/wav' }),
      videoId: null,
      playlistId: null,
    });
    setState('playlist.items', [FIRST_ID, PREVIOUS_ID, CURRENT_ID, NEXT_ID, LAST_ID].map(file));
    setState('playlist.currentQueueItemId', FIRST_ID);
    setState('playback.mode', 'file');
    operator = connectOperator();
  });

  it('moves one track for each press of the same administrator', async () => {
    await press(MSG.REQUEST_NEXT_TRACK, FIRST_ID, 1);
    await press(MSG.REQUEST_NEXT_TRACK, FIRST_ID, 2);
    await press(MSG.REQUEST_NEXT_TRACK, FIRST_ID, 3);
    expect(selected()).toBe(NEXT_ID);
    // The first answer has arrived there, the other two are on their way.
    await press(MSG.REQUEST_PREV_TRACK, PREVIOUS_ID, 4);
    expect(selected()).toBe(CURRENT_ID);
  });

  it('moves one track when two administrators press at the same moment', async () => {
    const other = connectOperator('other-device');
    await press(MSG.REQUEST_NEXT_TRACK, FIRST_ID, 1);
    await press(MSG.REQUEST_NEXT_TRACK, FIRST_ID, 1, other);
    await press(MSG.REQUEST_NEXT_TRACK, FIRST_ID, 2, other);
    expect(selected()).toBe(PREVIOUS_ID);
    await press(MSG.REQUEST_NEXT_TRACK, FIRST_ID, 2);
    expect(selected()).toBe(CURRENT_ID);
  });

  it('drops the rest of the presses once somebody else has chosen a track', async () => {
    await press(MSG.REQUEST_NEXT_TRACK, FIRST_ID, 1);
    await playTrack(LAST_ID);
    await press(MSG.REQUEST_PREV_TRACK, FIRST_ID, 2);
    await press(MSG.REQUEST_PREV_TRACK, FIRST_ID, 3);
    expect(selected()).toBe(LAST_ID);
    await press(MSG.REQUEST_PREV_TRACK, LAST_ID, 4);
    expect(selected()).toBe(NEXT_ID);
  });

  describe('inside a YouTube playlist', () => {
    const video = () => getState('youtube.currentSubIndex');
    /** One press on a device that still shows this video of the playlist. */
    const pressAt = (type: string, subIndex: number, stepId: number, conn = operator) =>
      handleData({ type, queueItemId: CURRENT_ID, subIndex, stepId }, conn);

    beforeEach(() => {
      const ids = Array.from({ length: 6 }, (_, index) => `listVideo0${index}`);
      setState('playlist.items', [
        {
          queueItemId: CURRENT_ID,
          type: 'youtube',
          name: 'List',
          videoId: ids[0]!,
          playlistId: 'PL_STEPS',
        },
      ]);
      setState('youtube.subItemsMap', { PL_STEPS: { ids, titles: ids, manifestComplete: true } });
      setState('playlist.currentQueueItemId', CURRENT_ID);
      setState('youtube.currentSubIndex', 1);
      setPlaybackYouTubePaused();
      setYouTubePlayer({
        getCurrentTime: () => 0,
        cueVideoById: vi.fn(),
        loadVideoById: vi.fn(),
      } as unknown as YouTubePlayerInstance);
      const load: Parameters<typeof bus.on<'youtube:load'>>[1] = (...[, , , , subIndex]) =>
        setState('youtube.currentSubIndex', subIndex ?? 0);
      bus.on('youtube:load', load);
      onTestFinished(() => bus.off('youtube:load', load));
    });

    it('moves one video when the host and an administrator press at the same moment', async () => {
      playNextTrack();
      expect(video()).toBe(2);
      await pressAt(MSG.REQUEST_NEXT_TRACK, 1, 1);
      expect(video()).toBe(2);
      await pressAt(MSG.REQUEST_NEXT_TRACK, 2, 2);
      expect(video()).toBe(3);
    });

    it('moves one video when two administrators press at the same moment', async () => {
      const other = connectOperator('other-device');
      await pressAt(MSG.REQUEST_NEXT_TRACK, 1, 1);
      await pressAt(MSG.REQUEST_NEXT_TRACK, 1, 1, other);
      expect(video()).toBe(2);
    });

    it('moves one video for each press of the same administrator', async () => {
      await pressAt(MSG.REQUEST_NEXT_TRACK, 1, 1);
      await pressAt(MSG.REQUEST_NEXT_TRACK, 1, 2);
      await pressAt(MSG.REQUEST_NEXT_TRACK, 1, 3);
      expect(video()).toBe(4);
      await pressAt(MSG.REQUEST_PREV_TRACK, 2, 4);
      expect(video()).toBe(3);
    });

    it('drops the second press once the host has moved on in between', async () => {
      await pressAt(MSG.REQUEST_NEXT_TRACK, 1, 1);
      playNextTrack();
      expect(video()).toBe(3);
      await pressAt(MSG.REQUEST_NEXT_TRACK, 1, 2);
      expect(video()).toBe(3);
    });
  });

  it('ignores a late press that names no step', async () => {
    await press(MSG.REQUEST_NEXT_TRACK, FIRST_ID);
    await press(MSG.REQUEST_NEXT_TRACK, FIRST_ID);
    expect(selected()).toBe(PREVIOUS_ID);
  });
});

it('numbers the presses of an administrator', () => {
  const conn = { peer: 'host-device', open: true, send: vi.fn() } as unknown as FiringConn;
  setState('network.appRole', 'guest');
  setState('network.hostConn', conn);
  setState('network.isOperator', true);
  setState('network.standardRoomCapabilities', ['playback.control']);
  playNextTrack();
  playPrevTrack();
  playNextTrack();
  const steps = conn.send.mock.calls
    .map(([frame]) => frame as { type: string; stepId: number })
    .filter(({ type }) => type === MSG.REQUEST_NEXT_TRACK || type === MSG.REQUEST_PREV_TRACK);
  expect(steps.map(({ type }) => type)).toEqual([
    MSG.REQUEST_NEXT_TRACK,
    MSG.REQUEST_PREV_TRACK,
    MSG.REQUEST_NEXT_TRACK,
  ]);
  const first = steps[0]!.stepId;
  expect(steps.map(({ stepId }) => stepId)).toEqual([first, first + 1, first + 2]);
});

it.each([
  ['a video of a playlist', 'PL_STEPS', 3, true, 3],
  ['a playlist whose video is unknown here', 'PL_STEPS', -1, true, undefined],
  ['a playlist whose video failed here', 'PL_STEPS', 3, false, undefined],
  ['a single video', null, 0, true, undefined],
])('names %s with a press of an administrator', (_name, playlistId, shown, plays, sent) => {
  const conn = { peer: 'host-device', open: true, send: vi.fn() } as unknown as FiringConn;
  setState('network.appRole', 'guest');
  setState('network.hostConn', conn);
  setState('network.isOperator', true);
  setState('network.standardRoomCapabilities', ['playback.control']);
  setState('playlist.items', [
    { queueItemId: CURRENT_ID, type: 'youtube', name: 'Row', videoId: 'video-a', playlistId },
  ]);
  setState('youtube.currentSubIndex', shown);
  setState('playback.mode', plays ? 'youtube' : null);
  playNextTrack();
  expect(conn.send.mock.lastCall?.[0]).toEqual({
    type: MSG.REQUEST_NEXT_TRACK,
    queueItemId: CURRENT_ID,
    ...(sent === undefined ? {} : { subIndex: sent }),
    stepId: expect.any(Number),
  });
});
