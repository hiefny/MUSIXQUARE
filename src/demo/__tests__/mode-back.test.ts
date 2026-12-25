/**
 * @vitest-environment jsdom
 *
 * History Back on the demo ends it for whoever its exit button would end it
 * for, and never traps a guest who cannot end it.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MSG } from '../../core/constants.ts';
import { bus } from '../../core/events.ts';
import { getState, resetState, setState } from '../../core/state.ts';
import { clearAllManagedTimers } from '../../core/timers.ts';
import { setCurrentAudioBuffer } from '../../player/_state.ts';
import { setPlaybackFilePlaying, setPlaybackIdle } from '../../player/ownership.ts';
import type { DataConnection } from '../../types/index.ts';

const mocks = vi.hoisted(() => ({
  play: vi.fn(async () => true),
  stopAllMedia: vi.fn(),
  safeSend: vi.fn(() => true),
  loadDemoFile: vi.fn(),
  showToast: vi.fn(),
  finishBackSurface: vi.fn(),
  backHandlers: [] as Array<{ element: HTMLElement; handler: () => boolean }>,
}));

vi.mock('../../player/transport.ts', () => ({
  fmtTime: vi.fn((seconds: number) => `fmt:${Math.floor(seconds)}`),
  getTrackPosition: vi.fn(() => 0),
  getLocalFilePendingStartDeadlineMs: vi.fn(() => undefined),
  isLocalFileStartPending: vi.fn(() => false),
  isFilePipelineBusyForPlay: vi.fn(() => false),
  pause: vi.fn(),
  play: mocks.play,
  seekTo: vi.fn(),
  stopAllMedia: mocks.stopAllMedia,
}));

vi.mock('../../network/shared-clock.ts', () => ({
  getHostNow: vi.fn(() => 10_000),
  isClockCalibrated: vi.fn(() => true),
}));

vi.mock('../../network/peer.ts', () => ({
  broadcast: vi.fn(),
  safeSend: mocks.safeSend,
}));

vi.mock('../../player/decode.ts', () => ({
  loadDemoFile: mocks.loadDemoFile,
}));

vi.mock('../../player/media-session-loader.ts', () => ({
  prepareMediaSession: vi.fn(() => Promise.resolve()),
}));

vi.mock('../../audio/effects.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../audio/effects.ts')>();
  return {
    getAppliedRoomEffectsAuthority: actual.getAppliedRoomEffectsAuthority,
    applySettingsAsync: vi.fn(),
    syncRoomEffectsUI: vi.fn(actual.syncRoomEffectsUI),
  };
});

vi.mock('../../ui/dialog.ts', () => ({
  showDialog: vi.fn(),
}));

vi.mock('../../ui/setup-shared.ts', () => ({
  hideSetupOverlay: vi.fn(),
}));

vi.mock('../../ui/toast.ts', () => ({
  showLoader: vi.fn(),
  showToast: mocks.showToast,
  updateLoader: vi.fn(),
}));

vi.mock('../../ui/dom.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../ui/dom.ts')>();
  return {
    beginBackSurfaceTransition: vi.fn(() => mocks.finishBackSurface),
    restorePageFocus: vi.fn(),
    setDisabledKeepingFocus: vi.fn(),
    syncOverlayStateAfterExternalLock: vi.fn(),
    updateOverlayOpenClass: vi.fn(),
    // The real registration also installs dom.ts's one Escape listener,
    // which offers the key to the window Back would reach: the demo here.
    onWindowBack: vi.fn((element: HTMLElement, handler: () => boolean) => {
      mocks.backHandlers.push({ element, handler });
      actual.onWindowBack(element, handler);
    }),
  };
});

vi.mock('../../ui/theme-chrome.ts', () => ({
  syncAppThemeChrome: vi.fn(),
  syncDemoThemeChrome: vi.fn(),
}));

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
  open(): void {}
  setRequestHeader(): void {}
  send(): void {
    FakeXHR.pending.push(this);
  }
  abort(): void {
    this.onabort?.();
  }
}

async function flush(ms = 1): Promise<void> {
  await vi.advanceTimersByTimeAsync(ms);
}

function demoBack(): boolean {
  const overlay = document.getElementById('demo-overlay');
  const entry = mocks.backHandlers.find((candidate) => candidate.element === overlay);
  if (!entry) throw new Error('The demo did not register a Back handler');
  return entry.handler();
}

/** Escape with focus left on the page body, which Back reaches too. */
function pressEscape(): KeyboardEvent {
  const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
  document.body.dispatchEvent(event);
  return event;
}

function joinAsGuest(capabilities: string[]): DataConnection {
  const hostConn = { open: true, peer: 'host-1' } as DataConnection;
  setState('network.appRole', 'guest');
  setState('network.hostConn', hostConn);
  setState('setup.sessionStarted', true);
  setState('network.isOperator', true);
  setState('network.standardRoomCapabilities', capabilities as never);
  // A guest follows the host's demo; its own state shows the demo running.
  setState('demo.active', true);
  return hostConn;
}

