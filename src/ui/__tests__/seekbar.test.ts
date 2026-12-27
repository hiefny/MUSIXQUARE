/**
 * @vitest-environment jsdom
 */
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getState, resetState, setState } from '../../core/state.ts';
import { PLAYBACK_STATE } from '../../core/constants.ts';
import { bus } from '../../core/events.ts';
import { clearAllManagedTimers } from '../../core/timers.ts';
import { initSeekBar, seekFromTimeLink } from '../seekbar.ts';
import { showToast } from '../toast.ts';
import { installRangeDragGuard } from '../range-drag.ts';
import { setCurrentAudioBuffer } from '../../player/_state.ts';
import { expectOperatorSeek, initOperatorSeek } from '../../player/operator-seek.ts';
import { setPlaybackLifecycleState } from '../../player/ownership.ts';
import { HOST_SILENCE_MS } from '../../network/host-presence.ts';
import {
  getCurrentTrackLength,
  getTrackPosition,
  isFilePipelineBusyForPlay,
  seekTo,
} from '../../player/transport.ts';
import { isProPlaybackTrackSelectionPending } from '../../pro-room/playback-authority-hooks.ts';
import { STANDARD_ROOM_OWNER_PRODUCT_CAPABILITIES } from '../../network/standard-room-authority.ts';
import { t } from '../../i18n/index.ts';
import { markStandardRoomAuthorityConfirmed, setRoomContext } from '../../rooms/authority.ts';
import type { DataConnection } from '../../types/index.ts';
import { registerYouTubeStartClaim } from '../../youtube/start-ownership.ts';
import {
  isYouTubeZeroStartInFlight,
  isYouTubeZeroStartProtocolActive,
} from '../../youtube/zero-start.ts';

const QUEUE_ITEM_ID = '10000000-0000-4000-8000-000000000001';

function seekPointer(type: string, pointerId: number, clientX = 200): MouseEvent {
  const event = new MouseEvent(type, { button: 0, clientX, bubbles: true, cancelable: true });
  Object.defineProperty(event, 'pointerId', { value: pointerId });
  return event;
}

/** What a screen reader gets as the bar's description. */
function describedBy(slider: HTMLInputElement): string {
  return (slider.getAttribute('aria-describedby') ?? '')
    .split(' ')
    .map((id) => document.getElementById(id)?.textContent ?? '')
    .join(' ');
}

const zeroStartFacade = vi.hoisted(() => ({ active: false, inFlight: false }));

vi.mock('../../player/transport.ts', () => ({
  fmtTime: vi.fn((seconds: number) => `fmt:${Math.floor(seconds)}`),
  getCurrentTrackLength: vi.fn(() => 0),
  getTrackPosition: vi.fn(() => 0),
  isFilePipelineBusyForPlay: vi.fn(() => false),
  seekTo: vi.fn(() => true),
}));

vi.mock('../toast.ts', async (importOriginal): Promise<Record<string, unknown>> => {
  const actual = await importOriginal<typeof import('../toast.ts')>();
  return { ...actual, showToast: vi.fn(actual.showToast) };
});

vi.mock('../../pro-room/playback-authority-hooks.ts', () => ({
  isProPlaybackTrackSelectionPending: vi.fn(() => false),
}));

vi.mock('../../youtube/zero-start.ts', () => ({
  isYouTubeZeroStartInFlight: vi.fn(() => zeroStartFacade.inFlight),
  isYouTubeZeroStartProtocolActive: vi.fn(() => zeroStartFacade.active),
}));

beforeEach(() => {
  resetState();
  bus.clear();
  clearAllManagedTimers();
  vi.mocked(seekTo).mockClear();
  vi.mocked(showToast).mockClear();
  vi.mocked(getCurrentTrackLength).mockReturnValue(0);
  vi.mocked(getTrackPosition).mockReturnValue(0);
  vi.mocked(isFilePipelineBusyForPlay).mockReturnValue(false);
  vi.mocked(isProPlaybackTrackSelectionPending).mockReturnValue(false);
  zeroStartFacade.active = false;
  zeroStartFacade.inFlight = false;
  // player.ts does not load here: the start ledger reads the run's two
  // exports, as player.ts registers them.
  registerYouTubeStartClaim('standard-run', [
    () => isYouTubeZeroStartInFlight(),
    () => isYouTubeZeroStartProtocolActive(),
    () => false,
  ]);
  document.body.innerHTML = `
    <input id="seek-slider" type="range" value="0" max="120" />
    <span id="time-curr"></span>
    <span id="time-dur"></span>
  `;
});

describe('chat time links', () => {
  function playFile(activity: 'playing' | 'paused' | 'pending' = 'playing'): void {
    setState('playback.mode', 'file');
    setState('playback.activity', activity);
    setState('playlist.currentQueueItemId', QUEUE_ITEM_ID);
  }

  it('says that the track is shorter instead of ending it', () => {
    playFile();
    vi.mocked(getCurrentTrackLength).mockReturnValue(180);

    seekFromTimeLink(1170, '19:30');

    expect(seekTo).not.toHaveBeenCalled();
    expect(showToast).toHaveBeenCalledExactlyOnceWith(t('chat.seek_past_end', { time: '19:30' }));
  });

  it.each([
    ['the exact end', 180, 180],
    ['a length not known yet', 0, 1170],
  ])('follows the link at %s', (_label, length, seconds) => {
    playFile();
    vi.mocked(getCurrentTrackLength).mockReturnValue(length);

    seekFromTimeLink(seconds, 'time');

    expect(seekTo).toHaveBeenCalledExactlyOnceWith(seconds);
    expect(showToast).not.toHaveBeenCalled();
  });

  it('does not measure the track that a selection in a PRO room is about to replace', () => {
    playFile();
    vi.mocked(getCurrentTrackLength).mockReturnValue(180);
    vi.mocked(isProPlaybackTrackSelectionPending).mockReturnValue(true);

    seekFromTimeLink(300, '5:00');

    // seekTo refuses it with the reason.
    expect(seekTo).toHaveBeenCalledExactlyOnceWith(300);
    expect(showToast).not.toHaveBeenCalled();
  });

  it.each([
    ['no media', (): void => {}, 'player.no_media'],
    [
      'a file being prepared',
      () => {
        playFile('pending');
        vi.mocked(isFilePipelineBusyForPlay).mockReturnValue(true);
      },
      'toast.sync_not_ready',
    ],
    [
      'shared system audio',
      () => {
        setState('playback.mode', 'system-audio');
        setState('playback.activity', 'playing');
      },
      'player.seek_unavailable_system_audio',
    ],
  ] as const)('gives the reason the bar gives for %s', (_label, arrange, key) => {
    arrange();

    seekFromTimeLink(90, '1:30');

    expect(seekTo).not.toHaveBeenCalled();
    expect(showToast).toHaveBeenCalledExactlyOnceWith(t(key));
  });

  it('still moves a YouTube start that is being prepared', () => {
    setState('playback.mode', 'youtube');
    setState('playback.activity', 'playing');
    zeroStartFacade.inFlight = true;
    zeroStartFacade.active = true;

    seekFromTimeLink(90, '1:30');

    expect(seekTo).toHaveBeenCalledExactlyOnceWith(90);
  });

  it("sends an administrator's press to the host while this device still loads", () => {
    const host = { peer: 'host', open: true } as DataConnection;
    setState('network.appRole', 'guest');
    setState('network.hostConn', host);
    playFile('pending');
    vi.mocked(isFilePipelineBusyForPlay).mockReturnValue(true);

    seekFromTimeLink(90, '1:30');

    expect(seekTo).toHaveBeenCalledExactlyOnceWith(90);
    expect(showToast).not.toHaveBeenCalled();
  });
});

describe('the length of a file while the track changes', () => {
  const NEXT_ID = '10000000-0000-4000-8000-000000000002';
  const slider = () => document.getElementById('seek-slider') as HTMLInputElement;
  const total = () => document.getElementById('time-dur')?.textContent;

  function load(queueItemId: string, duration: number): void {
    setState('playlist.currentQueueItemId', queueItemId);
    setCurrentAudioBuffer({ duration } as AudioBuffer);
    setState('files.current', {
      queueItemId,
      indexHint: 0,
      name: 'track.mp3',
      mime: 'audio/mpeg',
      size: 1,
      sessionId: 1,
      blob: new File(['a'], 'track.mp3'),
    });
  }

  beforeEach(() => {
    load(QUEUE_ITEM_ID, 12);
    setState('playback.mode', 'file');
    setState('playback.activity', 'playing');
    initSeekBar();
    bus.emit('ui:duration-update', 12);
    expect(total()).toBe('fmt:12');
  });
  afterEach(() => setCurrentAudioBuffer(null));

  it.each(['stops before', 'stops after'] as const)(
    'is unknown until the next file is ready when the old one %s the selection',
    (order) => {
      if (order === 'stops before') bus.emit('ui:seek-reset');
      setState('playlist.currentQueueItemId', NEXT_ID);
      if (order === 'stops after') bus.emit('ui:seek-reset');
      setState('playback.activity', 'pending');

      expect(total()).toBe('-:--');
      expect(slider().max).toBe('0');
      expect(document.getElementById('time-curr')?.textContent).toBe('0:00');

      load(NEXT_ID, 45);
      bus.emit('ui:duration-update', 45);
      expect(total()).toBe('fmt:45');
      expect(slider().max).toBe('45');
    },
  );

  it('stays for a restart of the same file, also while it is prepared again', () => {
    bus.emit('ui:seek-reset');
    expect(total()).toBe('fmt:12');

    vi.mocked(isFilePipelineBusyForPlay).mockReturnValue(true);
    setCurrentAudioBuffer(null);
    bus.emit('ui:seek-reset');
    expect(total()).toBe('fmt:12');
    expect(slider().max).toBe('12');
  });

  it('comes back when the selection returns to the file that is still loaded', () => {
    setState('playlist.currentQueueItemId', NEXT_ID);
    expect(total()).toBe('-:--');
    vi.mocked(getCurrentTrackLength).mockReturnValue(12);
    setState('playlist.currentQueueItemId', QUEUE_ITEM_ID);
    expect(total()).toBe('fmt:12');
    expect(slider().max).toBe('12');
  });

  it('is not the one of the video before the file when the file is prepared', () => {
    setState('playback.mode', 'youtube');
    bus.emit('ui:time-update', '0:01', '3:00', 1, 180);
    expect(total()).toBe('3:00');
    setCurrentAudioBuffer(null);
    setState('playlist.currentQueueItemId', NEXT_ID);
    setState('playback.mode', 'file');
    expect(total()).toBe('-:--');
    expect(slider().max).toBe('0');
  });

  it('is not the one of the file before a video when the next file is prepared', () => {
    setState('playback.mode', 'youtube');
    setState('playlist.currentQueueItemId', NEXT_ID);
    setState('playback.mode', null);
    vi.mocked(isFilePipelineBusyForPlay).mockReturnValue(true);
    setState('playback.mode', 'file');
    expect(total()).toBe('-:--');
  });
});

