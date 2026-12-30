/** @vitest-environment jsdom */

import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  actions: [] as Array<Record<string, unknown>>,
  animateTransition: vi.fn((apply: () => void) => apply()),
  busEmit: vi.fn(),
  describeProRoomJoinFailure: vi.fn((_error: unknown) => 'pro.connect_failed'),
  isUnknownProRoomCode: vi.fn((_error: unknown) => false),
  enterProRoomFromSetup: vi.fn(),
  isProRoomCode: vi.fn(() => false),
  joinSession: vi.fn(),
  prefetchProRoomRuntime: vi.fn(),
  prepareFromGesture: vi.fn<() => Promise<boolean> | null>(() => null),
  primeReady: true,
  waitForPrimeReady: vi.fn<() => Promise<void>>(() => Promise.resolve()),
  scannerCallbacks: null as null | {
    onStartFromGesture?: () => void;
    onCode: (code: string) => void;
    onError?: (reason: string) => void;
  },
  pendingAutoCode: null as string | null,
  pendingRole: 0 as number | null,
  overlayAbort: null as AbortController | null,
  restoreReturningDeviceSettings: vi.fn<(code: string) => number | null>(() => null),
  scheduleDocumentReload: vi.fn(),
  scheduleSessionReset: vi.fn(),
  cancelPendingSessionSetup: vi.fn(),
  setupRenderActions: vi.fn((buttons: Array<Record<string, unknown>>) => {
    mocks.actions = buttons;
    const area = document.getElementById('setup-actions');
    if (area) {
      area.replaceChildren();
      for (const spec of buttons) {
        const button = document.createElement('button');
        button.id = String(spec.id);
        button.textContent = String(spec.textKey ?? '');
        button.disabled = !!spec.disabled;
        if (spec.onClick) button.addEventListener('click', spec.onClick as () => void);
        area.appendChild(button);
      }
    }
  }),
  setupPlaceCarousel: vi.fn((_screen: string) => {}),
  setupSetGuestJoinError: vi.fn((message: string | null, inviteLink = false, invalid = false) => {
    const renderError = (id: string, value: string | null): void => {
      const error = document.getElementById(id);
      if (!error) return;
      const normalized = typeof value === 'string' ? value.trim() : '';
      error.textContent = normalized;
      error.hidden = normalized.length === 0;
    };

    renderError('setup-guest-error', inviteLink ? null : message);
    renderError('setup-auto-join-error', inviteLink ? message : null);

    const input = document.getElementById('setup-join-code');
    if (!input) return;
    if (message && !inviteLink && invalid) input.setAttribute('aria-invalid', 'true');
    else input.removeAttribute('aria-invalid');
  }),
  showToast: vi.fn(),
  state: new Map<string, unknown>(),
}));

vi.mock('../../core/state.ts', () => ({
  getState: (key: string) => mocks.state.get(key),
  setState: (key: string, value: unknown) => mocks.state.set(key, value),
}));

vi.mock('../../core/timers.ts', () => ({
  clearManagedTimer: vi.fn(),
}));

vi.mock('../../network/peer.ts', () => ({
  joinSession: mocks.joinSession,
  cancelPendingSessionSetup: mocks.cancelPendingSessionSetup,
}));

vi.mock('../dom.ts', () => ({
  animateTransition: mocks.animateTransition,
}));

vi.mock('../../core/session-reset.ts', () => ({
  scheduleDocumentReload: mocks.scheduleDocumentReload,
  scheduleSessionReset: mocks.scheduleSessionReset,
}));

vi.mock('../dialog.ts', () => ({
  showDialog: vi.fn(),
}));

vi.mock('../../youtube/player.ts', () => ({
  precreateYouTubePlayer: vi.fn(),
  isYouTubePrimeReadyForGesture: () => mocks.primeReady,
  waitForYouTubePrimeReady: mocks.waitForPrimeReady,
}));

vi.mock('../setup-start.ts', () => ({
  prepareSetupStartFromGesture: mocks.prepareFromGesture,
}));

vi.mock('../setup-qr-scanner.ts', () => ({
  stopGuestQrScanner: vi.fn(),
  initGuestQrScanner: (callbacks: typeof mocks.scannerCallbacks) => {
    mocks.scannerCallbacks = callbacks;
  },
}));

vi.mock('../returning-device-settings.ts', () => ({
  restoreReturningDeviceSettings: mocks.restoreReturningDeviceSettings,
}));

vi.mock('../../pro-room/room-code.ts', () => ({
  isProRoomCode: mocks.isProRoomCode,
}));

vi.mock('../../pro-room/runtime-prefetch.ts', () => ({
  prefetchProRoomRuntime: mocks.prefetchProRoomRuntime,
}));

vi.mock('../../pro-room/setup-flow.ts', () => ({
  describeProRoomJoinFailure: mocks.describeProRoomJoinFailure,
  isUnknownProRoomCode: mocks.isUnknownProRoomCode,
  enterProRoomFromSetup: mocks.enterProRoomFromSetup,
}));

vi.mock('../../i18n/index.ts', () => ({ t: (key: string) => key }));