function hostExitCurtain() {
  setState('network.appRole', 'host');
  setState('setup.sessionStarted', true);
  setState('demo.active', true);
  document.getElementById('demo-overlay')!.classList.add('active');
  const curtain = document.createElement('div');
  curtain.id = 'demo-curtain';
  curtain.style.opacity = '0';
  document.body.appendChild(curtain);
  const animations: Array<{
    cancel: () => void;
    onfinish: (() => void) | null;
    oncancel: (() => void) | null;
  }> = [];
  Object.defineProperty(curtain, 'animate', {
    value: () => {
      const animation = { cancel: vi.fn(), onfinish: null, oncancel: null };
      animations.push(animation);
      return animation;
    },
  });
  return { curtain, animations };
}

describe('history Back on the demo', () => {
  beforeEach(async () => {
    vi.useFakeTimers();
    resetState();
    bus.clear();
    clearAllManagedTimers();
    vi.clearAllMocks();
    mocks.backHandlers.length = 0;
    FakeXHR.pending = [];
    vi.stubGlobal('XMLHttpRequest', FakeXHR);
    vi.stubGlobal(
      'matchMedia',
      vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })),
    );
    delete document.body.dataset.demoBound;
    document.body.innerHTML = `
      <div id="demo-overlay" class="demo-overlay">
        <article class="demo-step-panel" data-demo-panel="4">
          <button type="button" id="finish-exit" data-demo-exit></button>
        </article>
      </div>`;
    mocks.loadDemoFile.mockImplementation(async () => {
      setCurrentAudioBuffer({ duration: 120 } as AudioBuffer);
    });
    mocks.play.mockImplementation(async () => {
      setPlaybackFilePlaying();
      return true;
    });
    mocks.stopAllMedia.mockImplementation(() => {
      setState('player.pausedAt', 0);
      setPlaybackIdle();
    });

    const { initDemoMode } = await import('../mode.ts');
    initDemoMode();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    bus.emit('demo:authority-reset');
    setCurrentAudioBuffer(null);
    clearAllManagedTimers();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('ends the demo for the host, as its exit button does', async () => {
    setState('network.appRole', 'host');
    setState('setup.sessionStarted', true);
    bus.emit('demo:enter');
    await flush();
    FakeXHR.pending[0]?.onload?.();
    await flush(50);
    expect(getState('demo.active')).toBe(true);

    expect(demoBack()).toBe(true);
    await flush(50);

    expect(getState('demo.active')).toBe(false);
  });

  it('asks the host to end it for a guest with room control', () => {
    const hostConn = joinAsGuest(['room.configure']);

    expect(demoBack()).toBe(true);

    expect(mocks.safeSend).toHaveBeenCalledWith(hostConn, { type: MSG.REQUEST_DEMO_EXIT });
  });

  // Owner decision (2026-10-28): Escape behaves exactly like Back, and the
  // tour's visible exit, Escape and Back lead a guest who cannot end the
  // room's demo to one leave confirmation, the [Stay | Leave] one Back opens.
  // Back used to pass on to it unused, which Escape cannot do, so the demo
  // now asks for it for all three.
  it('asks to leave the room on Back for a guest who cannot end it, as its exit does', () => {
    joinAsGuest(['media.add', 'playback.control']);
    const leave = vi.fn();
    bus.on('ui:request-leave-session', leave);

    expect(demoBack()).toBe(true);

    expect(leave).toHaveBeenCalledOnce();
    expect(mocks.safeSend).not.toHaveBeenCalled();
    expect(mocks.showToast).not.toHaveBeenCalled();
    expect(getState('demo.active')).toBe(true);
  });

  it('holds Back only while the exit curtain is still running', () => {
    const overlay = document.getElementById('demo-overlay')!;
    overlay.classList.add('active', 'exiting');
    expect(demoBack()).toBe(true);

    overlay.classList.remove('exiting');
    expect(demoBack()).toBe(false);
  });

  it('settles Back only after the exit curtain reveals the restored room', async () => {
    const { animations } = hostExitCurtain();
    expect(demoBack()).toBe(true);
    expect(mocks.finishBackSurface).not.toHaveBeenCalled();
    animations[0]!.onfinish?.();
    expect(document.getElementById('demo-overlay')!.classList.contains('active')).toBe(false);
    await flush(40);
    expect(mocks.finishBackSurface).not.toHaveBeenCalled();
    animations[1]!.onfinish?.();
    expect(mocks.finishBackSurface).toHaveBeenCalledOnce();
  });

  it('settles Back when the existing exit fallback finishes a stalled curtain', async () => {
    const { curtain } = hostExitCurtain();
    expect(demoBack()).toBe(true);
    await flush(919);
    expect(mocks.finishBackSurface).not.toHaveBeenCalled();
    await flush(1);
    expect(curtain.style.opacity).toBe('0');
    expect(mocks.finishBackSurface).toHaveBeenCalledOnce();
  });

  it('still reveals and settles the exit curtain after snapshot restoration throws', async () => {
    const { animations } = hostExitCurtain();
    expect(demoBack()).toBe(true);
    vi.spyOn(bus, 'emit').mockImplementationOnce(() => {
      throw new Error('snapshot restore failed');
    });
    expect(() => animations[0]!.onfinish?.()).toThrow('snapshot restore failed');
    expect(document.getElementById('demo-overlay')!.classList.contains('active')).toBe(false);
    expect(mocks.finishBackSurface).not.toHaveBeenCalled();
    await flush(40);
    animations[1]!.onfinish?.();
    expect(mocks.finishBackSurface).toHaveBeenCalledOnce();
  });

  it('keeps the fallback through a stalled reveal after snapshot restoration throws', async () => {
    const { curtain, animations } = hostExitCurtain();
    expect(demoBack()).toBe(true);
    vi.spyOn(bus, 'emit').mockImplementationOnce(() => {
      throw new Error('snapshot restore failed');
    });
    expect(() => animations[0]!.onfinish?.()).toThrow('snapshot restore failed');
    await flush(920);
    expect(curtain.style.opacity).toBe('0');
    expect(mocks.finishBackSurface).toHaveBeenCalledOnce();
  });

  // Owner decision (2026-10-28): Escape behaves exactly like Back. The demo
  // ignored the key before.
  it('ends the demo on Escape for the host, as Back does', async () => {
    setState('network.appRole', 'host');
    setState('setup.sessionStarted', true);
    bus.emit('demo:enter');
    await flush();
    FakeXHR.pending[0]?.onload?.();
    await flush(50);
    expect(getState('demo.active')).toBe(true);
    document.getElementById('demo-overlay')!.classList.add('active');

    expect(pressEscape().defaultPrevented).toBe(true);
    await flush(50);

    expect(getState('demo.active')).toBe(false);
  });

  it('asks the host to end it on Escape for a guest with room control', () => {
    const hostConn = joinAsGuest(['room.configure']);
    document.getElementById('demo-overlay')!.classList.add('active');

    expect(pressEscape().defaultPrevented).toBe(true);

    expect(mocks.safeSend).toHaveBeenCalledWith(hostConn, { type: MSG.REQUEST_DEMO_EXIT });
  });

  it('asks to leave the room on Escape for a guest who cannot end it, as Back does', () => {
    joinAsGuest(['media.add', 'playback.control']);
    const leave = vi.fn();
    bus.on('ui:request-leave-session', leave);
    const overlay = document.getElementById('demo-overlay')!;
    overlay.classList.add('active');

    expect(pressEscape().defaultPrevented).toBe(true);
    expect(leave).toHaveBeenCalledOnce();
    expect(mocks.safeSend).not.toHaveBeenCalled();
    expect(mocks.showToast).not.toHaveBeenCalled();

    // A hidden demo is no window: Escape reaches it no more than Back does.
    overlay.classList.remove('active');
    setState('network.standardRoomCapabilities', ['room.configure'] as never);
    expect(pressEscape().defaultPrevented).toBe(false);
    expect(leave).toHaveBeenCalledOnce();
    expect(mocks.safeSend).not.toHaveBeenCalled();
  });

  // Exit Tour on the last step ends the demo for whoever may end it, and a
  // guest who cannot end the room's demo gets the leave confirmation instead
  // of the host-only toast (owner policy 2026-10-28). Steps 1 to 3 have no
  // exit of their own and leave through Back (owner decision 2026-10-29).
  it('ends the demo for the host from Exit Tour', async () => {
    setState('network.appRole', 'host');
    setState('setup.sessionStarted', true);
    bus.emit('demo:enter');
    await flush();
    FakeXHR.pending[0]?.onload?.();
    await flush(50);
    expect(getState('demo.active')).toBe(true);

    document.getElementById('finish-exit')!.click();
    await flush(50);

    expect(getState('demo.active')).toBe(false);
  });

  it('asks the host to end it from Exit Tour for a guest with room control', () => {
    const hostConn = joinAsGuest(['room.configure']);

    document.getElementById('finish-exit')!.click();

    expect(mocks.safeSend).toHaveBeenCalledWith(hostConn, { type: MSG.REQUEST_DEMO_EXIT });
  });

  it('offers the leave confirmation from Exit Tour to a guest who cannot end it', () => {
    joinAsGuest(['media.add', 'playback.control']);
    const leave = vi.fn();
    bus.on('ui:request-leave-session', leave);

    document.getElementById('finish-exit')!.click();

    expect(leave).toHaveBeenCalledOnce();
    expect(mocks.safeSend).not.toHaveBeenCalled();
    expect(mocks.showToast).not.toHaveBeenCalled();
    expect(getState('demo.active')).toBe(true);
  });

  it('releases the old exit settlement when a fresh demo supersedes its curtain', () => {
    hostExitCurtain();
    expect(demoBack()).toBe(true);
    bus.emit('demo:enter');
    expect(mocks.finishBackSurface).toHaveBeenCalledOnce();
  });
});