describe('initSeekBar playback mode gates', () => {
  it('updates pending permission feedback without enabling the seek gesture', () => {
    const host = { peer: 'host', open: true } as DataConnection;
    setState('network.appRole', 'guest');
    setState('network.hostConn', host);
    setState('playback.mode', 'file');
    setState('playback.activity', 'paused');
    initSeekBar();
    const slider = document.getElementById('seek-slider') as HTMLInputElement;
    // The hint names the check in one phrase; a denied drag keeps the toast.
    expect(slider.title).toBe(t('player.playback_control_checking_tip'));
    expect(slider.getAttribute('aria-disabled')).toBe('true');

    markStandardRoomAuthorityConfirmed(host);
    bus.emit('network:role-badge-update');
    expect(slider.title).toBe(t('player.playback_control_required_tip'));

    const context = {
      kind: 'pro' as const,
      roomId: '000001',
      role: 'member' as const,
      coordinatorId: null,
      epoch: 1,
      snapshotRevision: 1,
      capabilities: ['playback.control' as const],
    };
    setRoomContext(context, 'pending');
    expect(slider.title).toBe(t('player.playback_control_checking_tip'));
    slider.value = '50';
    slider.dispatchEvent(new Event('change'));
    expect(seekTo).not.toHaveBeenCalled();

    setRoomContext(context);
    expect(slider.getAttribute('aria-disabled')).toBe('false');
    expect(slider.hasAttribute('title')).toBe(false);
  });

  it('repaints authoritative position changes while file playback remains paused', () => {
    setState('playback.mode', 'file');
    setState('playback.activity', 'paused');
    initSeekBar();
    setState('player.pausedAt', 42);
    expect((document.getElementById('seek-slider') as HTMLInputElement).value).toBe('42');
    expect(document.getElementById('time-curr')?.textContent).toBe('fmt:42');
    setState('player.pausedAt', 17);
    expect((document.getElementById('seek-slider') as HTMLInputElement).value).toBe('17');
  });

  it('shows where a loaded file will start before its first Play, but not while it loads', () => {
    const slider = document.getElementById('seek-slider') as HTMLInputElement;
    setState('playlist.currentQueueItemId', QUEUE_ITEM_ID);
    setPlaybackLifecycleState(PLAYBACK_STATE.DECODING);
    initSeekBar();
    setState('player.pausedAt', 42);
    expect(slider.value).toBe('0');
    setState('player.pausedAt', 0);

    setPlaybackLifecycleState(PLAYBACK_STATE.READY);
    expect(getState('playback.activity')).toBe('pending');
    bus.emit('ui:duration-update', 60);
    expect(slider.value).toBe('0');
    setState('player.pausedAt', 30);
    expect(slider.value).toBe('30');
    expect(document.getElementById('time-curr')?.textContent).toBe('fmt:30');
  });

  it('restores a paused late join position when decoding publishes the duration', () => {
    setState('playback.mode', 'file');
    setState('playback.activity', 'paused');
    setState('player.pausedAt', 240);
    initSeekBar();
    const slider = document.getElementById('seek-slider') as HTMLInputElement;
    slider.max = '0';
    bus.emit('ui:seek-reset');
    expect(slider.value).toBe('0');
    bus.emit('ui:duration-update', 600);
    expect(slider.value).toBe('240');
    expect(document.getElementById('time-curr')?.textContent).toBe('fmt:240');
  });

  it('does not overwrite a playing timeline when its stored resume position changes', () => {
    setState('playback.mode', 'file');
    setState('playback.activity', 'playing');
    initSeekBar();
    const slider = document.getElementById('seek-slider') as HTMLInputElement;
    slider.value = '50';
    setState('player.pausedAt', 10);
    bus.emit('ui:duration-update', 600);
    expect(slider.value).toBe('50');
  });

  it('keeps the current seek draft when a paused update arrives', () => {
    setState('playback.mode', 'file');
    setState('playback.activity', 'paused');
    initSeekBar();
    const slider = document.getElementById('seek-slider') as HTMLInputElement;
    slider.value = '50';
    setState('player.isSeeking', true);
    setState('player.pausedAt', 10);
    bus.emit('ui:duration-update', 600);
    expect(slider.value).toBe('50');
  });

  it('cancels its animation without cancelling an unrelated timer with the same handle', () => {
    vi.useFakeTimers();
    const unrelatedTimer = vi.fn();
    const timerId = window.setTimeout(unrelatedTimer, 20);
    const cancelFrame = vi.fn();
    vi.stubGlobal(
      'requestAnimationFrame',
      vi.fn(() => timerId),
    );
    vi.stubGlobal('cancelAnimationFrame', cancelFrame);
    try {
      setState('playback.mode', 'file');
      setState('playback.activity', 'playing');
      initSeekBar();
      bus.emit('ui:loop-start');
      bus.emit('ui:seek-reset');

      expect(cancelFrame).toHaveBeenCalledWith(timerId);
      vi.advanceTimersByTime(20);
      expect(unrelatedTimer).toHaveBeenCalledOnce();
    } finally {
      bus.emit('ui:seek-reset');
      clearAllManagedTimers();
      vi.unstubAllGlobals();
      vi.useRealTimers();
    }
  });

  it('cancels its system-audio timer without cancelling an unrelated animation with the same handle', () => {
    vi.useFakeTimers();
    const frames = new Map<number, FrameRequestCallback>();
    let nextFrameId = 17;
    const requestFrame = vi.fn((callback: FrameRequestCallback) => {
      const id = nextFrameId++;
      frames.set(id, callback);
      return id;
    });
    vi.stubGlobal('requestAnimationFrame', requestFrame);
    vi.stubGlobal(
      'cancelAnimationFrame',
      vi.fn((id: number) => frames.delete(id)),
    );
    const scheduleTimeout = window.setTimeout.bind(window);
    // Vitest can expose Node-style timer objects; browsers return numeric IDs.
    const timeouts = vi
      .spyOn(window, 'setTimeout')
      .mockImplementation(
        (handler, delay) =>
          Number(scheduleTimeout(handler, delay)) as unknown as ReturnType<
            typeof window.setTimeout
          >,
      );
    try {
      setState('playback.mode', 'system-audio');
      setState('playback.activity', 'playing');
      initSeekBar();
      bus.emit('ui:loop-start');
      const firstFrame = frames.get(17)!;
      frames.delete(17);
      firstFrame(0);
      const pollIndex = timeouts.mock.calls.findIndex(([, delay]) => delay === 1000);
      expect(pollIndex).toBeGreaterThanOrEqual(0);
      const pollTimerId = timeouts.mock.results[pollIndex]!.value as number;
      nextFrameId = pollTimerId;
      const unrelatedAnimation = vi.fn();
      requestAnimationFrame(unrelatedAnimation);

      bus.emit('ui:seek-reset');
      expect(frames.has(pollTimerId)).toBe(true);
      frames.get(pollTimerId)!(20);
      expect(unrelatedAnimation).toHaveBeenCalledOnce();
      vi.advanceTimersByTime(1000);
      expect(requestFrame).toHaveBeenCalledTimes(2);
    } finally {
      bus.emit('ui:seek-reset');
      clearAllManagedTimers();
      timeouts.mockRestore();
      vi.unstubAllGlobals();
      vi.useRealTimers();
    }
  });

  it('blocks seek interaction while system audio owns playback', () => {
    setState('playback.mode', 'system-audio');
    setState('playback.activity', 'playing');
    initSeekBar();

    const slider = document.getElementById('seek-slider') as HTMLInputElement;
    slider.value = '30';
    slider.dispatchEvent(new Event('input'));
    expect(slider.value).toBe('0');

    slider.value = '45';
    slider.dispatchEvent(new Event('change'));
    expect(slider.value).toBe('0');
    expect(slider.max).toBe('0');
    // The description is the bar's one-phrase state, not the toast, and the
    // value does not repeat it.
    expect(slider.getAttribute('aria-valuetext')).toBe('0:00');
    expect(describedBy(slider)).toBe(t('system_audio.sharing'));
    expect(document.getElementById('time-curr')?.textContent).toBe('-:--');
    expect(document.getElementById('time-dur')?.textContent).toBe('-:--');
    expect(seekTo).not.toHaveBeenCalled();
  });

  it('leaves the bar unavailable through the one control-hint owner', () => {
    setState('playback.mode', 'system-audio');
    setState('playback.activity', 'playing');
    initSeekBar();
    const slider = document.getElementById('seek-slider') as HTMLInputElement;
    expect(slider.getAttribute('aria-disabled')).toBe('true');
    expect(slider.title).toBe(t('system_audio.sharing'));
    // The unavailable timeline and the seek gate both go through
    // setControlUnavailable; nothing in seekbar.ts writes aria-disabled itself.
    const source = readFileSync('src/ui/seekbar.ts', 'utf8');
    expect(source).not.toMatch(/setAttribute\(\s*'aria-disabled'/u);
  });

  it('allows seek interaction for paused file playback', () => {
    setState('playback.mode', 'file');
    setState('playback.activity', 'paused');
    initSeekBar();

    const slider = document.getElementById('seek-slider') as HTMLInputElement;
    const current = document.getElementById('time-curr');

    slider.value = '42';
    slider.dispatchEvent(new Event('input'));
    expect(current?.textContent).toBe('fmt:42');
    expect(slider.getAttribute('aria-valuetext')).toBe('fmt:42');

    slider.dispatchEvent(new Event('change'));
    expect(seekTo).toHaveBeenCalledWith(42);
  });

  it('projects a missing playback-control permission before a guest can drag', () => {
    setState('network.appRole', 'guest');
    setState('network.hostConn', { peer: 'host-1', open: true } as never);
    setState('playback.mode', 'file');
    setState('playback.activity', 'paused');
    vi.mocked(getTrackPosition).mockReturnValue(21);
    initSeekBar();

    const slider = document.getElementById('seek-slider') as HTMLInputElement;
    expect(slider.getAttribute('aria-disabled')).toBe('true');

    slider.value = '42';
    slider.dispatchEvent(new Event('change'));

    expect(slider.value).toBe('21');
    expect(seekTo).not.toHaveBeenCalled();
  });

  it('keeps physical host seek enabled through same-account sibling authority churn', () => {
    setState('network.appRole', 'host');
    setState('network.hostConn', null);
    setState('network.sessionCode', '123456');
    setState('setup.sessionStarted', true);
    setState('playback.mode', 'youtube');
    setState('playback.activity', 'playing');
    initSeekBar();

    const slider = document.getElementById('seek-slider') as HTMLInputElement;
    const expectHostSeekEnabled = () => {
      expect(getState('network.appRole')).toBe('host');
      expect(getState('network.hostConn')).toBeNull();
      expect(slider.getAttribute('aria-disabled')).toBe('false');
      expect(slider.hasAttribute('title')).toBe(false);
    };

    expectHostSeekEnabled();
    setState('network.standardRoomCapabilities', [...STANDARD_ROOM_OWNER_PRODUCT_CAPABILITIES]);
    expectHostSeekEnabled();
    setState('network.isOperator', true);
    expectHostSeekEnabled();
    setState('network.standardRoomCapabilities', null);
    expectHostSeekEnabled();
    setState('network.isOperator', false);
    expectHostSeekEnabled();

    slider.value = '42';
    slider.dispatchEvent(new Event('change'));
    expect(seekTo).toHaveBeenCalledWith(42);
  });

  it('restores and revokes seek with the exact host-account sibling capability projection', () => {
    setState('network.appRole', 'guest');
    setState('network.hostConn', { peer: 'host-1', open: true } as never);
    setState('playback.mode', 'youtube');
    setState('playback.activity', 'paused');
    vi.mocked(getTrackPosition).mockReturnValue(21);
    initSeekBar();

    const slider = document.getElementById('seek-slider') as HTMLInputElement;
    expect(slider.getAttribute('aria-disabled')).toBe('true');

    setState('network.standardRoomCapabilities', [...STANDARD_ROOM_OWNER_PRODUCT_CAPABILITIES]);
    setState('network.isOperator', true);
    expect(slider.getAttribute('aria-disabled')).toBe('false');

    slider.value = '42';
    slider.dispatchEvent(new Event('change'));
    expect(seekTo).toHaveBeenCalledWith(42);

    vi.mocked(seekTo).mockClear();
    setState('network.standardRoomCapabilities', null);
    setState('network.isOperator', false);
    expect(slider.getAttribute('aria-disabled')).toBe('true');

    slider.value = '55';
    slider.dispatchEvent(new Event('change'));
    expect(slider.value).toBe('21');
    expect(seekTo).not.toHaveBeenCalled();
  });

  it('releases host seek at PLAYING while zero-start finishes timeline calibration', () => {
    setState('network.appRole', 'host');
    setState('playback.mode', 'youtube');
    setState('playback.activity', 'playing');
    zeroStartFacade.active = true;
    zeroStartFacade.inFlight = true;
    const inFlight = vi.mocked(isYouTubeZeroStartInFlight);
    const protocolActive = vi.mocked(isYouTubeZeroStartProtocolActive);
    inFlight.mockClear();
    protocolActive.mockClear();
    initSeekBar();
    expect(inFlight).toHaveBeenCalled();

    const slider = document.getElementById('seek-slider') as HTMLInputElement;
    expect(slider.getAttribute('aria-disabled')).toBe('true');

    // handlePlayerStateChange(PLAYING) closes iframe ownership immediately,
    // while the protocol identity remains active for its 2.75s calibration.
    zeroStartFacade.inFlight = false;
    inFlight.mockClear();
    bus.emit('youtube:sync-loading', false, 'zero-start');
    expect(inFlight).toHaveBeenCalled();

    expect(zeroStartFacade.active).toBe(true);
    expect(slider.getAttribute('aria-disabled')).toBe('false');

    slider.value = '42';
    slider.dispatchEvent(new Event('change'));
    // The seek gate reads only the in-flight query, never the protocol one.
    expect(protocolActive).not.toHaveBeenCalled();
    expect(seekTo).toHaveBeenCalledWith(42);
  });

  it('blocks a seek draft while a replacement file is still preparing', () => {
    setState('network.appRole', 'host');
    setState('playback.mode', 'file');
    setState('playback.activity', 'playing');
    vi.mocked(isFilePipelineBusyForPlay).mockReturnValue(true);
    vi.mocked(getTrackPosition).mockReturnValue(14);
    initSeekBar();

    const slider = document.getElementById('seek-slider') as HTMLInputElement;
    expect(slider.getAttribute('aria-disabled')).toBe('true');
    // The hint is one state phrase; the denied-drag toast keeps its sentences.
    expect(slider.title).toBe(t('player.not_ready_tip'));
    expect(slider.title).not.toContain('\n');

    slider.value = '55';
    slider.dispatchEvent(new Event('input'));

    expect(slider.value).toBe('14');
    expect(getState('player.isSeeking')).toBe(false);
    expect(seekTo).not.toHaveBeenCalled();
  });

  it('blocks a seek while a PRO local-to-YouTube selection awaits server admission', () => {
    setState('playback.mode', 'file');
    setState('playback.activity', 'playing');
    vi.mocked(isProPlaybackTrackSelectionPending).mockReturnValue(true);
    vi.mocked(getTrackPosition).mockReturnValue(14);
    initSeekBar();

    const slider = document.getElementById('seek-slider') as HTMLInputElement;
    expect(slider.getAttribute('aria-disabled')).toBe('true');

    slider.value = '55';
    slider.dispatchEvent(new Event('input'));
    slider.dispatchEvent(new Event('change'));

    expect(slider.value).toBe('14');
    expect(getState('player.isSeeking')).toBe(false);
    expect(seekTo).not.toHaveBeenCalled();
  });

  it('keeps seek blocked through the PRO media transition after server admission', () => {
    setState('playback.mode', 'file');
    setState('playback.activity', 'playing');
    vi.mocked(getTrackPosition).mockReturnValue(14);
    initSeekBar();

    bus.emit('pro-playback:transition-loading', true);
    const slider = document.getElementById('seek-slider') as HTMLInputElement;
    expect(slider.getAttribute('aria-disabled')).toBe('true');

    slider.value = '55';
    slider.dispatchEvent(new Event('change'));
    expect(slider.value).toBe('14');
    expect(seekTo).not.toHaveBeenCalled();

    bus.emit('pro-playback:transition-loading', false);
    expect(slider.getAttribute('aria-disabled')).toBe('false');
  });

  it('freezes file interpolation immediately at the exact paused position', () => {
    setState('playback.mode', 'file');
    setState('playback.activity', 'playing');
    vi.mocked(getTrackPosition).mockReturnValue(18.25);
    initSeekBar();
    bus.emit('ui:loop-start');

    setState('playback.activity', 'paused');

    expect((document.getElementById('seek-slider') as HTMLInputElement).value).toBe('18.25');
    expect(document.getElementById('time-curr')?.textContent).toBe('fmt:18');
  });

  it('pins a PRO seek target through stale time updates and the internal prepare reset', () => {
    setState('playback.mode', 'file');
    setState('playback.activity', 'playing');
    setState('playlist.currentQueueItemId', QUEUE_ITEM_ID);
    vi.mocked(seekTo).mockImplementationOnce((targetSeconds) => {
      bus.emit('pro-playback:ui-control-pending', {
        token: 41,
        kind: 'seek',
        queueItemId: QUEUE_ITEM_ID,
        targetSeconds,
        wasPlaying: true,
      });
      return true;
    });
    initSeekBar();

    const slider = document.getElementById('seek-slider') as HTMLInputElement;
    const current = document.getElementById('time-curr');
    slider.value = '42';
    slider.dispatchEvent(new Event('input'));
    slider.dispatchEvent(new Event('change'));

    bus.emit('ui:time-update', 'fmt:7', 'fmt:120', 7, 120);
    bus.emit('ui:seek-reset');

    expect(slider.value).toBe('42');
    expect(current?.textContent).toBe('fmt:42');

    bus.emit('pro-playback:ui-control-settled', {
      token: 41,
      kind: 'seek',
      queueItemId: QUEUE_ITEM_ID,
      status: 'applied',
      positionSeconds: 42.25,
    });

    expect(slider.value).toBe('42.25');
    expect(current?.textContent).toBe('fmt:42');
  });

  it('holds an iOS-style pointer release draft until change admits the command', () => {
    vi.useFakeTimers();
    try {
      setState('playback.mode', 'file');
      setState('playback.activity', 'playing');
      initSeekBar();

      const slider = document.getElementById('seek-slider') as HTMLInputElement;
      slider.dispatchEvent(seekPointer('pointerdown', 1));
      slider.value = '33';
      slider.dispatchEvent(new Event('input'));
      slider.dispatchEvent(seekPointer('pointerup', 1));

      expect(getState('player.isSeeking')).toBe(true);
      vi.advanceTimersByTime(349);
      expect(getState('player.isSeeking')).toBe(true);

      slider.dispatchEvent(new Event('change'));
      expect(seekTo).toHaveBeenCalledWith(33);
      expect(getState('player.isSeeking')).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it.each(['pointerup', 'lostpointercapture', 'pointercancel'])(
    'keeps the current seek draft when a second finger emits %s',
    (terminalEvent) => {
      vi.useFakeTimers();
      vi.stubGlobal('PointerEvent', MouseEvent);
      try {
        setState('playback.mode', 'file');
        setState('playback.activity', 'playing');
        initSeekBar();
        installRangeDragGuard();
        const slider = document.getElementById('seek-slider') as HTMLInputElement;
        vi.spyOn(slider, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 400, 40));
        slider.dispatchEvent(seekPointer('pointerdown', 1));
        slider.dispatchEvent(seekPointer('pointerdown', 2, 320));
        slider.dispatchEvent(seekPointer(terminalEvent, 2, 320));
        // Native pointer-enabled browsers also emit compatibility touchend.
        slider.dispatchEvent(new Event('touchend'));
        vi.advanceTimersByTime(850);

        expect(slider.classList.contains('is-dragging')).toBe(true);
        expect(getState('player.isSeeking')).toBe(true);
        expect(slider.value).toBe('60');
        expect(seekTo).not.toHaveBeenCalled();

        slider.dispatchEvent(seekPointer('pointerup', 1));
        expect(slider.classList.contains('is-dragging')).toBe(false);
        expect(getState('player.isSeeking')).toBe(false);
        expect(seekTo).toHaveBeenCalledExactlyOnceWith(60);
      } finally {
        clearAllManagedTimers();
        vi.restoreAllMocks();
        vi.unstubAllGlobals();
        vi.useRealTimers();
      }
    },
  );

  it('releases the owning cancelled pointer and accepts the next gesture', () => {
    setState('playback.mode', 'file');
    setState('playback.activity', 'playing');
    initSeekBar();
    const slider = document.getElementById('seek-slider') as HTMLInputElement;
    slider.dispatchEvent(seekPointer('pointerdown', 1));
    slider.dispatchEvent(seekPointer('pointercancel', 1));
    expect(getState('player.isSeeking')).toBe(false);
    slider.dispatchEvent(seekPointer('pointerdown', 2));
    expect(getState('player.isSeeking')).toBe(true);
    slider.dispatchEvent(seekPointer('pointercancel', 2));
    expect(getState('player.isSeeking')).toBe(false);
  });

  it('drops a seek drag that the system cancels and shows the current position again', () => {
    vi.stubGlobal('PointerEvent', MouseEvent);
    try {
      setState('playback.mode', 'file');
      setState('playback.activity', 'playing');
      vi.mocked(getTrackPosition).mockReturnValue(3);
      // The range guard may be installed before a re-initialized seek bar.
      installRangeDragGuard();
      initSeekBar();
      const slider = document.getElementById('seek-slider') as HTMLInputElement;
      vi.spyOn(slider, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 400, 40));
      slider.dispatchEvent(seekPointer('pointerdown', 1, 200));
      slider.dispatchEvent(seekPointer('pointermove', 1, 300));
      expect(slider.value).toBe('90');
      slider.dispatchEvent(seekPointer('pointercancel', 1, 300));

      expect(seekTo).not.toHaveBeenCalled();
      expect(getState('player.isSeeking')).toBe(false);
      expect(slider.value).toBe('3');
      expect(slider.classList.contains('is-dragging')).toBe(false);

      // Assistive tools change the bar without a pointer; nothing is left over.
      slider.value = '50';
      slider.dispatchEvent(new Event('input', { bubbles: true }));
      slider.dispatchEvent(new Event('change', { bubbles: true }));
      expect(seekTo).toHaveBeenCalledExactlyOnceWith(50);
    } finally {
      clearAllManagedTimers();
      vi.restoreAllMocks();
      vi.unstubAllGlobals();
    }
  });

  it('explains an unavailable seek bar to a tap, not to a swipe that scrolls past it', () => {
    vi.stubGlobal('PointerEvent', MouseEvent);
    const consoleInfo = vi.spyOn(console, 'info').mockImplementation(() => {});
    const toasts = () => consoleInfo.mock.calls.filter(([channel]) => channel === '[Toast]').length;
    try {
      setState('playback.mode', 'system-audio');
      setState('playback.activity', 'playing');
      initSeekBar();
      installRangeDragGuard();
      const slider = document.getElementById('seek-slider') as HTMLInputElement;
      const touch = (type: string, pointerId: number) =>
        Object.defineProperty(seekPointer(type, pointerId), 'pointerType', { value: 'touch' });

      slider.dispatchEvent(touch('pointerdown', 1));
      slider.dispatchEvent(touch('pointercancel', 1));
      expect(toasts()).toBe(0);

      slider.dispatchEvent(touch('pointerdown', 2));
      slider.dispatchEvent(touch('pointerup', 2));
      expect(toasts()).toBe(1);
      expect(seekTo).not.toHaveBeenCalled();
    } finally {
      clearAllManagedTimers();
      vi.restoreAllMocks();
      vi.unstubAllGlobals();
    }
  });

  it('retires an old seek drag when a different queue occurrence becomes current', () => {
    vi.stubGlobal('PointerEvent', MouseEvent);
    try {
      setState('playback.mode', 'file');
      setState('playback.activity', 'playing');
      setState('playlist.currentQueueItemId', QUEUE_ITEM_ID);
      initSeekBar();
      installRangeDragGuard();
      const slider = document.getElementById('seek-slider') as HTMLInputElement;
      vi.spyOn(slider, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 400, 40));
      slider.dispatchEvent(seekPointer('pointerdown', 1, 200));

      // Remote selection or automatic advancement completes before release.
      bus.emit('ui:seek-reset');
      setState('playlist.currentQueueItemId', '20000000-0000-4000-8000-000000000002');
      bus.emit('ui:duration-update', 180);
      vi.mocked(getTrackPosition).mockReturnValue(3);
      slider.dispatchEvent(seekPointer('pointermove', 1, 300));
      slider.dispatchEvent(seekPointer('pointerup', 1, 300));

      expect(seekTo).not.toHaveBeenCalled();
      expect(getState('player.isSeeking')).toBe(false);
      expect(slider.value).toBe('3');

      slider.dispatchEvent(seekPointer('pointerdown', 2, 200));
      slider.dispatchEvent(seekPointer('pointerup', 2, 200));
      expect(seekTo).toHaveBeenCalledExactlyOnceWith(90);
    } finally {
      clearAllManagedTimers();
      vi.restoreAllMocks();
      vi.unstubAllGlobals();
    }
  });

  it.each([true, false])(
    'does not revive a held pointer after playback permission returns (initial grant: %s)',
    (initiallyAllowed) => {
      vi.stubGlobal('PointerEvent', MouseEvent);
      try {
        setState('network.appRole', 'guest');
        setState('network.hostConn', { peer: 'host-1', open: true } as never);
        setState('network.standardRoomCapabilities', ['playback.control']);
        setState('network.isOperator', initiallyAllowed);
        setState('playback.mode', 'file');
        setState('playback.activity', 'playing');
        setState('playlist.currentQueueItemId', QUEUE_ITEM_ID);
        vi.mocked(getTrackPosition).mockReturnValue(21);
        initSeekBar();
        installRangeDragGuard();
        const slider = document.getElementById('seek-slider') as HTMLInputElement;
        vi.spyOn(slider, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 400, 40));
        slider.dispatchEvent(seekPointer('pointerdown', 1, 200));

        // Authority can change twice while the captured pointer stays still.
        // Neither input nor change observes the denied interval directly.
        setState('network.isOperator', false);
        expect(slider.getAttribute('aria-disabled')).toBe('true');
        setState('network.isOperator', true);
        expect(slider.getAttribute('aria-disabled')).toBe('false');
        slider.dispatchEvent(seekPointer('pointerup', 1, 200));

        expect(seekTo).not.toHaveBeenCalled();
        expect(getState('player.isSeeking')).toBe(false);
        expect(slider.value).toBe('21');

        slider.dispatchEvent(seekPointer('pointerdown', 2, 300));
        slider.dispatchEvent(seekPointer('pointerup', 2, 300));
        expect(seekTo).toHaveBeenCalledExactlyOnceWith(90);
      } finally {
        clearAllManagedTimers();
        vi.restoreAllMocks();
        vi.unstubAllGlobals();
      }
    },
  );

  // Owner decision O7 (2026-10-23): the seek slider keeps two cooperating
  // layers (docs/known-accepted.md #19). range-drag.ts owns pointer geometry
  // and capture and keeps writing values through a revoked drag; seekbar.ts
  // owns seek intent and rejects each one. cancelSeekGesture deliberately
  // does not call cancelRangeDrag: the commit change range-drag sends at
  // release consumes the gesture's cancel tombstone.
  it('rejects every value of a drag whose seek permission is revoked mid-drag, then accepts a fresh accessibility seek', () => {
    vi.stubGlobal('PointerEvent', MouseEvent);
    const consoleInfo = vi.spyOn(console, 'info').mockImplementation(() => {});
    try {
      setState('network.appRole', 'guest');
      setState('network.hostConn', { peer: 'host-1', open: true } as never);
      setState('network.standardRoomCapabilities', ['playback.control']);
      setState('network.isOperator', true);
      setState('playback.mode', 'file');
      setState('playback.activity', 'playing');
      setState('playlist.currentQueueItemId', QUEUE_ITEM_ID);
      vi.mocked(getTrackPosition).mockReturnValue(21);
      initSeekBar();
      installRangeDragGuard();
      const slider = document.getElementById('seek-slider') as HTMLInputElement;
      vi.spyOn(slider, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 400, 40));
      const deniedToasts = () =>
        consoleInfo.mock.calls.filter(([channel]) => channel === '[Toast]').length;

      slider.dispatchEvent(seekPointer('pointerdown', 1, 100));
      expect(slider.value).toBe('30');
      expect(getState('player.isSeeking')).toBe(true);

      setState('network.isOperator', false);
      expect(slider.getAttribute('aria-disabled')).toBe('true');
      for (const clientX of [200, 280, 360]) {
        slider.dispatchEvent(seekPointer('pointermove', 1, clientX));
        // range-drag wrote a new value; seekbar repainted the canonical one.
        expect(slider.value).toBe('21');
        expect(slider.classList.contains('is-dragging')).toBe(true);
      }
      slider.dispatchEvent(seekPointer('pointerup', 1, 360));

      expect(seekTo).not.toHaveBeenCalled();
      expect(slider.classList.contains('is-dragging')).toBe(false);
      expect(getState('player.isSeeking')).toBe(false);
      expect(slider.value).toBe('21');
      expect(deniedToasts()).toBe(1);

      // The release's change consumed the gesture, so a fresh accessibility
      // adjustment (no pointer, no keydown) seeks once authority returns.
      setState('network.isOperator', true);
      slider.value = '42';
      slider.dispatchEvent(new Event('input'));
      slider.dispatchEvent(new Event('change'));
      expect(seekTo).toHaveBeenCalledExactlyOnceWith(42);
      expect(deniedToasts()).toBe(1);
    } finally {
      clearAllManagedTimers();
      vi.restoreAllMocks();
      vi.unstubAllGlobals();
    }
  });

  it('retires a seek drag when a YouTube playlist changes sub-video under the same queue item', () => {
    vi.stubGlobal('PointerEvent', MouseEvent);
    try {
      setState('playback.mode', 'youtube');
      setState('playback.activity', 'playing');
      setState('playlist.currentQueueItemId', QUEUE_ITEM_ID);
      setState('youtube.currentSubIndex', 0);
      initSeekBar();
      installRangeDragGuard();
      const slider = document.getElementById('seek-slider') as HTMLInputElement;
      vi.spyOn(slider, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 400, 40));
      slider.dispatchEvent(seekPointer('pointerdown', 1, 200));

      // The queue row and mode remain unchanged across a playlist sub-video.
      setState('youtube.currentSubIndex', 1);
      vi.mocked(getTrackPosition).mockReturnValue(4);
      bus.emit('ui:time-update', 'fmt:4', 'fmt:180', 4, 180);
      slider.dispatchEvent(seekPointer('pointermove', 1, 300));
      slider.dispatchEvent(seekPointer('pointerup', 1, 300));

      expect(getState('playlist.currentQueueItemId')).toBe(QUEUE_ITEM_ID);
      expect(seekTo).not.toHaveBeenCalled();
      expect(getState('player.isSeeking')).toBe(false);
      expect(slider.value).toBe('4');

      slider.dispatchEvent(seekPointer('pointerdown', 2, 200));
      slider.dispatchEvent(seekPointer('pointerup', 2, 200));
      expect(seekTo).toHaveBeenCalledExactlyOnceWith(90);
    } finally {
      clearAllManagedTimers();
      vi.restoreAllMocks();
      vi.unstubAllGlobals();
    }
  });

  it.each(['before-timeout', 'after-timeout'] as const)(
    'rejects a delayed iOS change when selection changes %s after pointer release',
    (selectionBoundary) => {
      vi.useFakeTimers();
      try {
        setState('playback.mode', 'file');
        setState('playback.activity', 'playing');
        setState('playlist.currentQueueItemId', QUEUE_ITEM_ID);
        initSeekBar();
        const slider = document.getElementById('seek-slider') as HTMLInputElement;
        slider.dispatchEvent(seekPointer('pointerdown', 1));
        slider.value = '33';
        slider.dispatchEvent(new Event('input'));
        slider.dispatchEvent(seekPointer('pointerup', 1));
        expect(getState('player.isSeeking')).toBe(true);

        if (selectionBoundary === 'after-timeout') vi.advanceTimersByTime(350);
        setState('playlist.currentQueueItemId', '20000000-0000-4000-8000-000000000002');
        vi.mocked(getTrackPosition).mockReturnValue(3);
        vi.advanceTimersByTime(351);
        slider.dispatchEvent(new Event('change'));

        expect(seekTo).not.toHaveBeenCalled();
        expect(getState('player.isSeeking')).toBe(false);
        expect(slider.value).toBe('3');
      } finally {
        clearAllManagedTimers();
        vi.useRealTimers();
      }
    },
  );

  it.each(['ArrowRight', 'ArrowUp'])(
    'accepts a new %s keyboard seek after retiring the preceding pointer gesture',
    (key) => {
      vi.useFakeTimers();
      setState('playback.mode', 'file');
      setState('playback.activity', 'playing');
      setState('playlist.currentQueueItemId', QUEUE_ITEM_ID);
      initSeekBar();
      const slider = document.getElementById('seek-slider') as HTMLInputElement;
      slider.dispatchEvent(seekPointer('pointerdown', 1));
      slider.value = '60';
      slider.dispatchEvent(new Event('input'));
      setState('playlist.currentQueueItemId', '20000000-0000-4000-8000-000000000002');
      slider.dispatchEvent(seekPointer('pointerup', 1));
      slider.dispatchEvent(new Event('change'));
      expect(seekTo).not.toHaveBeenCalled();

      const keydown = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
      slider.dispatchEvent(keydown);
      expect(keydown.defaultPrevented).toBe(false);
      // jsdom has no native range keyboard default action. Supply its input
      // and change events after the real keydown admission boundary.
      slider.value = '42';
      slider.dispatchEvent(new Event('input'));
      slider.dispatchEvent(new Event('change'));
      slider.dispatchEvent(new KeyboardEvent('keyup', { key, bubbles: true }));
      vi.advanceTimersByTime(350);

      expect(seekTo).toHaveBeenCalledExactlyOnceWith(42);
      expect(getState('player.isSeeking')).toBe(false);
      vi.useRealTimers();
    },
  );

  describe('keyboard and screen reader steps', () => {
    function startSlider(): HTMLInputElement {
      vi.useFakeTimers();
      setState('playback.mode', 'file');
      setState('playback.activity', 'playing');
      setState('playlist.currentQueueItemId', QUEUE_ITEM_ID);
      const slider = document.getElementById('seek-slider') as HTMLInputElement;
      slider.step = '0.1';
      slider.dataset.keyboardStep = '5';
      initSeekBar();
      installRangeDragGuard();
      bus.emit('ui:time-update', 'fmt:60', 'fmt:120', 60, 120);
      return slider;
    }

    function press(slider: HTMLInputElement, key: string, repeat = false): KeyboardEvent {
      const event = new KeyboardEvent('keydown', { key, repeat, bubbles: true, cancelable: true });
      slider.dispatchEvent(event);
      return event;
    }

    function release(slider: HTMLInputElement, key: string): void {
      slider.dispatchEvent(new KeyboardEvent('keyup', { key, bubbles: true }));
    }

    function assistiveStep(slider: HTMLInputElement, distance: number): void {
      slider.value = String(Number(slider.value) + distance);
      slider.dispatchEvent(new Event('input'));
      slider.dispatchEvent(new Event('change'));
    }

    afterEach(() => {
      clearAllManagedTimers();
      vi.useRealTimers();
    });

    it('declares five seconds for one arrow press', () => {
      const parsed = new DOMParser().parseFromString(
        readFileSync('index.html', 'utf8'),
        'text/html',
      );
      expect(parsed.getElementById('seek-slider')?.dataset.keyboardStep).toBe('5');
    });

    it('shows every press at once and seeks once, to the last position', () => {
      const slider = startSlider();
      for (let index = 1; index <= 3; index += 1) {
        expect(press(slider, 'ArrowRight').defaultPrevented).toBe(true);
        release(slider, 'ArrowRight');
        expect(slider.value).toBe(String(60 + 5 * index));
        expect(slider.getAttribute('aria-valuetext')).toBe(`fmt:${60 + 5 * index}`);
        vi.advanceTimersByTime(200);
      }
      expect(seekTo).not.toHaveBeenCalled();
      expect(getState('player.isSeeking')).toBe(true);
      vi.advanceTimersByTime(150);
      expect(seekTo).toHaveBeenCalledExactlyOnceWith(75);
      expect(getState('player.isSeeking')).toBe(false);
    });

    it('seeks once after a held key is released', () => {
      const slider = startSlider();
      press(slider, 'ArrowLeft');
      vi.advanceTimersByTime(500);
      press(slider, 'ArrowLeft', true);
      press(slider, 'ArrowLeft', true);
      vi.advanceTimersByTime(1_000);
      expect(seekTo).not.toHaveBeenCalled();
      release(slider, 'ArrowLeft');
      vi.advanceTimersByTime(350);
      expect(seekTo).toHaveBeenCalledExactlyOnceWith(45);
    });

    it('stays inside the track and leaves a shortcut with a modifier alone', () => {
      const slider = startSlider();
      for (let index = 0; index < 20; index += 1) press(slider, 'ArrowUp', index > 0);
      expect(slider.value).toBe('120');
      const back = new KeyboardEvent('keydown', {
        key: 'ArrowLeft',
        altKey: true,
        bubbles: true,
        cancelable: true,
      });
      slider.dispatchEvent(back);
      expect(back.defaultPrevented).toBe(false);
      expect(slider.value).toBe('120');
    });

    it('seeks at once when focus leaves the bar', () => {
      const slider = startSlider();
      press(slider, 'ArrowRight');
      slider.dispatchEvent(new FocusEvent('blur'));
      expect(seekTo).toHaveBeenCalledExactlyOnceWith(65);
      vi.advanceTimersByTime(1_000);
      expect(seekTo).toHaveBeenCalledTimes(1);
    });

    it.each([true, false])('drops the position when the track changes, key held: %s', (held) => {
      const slider = startSlider();
      press(slider, 'ArrowRight');
      if (!held) release(slider, 'ArrowRight');
      setState('playlist.currentQueueItemId', '20000000-0000-4000-8000-000000000002');
      if (held) {
        expect(press(slider, 'ArrowRight', true).defaultPrevented).toBe(true);
        release(slider, 'ArrowRight');
      }
      vi.advanceTimersByTime(1_000);
      expect(seekTo).not.toHaveBeenCalled();

      bus.emit('ui:duration-update', 120);
      slider.value = '42';
      slider.dispatchEvent(new Event('input'));
      slider.dispatchEvent(new Event('change'));
      expect(seekTo).toHaveBeenCalledExactlyOnceWith(42);
    });

    it('seeks at once while paused, so that Play right after starts from there', () => {
      const slider = startSlider();
      vi.mocked(getTrackPosition).mockReturnValue(60);
      setState('playback.activity', 'paused');
      const play = vi.fn();
      bus.on('player:toggle-play', play);
      press(slider, 'ArrowRight');
      press(slider, 'ArrowRight', true);
      expect(seekTo).not.toHaveBeenCalled();
      release(slider, 'ArrowRight');
      vi.advanceTimersByTime(100);
      bus.emit('player:toggle-play');
      setState('playback.activity', 'playing');
      vi.advanceTimersByTime(1_000);
      expect(seekTo).toHaveBeenCalledExactlyOnceWith(70);
      expect(vi.mocked(seekTo).mock.invocationCallOrder[0]).toBeLessThan(
        play.mock.invocationCallOrder[0]!,
      );
      expect(getState('player.isSeeking')).toBe(false);
    });

    it('adds up quick presses while paused, whatever position still arrives', () => {
      const slider = startSlider();
      vi.mocked(getTrackPosition).mockReturnValue(60);
      setState('playback.activity', 'paused');
      for (let index = 1; index <= 3; index += 1) {
        press(slider, 'ArrowRight');
        release(slider, 'ArrowRight');
        bus.emit('ui:time-update', 'fmt:60', 'fmt:120', 60, 120);
        expect(slider.value).toBe(String(60 + 5 * index));
        vi.advanceTimersByTime(200);
      }
      expect(seekTo).toHaveBeenLastCalledWith(75);
      vi.advanceTimersByTime(150);
      expect(getState('player.isSeeking')).toBe(false);
    });

    it('returns to the real position when the seek is no longer allowed', () => {
      const slider = startSlider();
      vi.mocked(getTrackPosition).mockReturnValue(60);
      press(slider, 'ArrowRight');
      release(slider, 'ArrowRight');
      expect(slider.value).toBe('65');
      vi.mocked(isFilePipelineBusyForPlay).mockReturnValue(true);
      bus.emit('state:playback.lifecycle', getState('playback.lifecycle'), 'playback.lifecycle');
      expect(slider.value).toBe('60');
      vi.advanceTimersByTime(1_000);
      expect(seekTo).not.toHaveBeenCalled();
    });

    it('moves a screen reader step by the same distance and seeks once', () => {
      const slider = startSlider();
      assistiveStep(slider, 0.1);
      expect(slider.value).toBe('65');
      assistiveStep(slider, 0.1);
      expect(slider.value).toBe('70');
      assistiveStep(slider, -0.1);
      expect(slider.value).toBe('65');
      expect(seekTo).not.toHaveBeenCalled();
      vi.advanceTimersByTime(350);
      expect(seekTo).toHaveBeenCalledExactlyOnceWith(65);
    });

    it('keeps the fine precision of a drag', () => {
      const slider = startSlider();
      slider.dispatchEvent(seekPointer('pointerdown', 1));
      slider.value = '60.1';
      slider.dispatchEvent(new Event('input'));
      slider.dispatchEvent(new Event('change'));
      expect(seekTo).toHaveBeenCalledExactlyOnceWith(60.1);
    });
  });

  it('accepts a fresh accessibility adjustment after a completed pointer seek and later queue change', () => {
    setState('playback.mode', 'file');
    setState('playback.activity', 'playing');
    setState('playlist.currentQueueItemId', QUEUE_ITEM_ID);
    initSeekBar();
    const slider = document.getElementById('seek-slider') as HTMLInputElement;
    slider.dispatchEvent(seekPointer('pointerdown', 1));
    slider.value = '33';
    slider.dispatchEvent(new Event('input'));
    slider.dispatchEvent(seekPointer('pointerup', 1));
    slider.dispatchEvent(new Event('change'));
    expect(seekTo).toHaveBeenCalledExactlyOnceWith(33);
    vi.mocked(seekTo).mockClear();

    // This is an ordinary later selection, after the pointer command ended.
    setState('playlist.currentQueueItemId', '20000000-0000-4000-8000-000000000002');
    bus.emit('ui:seek-reset');
    bus.emit('ui:duration-update', 180);
    vi.mocked(getTrackPosition).mockReturnValue(3);

    // Native accessibility range actions can set the value and dispatch
    // input/change directly, without a preceding pointer or keyboard event.
    slider.value = '42';
    slider.dispatchEvent(new Event('input'));
    slider.dispatchEvent(new Event('change'));

    expect(seekTo).toHaveBeenCalledExactlyOnceWith(42);
    expect(slider.value).toBe('42');
    expect(getState('player.isSeeking')).toBe(false);
  });

  it('accepts a fresh accessibility adjustment after consuming a cancelled pointer change', () => {
    vi.useFakeTimers();
    try {
      setState('playback.mode', 'file');
      setState('playback.activity', 'playing');
      setState('playlist.currentQueueItemId', QUEUE_ITEM_ID);
      initSeekBar();
      const slider = document.getElementById('seek-slider') as HTMLInputElement;
      slider.dispatchEvent(seekPointer('pointerdown', 1));
      slider.value = '33';
      slider.dispatchEvent(new Event('input'));
      slider.dispatchEvent(seekPointer('pointerup', 1));
      setState('playlist.currentQueueItemId', '20000000-0000-4000-8000-000000000002');
      vi.mocked(getTrackPosition).mockReturnValue(3);
      vi.advanceTimersByTime(351);

      // Consume the original release's late change before a new action.
      slider.dispatchEvent(new Event('change'));
      expect(seekTo).not.toHaveBeenCalled();
      expect(slider.value).toBe('3');

      slider.value = '42';
      slider.dispatchEvent(new Event('input'));
      slider.dispatchEvent(new Event('change'));

      expect(seekTo).toHaveBeenCalledExactlyOnceWith(42);
      expect(slider.value).toBe('42');
      expect(getState('player.isSeeking')).toBe(false);
    } finally {
      clearAllManagedTimers();
      vi.useRealTimers();
    }
  });

  it('preserves touch release and cancel when PointerEvent is unavailable', () => {
    vi.useFakeTimers();
    vi.stubGlobal('PointerEvent', undefined);
    try {
      setState('playback.mode', 'file');
      setState('playback.activity', 'playing');
      initSeekBar();
      const slider = document.getElementById('seek-slider') as HTMLInputElement;
      slider.dispatchEvent(new Event('touchstart'));
      slider.dispatchEvent(new Event('touchend'));
      vi.advanceTimersByTime(349);
      expect(getState('player.isSeeking')).toBe(true);
      vi.advanceTimersByTime(1);
      expect(getState('player.isSeeking')).toBe(false);
      slider.dispatchEvent(new Event('touchstart'));
      slider.dispatchEvent(new Event('touchcancel'));
      expect(getState('player.isSeeking')).toBe(false);
    } finally {
      clearAllManagedTimers();
      vi.unstubAllGlobals();
      vi.useRealTimers();
    }
  });

  it('releases a pending PRO seek when a different queue occurrence becomes current', () => {
    setState('playback.mode', 'youtube');
    setState('playback.activity', 'playing');
    setState('playlist.currentQueueItemId', QUEUE_ITEM_ID);
    initSeekBar();
    bus.emit('pro-playback:ui-control-pending', {
      token: 77,
      kind: 'seek',
      queueItemId: QUEUE_ITEM_ID,
      targetSeconds: 55,
      wasPlaying: true,
    });

    setState('playlist.currentQueueItemId', '20000000-0000-4000-8000-000000000002');
    bus.emit('ui:time-update', 'fmt:3', 'fmt:90', 3, 90);

    expect((document.getElementById('seek-slider') as HTMLInputElement).value).toBe('3');
  });

  describe('a seek that an administrator asks the host for', () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    function startAdministrator(activity: 'playing' | 'paused') {
      setState('network.appRole', 'guest');
      setState('network.hostConn', { peer: 'host', open: true } as DataConnection);
      setState('network.isOperator', true);
      setState('network.standardRoomCapabilities', [...STANDARD_ROOM_OWNER_PRODUCT_CAPABILITIES]);
      setState('playlist.currentQueueItemId', QUEUE_ITEM_ID);
      setState('playback.mode', 'file');
      setState('playback.activity', activity);
      setState('player.pausedAt', 7);
      vi.mocked(getTrackPosition).mockReturnValue(7);
      initSeekBar();
      initOperatorSeek();
      if (activity === 'playing') bus.emit('ui:loop-start');
      const slider = document.getElementById('seek-slider') as HTMLInputElement;
      return {
        slider,
        seek(seconds: number, sent = true) {
          vi.mocked(seekTo).mockImplementationOnce((target) => {
            if (sent) expectOperatorSeek(target);
            return sent;
          });
          slider.value = String(seconds);
          slider.dispatchEvent(new Event('input'));
          slider.dispatchEvent(new Event('change'));
        },
        land(seconds: number) {
          vi.mocked(getTrackPosition).mockReturnValue(seconds);
          setState('player.pausedAt', seconds);
        },
      };
    }

    it('stays where it was let go until the host has moved the room', () => {
      const { slider, seek, land } = startAdministrator('playing');
      seek(42);
      vi.advanceTimersByTime(900);
      expect(Number(slider.value)).toBe(42);
      expect(document.getElementById('time-curr')?.textContent).toBe('fmt:42');

      land(42.3);
      expect(Number(slider.value)).toBeCloseTo(42.3);
      vi.mocked(getTrackPosition).mockReturnValue(50);
      vi.advanceTimersByTime(600);
      expect(Number(slider.value)).toBeGreaterThanOrEqual(50);
    });

    it('keeps the newest of two seeks through the answer to the first', () => {
      const { slider, seek, land } = startAdministrator('playing');
      seek(42);
      seek(90);
      land(42);
      vi.advanceTimersByTime(500);
      expect(Number(slider.value)).toBe(90);
    });

    it('shows the real position at once when a paused seek could not be sent', () => {
      const { slider, seek } = startAdministrator('paused');
      seek(42, false);
      expect(Number(slider.value)).toBe(7);
      expect(document.getElementById('time-curr')?.textContent).toBe('fmt:7');
    });

    it.each([
      ['the host refuses it', () => bus.emit('host-presence:command-rejected', 'request-seek')],
      ['the host does not answer', () => vi.advanceTimersByTime(HOST_SILENCE_MS)],
      ['the permission is taken away', () => setState('network.standardRoomCapabilities', [])],
      ['playback stops', () => bus.emit('ui:seek-reset')],
    ])('shows the real position when %s', (_name, end) => {
      const { slider, seek } = startAdministrator('paused');
      seek(42);
      vi.advanceTimersByTime(1_000);
      setState('player.pausedAt', 8);
      expect(Number(slider.value)).toBe(42);
      end();
      expect(Number(slider.value)).toBe(7);
    });

    it('leaves a new drag alone when the seek before it ends', () => {
      const { slider, seek } = startAdministrator('playing');
      seek(42);
      slider.value = '80';
      slider.dispatchEvent(new Event('input'));
      vi.advanceTimersByTime(HOST_SILENCE_MS);
      expect(Number(slider.value)).toBe(80);
    });
  });

  it('does not flash to zero when a prepared PRO seek is rejected', () => {
    setState('playback.mode', 'file');
    setState('playback.activity', 'playing');
    setState('playlist.currentQueueItemId', QUEUE_ITEM_ID);
    initSeekBar();
    bus.emit('pro-playback:ui-control-pending', {
      token: 88,
      kind: 'seek',
      queueItemId: QUEUE_ITEM_ID,
      targetSeconds: 48,
      wasPlaying: true,
    });
    bus.emit('ui:seek-reset');
    bus.emit('pro-playback:ui-control-settled', {
      token: 88,
      kind: 'seek',
      queueItemId: QUEUE_ITEM_ID,
      status: 'failed',
    });

    expect((document.getElementById('seek-slider') as HTMLInputElement).value).toBe('48');
    expect(document.getElementById('time-curr')?.textContent).toBe('fmt:48');
  });

  it('blocks seek interaction while playback is idle', () => {
    setState('playback.mode', null);
    setState('playback.activity', 'idle');
    initSeekBar();

    const slider = document.getElementById('seek-slider') as HTMLInputElement;
    slider.value = '12';
    slider.dispatchEvent(new Event('change'));

    expect(slider.value).toBe('0');
    expect(slider.max).toBe('0');
    expect(slider.getAttribute('aria-valuetext')).toBe('0:00');
    expect(describedBy(slider)).toBe(t('player.no_media'));
    expect(document.getElementById('time-curr')?.textContent).toBe('-:--');
    expect(document.getElementById('time-dur')?.textContent).toBe('-:--');
    expect(seekTo).not.toHaveBeenCalled();
  });

  it('reads the time on screen while the next media still opens', () => {
    initSeekBar();
    const slider = document.getElementById('seek-slider') as HTMLInputElement;
    expect(describedBy(slider)).toBe(t('player.no_media'));

    setState('playback.mode', 'youtube');
    setState('playback.activity', 'playing');
    expect(describedBy(slider)).not.toContain(t('player.no_media'));
    bus.emit('ui:time-update', '1:23', '4:56', 83, 296);
    expect(slider.getAttribute('aria-valuetext')).toBe('1:23');

    bus.emit('ui:seek-reset');
    expect(document.getElementById('time-curr')?.textContent).toBe('0:00');
    expect(slider.getAttribute('aria-valuetext')).toBe('0:00');

    // The clock already runs while the new video's length is unknown.
    bus.emit('ui:time-update', '0:03', '0:00', 3, 0);
    expect(document.getElementById('time-curr')?.textContent).toBe('0:03');
    expect(slider.getAttribute('aria-valuetext')).toBe('0:03');
  });

  describe('while a live plays', () => {
    const START = 4_500_635;
    const HEAD = 4_543_835;
    const slider = () => document.getElementById('seek-slider') as HTMLInputElement;
    const word = () => document.getElementById('time-live') as HTMLButtonElement;
    const total = () => document.getElementById('time-dur')!;
    const filled = () => slider().style.getPropertyValue('--range-progress');

    /** One tick of the YouTube loop, as iframe.ts sends it for a live. */
    function tick(position: number, start = START, head = HEAD): void {
      bus.emit('ui:time-update', `fmt:${Math.floor(position)}`, 'fmt:0', position, 0, {
        start,
        head,
      });
    }

    beforeEach(() => {
      document.body.innerHTML = `
        <input id="seek-slider" type="range" min="0" max="0" value="0" step="0.1"
          data-keyboard-step="5" />
        <span id="time-curr"></span><span id="time-dur">-:--</span>
        <button id="time-live" hidden><span data-i18n="player.live">Live</span></button>`;
      setState('playback.mode', 'youtube');
      setState('playback.activity', 'playing');
      setState('playlist.currentQueueItemId', QUEUE_ITEM_ID);
      initSeekBar();
      installRangeDragGuard();
    });

    it('spans what the live can play, and is full at the present', () => {
      tick(HEAD);
      expect([slider().min, slider().max, slider().value]).toEqual([
        String(START),
        String(HEAD),
        String(HEAD),
      ]);
      expect(filled()).toBe('100%');
      expect(slider().getAttribute('aria-valuetext')).toBe(`fmt:${HEAD}`);

      tick(START + (HEAD - START) / 4, START, HEAD);
      expect(filled()).toBe('25%');
      // A broadcast of 40 minutes, and the iframe's own fractions.
      tick(2_400.37, 0, 2_400.37);
      expect([slider().min, slider().max, filled()]).toEqual(['0', '2400.3', '100%']);
      tick(4_543_835.96, 4_500_635.42, 4_543_835.96);
      expect([slider().min, slider().value]).toEqual(['4500636', '4543835.9']);
      expect(filled()).toBe('100%');
      // Paused for longer than the live rewinds.
      tick(START - 60);
      expect(filled()).toBe('0%');
    });

    it('stays full for a live that does not rewind', () => {
      for (const position of [HEAD + 0.72, HEAD + 1.04, HEAD + 2]) {
        tick(position, position, position);
        expect(filled()).toBe('100%');
        expect(slider().value).toBe(slider().max);
      }
    });

    it('shows its word in the place of the total time until something else plays', () => {
      expect(word().hidden).toBe(true);
      tick(HEAD);
      expect([word().hidden, total().hidden]).toEqual([false, true]);
      // A room command shows its position without a length, before the next tick.
      bus.emit('ui:time-update', 'fmt:9', '0:00', HEAD - 9, 0);
      expect([word().hidden, total().hidden, slider().min]).toEqual([false, true, String(START)]);

      bus.emit('ui:time-update', '1:23', '4:56', 83, 296);
      expect([word().hidden, total().hidden]).toEqual([true, false]);
      expect([slider().min, slider().max, slider().value]).toEqual(['0', '296', '83']);
      expect(total().textContent).toBe('4:56');
    });

    it.each([
      [
        'another track',
        () =>
          setState('playlist.currentQueueItemId', '20000000-0000-4000-8000-000000000002' as never),
      ],
      ['another video of a YouTube playlist', () => setState('youtube.currentSubIndex', 3)],
      ['nothing', () => setState('playback.mode', null)],
      ['a file', () => setState('playback.mode', 'file')],
      ['system audio', () => setState('playback.mode', 'system-audio')],
    ])('starts at 0 again, without a length, for %s', (_label, change) => {
      tick(HEAD);
      change();
      expect([slider().min, slider().max, slider().value]).toEqual(['0', '0', '0']);
      expect([word().hidden, total().hidden]).toEqual([true, false]);
      expect(total().textContent).toBe('-:--');
    });

    it('goes to the present by its word, wherever the bar is', () => {
      tick(START + 100);
      expect(word().title).toBe(t('player.go_live'));
      word().click();
      expect(seekTo).toHaveBeenCalledExactlyOnceWith(HEAD);
      expect(slider().value).toBe(String(HEAD));
      expect(document.getElementById('time-curr')?.textContent).toBe(`fmt:${HEAD}`);
      expect(getState('player.isSeeking')).toBe(false);
    });

    it('asks the host for more than the present that this device knows', () => {
      // The host's iframe can know a later one, and it limits what is past its own.
      setState('network.appRole', 'guest');
      setState('network.hostConn', { open: true } as DataConnection);
      setState('network.isOperator', true);
      setState('network.standardRoomCapabilities', ['playback.control']);
      setState('playback.activity', 'paused');
      tick(START + 100);
      word().click();
      expect(seekTo).toHaveBeenCalledOnce();
      expect(vi.mocked(seekTo).mock.lastCall![0]).toBeGreaterThan(HEAD + 20);
      expect(slider().value).toBe(String(HEAD));
    });

    it('shows its place again when a seek could not be sent to the host', () => {
      setState('network.appRole', 'guest');
      setState('network.hostConn', { open: true } as DataConnection);
      setState('network.isOperator', true);
      setState('network.standardRoomCapabilities', ['playback.control']);
      setState('playback.activity', 'paused');
      tick(START + 100);
      vi.mocked(getTrackPosition).mockReturnValue(START + 100);
      vi.mocked(seekTo).mockReturnValueOnce(false).mockReturnValueOnce(false);
      const place = () => [slider().min, slider().max, slider().value, word().hidden];
      const before = place();

      slider().value = String(START + 900);
      slider().dispatchEvent(new Event('input'));
      slider().dispatchEvent(new Event('change'));
      expect(seekTo).toHaveBeenLastCalledWith(START + 900);
      expect(place()).toEqual(before);

      word().click();
      expect(seekTo).toHaveBeenCalledTimes(2);
      expect(place()).toEqual(before);
    });

    it('loads the present again by its word only while the live rests', () => {
      tick(HEAD);
      word().click();
      expect(seekTo).not.toHaveBeenCalled();

      setState('playback.activity', 'paused');
      word().click();
      expect(seekTo).toHaveBeenCalledExactlyOnceWith(HEAD);
    });

    it('explains the word as it explains the bar to somebody who may not move it', () => {
      setState('network.appRole', 'guest');
      setState('network.hostConn', { open: true } as DataConnection);
      tick(HEAD - 3_000);
      vi.mocked(getTrackPosition).mockReturnValue(HEAD - 3_000);
      expect(word().getAttribute('aria-disabled')).toBe('true');
      expect(word().title).toBe(slider().title);
      expect(document.getElementById('time-live-reason')?.textContent).toBe(slider().title);

      slider().value = String(START);
      slider().dispatchEvent(new Event('change'));
      const refusal = vi.mocked(showToast).mock.lastCall;
      vi.mocked(showToast).mockClear();
      word().click();
      word().click();

      expect(vi.mocked(showToast).mock.calls).toEqual([refusal, refusal]);
      expect(seekTo).not.toHaveBeenCalled();
      expect(slider().value).toBe(String(HEAD - 3_000));
    });

    it('leaves a drag alone while the live moves on, and its right end is now', () => {
      tick(HEAD);
      slider().dispatchEvent(seekPointer('pointerdown', 1));
      slider().value = String(HEAD - 7_200);
      slider().dispatchEvent(new Event('input'));
      tick(HEAD + 20, START + 20, HEAD + 20);
      expect([slider().min, slider().max]).toEqual([String(START), String(HEAD)]);
      expect(slider().value).toBe(String(HEAD - 7_200));

      slider().value = slider().max;
      slider().dispatchEvent(new Event('input'));
      slider().dispatchEvent(new Event('change'));
      expect(seekTo).toHaveBeenCalledExactlyOnceWith(HEAD + 20);

      tick(HEAD + 20, START + 20, HEAD + 20);
      expect([slider().min, slider().max]).toEqual([String(START + 20), String(HEAD + 20)]);
    });

    it('steps by seconds with the keys, and not past its ends', () => {
      setState('playback.activity', 'paused');
      const press = (key: string) => {
        slider().dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
        slider().dispatchEvent(new KeyboardEvent('keyup', { key, bubbles: true }));
      };
      tick(START + 12);
      press('ArrowRight');
      expect(seekTo).toHaveBeenLastCalledWith(START + 17);
      for (let i = 0; i < 6; i++) press('ArrowLeft');
      expect(seekTo).toHaveBeenLastCalledWith(START);
    });

    it('follows a time link only to a place the live can play', () => {
      tick(HEAD);
      seekFromTimeLink(225, '3:45');
      expect(seekTo).toHaveBeenLastCalledWith(START);
      seekFromTimeLink(HEAD - 60, 'time');
      expect(seekTo).toHaveBeenLastCalledWith(HEAD - 60);
      seekFromTimeLink(HEAD + 600, 'time');
      expect(seekTo).toHaveBeenLastCalledWith(HEAD);
    });
  });

  it('atomically replaces a stale media timeline when system audio takes ownership', () => {
    setState('playback.mode', 'youtube');
    setState('playback.activity', 'playing');
    initSeekBar();
    bus.emit('ui:time-update', '1:23', '4:56', 83, 296);

    const slider = document.getElementById('seek-slider') as HTMLInputElement;
    expect(slider.getAttribute('aria-valuetext')).toBe('1:23');

    setState('playback.mode', 'system-audio');

    expect(slider.value).toBe('0');
    expect(slider.max).toBe('0');
    expect(slider.getAttribute('aria-disabled')).toBe('true');
    expect(slider.getAttribute('aria-valuetext')).toBe('0:00');
    expect(describedBy(slider)).toBe(t('system_audio.sharing'));
    expect(document.getElementById('time-curr')?.textContent).toBe('-:--');
    expect(document.getElementById('time-dur')?.textContent).toBe('-:--');
  });
});