vi.mock('../setup-shared.ts', () => ({
  t: (key: string) => key,
  bus: { emit: mocks.busEmit },
  showToast: mocks.showToast,
  updateRoleBadge: vi.fn(),
  updateInviteCodeUI: vi.fn(),
  selectStandardChannelButton: vi.fn(),
  BACK_SVG: '<svg></svg>',
  getPendingGuestRoleMode: () => mocks.pendingRole,
  setPendingGuestRoleMode: (value: number | null) => {
    mocks.pendingRole = value;
  },
  getPendingAutoJoinCode: () => mocks.pendingAutoCode,
  getSetupOverlayAbort: () => mocks.overlayAbort,
  setupSetAutoJoinCode: vi.fn(),
  setupEl: (id: string) => document.getElementById(id),
  setupShowCodeArea: vi.fn(),
  setupPlaceCarousel: mocks.setupPlaceCarousel,
  setupShowAutoJoinArea: vi.fn(),
  setupShowJoinArea: vi.fn(),
  setupShowWelcome: vi.fn(),
  setupSetGuestJoinBusy: vi.fn(),
  setupSetGuestJoinError: mocks.setupSetGuestJoinError,
  setupRenderActions: mocks.setupRenderActions,
  setupRenderActionsInTransition: (
    buttons: Array<Record<string, unknown>>,
    _layout?: string,
    onRendered?: () => void,
  ) =>
    mocks.animateTransition(() => {
      mocks.setupRenderActions(buttons);
      onRendered?.();
    }),
}));

import {
  handleSetupJoinWithRole,
  restoreGuestJoinControlsAfterFailure,
  setGuestGoBack,
  startGuestFlow,
  clearPendingRoomPasswordJoin,
  promptForRoomPassword,
} from '../setup-guest.ts';
import { showDialog } from '../dialog.ts';
import { animateTransition } from '../dom.ts';
import { ProRoomApiError } from '../../pro-room/api.ts';

beforeEach(() => {
  clearPendingRoomPasswordJoin();
  vi.clearAllMocks();
  vi.mocked(animateTransition).mockImplementation((apply: () => void) => apply());
  mocks.primeReady = true;
  mocks.waitForPrimeReady.mockReset().mockResolvedValue(undefined);
  mocks.prepareFromGesture.mockReset().mockReturnValue(null);
  mocks.scannerCallbacks = null;
  mocks.busEmit.mockReset();
  mocks.enterProRoomFromSetup.mockReset();
  mocks.describeProRoomJoinFailure.mockReset().mockReturnValue('pro.connect_failed');
  mocks.isUnknownProRoomCode.mockReset().mockReturnValue(false);
  mocks.isProRoomCode.mockReset();
  mocks.isProRoomCode.mockReturnValue(false);
  mocks.actions = [];
  mocks.pendingAutoCode = null;
  mocks.pendingRole = 0;
  mocks.overlayAbort = null;
  mocks.state.clear();
  mocks.state.set('network.appRole', 'guest');
  mocks.state.set('room.context', { kind: 'standard' });
  document.body.innerHTML = `
    <input id="setup-join-code" value="123456" aria-describedby="setup-guest-error">
    <p id="setup-guest-error" role="alert" hidden></p>
    <p id="setup-auto-join-error" role="alert" hidden></p>
    <div id="ob-slider-area"></div>
    <div id="setup-actions"></div>
    <button id="btn-setup-qr-scan"></button>
  `;
});

describe('guest setup recovery', () => {
  it('hides the carousel inside the setup transition so the outgoing snapshot keeps it', () => {
    const queued: Array<() => void> = [];
    vi.mocked(animateTransition).mockImplementation((apply: () => void) => {
      queued.push(apply);
    });

    startGuestFlow();

    // The browser captures the outgoing screen before it runs the callback.
    const carousel = document.getElementById('ob-slider-area')!;
    expect(carousel.hidden).toBe(false);
    queued.forEach((apply) => apply());
    expect(carousel.hidden).toBe(true);
  });

  it('swaps the actions inside the setup transition so the outgoing snapshot keeps them', () => {
    const queued: Array<() => void> = [];
    vi.mocked(animateTransition).mockImplementation((apply: () => void) => {
      queued.push(apply);
    });
    mocks.actions = [{ id: 'btn-setup-host' }, { id: 'btn-setup-guest' }];

    startGuestFlow();

    // Swapped before the capture, one row of buttons would re-center the
    // outgoing carousel and change outside the crossfade.
    const ids = () => mocks.actions.map((action) => action.id);
    expect(ids()).toEqual(['btn-setup-host', 'btn-setup-guest']);
    queued.forEach((apply) => apply());
    expect(ids()).toEqual(['btn-setup-back', 'btn-setup-confirm']);
    // The start gate binds to the new button once it exists.
    expect(document.getElementById('btn-setup-confirm')?.textContent).toBe('common.start');
  });

  it('hands an invite code to the PRO runtime prefetch before Start', () => {
    startGuestFlow();
    expect(mocks.prefetchProRoomRuntime).not.toHaveBeenCalled();
    mocks.pendingAutoCode = '000001';
    startGuestFlow();
    expect(mocks.prefetchProRoomRuntime).toHaveBeenCalledExactlyOnceWith('000001');
  });

  it.each([false, true])(
    'waits for a ready iframe before the real Start tap (invite=%s)',
    async (invite) => {
      let ready!: () => void;
      mocks.primeReady = false;
      mocks.waitForPrimeReady.mockReturnValue(
        new Promise<void>((resolve) => {
          ready = resolve;
        }),
      );
      mocks.pendingAutoCode = invite ? '123456' : null;
      startGuestFlow();
      const carousel = document.getElementById('ob-slider-area')!;
      // A typed code hides the intro slides; an invite link's screen shows them.
      expect(carousel.hidden).toBe(!invite);
      expect(mocks.setupPlaceCarousel.mock.calls).toEqual(invite ? [['invite']] : []);
      expect(carousel.style.display).toBe('');
      const input = document.getElementById('setup-join-code') as HTMLInputElement;
      input.value = '123456';
      const start = document.getElementById('btn-setup-confirm') as HTMLButtonElement;
      expect(start.disabled).toBe(true);
      expect(start.textContent).toBe('common.wait');
      start.click();
      await handleSetupJoinWithRole(0); // Enter must not bypass the disabled control.
      expect(mocks.prepareFromGesture).not.toHaveBeenCalled();
      expect(mocks.joinSession).not.toHaveBeenCalled();
      mocks.primeReady = true;
      ready();
      await Promise.resolve();
      expect(start.disabled).toBe(false);
      expect(mocks.prepareFromGesture).not.toHaveBeenCalled();
      start.click();
      expect(mocks.prepareFromGesture).toHaveBeenCalledOnce();
      expect(mocks.joinSession).toHaveBeenCalledWith('123456');
    },
  );

  it.each([false, true])(
    'preserves the gesture proof before Standard/PRO admission (pro=%s)',
    async (pro) => {
      let complete!: (accepted: boolean) => void;
      mocks.prepareFromGesture.mockReturnValue(
        new Promise<boolean>((resolve) => {
          complete = resolve;
        }),
      );
      mocks.isProRoomCode.mockReturnValue(pro);
      mocks.enterProRoomFromSetup.mockResolvedValue(true);
      const joining = handleSetupJoinWithRole(0);
      expect(mocks.prepareFromGesture).toHaveBeenCalledOnce();
      await handleSetupJoinWithRole(0);
      expect(mocks.prepareFromGesture).toHaveBeenCalledOnce();
      expect(mocks.joinSession).not.toHaveBeenCalled();
      expect(mocks.enterProRoomFromSetup).not.toHaveBeenCalled();
      complete(true);
      await joining;
      expect(pro ? mocks.enterProRoomFromSetup : mocks.joinSession).toHaveBeenCalledOnce();
    },
  );

  it('uses the scan tap activation and never primes from asynchronous QR recognition', async () => {
    let complete!: (accepted: boolean) => void;
    mocks.prepareFromGesture.mockReturnValue(
      new Promise<boolean>((resolve) => {
        complete = resolve;
      }),
    );
    startGuestFlow();
    mocks.scannerCallbacks?.onStartFromGesture?.();
    expect(mocks.prepareFromGesture).toHaveBeenCalledOnce();
    mocks.scannerCallbacks?.onCode('654321');
    expect(mocks.prepareFromGesture).toHaveBeenCalledOnce();
    expect(mocks.joinSession).not.toHaveBeenCalled();
    complete(true);
    await vi.waitFor(() => expect(mocks.joinSession).toHaveBeenCalledWith('654321'));
  });

  // Offline room guidance: a QR decoder that could not load offline is not a
  // camera fault, so its scan toast names the network.
  it('names the network in the scan toast for a decoder that could not load offline', () => {
    startGuestFlow();

    mocks.scannerCallbacks?.onError?.('network-unavailable');

    expect(mocks.showToast).toHaveBeenCalledOnce();
    expect(mocks.showToast.mock.calls[0]?.[0]).toBe('error.network_issue');
  });

  it('offers the refresh of the other late features when the decoder keeps failing', () => {
    startGuestFlow();

    mocks.scannerCallbacks?.onError?.('decoder-reload-required');

    expect(mocks.showToast).not.toHaveBeenCalled();
    expect(mocks.busEmit).toHaveBeenCalledWith(
      'app:lazy-feature-load-failed',
      'qr-scanner',
      expect.objectContaining({ name: 'LazyFeatureLoadError', feature: 'qr-scanner' }),
    );
  });

  it.each([
    ['permission-denied', 'setup.camera_permission_denied'],
    ['camera-not-found', 'setup.camera_not_found'],
    ['camera-unavailable', 'setup.camera_unavailable'],
  ])('shows the camera toast for %s', (reason, message) => {
    startGuestFlow();
    mocks.scannerCallbacks?.onError?.(reason);
    expect(mocks.showToast).toHaveBeenCalledExactlyOnceWith(message);
  });

  it('keeps the two-line camera toast clear of the code field until it is used', () => {
    startGuestFlow();
    const field = document.createElement('div');
    field.className = 'setup-code-area-bottom';
    const input = document.getElementById('setup-join-code')!;
    input.replaceWith(field);
    field.append(input);
    input.blur();

    mocks.scannerCallbacks?.onError?.('camera-start-stalled');

    expect(mocks.showToast).toHaveBeenCalledOnce();
    expect(mocks.showToast.mock.calls[0]?.[0]).toBe('setup.camera_stream_stalled');
    // Two lines, the second with what to do instead, need the time to be read.
    // The message sends the person to the code field: it stays clear of it and
    // goes as soon as they are there.
    const options = mocks.showToast.mock.calls[0]?.[1];
    expect(options.durationMs).toBe(6000);
    expect(options.above.commonAncestorContainer).toBe(field);
    expect(options.signal.aborted).toBe(false);
    input.focus();
    expect(options.signal.aborted).toBe(true);
  });

  it('does not admit a canceled attempt after its late activation proof', async () => {
    let complete!: (accepted: boolean) => void;
    mocks.prepareFromGesture.mockReturnValue(
      new Promise<boolean>((resolve) => {
        complete = resolve;
      }),
    );
    const joining = handleSetupJoinWithRole(0);
    clearPendingRoomPasswordJoin();
    complete(true);
    await joining;
    expect(mocks.joinSession).not.toHaveBeenCalled();
  });

  it('continues room admission after a bounded, unsuccessful autoplay attempt', async () => {
    mocks.prepareFromGesture.mockResolvedValue(false);
    await handleSetupJoinWithRole(0);
    expect(mocks.joinSession).toHaveBeenCalledWith('123456');
  });

  it('uses the password confirmation gesture before retrying room admission', async () => {
    await handleSetupJoinWithRole(0);
    mocks.joinSession.mockClear();
    mocks.prepareFromGesture.mockClear();
    let complete!: (accepted: boolean) => void;
    mocks.prepareFromGesture.mockReturnValue(
      new Promise<boolean>((resolve) => {
        complete = resolve;
      }),
    );
    vi.mocked(showDialog).mockImplementationOnce(async (options) => {
      if (typeof options === 'object') options.onPrimaryActivation?.();
      return { action: 'ok', inputValue: '12345678' };
    });
    const retrying = promptForRoomPassword();
    expect(mocks.prepareFromGesture).toHaveBeenCalledOnce();
    await Promise.resolve();
    expect(mocks.joinSession).not.toHaveBeenCalled();
    complete(true);
    await retrying;
    expect(mocks.joinSession).toHaveBeenCalledWith('123456', '12345678');
  });

  it('joins exactly once through the signaling-owned path without a control-plane preflight', async () => {
    await handleSetupJoinWithRole(0);

    expect(mocks.joinSession).toHaveBeenCalledOnce();
    expect(mocks.joinSession).toHaveBeenCalledWith('123456');
    expect(mocks.actions[1]).toMatchObject({ textKey: 'setup.joining', disabled: true });
  });

  describe('Back while a join runs', () => {
    const goBack = vi.fn();
    const back = () => {
      const button = document.getElementById('btn-setup-back') as HTMLButtonElement;
      expect(button.disabled).toBe(false);
      button.click();
    };

    beforeEach(() => setGuestGoBack(goBack));

    it('steps back from a typed code, whose orchestrator cancels the join', async () => {
      await handleSetupJoinWithRole(0);
      back();
      expect(goBack).toHaveBeenCalledOnce();
      expect(mocks.scheduleSessionReset).not.toHaveBeenCalled();
    });

    it('never joins once the pending activation of a left screen completes', async () => {
      let complete!: (accepted: boolean) => void;
      mocks.prepareFromGesture.mockReturnValue(
        new Promise<boolean>((resolve) => {
          complete = resolve;
        }),
      );
      const joining = handleSetupJoinWithRole(0);
      back();
      complete(true);
      await joining;
      expect(mocks.joinSession).not.toHaveBeenCalled();
    });

    it.each([false, true])(
      'cancels the join of an invite link and leaves for home (after a password: %s)',
      async (password) => {
        mocks.pendingAutoCode = '123456';
        startGuestFlow();
        (document.getElementById('btn-setup-confirm') as HTMLButtonElement).click();
        expect(mocks.joinSession).toHaveBeenCalledWith('123456');
        if (password) {
          vi.mocked(showDialog).mockResolvedValueOnce({ action: 'ok', inputValue: '12345678' });
          await promptForRoomPassword();
          expect(mocks.joinSession).toHaveBeenLastCalledWith('123456', '12345678');
        }
        expect(mocks.cancelPendingSessionSetup).not.toHaveBeenCalled();
        back();
        expect(mocks.cancelPendingSessionSetup).toHaveBeenCalledOnce();
        expect(mocks.scheduleSessionReset).toHaveBeenCalledExactlyOnceWith(
          'dialog.leaving_session',
          expect.any(Function),
        );
        expect(goBack).not.toHaveBeenCalled();
      },
    );

    it('leaves the page for a typed PRO code, whose entry has no cancel', async () => {
      mocks.isProRoomCode.mockReturnValue(true);
      let finish!: (joined: boolean) => void;
      mocks.enterProRoomFromSetup.mockReturnValue(
        new Promise<boolean>((resolve) => {
          finish = resolve;
        }),
      );
      const joining = handleSetupJoinWithRole(0);
      back();
      expect(mocks.scheduleSessionReset).toHaveBeenCalledOnce();
      expect(goBack).not.toHaveBeenCalled();
      mocks.busEmit.mockClear();
      finish(true);
      await joining;
      expect(mocks.busEmit).not.toHaveBeenCalled();
    });

    it('ends a running join when the guest flow starts over', () => {
      mocks.state.set('network.isConnecting', true);
      startGuestFlow();
      expect(mocks.cancelPendingSessionSetup).toHaveBeenCalledOnce();
    });
  });

  it('preserves the entered code and exposes inline Retry and Back actions', async () => {
    const goBack = vi.fn();
    setGuestGoBack(goBack);

    await handleSetupJoinWithRole(0);
    expect(mocks.joinSession).toHaveBeenCalledWith('123456');

    const input = document.getElementById('setup-join-code') as HTMLInputElement;
    input.disabled = true;
    restoreGuestJoinControlsAfterFailure('error.host_unreachable');

    expect(input.value).toBe('123456');
    expect(input.disabled).toBe(false);
    expect(mocks.setupSetGuestJoinError).toHaveBeenLastCalledWith(
      'error.host_unreachable',
      false,
      false,
    );
    expect(input.hasAttribute('aria-invalid')).toBe(false);
    expect(mocks.actions[0]).toMatchObject({
      id: 'btn-setup-back',
      ariaLabelKey: 'dialog.go_back',
    });
    expect(mocks.actions[1]).toMatchObject({
      id: 'btn-setup-confirm',
      textKey: 'common.retry',
    });

    const retry = mocks.actions[1]?.onClick as (() => Promise<void>) | undefined;
    await retry?.();
    expect(mocks.joinSession).toHaveBeenCalledTimes(2);
    expect(input.value).toBe('123456');

    restoreGuestJoinControlsAfterFailure('error.host_unreachable');
    const back = mocks.actions[0]?.onClick as (() => void) | undefined;
    back?.();
    expect(goBack).toHaveBeenCalledOnce();
  });

  it('renders a real Refresh action instead of retrying a terminal lazy failure', () => {
    restoreGuestJoinControlsAfterFailure('dialog.sw_update_msg', true);

    expect(mocks.actions[1]).toMatchObject({
      id: 'btn-setup-confirm',
      textKey: 'common.refresh',
    });
    const refresh = mocks.actions[1]?.onClick as (() => void) | undefined;
    refresh?.();

    expect(mocks.joinSession).not.toHaveBeenCalled();
    expect(mocks.scheduleDocumentReload).toHaveBeenCalledWith('dialog.refreshing_session');
  });

  it('shows invalid code feedback inline without a transient toast', async () => {
    const input = document.getElementById('setup-join-code') as HTMLInputElement;
    input.value = '123';

    await handleSetupJoinWithRole(0);

    expect(mocks.joinSession).not.toHaveBeenCalled();
    expect(mocks.showToast).not.toHaveBeenCalled();
    expect(mocks.setupSetGuestJoinError).toHaveBeenLastCalledWith(
      'setup.six_digit_enter',
      false,
      true,
    );
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(document.activeElement).toBe(input);
  });

  // Owner decision 2026-11-03: only a wrong value turns the field red. A code
  // that no room answers is wrong; a connection failure paints only the line.
  it('marks the typed code invalid only for a failure about the code itself', async () => {
    const input = document.getElementById('setup-join-code') as HTMLInputElement;
    await handleSetupJoinWithRole(0);

    restoreGuestJoinControlsAfterFailure('error.peer_unavailable', false, true);
    expect(mocks.setupSetGuestJoinError).toHaveBeenLastCalledWith(
      'error.peer_unavailable',
      false,
      true,
    );
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(mocks.actions[1]).toMatchObject({ id: 'btn-setup-confirm', textKey: 'common.retry' });

    restoreGuestJoinControlsAfterFailure('error.network_issue');
    expect(mocks.setupSetGuestJoinError).toHaveBeenLastCalledWith(
      'error.network_issue',
      false,
      false,
    );
    expect(input.hasAttribute('aria-invalid')).toBe(false);
  });

  it('keeps an invite link line calm even for a wrong code: the invite screen has no field', () => {
    mocks.pendingAutoCode = '000000';
    const input = document.getElementById('setup-join-code') as HTMLInputElement;

    restoreGuestJoinControlsAfterFailure('error.peer_unavailable', false, true);

    expect(mocks.setupSetGuestJoinError).toHaveBeenLastCalledWith(
      'error.peer_unavailable',
      true,
      true,
    );
    expect(input.hasAttribute('aria-invalid')).toBe(false);
    expect(document.getElementById('setup-auto-join-error')?.textContent).toBe(
      'error.peer_unavailable',
    );
  });

  it.each([
    ['required', 'dialog.room_password_msg', undefined],
    ['invalid', 'dialog.room_password_msg', 'dialog.room_password_retry_msg'],
    ['timeout', 'dialog.room_password_timeout_msg', undefined],
  ] as const)(
    'keeps the PIN prompt sentence for a %s prompt and shows a refusal under the boxes',
    async (reason, message, initialError) => {
      await handleSetupJoinWithRole(0);
      vi.mocked(showDialog).mockResolvedValueOnce({ action: 'cancel' });

      await promptForRoomPassword(reason);

      expect(showDialog).toHaveBeenCalledOnce();
      const options = vi.mocked(showDialog).mock.calls[0]?.[0];
      expect(options).toMatchObject({ message });
      // The refused PIN is a wrong value: a red line under the boxes, both
      // halves invalid. The timeout is about the connection and stays above.
      const field = typeof options === 'object' ? options.inputField : undefined;
      expect(field?.initialError).toBe(initialError);
      // What to type is there from the start (owner decision 2026-12-30).
      expect(typeof field?.hint === 'function' && field.hint()).toBe(
        'connect.room_password_invalid',
      );
    },
  );

  it.each([
    ['the role this device had in the room', -1, -1],
    ['the centre role on a first join', null, 0],
  ])('joins from the room address with %s', async (_case, kept, role) => {
    mocks.pendingAutoCode = '123456';
    mocks.restoreReturningDeviceSettings.mockReturnValueOnce(kept);
    startGuestFlow();

    document.getElementById('btn-setup-confirm')?.click();
    await vi.waitFor(() => expect(mocks.joinSession).toHaveBeenCalledWith('123456'));

    expect(mocks.restoreReturningDeviceSettings).toHaveBeenCalledExactlyOnceWith('123456');
    expect(mocks.busEmit).toHaveBeenCalledWith('audio:set-channel-mode', role);
    expect(mocks.pendingRole).toBe(role);
  });

  it('keeps a failed PRO invite join on its auto-join error and retries the same code', async () => {
    const goBack = vi.fn();
    const failure = new Error('PRO room unavailable');
    setGuestGoBack(goBack);
    mocks.pendingAutoCode = '000001';
    mocks.isProRoomCode.mockReturnValue(true);
    mocks.enterProRoomFromSetup.mockRejectedValue(failure);
    mocks.busEmit.mockImplementation((event: string, payload?: unknown) => {
      if (event !== 'setup:guest-join-failure') return;
      restoreGuestJoinControlsAfterFailure(
        (payload as { userMessage?: string } | undefined)?.userMessage ?? null,
      );
    });

    startGuestFlow();
    const start = mocks.actions[1]?.onClick as (() => Promise<void>) | undefined;
    await start?.();

    expect(mocks.enterProRoomFromSetup).toHaveBeenNthCalledWith(1, '000001');
    expect(mocks.busEmit).toHaveBeenCalledWith('setup:guest-join-failure', {
      error: failure,
      userMessage: 'pro.connect_failed',
      invalidCode: false,
    });
    expect(mocks.setupSetGuestJoinError).toHaveBeenLastCalledWith(
      'pro.connect_failed',
      true,
      false,
    );

    const guestError = document.getElementById('setup-guest-error') as HTMLElement;
    const autoJoinError = document.getElementById('setup-auto-join-error') as HTMLElement;
    expect(guestError.textContent).toBe('');
    expect(guestError.hidden).toBe(true);
    expect(autoJoinError.textContent).toBe('pro.connect_failed');
    expect(autoJoinError.hidden).toBe(false);

    expect(mocks.actions[0]).toMatchObject({
      id: 'btn-setup-back',
      ariaLabelKey: 'dialog.go_back',
    });
    expect(mocks.actions[1]).toMatchObject({
      id: 'btn-setup-confirm',
      textKey: 'common.retry',
    });

    const retry = mocks.actions[1]?.onClick as (() => Promise<void>) | undefined;
    const back = mocks.actions[0]?.onClick as (() => void) | undefined;
    await retry?.();
    expect(mocks.enterProRoomFromSetup).toHaveBeenNthCalledWith(2, '000001');

    back?.();
    expect(mocks.scheduleSessionReset).toHaveBeenCalledWith(
      'dialog.leaving_session',
      expect.any(Function),
    );
    expect(goBack).not.toHaveBeenCalled();
  });

  it('does not ask to check the code of a PRO invite link whose room is gone', async () => {
    const failure = new ProRoomApiError('ROOM_NOT_FOUND', 404);
    mocks.pendingAutoCode = '000001';
    mocks.isProRoomCode.mockReturnValue(true);
    mocks.enterProRoomFromSetup.mockRejectedValue(failure);
    mocks.describeProRoomJoinFailure.mockReturnValue('error.peer_unavailable');
    mocks.isUnknownProRoomCode.mockReturnValue(true);
    mocks.busEmit.mockImplementation((event: string, payload?: unknown) => {
      if (event !== 'setup:guest-join-failure') return;
      const shown = payload as { userMessage?: string; invalidCode?: boolean } | undefined;
      restoreGuestJoinControlsAfterFailure(shown?.userMessage ?? null, false, shown?.invalidCode);
    });

    startGuestFlow();
    // Start, then Retry on the same link.
    for (let attempt = 1; attempt <= 2; attempt++) {
      await (mocks.actions[1]?.onClick as (() => Promise<void>) | undefined)?.();
      expect(mocks.enterProRoomFromSetup).toHaveBeenCalledTimes(attempt);
      expect(mocks.busEmit).toHaveBeenLastCalledWith('setup:guest-join-failure', {
        error: failure,
        userMessage: 'pro.connect_failed',
        invalidCode: false,
      });
      expect(mocks.setupSetGuestJoinError).toHaveBeenLastCalledWith(
        'pro.connect_failed',
        true,
        false,
      );
    }
    expect(document.getElementById('setup-auto-join-error')?.textContent).toBe(
      'pro.connect_failed',
    );
  });

  it.each([
    [
      'a full room',
      new ProRoomApiError('ROOM_FULL', 409),
      'pro.room_full\npro.room_full_detail',
      false,
    ],
    [
      'a join throttle',
      new ProRoomApiError('RATE_LIMITED', 429, 120),
      'pro.join_rate_limited:{"count":2}',
      false,
    ],
    [
      'a code no room has',
      new ProRoomApiError('ROOM_NOT_FOUND', 404),
      'error.peer_unavailable',
      true,
    ],
  ])(
    'shows the specific PRO refusal for %s and keeps the same-code retry',
    async (_label, failure, copy, wrongCode) => {
      const input = document.getElementById('setup-join-code') as HTMLInputElement;
      input.value = '000001';
      mocks.isProRoomCode.mockReturnValue(true);
      mocks.enterProRoomFromSetup.mockRejectedValue(failure);
      mocks.describeProRoomJoinFailure.mockReturnValue(copy);
      mocks.isUnknownProRoomCode.mockReturnValue(wrongCode);
      mocks.busEmit.mockImplementation((event: string, payload?: unknown) => {
        if (event !== 'setup:guest-join-failure') return;
        const shown = payload as { userMessage?: string; invalidCode?: boolean } | undefined;
        restoreGuestJoinControlsAfterFailure(shown?.userMessage ?? null, false, shown?.invalidCode);
      });

      await handleSetupJoinWithRole(0);

      expect(mocks.describeProRoomJoinFailure).toHaveBeenCalledWith(failure);
      expect(mocks.busEmit).toHaveBeenCalledWith('setup:guest-join-failure', {
        error: failure,
        userMessage: copy,
        invalidCode: wrongCode,
      });
      expect(mocks.setupSetGuestJoinError).toHaveBeenLastCalledWith(copy, false, wrongCode);
      expect(input.getAttribute('aria-invalid')).toBe(wrongCode ? 'true' : null);
      const guestError = document.getElementById('setup-guest-error') as HTMLElement;
      expect(guestError.textContent).toBe(copy);
      expect(guestError.hidden).toBe(false);
      expect(mocks.actions[1]).toMatchObject({ id: 'btn-setup-confirm', textKey: 'common.retry' });
    },
  );

  // Owner decision (2026-10-29, item 10): after Refresh needed, Back works
  // again. The setup screen kept [Back | Refresh] with Back disabled but drawn
  // as enabled, so a tap did nothing. It now draws the actions the other
  // Refresh needed paths draw (setup.ts): Back leaves the way the route came.
  it('keeps a terminal PRO lazy failure on Refresh with Back in place for a typed code', async () => {
    const goBack = vi.fn();
    setGuestGoBack(goBack);
    const input = document.getElementById('setup-join-code') as HTMLInputElement;
    input.value = '000001';
    mocks.isProRoomCode.mockReturnValue(true);
    mocks.enterProRoomFromSetup.mockResolvedValue('reload-required');

    await handleSetupJoinWithRole(0);

    expect(mocks.actions[1]).toMatchObject({
      id: 'btn-setup-confirm',
      textKey: 'common.refresh',
    });
    expect(mocks.actions[1]?.disabled).toBeFalsy();
    expect(mocks.busEmit).not.toHaveBeenCalledWith('setup:guest-join-success');
    expect(mocks.busEmit).not.toHaveBeenCalledWith('setup:guest-join-failure', expect.anything());
    // The dialog already said it; the screen shows no error of its own.
    expect(mocks.setupSetGuestJoinError).toHaveBeenLastCalledWith(null, false, false);
    expect(input.disabled).toBe(false);
    expect(input.value).toBe('000001');

    const back = document.getElementById('btn-setup-back') as HTMLButtonElement;
    expect(mocks.actions[0]).toMatchObject({
      id: 'btn-setup-back',
      ariaLabelKey: 'dialog.go_back',
    });
    expect(back.disabled).toBe(false);
    back.click();
    expect(goBack).toHaveBeenCalledOnce();
    expect(mocks.scheduleSessionReset).not.toHaveBeenCalled();

    const refresh = mocks.actions[1]?.onClick as (() => void) | undefined;
    refresh?.();
    expect(mocks.scheduleDocumentReload).toHaveBeenCalledWith('dialog.refreshing_session');
  });

  it('keeps a terminal PRO lazy failure on Refresh with Back leaving for home from an invite link', async () => {
    const goBack = vi.fn();
    setGuestGoBack(goBack);
    mocks.pendingAutoCode = '000001';
    mocks.isProRoomCode.mockReturnValue(true);
    mocks.enterProRoomFromSetup.mockResolvedValue('reload-required');
    startGuestFlow();

    (document.getElementById('btn-setup-confirm') as HTMLButtonElement).click();
    await vi.waitFor(() => expect(mocks.enterProRoomFromSetup).toHaveBeenCalledWith('000001'));
    await vi.waitFor(() =>
      expect(document.getElementById('btn-setup-confirm')?.textContent).toBe('common.refresh'),
    );

    expect(mocks.busEmit).not.toHaveBeenCalledWith('setup:guest-join-failure', expect.anything());
    expect(mocks.setupSetGuestJoinError).toHaveBeenLastCalledWith(null, true, false);
    const back = document.getElementById('btn-setup-back') as HTMLButtonElement;
    expect(mocks.actions[0]).toMatchObject({
      id: 'btn-setup-back',
      ariaLabelKey: 'dialog.go_back',
    });
    expect(back.disabled).toBe(false);
    back.click();
    // An invite link's Back leaves the link page for the app home.
    expect(mocks.scheduleSessionReset).toHaveBeenCalledExactlyOnceWith(
      'dialog.leaving_session',
      expect.any(Function),
    );
    expect(goBack).not.toHaveBeenCalled();

    (document.getElementById('btn-setup-confirm') as HTMLButtonElement).click();
    expect(mocks.scheduleDocumentReload).toHaveBeenCalledWith('dialog.refreshing_session');
  });

  it.each(
    (['manual', 'invite', 'qr'] as const).flatMap((route) =>
      (['host', 'idle'] as const).map((role) => ({ route, role })),
    ),
  )(
    'retries $route entry after PRO failure leaves the transport $role',
    async ({ route, role }) => {
      mocks.isProRoomCode.mockReturnValue(true);
      mocks.prepareFromGesture.mockResolvedValue(true);
      mocks.pendingAutoCode = route === 'invite' ? '000001' : null;
      mocks.enterProRoomFromSetup.mockImplementationOnce(async () => {
        // OPEN failure retains host; explicit post-connect cleanup produces idle.
        mocks.state.set('network.appRole', role);
        mocks.state.set('network.isConnecting', false);
        throw new Error('PRO_SIGNALING_START_FAILED');
      });
      mocks.enterProRoomFromSetup.mockImplementationOnce(async () => {
        mocks.state.set('network.appRole', 'host');
        return true;
      });
      mocks.busEmit.mockImplementation((event: string) => {
        if (event === 'setup:guest-join-failure') {
          restoreGuestJoinControlsAfterFailure('pro.connect_failed');
        }
      });

      startGuestFlow();
      const input = document.getElementById('setup-join-code') as HTMLInputElement;
      if (route === 'qr') {
        mocks.scannerCallbacks?.onStartFromGesture?.();
        mocks.scannerCallbacks?.onCode('000001');
      } else {
        input.value = '000001';
        (document.getElementById('btn-setup-confirm') as HTMLButtonElement).click();
      }
      await vi.waitFor(() =>
        expect(document.getElementById('btn-setup-confirm')?.textContent).toBe('common.retry'),
      );
      expect(mocks.state.get('network.appRole')).toBe('guest');
      expect(mocks.state.get('network.isConnecting')).toBe(false);
      if (route !== 'invite') expect(input.value).toBe('000001');
      const retry = document.getElementById('btn-setup-confirm') as HTMLButtonElement;
      expect(retry.disabled).toBe(false);
      retry.click();
      await vi.waitFor(() => expect(mocks.enterProRoomFromSetup).toHaveBeenCalledTimes(2));
      expect(mocks.enterProRoomFromSetup).toHaveBeenNthCalledWith(2, '000001');
      expect(mocks.busEmit).toHaveBeenCalledWith('setup:guest-join-success');
      expect(mocks.state.get('network.appRole')).toBe('host');
    },
  );

  it('can change a failed PRO code to an ordinary room without leaving setup', async () => {
    mocks.isProRoomCode.mockReturnValue(true);
    mocks.enterProRoomFromSetup.mockImplementationOnce(async () => {
      mocks.state.set('network.appRole', 'host');
      throw new Error('PRO_SIGNALING_START_FAILED');
    });
    mocks.busEmit.mockImplementation((event: string) => {
      if (event === 'setup:guest-join-failure') {
        restoreGuestJoinControlsAfterFailure('pro.connect_failed');
      }
    });
    const input = document.getElementById('setup-join-code') as HTMLInputElement;
    input.value = '000001';
    await handleSetupJoinWithRole(0);
    input.value = '123456';
    mocks.isProRoomCode.mockReturnValue(false);
    (document.getElementById('btn-setup-confirm') as HTMLButtonElement).click();
    expect(mocks.joinSession).toHaveBeenCalledWith('123456');
    expect(mocks.enterProRoomFromSetup).toHaveBeenCalledOnce();
  });

  it.each(['host', 'idle'])('restores setup after a canceled PRO flow leaves %s', async (role) => {
    mocks.isProRoomCode.mockReturnValue(true);
    mocks.enterProRoomFromSetup.mockImplementationOnce(async () => {
      mocks.state.set('network.appRole', role);
      return false;
    });
    (document.getElementById('setup-join-code') as HTMLInputElement).value = '000001';
    await handleSetupJoinWithRole(0);
    expect(mocks.state.get('network.appRole')).toBe('guest');
    expect(mocks.actions[1]).toMatchObject({ textKey: 'common.start' });
    mocks.enterProRoomFromSetup.mockResolvedValue(true);
    await handleSetupJoinWithRole(0);
    expect(mocks.enterProRoomFromSetup).toHaveBeenCalledTimes(2);
  });

  it.each([false, true])(
    'admits only one PRO operation before the bridge starts (invite=%s)',
    async (invite) => {
      mocks.isProRoomCode.mockReturnValue(true);
      mocks.pendingAutoCode = invite ? '000001' : null;
      let finish!: (joined: boolean) => void;
      mocks.enterProRoomFromSetup.mockImplementation(
        () =>
          new Promise<boolean>((resolve) => {
            finish = resolve;
          }),
      );
      startGuestFlow();
      (document.getElementById('setup-join-code') as HTMLInputElement).value = '000001';
      const start = mocks.actions[1]!.onClick as () => void;
      start();
      start();
      await handleSetupJoinWithRole(0); // Enter can arrive despite the disabled button.
      expect(mocks.enterProRoomFromSetup).toHaveBeenCalledOnce();
      finish(true);
      await vi.waitFor(() =>
        expect(mocks.busEmit).toHaveBeenCalledWith('setup:guest-join-success'),
      );
    },
  );

  it.each(
    (['replaced', 'aborted', 'started'] as const).flatMap((boundary) =>
      (['error', 'cancel', 'reload', 'success'] as const).map((result) => ({ boundary, result })),
    ),
  )('ignores a late PRO $result when setup is $boundary', async ({ boundary, result }) => {
    mocks.isProRoomCode.mockReturnValue(true);
    mocks.overlayAbort = new AbortController();
    let resolve!: (value: boolean | 'reload-required') => void;
    let reject!: (error: Error) => void;
    mocks.enterProRoomFromSetup.mockImplementation(
      () =>
        new Promise((yes, no) => {
          resolve = yes;
          reject = no;
        }),
    );
    const joining = handleSetupJoinWithRole(0);
    if (boundary === 'replaced') startGuestFlow();
    else if (boundary === 'aborted') mocks.overlayAbort.abort();
    else mocks.state.set('setup.sessionStarted', true);
    mocks.state.set('network.appRole', 'host');
    mocks.state.set('network.isConnecting', true);
    mocks.busEmit.mockClear();
    mocks.setupRenderActions.mockClear();
    if (result === 'error') reject(new Error('late failure'));
    else resolve(result === 'reload' ? 'reload-required' : result === 'success');
    await joining;
    expect(mocks.state.get('network.appRole')).toBe('host');
    expect(mocks.state.get('network.isConnecting')).toBe(true);
    expect(mocks.busEmit).not.toHaveBeenCalled();
    expect(mocks.setupRenderActions).not.toHaveBeenCalled();
  });

  it('does not release a newer pending PRO operation when an older failure arrives', async () => {
    mocks.isProRoomCode.mockReturnValue(true);
    let rejectOld!: (error: Error) => void;
    let finishNew!: (value: boolean) => void;
    mocks.enterProRoomFromSetup
      .mockImplementationOnce(
        () =>
          new Promise((_resolve, reject) => {
            rejectOld = reject;
          }),
      )
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            finishNew = resolve;
          }),
      );
    const old = handleSetupJoinWithRole(0);
    startGuestFlow();
    (document.getElementById('setup-join-code') as HTMLInputElement).value = '000002';
    const current = handleSetupJoinWithRole(0);
    rejectOld(new Error('old connection failed'));
    await old;
    await handleSetupJoinWithRole(0);
    expect(mocks.enterProRoomFromSetup).toHaveBeenCalledTimes(2);
    finishNew(true);
    await current;
    expect(mocks.busEmit).toHaveBeenCalledWith('setup:guest-join-success');
    expect(mocks.busEmit).not.toHaveBeenCalledWith('setup:guest-join-failure', expect.anything());
  });
});