describe('seek bar work while nothing changes on screen', () => {
  interface FrameQueue {
    readonly size: number;
    run(timestamp: number): void;
  }

  function installFrameQueue(): FrameQueue {
    const frames = new Map<number, FrameRequestCallback>();
    let nextFrameId = 1;
    vi.stubGlobal(
      'requestAnimationFrame',
      vi.fn((callback: FrameRequestCallback) => {
        frames.set(nextFrameId, callback);
        return nextFrameId++;
      }),
    );
    vi.stubGlobal(
      'cancelAnimationFrame',
      vi.fn((id: number) => frames.delete(id)),
    );
    return {
      get size() {
        return frames.size;
      },
      run(timestamp) {
        const pending = [...frames.values()];
        frames.clear();
        for (const callback of pending) callback(timestamp);
      },
    };
  }

  function recordWrites(target: object, property: string, prototype: object): string[] {
    const descriptor = Object.getOwnPropertyDescriptor(prototype, property)!;
    const writes: string[] = [];
    Object.defineProperty(target, property, {
      configurable: true,
      get() {
        return descriptor.get!.call(this);
      },
      set(value: string) {
        writes.push(value);
        descriptor.set!.call(this, value);
      },
    });
    return writes;
  }

  // The time texts keep one text node, so a write is a write to its data.
  function recordTextWrites(element: HTMLElement): string[] {
    const text = element.appendChild(document.createTextNode(''));
    return recordWrites(text, 'data', CharacterData.prototype);
  }

  function renderPlayPanel(active: boolean): void {
    document.body.innerHTML = `
      <div id="tab-play" class="tab-content${active ? ' active' : ''}">
        <input id="seek-slider" type="range" value="0" max="120" />
        <span id="time-curr"></span>
        <span id="time-dur"></span>
      </div>
    `;
  }

  function startFilePlayback(position: number): void {
    vi.mocked(getTrackPosition).mockReturnValue(position);
    setState('playback.mode', 'file');
    setState('playback.activity', 'playing');
    initSeekBar();
    bus.emit('ui:loop-start');
  }

  function cleanup(): void {
    bus.emit('ui:seek-reset');
    clearAllManagedTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  }

  it('snaps to the step that the seek range declares', () => {
    const markup = readFileSync('index.html', 'utf8');
    const parsed = new DOMParser().parseFromString(markup, 'text/html');
    expect(parsed.getElementById('seek-slider')?.getAttribute('step')).toBe('0.1');
  });

  it('writes the interpolated position only when it reaches another step', () => {
    const frames = installFrameQueue();
    vi.spyOn(performance, 'now').mockReturnValue(1_000);
    try {
      const slider = document.getElementById('seek-slider') as HTMLInputElement;
      const writes = recordWrites(slider, 'value', HTMLInputElement.prototype);
      startFilePlayback(12);

      for (const timestamp of [1_000, 1_016, 1_033, 1_049, 1_051, 1_066, 1_149, 1_151]) {
        frames.run(timestamp);
      }

      expect(writes).toEqual(['12', '12.1', '12.2']);
      expect(slider.style.getPropertyValue('--range-progress')).toBe(`${(12.2 / 120) * 100}%`);
    } finally {
      cleanup();
    }
  });

  it('keeps a max between steps on the value the range clamps to', () => {
    const frames = installFrameQueue();
    vi.spyOn(performance, 'now').mockReturnValue(1_000);
    try {
      const slider = document.getElementById('seek-slider') as HTMLInputElement;
      slider.max = '30.06';
      const writes = recordWrites(slider, 'value', HTMLInputElement.prototype);
      startFilePlayback(30);

      // The range cannot hold 30.1 above a 30.06 max, so 30 stays its value.
      for (const timestamp of [1_000, 1_100, 1_500, 2_000]) frames.run(timestamp);

      expect(writes).toEqual(['30']);
    } finally {
      cleanup();
    }
  });

  it('parks the loop behind another mobile tab and repaints before the switch back is captured', () => {
    renderPlayPanel(true);
    const frames = installFrameQueue();
    try {
      startFilePlayback(12);
      expect(frames.size).toBe(1);

      document.getElementById('tab-play')!.classList.remove('active');
      bus.emit('ui:tab-changed', 'playlist');
      expect(frames.size).toBe(0);
      frames.run(5_000);

      vi.mocked(getTrackPosition).mockReturnValue(47.25);
      document.getElementById('tab-play')!.classList.add('active');
      bus.emit('ui:tab-changed', 'play');

      // Synchronous: the View Transition captures the new tab after this callback.
      expect((document.getElementById('seek-slider') as HTMLInputElement).value).toBe('47.25');
      expect(document.getElementById('time-curr')?.textContent).toBe('fmt:47');
      expect(frames.size).toBe(1);
    } finally {
      cleanup();
    }
  });

  it('keeps the dashboard Play panel live across tabs and follows breakpoint changes', () => {
    renderPlayPanel(false);
    const frames = installFrameQueue();
    const listeners = new Set<() => void>();
    const desktop = {
      matches: true,
      addEventListener: (_type: string, listener: () => void) => listeners.add(listener),
    };
    vi.stubGlobal(
      'matchMedia',
      vi.fn(() => desktop),
    );
    try {
      startFilePlayback(12);
      expect(frames.size).toBe(1);
      bus.emit('ui:tab-changed', 'settings');
      expect(frames.size).toBe(1);

      desktop.matches = false;
      for (const listener of listeners) listener();
      expect(frames.size).toBe(0);

      vi.mocked(getTrackPosition).mockReturnValue(33);
      desktop.matches = true;
      for (const listener of listeners) listener();
      expect((document.getElementById('seek-slider') as HTMLInputElement).value).toBe('33');
      expect(frames.size).toBe(1);
    } finally {
      cleanup();
    }
  });

  it.each(['page', 'screensaver', 'demo'] as const)(
    'parks the loop while the %s hides the seek bar and repaints as it returns',
    (cover) => {
      const frames = installFrameQueue();
      let hidden = false;
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
      const setHidden = (next: boolean): void => {
        if (cover === 'page') {
          hidden = next;
          document.dispatchEvent(new Event('visibilitychange'));
        } else if (cover === 'demo') {
          setState('demo.active', next);
        } else {
          if (next) document.body.dataset.visualizerCovered = 'true';
          else delete document.body.dataset.visualizerCovered;
          document.dispatchEvent(new Event('mxqr:visualizer-visibility'));
        }
      };
      try {
        startFilePlayback(12);
        setHidden(true);
        expect(frames.size).toBe(0);

        vi.mocked(getTrackPosition).mockReturnValue(64.5);
        setHidden(false);
        expect((document.getElementById('seek-slider') as HTMLInputElement).value).toBe('64.5');
        expect(frames.size).toBe(1);
      } finally {
        delete (document as { hidden?: boolean }).hidden;
        delete document.body.dataset.visualizerCovered;
        cleanup();
      }
    },
  );

  it('keeps the ended check while hidden and skips only the anchor refresh', () => {
    vi.useFakeTimers();
    renderPlayPanel(true);
    const frames = installFrameQueue();
    const endedChecks = vi.fn();
    try {
      startFilePlayback(12);
      bus.on('player:check-ended', endedChecks);
      document.getElementById('tab-play')!.classList.remove('active');
      bus.emit('ui:tab-changed', 'playlist');
      vi.mocked(getTrackPosition).mockClear();

      vi.advanceTimersByTime(1_000);

      expect(endedChecks).toHaveBeenCalledTimes(2);
      expect(getTrackPosition).not.toHaveBeenCalled();
      expect(frames.size).toBe(0);
    } finally {
      cleanup();
    }
  });

  it('starts parked when playback begins behind another tab', () => {
    renderPlayPanel(false);
    const frames = installFrameQueue();
    try {
      startFilePlayback(12);
      expect(frames.size).toBe(0);

      vi.mocked(getTrackPosition).mockReturnValue(15);
      document.getElementById('tab-play')!.classList.add('active');
      bus.emit('ui:tab-changed', 'play');
      expect((document.getElementById('seek-slider') as HTMLInputElement).value).toBe('15');
      expect(frames.size).toBe(1);
    } finally {
      cleanup();
    }
  });

  it('moves the time without removing a node, so a chat draft keeps its undo step', () => {
    const frames = installFrameQueue();
    vi.spyOn(performance, 'now').mockReturnValue(1_000);
    const observer = new MutationObserver(() => undefined);
    try {
      startFilePlayback(12);
      observer.observe(document.body, { childList: true, subtree: true });
      for (const timestamp of [2_100, 3_100]) frames.run(timestamp);
      expect(document.getElementById('time-curr')?.textContent).toBe('fmt:14');
      const removed = observer.takeRecords().filter(({ removedNodes }) => removedNodes.length > 0);
      expect(removed).toEqual([]);
    } finally {
      observer.disconnect();
      cleanup();
    }
  });

  it('writes only the YouTube timeline values that differ from the page', () => {
    setState('playback.mode', 'youtube');
    setState('playback.activity', 'playing');
    initSeekBar();
    const slider = document.getElementById('seek-slider') as HTMLInputElement;
    const values = recordWrites(slider, 'value', HTMLInputElement.prototype);
    const maxima = recordWrites(slider, 'max', HTMLInputElement.prototype);
    const attributes = vi.spyOn(slider, 'setAttribute');
    const current = recordTextWrites(document.getElementById('time-curr')!);
    const total = recordTextWrites(document.getElementById('time-dur')!);
    try {
      bus.emit('ui:time-update', '1:23', '4:56', 83.04, 296);
      expect(values).toEqual(['83']);
      expect(maxima).toEqual(['296']);
      expect(slider.getAttribute('aria-valuetext')).toBe('1:23');
      expect(current).toEqual(['1:23']);
      expect(total).toEqual(['4:56']);

      // A paused video repeats the same sample every poll.
      attributes.mockClear();
      bus.emit('ui:time-update', '1:23', '4:56', 83.04, 296);
      expect(values).toEqual(['83']);
      expect(maxima).toEqual(['296']);
      expect(attributes).not.toHaveBeenCalled();
      expect(current).toEqual(['1:23']);
      expect(total).toEqual(['4:56']);

      // Another writer changed the shared nodes, so the next sample repaints them.
      bus.emit('ui:seek-reset');
      bus.emit('ui:time-update', '1:23', '4:56', 83.04, 296);
      expect(values).toEqual(['83', '0', '83']);
      expect(current).toEqual(['1:23', '0:00', '1:23']);
      expect(total).toEqual(['4:56']);
      expect(maxima).toEqual(['296']);
    } finally {
      vi.restoreAllMocks();
    }
  });
});
