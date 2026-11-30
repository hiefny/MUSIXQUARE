/** @vitest-environment jsdom */

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ProRoomApiError, type ProRoomSignalingAccess } from '../api.ts';
import {
  PRO_ROOM_MAX_ASSET_BYTES,
  PRO_ROOM_QUOTA_BYTES,
  capabilitiesForProRoomRole,
  type ProRoomSnapshot,
} from '../contracts.ts';
import {
  ProRoomSessionController,
  type ProRoomSessionApiForTests,
  type ProRoomTransportBridge,
} from '../session-controller.ts';
import { proSnapshot } from './__helpers__/pro-snapshot.ts';
import { createLazyFeatureLoadError } from '../../core/lazy-feature-failure.ts';
import { registerPendingClaimReloadPreparation } from '../../core/document-reload.ts';
import { stubNavigationSinks } from '../../core/__tests__/__helpers__/navigation-sinks.ts';
import {
  __accountLoginReturnForTests,
  rememberAccountLoginReturn,
} from '../../account/login-return.ts';
import * as navigation from '../../core/navigation.ts';
import * as sessionReset from '../../core/session-reset.ts';

const mocks = vi.hoisted(() => ({
  activate: vi.fn(),
  bootstrap: vi.fn(),
  getState: vi.fn(),
  probeJoin: vi.fn(),
  join: vi.fn(),
  recoverOwner: vi.fn(),
  resume: vi.fn(),
  transferOwner: vi.fn(),
  loginPopup: vi.fn(),
  showDialog: vi.fn(),
  takeClaims: vi.fn(),
  announceTakeover: vi.fn(),
  confirmActivationAccount: vi.fn(),
  captureActivationAccountIntent: vi.fn(),
}));

vi.mock('../../core/state.ts', () => ({ getState: mocks.getState }));
vi.mock('../../i18n/index.ts', () => ({
  t: (key: string, params?: Record<string, unknown>) =>
    params ? `${key}:${JSON.stringify(params)}` : key,
}));
vi.mock('../../ui/dialog.ts', () => ({ showDialog: mocks.showDialog }));
vi.mock('../../account/session.ts', () => ({ requestAccountLoginPopup: mocks.loginPopup }));
vi.mock('../activation-account.ts', () => ({
  confirmProRoomActivationAccount: mocks.confirmActivationAccount,
  captureActivationAccountIntent: mocks.captureActivationAccountIntent,
}));
vi.mock('../claim-fragment.ts', () => ({
  takeProRoomClaimsFromFragment: mocks.takeClaims,
}));
vi.mock('../tab-handoff.ts', () => ({
  announceProRoomTabTakeover: mocks.announceTakeover,
}));
vi.mock('../runtime.ts', () => ({
  activateProRoom: mocks.activate,
  getProRoomBootstrap: mocks.bootstrap,
  joinProRoom: (input: { pin?: string }, signal: AbortSignal) =>
    input.pin === undefined ? mocks.probeJoin(input, signal) : mocks.join(input, signal),
  recoverProRoomOwner: mocks.recoverOwner,
  resumeProRoom: mocks.resume,
  transferProRoomOwner: mocks.transferOwner,
}));

import {
  clearPendingSessionRequestIdsForTests,
  describeProRoomJoinFailure,
  enterProRoomFromSetup,
} from '../setup-flow.ts';

const ROOM_CODE = '000001';
const CLAIM = `${'a'.repeat(32)}.${'b'.repeat(43)}`;
const ACCOUNT_SCOPE = 's'.repeat(43);

/** The browser's own network report, as navigator.onLine gives it. */
function setOnline(online: boolean): void {
  Object.defineProperty(navigator, 'onLine', { configurable: true, value: online });
}

/**
 * A cookie resume, an admission or a bootstrap read runs once and, after a
 * failure that the server or the network may clear in a moment, at most twice
 * more (owner decision 2026-12-01).
 */
const ENTRY_ATTEMPTS = 3;

/** Refuse every attempt of one entry operation, its automatic retries included. */
function failEveryEntryAttempt(
  operation: { mockRejectedValueOnce(value: unknown): unknown },
  error: unknown,
): void {
  for (let attempt = 0; attempt < ENTRY_ATTEMPTS; attempt += 1) {
    operation.mockRejectedValueOnce(error);
  }
}

/**
 * Run one entry on fake timers through the waits of its automatic retries
 * (each 1 to 3 s, all inside the 20 s entry deadline) and return its result,
 * or the failure it ends with.
 */
async function settleEntry(): Promise<unknown> {
  const outcome = enterProRoomFromSetup(ROOM_CODE).catch((error: unknown) => error);
  await vi.advanceTimersByTimeAsync(20_000);
  return outcome;
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.showDialog.mockReset();
  mocks.getState.mockReturnValue('Peer 1');
  mocks.probeJoin.mockReset().mockRejectedValue(new ProRoomApiError('PIN_REQUIRED', 401));
  mocks.takeClaims.mockReturnValue({
    activationClaimToken: null,
    activationClaimPresent: false,
    ownerRecoveryClaimToken: null,
    ownerRecoveryClaimPresent: false,
    ownerTransferClaimToken: null,
    ownerTransferClaimPresent: false,
  });
  mocks.resume.mockResolvedValue({});
  mocks.join.mockResolvedValue({});
  mocks.activate.mockResolvedValue({});
  mocks.recoverOwner.mockResolvedValue({});
  mocks.transferOwner.mockResolvedValue({});
  mocks.loginPopup.mockResolvedValue('authenticated');
  mocks.confirmActivationAccount.mockResolvedValue(ACCOUNT_SCOPE);
  mocks.captureActivationAccountIntent.mockImplementation(() => ({
    signal: new AbortController().signal,
    isCurrent: () => true,
    dispose: vi.fn(),
  }));
  sessionStorage.clear();
  localStorage.clear();
  clearPendingSessionRequestIdsForTests();
  sessionReset.__resetPageNavigationForTests();
});

afterEach(() => {
  sessionReset.__resetPageNavigationForTests();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('PRO room setup flow', () => {
  it('requires explicit account consent and activates without requesting or sending a PIN', async () => {
    mocks.takeClaims.mockReturnValue({ activationClaimToken: CLAIM });
    mocks.bootstrap.mockResolvedValue({ roomCode: ROOM_CODE, status: 'activation_required' });
    let confirm: (scope: string | null) => void = () => undefined;
    mocks.confirmActivationAccount.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          confirm = resolve;
        }),
    );
    mocks.showDialog.mockResolvedValue({ action: 'ok', inputValue: '87654321' });
    const entering = enterProRoomFromSetup(ROOM_CODE);
    await vi.waitFor(() => expect(mocks.confirmActivationAccount).toHaveBeenCalledOnce());
    expect(mocks.showDialog).not.toHaveBeenCalled();
    expect(mocks.activate).not.toHaveBeenCalled();
    confirm(ACCOUNT_SCOPE);
    await expect(entering).resolves.toBe(true);
    expect(mocks.activate).toHaveBeenCalledWith(
      expect.objectContaining({ expectedAccountScope: ACCOUNT_SCOPE }),
      expect.any(AbortSignal),
    );
    expect(mocks.showDialog).not.toHaveBeenCalled();
    expect(mocks.activate.mock.calls[0]?.[0]).not.toHaveProperty('newPin');
    expect(mocks.activate.mock.calls[0]?.[0]).not.toHaveProperty('temporaryPin');
  });

  it('never asks for a PIN or consumes the claim when account confirmation is cancelled', async () => {
    mocks.takeClaims.mockReturnValue({ activationClaimToken: CLAIM });
    mocks.bootstrap.mockResolvedValue({ roomCode: ROOM_CODE, status: 'activation_required' });
    mocks.confirmActivationAccount.mockResolvedValueOnce(null);
    await expect(enterProRoomFromSetup(ROOM_CODE)).resolves.toBe(false);
    expect(mocks.showDialog).not.toHaveBeenCalled();
    expect(mocks.activate).not.toHaveBeenCalled();
  });

  it('reconfirms when the account changes immediately before activation', async () => {
    mocks.takeClaims.mockReturnValue({ activationClaimToken: CLAIM });
    mocks.bootstrap.mockResolvedValue({ roomCode: ROOM_CODE, status: 'activation_required' });
    mocks.confirmActivationAccount
      .mockResolvedValueOnce(ACCOUNT_SCOPE)
      .mockResolvedValueOnce('b'.repeat(43));
    mocks.captureActivationAccountIntent.mockImplementationOnce(() => ({
      signal: new AbortController().signal,
      isCurrent: () => false,
      dispose: vi.fn(),
    }));
    await expect(enterProRoomFromSetup(ROOM_CODE)).resolves.toBe(true);
    expect(mocks.confirmActivationAccount).toHaveBeenCalledTimes(2);
    expect(mocks.activate).toHaveBeenCalledOnce();
    expect(mocks.activate).toHaveBeenCalledWith(
      expect.objectContaining({ expectedAccountScope: 'b'.repeat(43) }),
      expect.any(AbortSignal),
    );
  });

  it.each([
    {
      purpose: 'activation',
      claims: {
        activationClaimToken: CLAIM,
        activationClaimPresent: true,
        ownerRecoveryClaimToken: null,
        ownerRecoveryClaimPresent: false,
        ownerTransferClaimToken: null,
        ownerTransferClaimPresent: false,
      },
      status: 'activation_required',
      operation: 'activate' as const,
    },
    {
      purpose: 'recovery',
      claims: {
        activationClaimToken: null,
        activationClaimPresent: false,
        ownerRecoveryClaimToken: CLAIM,
        ownerRecoveryClaimPresent: true,
        ownerTransferClaimToken: null,
        ownerTransferClaimPresent: false,
      },
      status: 'pin_required',
      operation: 'recoverOwner' as const,
    },
    {
      purpose: 'transfer',
      claims: {
        activationClaimToken: null,
        activationClaimPresent: false,
        ownerRecoveryClaimToken: null,
        ownerRecoveryClaimPresent: false,
        ownerTransferClaimToken: CLAIM,
        ownerTransferClaimPresent: true,
      },
      status: 'suspended',
      operation: 'transferOwner' as const,
    },
  ])(
    'retains the $purpose claim only when the room-session lazy gate fails before mutation',
    async ({ claims, status, operation }) => {
      mocks.takeClaims.mockReturnValue(claims);
      mocks.bootstrap.mockResolvedValue({ roomCode: ROOM_CODE, status });
      mocks.showDialog.mockResolvedValue({ action: 'ok', inputValue: '87654321' });
      const prepare = vi.fn(() => vi.fn());
      registerPendingClaimReloadPreparation(prepare);
      const sinks = stubNavigationSinks();
      mocks[operation].mockImplementationOnce(async () => {
        // The app's lazy-feature recovery asks for its reload during the
        // mutation; the claim fence holds it.
        sessionReset.scheduleDocumentReload('dialog.refreshing_session');
        expect(sessionReset.isSessionResetPending()).toBe(false);
        throw createLazyFeatureLoadError('room-session', new TypeError('chunk unavailable'));
      });

      await expect(enterProRoomFromSetup(ROOM_CODE)).resolves.toBe('reload-required');
      // The failure came before the mutation, so the fence reopens and the
      // held reload starts, restoring the retained claim for its sink.
      expect(sessionReset.isSessionResetPending()).toBe(true);
      await vi.waitFor(() => expect(sinks.reload).toHaveBeenCalledOnce());
      expect(prepare).toHaveBeenCalledOnce();
      expect(mocks.showDialog).not.toHaveBeenCalledWith(
        expect.objectContaining({ title: 'pro.claim_retry_title' }),
      );
    },
  );

  it.each(['open', 'pin_required'])(
    'admits a public guest or server-verified owner without waiting for account UI (%s)',
    async (status) => {
      mocks.bootstrap.mockResolvedValue({
        roomCode: ROOM_CODE,
        status,
        passwordRequired: status !== 'open',
      });
      mocks.resume.mockRejectedValue(new ProRoomApiError('SESSION_REQUIRED', 401));
      mocks.probeJoin.mockResolvedValueOnce({});
      await expect(enterProRoomFromSetup(ROOM_CODE)).resolves.toBe(true);
      expect(mocks.showDialog).not.toHaveBeenCalled();
      expect(mocks.probeJoin).toHaveBeenCalledWith(
        { code: ROOM_CODE, requestId: expect.any(String) },
        expect.any(AbortSignal),
      );
      expect(mocks.join).not.toHaveBeenCalled();
    },
  );

  it.each(['open', 'pin_required'])(
    'prompts when the server requires a PIN after %s bootstrap',
    async (status) => {
      mocks.bootstrap.mockResolvedValue({
        roomCode: ROOM_CODE,
        status,
        passwordRequired: status !== 'open',
      });
      mocks.resume.mockRejectedValue(new ProRoomApiError('SESSION_REQUIRED', 401));
      mocks.showDialog.mockResolvedValue({ action: 'ok', inputValue: '87654321' });
      await expect(enterProRoomFromSetup(ROOM_CODE)).resolves.toBe(true);
      expect(mocks.probeJoin.mock.calls[0]?.[0]).not.toHaveProperty('pin');
      expect(mocks.join.mock.calls[0]?.[0]).toMatchObject({ pin: '87654321' });
      expect(mocks.probeJoin.mock.calls[0]?.[0].requestId).not.toBe(
        mocks.join.mock.calls[0]?.[0].requestId,
      );
      expect(mocks.showDialog).toHaveBeenCalledWith(
        expect.objectContaining({ message: 'pro.pin_message' }),
      );
    },
  );

  it.each(['open', 'pin_required'])(
    'replays an uncertain no-PIN admission without prompting after re-entry (%s)',
    async (status) => {
      mocks.bootstrap.mockResolvedValue({
        roomCode: ROOM_CODE,
        status,
        passwordRequired: status !== 'open',
      });
      mocks.resume.mockRejectedValue(new ProRoomApiError('SESSION_REQUIRED', 401));
      mocks.probeJoin
        .mockRejectedValueOnce(new ProRoomApiError('HTTP_503', 503))
        .mockResolvedValueOnce({});
      await expect(enterProRoomFromSetup(ROOM_CODE)).rejects.toMatchObject({ code: 'HTTP_503' });
      clearPendingSessionRequestIdsForTests();
      await expect(enterProRoomFromSetup(ROOM_CODE)).resolves.toBe(true);
      expect(mocks.probeJoin.mock.calls[0]?.[0].requestId).toBe(
        mocks.probeJoin.mock.calls[1]?.[0].requestId,
      );
      expect(mocks.showDialog).not.toHaveBeenCalled();
    },
  );

  it('resumes an active cookie session without opening a PIN dialog', async () => {
    mocks.bootstrap.mockResolvedValue({ roomCode: ROOM_CODE, status: 'pin_required' });

    await expect(enterProRoomFromSetup(ROOM_CODE)).resolves.toBe(true);

    expect(mocks.resume).toHaveBeenCalledWith(ROOM_CODE, {
      signal: expect.any(AbortSignal),
    });
    expect(mocks.showDialog).not.toHaveBeenCalled();
    expect(mocks.join).not.toHaveBeenCalled();
  });

  it('aborts a stalled entry operation instead of leaving setup busy forever', async () => {
    vi.useFakeTimers();
    mocks.bootstrap.mockResolvedValue({ roomCode: ROOM_CODE, status: 'pin_required' });
    const resumeSignal: { current: AbortSignal | null } = { current: null };
    mocks.resume.mockImplementation((_code: string, options: { signal?: AbortSignal } = {}) => {
      resumeSignal.current = options.signal ?? null;
      // Model a mobile request that never reports either success or failure
      // after the document returns from an OAuth window.
      return new Promise<never>(() => undefined);
    });

    const entering = enterProRoomFromSetup(ROOM_CODE);
    await vi.advanceTimersByTimeAsync(0);
    expect(mocks.resume).toHaveBeenCalledOnce();
    const rejection = expect(entering).rejects.toMatchObject({
      code: 'PRO_ROOM_ENTRY_TIMEOUT',
      status: 408,
    });

    await vi.advanceTimersByTimeAsync(20_000);
    await rejection;
    expect(resumeSignal.current?.aborted).toBe(true);
  });

  it('routes active 000001 to the PIN prompt and normalizes grouped input', async () => {
    mocks.bootstrap.mockResolvedValue({ roomCode: ROOM_CODE, status: 'pin_required' });
    mocks.resume.mockRejectedValue(new ProRoomApiError('SESSION_REQUIRED', 401));
    mocks.showDialog.mockResolvedValue({ action: 'ok', inputValue: '2002-0924' });

    await expect(enterProRoomFromSetup(ROOM_CODE)).resolves.toBe(true);

    expect(mocks.showDialog).toHaveBeenCalledOnce();
    expect(mocks.showDialog).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'pro.pin_title',
        message: 'pro.pin_message',
        inputField: expect.objectContaining({ autocomplete: 'current-password' }),
      }),
    );
    expect(mocks.activate).not.toHaveBeenCalled();
    expect(mocks.join).toHaveBeenCalledWith(
      {
        code: ROOM_CODE,
        pin: '20020924',
        requestId: expect.stringMatching(/^mxqr-pro-[a-f0-9]{48}$/u),
      },
      expect.any(AbortSignal),
    );
  });

  it('keeps the existing tab connected when takeover confirmation is cancelled', async () => {
    vi.useFakeTimers();
    mocks.bootstrap.mockResolvedValue({ roomCode: ROOM_CODE, status: 'pin_required' });
    mocks.resume.mockRejectedValue(new ProRoomApiError('PRESENCE_ACTIVE_ELSEWHERE', 409));
    mocks.showDialog.mockResolvedValueOnce({ action: 'secondary' });

    const entering = enterProRoomFromSetup(ROOM_CODE);
    await vi.advanceTimersByTimeAsync(0);
    expect(mocks.resume).toHaveBeenCalledOnce();
    expect(mocks.showDialog).not.toHaveBeenCalled();

    await vi.advanceTimersToNextTimerAsync();
    await expect(entering).resolves.toBe(false);

    expect(mocks.resume).toHaveBeenCalledTimes(2);
    expect(mocks.showDialog).toHaveBeenCalledWith({
      title: 'pro.active_tab_title',
      message: 'pro.active_tab_message',
      buttonText: 'pro.use_this_tab',
      secondaryText: 'common.cancel',
      defaultFocus: 'secondary',
    });
    expect(mocks.announceTakeover).not.toHaveBeenCalled();
  });

  it('silently resumes when a reload close settles during the active-tab grace window', async () => {
    vi.useFakeTimers();
    mocks.bootstrap.mockResolvedValue({ roomCode: ROOM_CODE, status: 'pin_required' });
    mocks.resume
      .mockRejectedValueOnce(new ProRoomApiError('PRESENCE_ACTIVE_ELSEWHERE', 409))
      .mockResolvedValueOnce({});

    const entering = enterProRoomFromSetup(ROOM_CODE);
    await vi.advanceTimersByTimeAsync(0);

    expect(mocks.resume).toHaveBeenCalledOnce();
    expect(mocks.showDialog).not.toHaveBeenCalled();

    await vi.advanceTimersToNextTimerAsync();
    await expect(entering).resolves.toBe(true);

    expect(mocks.resume).toHaveBeenCalledTimes(2);
    expect(mocks.resume).toHaveBeenNthCalledWith(2, ROOM_CODE, {
      signal: expect.any(AbortSignal),
    });
    expect(mocks.showDialog).not.toHaveBeenCalled();
    expect(mocks.announceTakeover).not.toHaveBeenCalled();
  });

  it('moves the room to this tab only after explicit confirmation', async () => {
    vi.useFakeTimers();
    mocks.bootstrap.mockResolvedValue({ roomCode: ROOM_CODE, status: 'pin_required' });
    mocks.resume
      .mockRejectedValueOnce(new ProRoomApiError('PRESENCE_ACTIVE_ELSEWHERE', 409))
      .mockRejectedValueOnce(new ProRoomApiError('PRESENCE_ACTIVE_ELSEWHERE', 409))
      .mockResolvedValueOnce({});
    mocks.showDialog.mockResolvedValueOnce({ action: 'ok' });

    const entering = enterProRoomFromSetup(ROOM_CODE);
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersToNextTimerAsync();
    await expect(entering).resolves.toBe(true);

    expect(mocks.resume).toHaveBeenNthCalledWith(1, ROOM_CODE, {
      signal: expect.any(AbortSignal),
    });
    expect(mocks.resume).toHaveBeenNthCalledWith(2, ROOM_CODE, {
      signal: expect.any(AbortSignal),
    });
    expect(mocks.resume).toHaveBeenNthCalledWith(3, ROOM_CODE, {
      takeover: true,
      signal: expect.any(AbortSignal),
    });
    expect(mocks.announceTakeover).toHaveBeenCalledWith(ROOM_CODE);
  });

  it('silently reclaims this tab after a same-tab PWA login return', async () => {
    rememberAccountLoginReturn('/000001', ROOM_CODE, { allowSilentTakeover: true });
    mocks.bootstrap.mockResolvedValue({ roomCode: ROOM_CODE, status: 'pin_required' });
    mocks.resume
      .mockRejectedValueOnce(new ProRoomApiError('PRESENCE_ACTIVE_ELSEWHERE', 409))
      .mockResolvedValueOnce({});

    await expect(enterProRoomFromSetup(ROOM_CODE)).resolves.toBe(true);

    expect(mocks.resume).toHaveBeenNthCalledWith(1, ROOM_CODE, {
      signal: expect.any(AbortSignal),
    });
    expect(mocks.resume).toHaveBeenNthCalledWith(2, ROOM_CODE, {
      takeover: true,
      signal: expect.any(AbortSignal),
    });
    expect(mocks.showDialog).not.toHaveBeenCalled();
    expect(mocks.announceTakeover).toHaveBeenCalledWith(ROOM_CODE);
    expect(sessionStorage.getItem(__accountLoginReturnForTests.SESSION_STORAGE_KEY)).toBeNull();
    expect(localStorage.getItem(__accountLoginReturnForTests.DURABLE_STORAGE_KEY)).toBeNull();
  });

  it('does not reclaim from a same-context route hint created before presence existed', async () => {
    vi.useFakeTimers();
    rememberAccountLoginReturn('/000001', ROOM_CODE);
    mocks.bootstrap.mockResolvedValue({ roomCode: ROOM_CODE, status: 'pin_required' });
    mocks.resume.mockRejectedValue(new ProRoomApiError('PRESENCE_ACTIVE_ELSEWHERE', 409));
    mocks.showDialog.mockResolvedValueOnce({ action: 'secondary' });

    const entering = enterProRoomFromSetup(ROOM_CODE);
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersToNextTimerAsync();
    await expect(entering).resolves.toBe(false);

    expect(mocks.resume).toHaveBeenCalledTimes(2);
    expect(mocks.showDialog).toHaveBeenCalledOnce();
    expect(mocks.announceTakeover).not.toHaveBeenCalled();
  });

  it('normally resumes a closed PWA from its durable route hint', async () => {
    vi.stubGlobal('matchMedia', vi.fn().mockReturnValue({ matches: true }));
    rememberAccountLoginReturn('/000001?panel=connect', ROOM_CODE);
    sessionStorage.clear();
    mocks.bootstrap.mockResolvedValue({ roomCode: ROOM_CODE, status: 'pin_required' });

    await expect(enterProRoomFromSetup(ROOM_CODE)).resolves.toBe(true);

    expect(mocks.resume).toHaveBeenCalledOnce();
    expect(mocks.resume).toHaveBeenCalledWith(ROOM_CODE, {
      signal: expect.any(AbortSignal),
    });
    expect(mocks.showDialog).not.toHaveBeenCalled();
    expect(localStorage.getItem(__accountLoginReturnForTests.DURABLE_STORAGE_KEY)).toBeNull();
  });

  it('never silently takes over an active tab from a durable PWA relaunch hint', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('matchMedia', vi.fn().mockReturnValue({ matches: true }));
    rememberAccountLoginReturn('/000001', ROOM_CODE);
    sessionStorage.clear();
    mocks.bootstrap.mockResolvedValue({ roomCode: ROOM_CODE, status: 'pin_required' });
    mocks.resume.mockRejectedValue(new ProRoomApiError('PRESENCE_ACTIVE_ELSEWHERE', 409));
    mocks.showDialog.mockResolvedValueOnce({ action: 'secondary' });

    const entering = enterProRoomFromSetup(ROOM_CODE);
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersToNextTimerAsync();
    await expect(entering).resolves.toBe(false);

    expect(mocks.resume).toHaveBeenCalledTimes(2);
    expect(mocks.showDialog).toHaveBeenCalledWith({
      title: 'pro.active_tab_title',
      message: 'pro.active_tab_message',
      buttonText: 'pro.use_this_tab',
      secondaryText: 'common.cancel',
      defaultFocus: 'secondary',
    });
    expect(mocks.announceTakeover).not.toHaveBeenCalled();
    expect(localStorage.getItem(__accountLoginReturnForTests.DURABLE_STORAGE_KEY)).toBeNull();
  });

  it('re-prompts after an invalid PIN and never retries unrelated failures', async () => {
    mocks.bootstrap.mockResolvedValue({ roomCode: ROOM_CODE, status: 'pin_required' });
    mocks.resume.mockRejectedValue(new ProRoomApiError('SESSION_REQUIRED', 401));
    mocks.showDialog
      .mockResolvedValueOnce({ action: 'ok', inputValue: '11111111' })
      .mockResolvedValueOnce({ action: 'ok', inputValue: '22222222' });
    mocks.join
      .mockRejectedValueOnce(new ProRoomApiError('PIN_INVALID', 401))
      .mockResolvedValueOnce({});

    await expect(enterProRoomFromSetup(ROOM_CODE)).resolves.toBe(true);

    expect(mocks.showDialog).toHaveBeenCalledTimes(2);
    // Owner decision 2026-11-03: the prompt keeps its own sentence and the
    // refusal is the red line under the boxes.
    expect(mocks.showDialog.mock.calls[0]?.[0].inputField.initialError).toBeUndefined();
    expect(mocks.showDialog.mock.calls[1]?.[0]).toMatchObject({
      message: 'pro.pin_message',
      inputField: { initialError: 'pro.pin_retry_message' },
    });
    expect(mocks.join).toHaveBeenLastCalledWith(
      expect.objectContaining({ pin: '22222222' }),
      expect.any(AbortSignal),
    );
    expect(mocks.join.mock.calls[0]?.[0].requestId).not.toBe(
      mocks.join.mock.calls[1]?.[0].requestId,
    );
  });

  it('reuses the tab-scoped admission id after an uncertain response and clears it on success', async () => {
    vi.useFakeTimers();
    mocks.bootstrap.mockResolvedValue({ roomCode: ROOM_CODE, status: 'pin_required' });
    mocks.resume.mockRejectedValue(new ProRoomApiError('SESSION_REQUIRED', 401));
    mocks.showDialog.mockResolvedValue({ action: 'ok', inputValue: '12345678' });
    failEveryEntryAttempt(mocks.join, new ProRoomApiError('PRO_ROOM_API_UNAVAILABLE', 502));
    mocks.join.mockResolvedValueOnce({});

    await expect(settleEntry()).resolves.toMatchObject({
      code: 'PRO_ROOM_API_UNAVAILABLE',
      status: 502,
    });
    const retainedRequestId = mocks.join.mock.calls[0]?.[0].requestId;
    expect(retainedRequestId).toMatch(/^mxqr-pro-[a-f0-9]{48}$/u);
    // Its automatic retries replayed the same admission.
    expect(mocks.join.mock.calls.map(([input]) => input.requestId)).toEqual(
      Array(ENTRY_ATTEMPTS).fill(retainedRequestId),
    );
    expect(sessionStorage.getItem(`mxqr-pro-session-request:${ROOM_CODE}`)).toBe(retainedRequestId);

    await expect(enterProRoomFromSetup(ROOM_CODE)).resolves.toBe(true);
    expect(mocks.join.mock.calls[ENTRY_ATTEMPTS]?.[0].requestId).toBe(retainedRequestId);
    expect(sessionStorage.getItem(`mxqr-pro-session-request:${ROOM_CODE}`)).toBeNull();
  });

  it('retains a pre-upgrade unknown PIN admission that has no stored mode', async () => {
    const previous = 'mxqr-pro-' + 'a'.repeat(48);
    sessionStorage.setItem(`mxqr-pro-session-request:${ROOM_CODE}`, previous);
    mocks.bootstrap.mockResolvedValue({ roomCode: ROOM_CODE, status: 'pin_required' });
    mocks.resume.mockRejectedValue(new ProRoomApiError('SESSION_REQUIRED', 401));
    mocks.showDialog.mockResolvedValue({ action: 'ok', inputValue: '12345678' });
    await expect(enterProRoomFromSetup(ROOM_CODE)).resolves.toBe(true);
    expect(mocks.probeJoin).not.toHaveBeenCalled();
    expect(mocks.join).toHaveBeenCalledWith(
      expect.objectContaining({ requestId: previous, pin: '12345678' }),
      expect.any(AbortSignal),
    );
  });

  it('clears an outcome-unknown admission id when its cookie session resumes', async () => {
    vi.useFakeTimers();
    mocks.bootstrap.mockResolvedValue({ roomCode: ROOM_CODE, status: 'pin_required' });
    mocks.resume.mockRejectedValueOnce(new ProRoomApiError('SESSION_REQUIRED', 401));
    mocks.showDialog.mockResolvedValue({ action: 'ok', inputValue: '12345678' });
    failEveryEntryAttempt(mocks.join, new ProRoomApiError('PRO_ROOM_API_UNAVAILABLE', 502));

    await expect(settleEntry()).resolves.toMatchObject({ status: 502 });
    const retainedRequestId = sessionStorage.getItem(`mxqr-pro-session-request:${ROOM_CODE}`);
    expect(retainedRequestId).toMatch(/^mxqr-pro-[a-f0-9]{48}$/u);

    mocks.resume.mockResolvedValueOnce({});
    await expect(enterProRoomFromSetup(ROOM_CODE)).resolves.toBe(true);

    expect(mocks.join).toHaveBeenCalledTimes(ENTRY_ATTEMPTS);
    expect(sessionStorage.getItem(`mxqr-pro-session-request:${ROOM_CODE}`)).toBeNull();
  });

  it('keeps the same pending admission id when sessionStorage is denied', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('denied', 'SecurityError');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('denied', 'SecurityError');
    });
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
      throw new DOMException('denied', 'SecurityError');
    });
    vi.useFakeTimers();
    mocks.bootstrap.mockResolvedValue({ roomCode: ROOM_CODE, status: 'pin_required' });
    mocks.resume.mockRejectedValue(new ProRoomApiError('SESSION_REQUIRED', 401));
    mocks.showDialog.mockResolvedValue({ action: 'ok', inputValue: '12345678' });
    failEveryEntryAttempt(mocks.join, new ProRoomApiError('PRO_ROOM_API_UNAVAILABLE', 502));
    mocks.join.mockResolvedValueOnce({});

    await expect(settleEntry()).resolves.toMatchObject({ status: 502 });
    await expect(enterProRoomFromSetup(ROOM_CODE)).resolves.toBe(true);
    expect(mocks.join.mock.calls[ENTRY_ATTEMPTS]?.[0].requestId).toBe(
      mocks.join.mock.calls[0]?.[0].requestId,
    );
  });

  it('rotates the pending admission id after a definitive replay fence', async () => {
    mocks.bootstrap.mockResolvedValue({ roomCode: ROOM_CODE, status: 'pin_required' });
    mocks.resume.mockRejectedValue(new ProRoomApiError('SESSION_REQUIRED', 401));
    mocks.showDialog.mockResolvedValue({ action: 'ok', inputValue: '12345678' });
    mocks.join
      .mockRejectedValueOnce(new ProRoomApiError('SESSION_REPLAY_UNAVAILABLE', 409))
      .mockResolvedValueOnce({});

    await expect(enterProRoomFromSetup(ROOM_CODE)).rejects.toMatchObject({
      code: 'SESSION_REPLAY_UNAVAILABLE',
      status: 409,
    });
    const fencedRequestId = mocks.join.mock.calls[0]?.[0].requestId;
    expect(sessionStorage.getItem(`mxqr-pro-session-request:${ROOM_CODE}`)).toBeNull();

    await expect(enterProRoomFromSetup(ROOM_CODE)).resolves.toBe(true);
    expect(mocks.join.mock.calls[1]?.[0].requestId).not.toBe(fencedRequestId);
  });

  it('activates a claimed room without an entry PIN', async () => {
    mocks.takeClaims.mockReturnValue({
      activationClaimToken: CLAIM,
      ownerRecoveryClaimToken: null,
      ownerRecoveryClaimPresent: false,
    });
    mocks.bootstrap.mockResolvedValue({
      roomCode: ROOM_CODE,
      status: 'activation_required',
    });
    mocks.showDialog.mockResolvedValue({ action: 'ok', inputValue: '87654321' });

    await expect(enterProRoomFromSetup(ROOM_CODE)).resolves.toBe(true);

    expect(mocks.activate).toHaveBeenCalledWith(
      {
        code: ROOM_CODE,
        claimToken: CLAIM,
        expectedAccountScope: ACCOUNT_SCOPE,
        ownerName: 'Peer 1',
      },
      expect.any(AbortSignal),
    );
  });

  it('reconfirms the account after activation reports a missing account', async () => {
    mocks.takeClaims.mockReturnValue({
      activationClaimToken: CLAIM,
      ownerRecoveryClaimToken: null,
      ownerRecoveryClaimPresent: false,
      ownerTransferClaimToken: null,
      ownerTransferClaimPresent: false,
    });
    mocks.bootstrap.mockResolvedValue({ roomCode: ROOM_CODE, status: 'activation_required' });
    mocks.activate
      .mockRejectedValueOnce(new ProRoomApiError('ACCOUNT_SESSION_REQUIRED', 401))
      .mockResolvedValueOnce({});
    mocks.showDialog.mockImplementation(
      async (options: { title?: string; onPrimaryActivation?: () => void }) => {
        if (options.title === 'pro.claim_login_title') {
          options.onPrimaryActivation?.();
          return { action: 'ok' };
        }
        return { action: 'ok' };
      },
    );

    await expect(enterProRoomFromSetup(ROOM_CODE)).resolves.toBe(true);

    expect(mocks.takeClaims).toHaveBeenCalledOnce();
    expect(mocks.confirmActivationAccount).toHaveBeenCalledTimes(2);
    expect(mocks.loginPopup).not.toHaveBeenCalled();
    expect(mocks.activate).toHaveBeenCalledTimes(2);
    expect(mocks.activate.mock.calls.map(([input]) => input.claimToken)).toEqual([CLAIM, CLAIM]);
    expect(JSON.stringify(sessionStorage)).not.toContain(CLAIM);
    expect(JSON.stringify(localStorage)).not.toContain(CLAIM);
  });

  it('explains the one-PRO-room account limit without replaying the activation claim', async () => {
    mocks.takeClaims.mockReturnValue({
      activationClaimToken: CLAIM,
      ownerRecoveryClaimToken: null,
      ownerRecoveryClaimPresent: false,
      ownerTransferClaimToken: null,
      ownerTransferClaimPresent: false,
    });
    mocks.bootstrap.mockResolvedValue({ roomCode: ROOM_CODE, status: 'activation_required' });
    mocks.activate.mockRejectedValue(new ProRoomApiError('ACCOUNT_PRO_ROOM_LIMIT_REACHED', 409));
    mocks.showDialog
      .mockResolvedValueOnce({ action: 'ok', inputValue: '87654321' })
      .mockResolvedValueOnce({ action: 'ok' });

    await expect(enterProRoomFromSetup(ROOM_CODE)).resolves.toBe(false);

    expect(mocks.activate).toHaveBeenCalledOnce();
    expect(mocks.showDialog).toHaveBeenLastCalledWith({
      title: 'pro.claim_account_capacity_title',
      message: 'pro.claim_account_capacity_message',
      buttonText: 'common.ok',
    });
  });

  it('retains the activation claim while reconfirming a changed server account', async () => {
    mocks.takeClaims.mockReturnValue({
      activationClaimToken: CLAIM,
      ownerRecoveryClaimToken: null,
      ownerRecoveryClaimPresent: false,
      ownerTransferClaimToken: null,
      ownerTransferClaimPresent: false,
    });
    mocks.bootstrap.mockResolvedValue({ roomCode: ROOM_CODE, status: 'activation_required' });
    mocks.activate
      .mockRejectedValueOnce(new ProRoomApiError('ACCOUNT_SESSION_CHANGED', 409))
      .mockResolvedValueOnce({});
    mocks.confirmActivationAccount
      .mockResolvedValueOnce(ACCOUNT_SCOPE)
      .mockResolvedValueOnce('b'.repeat(43));
    mocks.showDialog.mockImplementation(
      async (options: { title?: string; onPrimaryActivation?: () => void }) => {
        if (options.title === 'pro.claim_login_title') {
          options.onPrimaryActivation?.();
          return { action: 'ok' };
        }
        return { action: 'ok' };
      },
    );

    await expect(enterProRoomFromSetup(ROOM_CODE)).resolves.toBe(true);

    expect(mocks.loginPopup).not.toHaveBeenCalled();
    expect(mocks.confirmActivationAccount).toHaveBeenCalledTimes(2);
    // Activation never asks for a PIN.
    expect(mocks.showDialog.mock.calls.some(([options]) => 'inputField' in options)).toBe(false);
    expect(mocks.activate.mock.calls.map(([input]) => input.expectedAccountScope)).toEqual([
      ACCOUNT_SCOPE,
      'b'.repeat(43),
    ]);
    expect(sessionStorage.length).toBe(0);
    expect(localStorage.length).toBe(0);
  });

  it('keeps unclaimed 000000 at activation guidance without opening a PIN prompt', async () => {
    const unclaimedRoomCode = '000000';
    mocks.bootstrap.mockResolvedValue({
      roomCode: unclaimedRoomCode,
      status: 'activation_required',
    });
    mocks.showDialog.mockResolvedValue({ action: 'ok' });

    await expect(enterProRoomFromSetup(unclaimedRoomCode)).resolves.toBe(false);

    expect(mocks.showDialog).toHaveBeenCalledOnce();
    expect(mocks.showDialog).toHaveBeenCalledWith({
      title: 'pro.not_ready_title',
      message: 'pro.not_ready_message',
      buttonText: 'common.ok',
    });
    expect(mocks.showDialog.mock.calls[0]?.[0]).not.toHaveProperty('inputField');
    expect(mocks.activate).not.toHaveBeenCalled();
    expect(mocks.resume).not.toHaveBeenCalled();
    expect(mocks.join).not.toHaveBeenCalled();
  });

  it('treats an activation claim for an already-active room as a terminal used link', async () => {
    mocks.takeClaims.mockReturnValue({
      activationClaimToken: CLAIM,
      activationClaimPresent: true,
      ownerRecoveryClaimToken: null,
      ownerRecoveryClaimPresent: false,
      ownerTransferClaimToken: null,
      ownerTransferClaimPresent: false,
    });
    mocks.bootstrap.mockResolvedValue({ roomCode: ROOM_CODE, status: 'pin_required' });
    mocks.showDialog.mockResolvedValue({ action: 'ok' });

    await expect(enterProRoomFromSetup(ROOM_CODE)).resolves.toBe(false);

    expect(mocks.showDialog).toHaveBeenCalledOnce();
    expect(mocks.showDialog).toHaveBeenCalledWith({
      title: 'pro.claim_unavailable_title',
      message: 'pro.new_link_message',
      buttonText: 'common.ok',
    });
    expect(mocks.activate).not.toHaveBeenCalled();
    expect(mocks.resume).not.toHaveBeenCalled();
    expect(mocks.join).not.toHaveBeenCalled();
  });

  it.each([
    {
      name: 'malformed activation',
      claims: {
        activationClaimToken: null,
        activationClaimPresent: true,
        ownerRecoveryClaimToken: null,
        ownerRecoveryClaimPresent: false,
        ownerTransferClaimToken: null,
        ownerTransferClaimPresent: false,
      },
    },
    {
      name: 'malformed recovery',
      claims: {
        activationClaimToken: null,
        activationClaimPresent: false,
        ownerRecoveryClaimToken: null,
        ownerRecoveryClaimPresent: true,
        ownerTransferClaimToken: null,
        ownerTransferClaimPresent: false,
      },
    },
    {
      name: 'malformed transfer',
      claims: {
        activationClaimToken: null,
        activationClaimPresent: false,
        ownerRecoveryClaimToken: null,
        ownerRecoveryClaimPresent: false,
        ownerTransferClaimToken: null,
        ownerTransferClaimPresent: true,
      },
    },
    {
      name: 'mixed purposes',
      claims: {
        activationClaimToken: CLAIM,
        activationClaimPresent: true,
        ownerRecoveryClaimToken: CLAIM,
        ownerRecoveryClaimPresent: true,
        ownerTransferClaimToken: null,
        ownerTransferClaimPresent: false,
      },
    },
  ])('rejects $name locally before bootstrap can fail', async ({ claims }) => {
    mocks.takeClaims.mockReturnValue(claims);
    mocks.bootstrap.mockRejectedValue(new ProRoomApiError('HTTP_503', 503));
    mocks.showDialog.mockResolvedValue({ action: 'ok' });

    await expect(enterProRoomFromSetup(ROOM_CODE)).resolves.toBe(false);

    expect(mocks.bootstrap).not.toHaveBeenCalled();
    expect(mocks.activate).not.toHaveBeenCalled();
    expect(mocks.recoverOwner).not.toHaveBeenCalled();
    expect(mocks.transferOwner).not.toHaveBeenCalled();
    expect(mocks.showDialog).toHaveBeenCalledOnce();
    expect(mocks.showDialog).toHaveBeenCalledWith({
      title: 'pro.claim_unavailable_title',
      message: 'pro.new_link_message',
      buttonText: 'common.ok',
    });
  });

  it('recovers an active owner before cookie resume or the normal PIN flow', async () => {
    mocks.takeClaims.mockReturnValue({
      activationClaimToken: null,
      ownerRecoveryClaimToken: CLAIM,
      ownerRecoveryClaimPresent: true,
    });
    mocks.bootstrap.mockResolvedValue({ roomCode: ROOM_CODE, status: 'pin_required' });

    await expect(enterProRoomFromSetup(ROOM_CODE)).resolves.toBe(true);

    expect(mocks.recoverOwner).toHaveBeenCalledWith(
      {
        code: ROOM_CODE,
        claimToken: CLAIM,
      },
      expect.any(AbortSignal),
    );
    expect(mocks.resume).not.toHaveBeenCalled();
    expect(mocks.join).not.toHaveBeenCalled();
    expect(mocks.showDialog).not.toHaveBeenCalled();
    expect(mocks.takeClaims.mock.invocationCallOrder[0] ?? Number.MAX_SAFE_INTEGER).toBeLessThan(
      mocks.bootstrap.mock.invocationCallOrder[0] ?? Number.MAX_SAFE_INTEGER,
    );
  });

  it('rejects a recycled recovery claim before generic suspended-room guidance', async () => {
    mocks.takeClaims.mockReturnValue({
      activationClaimToken: null,
      activationClaimPresent: false,
      ownerRecoveryClaimToken: CLAIM,
      ownerRecoveryClaimPresent: true,
      ownerTransferClaimToken: null,
      ownerTransferClaimPresent: false,
    });
    mocks.bootstrap.mockResolvedValue({ roomCode: ROOM_CODE, status: 'suspended' });
    mocks.showDialog.mockResolvedValue({ action: 'ok' });

    await expect(enterProRoomFromSetup(ROOM_CODE)).resolves.toBe(false);

    expect(mocks.recoverOwner).not.toHaveBeenCalled();
    expect(mocks.showDialog).toHaveBeenCalledOnce();
    expect(mocks.showDialog).toHaveBeenCalledWith({
      title: 'pro.claim_unavailable_title',
      message: 'pro.new_link_message',
      buttonText: 'common.ok',
    });
    expect(mocks.showDialog).not.toHaveBeenCalledWith(
      expect.objectContaining({ title: 'pro.suspended_title' }),
    );
  });

  it('continues the same recovery claim after login without probing a stale owner cookie', async () => {
    mocks.takeClaims.mockReturnValue({
      activationClaimToken: null,
      activationClaimPresent: false,
      ownerRecoveryClaimToken: CLAIM,
      ownerRecoveryClaimPresent: true,
      ownerTransferClaimToken: null,
      ownerTransferClaimPresent: false,
    });
    mocks.bootstrap.mockResolvedValue({ roomCode: ROOM_CODE, status: 'pin_required' });
    mocks.recoverOwner
      .mockRejectedValueOnce(new ProRoomApiError('ACCOUNT_SESSION_REQUIRED', 401))
      .mockResolvedValueOnce({});
    mocks.showDialog.mockImplementation(
      async (options: { title?: string; onPrimaryActivation?: () => void }) => {
        if (options.title === 'pro.claim_existing_account_title') {
          options.onPrimaryActivation?.();
          return { action: 'ok' };
        }
        return { action: 'ok' };
      },
    );

    await expect(enterProRoomFromSetup(ROOM_CODE)).resolves.toBe(true);

    expect(mocks.loginPopup).toHaveBeenCalledOnce();
    expect(mocks.recoverOwner).toHaveBeenCalledTimes(2);
    expect(mocks.recoverOwner.mock.calls.map(([input]) => input.claimToken)).toEqual([
      CLAIM,
      CLAIM,
    ]);
    expect(mocks.resume).not.toHaveBeenCalled();
  });

  it('does not create a nickname for an incomplete recovery identity and keeps the claim for account switching', async () => {
    mocks.takeClaims.mockReturnValue({
      activationClaimToken: null,
      activationClaimPresent: false,
      ownerRecoveryClaimToken: CLAIM,
      ownerRecoveryClaimPresent: true,
      ownerTransferClaimToken: null,
      ownerTransferClaimPresent: false,
    });
    mocks.bootstrap.mockResolvedValue({ roomCode: ROOM_CODE, status: 'pin_required' });
    mocks.recoverOwner
      .mockRejectedValueOnce(new ProRoomApiError('ACCOUNT_SESSION_REQUIRED', 401))
      .mockResolvedValueOnce({});
    mocks.loginPopup
      .mockResolvedValueOnce('profile-incomplete')
      .mockResolvedValueOnce('authenticated');
    mocks.showDialog.mockImplementation(
      async (options: { title?: string; onPrimaryActivation?: () => void }) => {
        if (options.title === 'pro.claim_existing_account_title') {
          options.onPrimaryActivation?.();
          return { action: 'ok' };
        }
        return { action: 'ok' };
      },
    );

    await expect(enterProRoomFromSetup(ROOM_CODE)).resolves.toBe(true);

    expect(mocks.loginPopup).toHaveBeenNthCalledWith(1, {
      acceptIncompleteProfile: true,
      forceGoogleAccountChooser: false,
    });
    expect(mocks.loginPopup).toHaveBeenNthCalledWith(2, {
      acceptIncompleteProfile: true,
      forceGoogleAccountChooser: true,
    });
    expect(mocks.recoverOwner).toHaveBeenCalledTimes(2);
    expect(mocks.recoverOwner.mock.calls.map(([input]) => input.claimToken)).toEqual([
      CLAIM,
      CLAIM,
    ]);
    expect(sessionStorage.length).toBe(0);
    expect(localStorage.length).toBe(0);
  });

  it('continues the same transfer claim after login', async () => {
    mocks.takeClaims.mockReturnValue({
      activationClaimToken: null,
      activationClaimPresent: false,
      ownerRecoveryClaimToken: null,
      ownerRecoveryClaimPresent: false,
      ownerTransferClaimToken: CLAIM,
      ownerTransferClaimPresent: true,
    });
    mocks.bootstrap.mockResolvedValue({ roomCode: ROOM_CODE, status: 'suspended' });
    mocks.transferOwner
      .mockRejectedValueOnce(new ProRoomApiError('ACCOUNT_SESSION_REQUIRED', 401))
      .mockResolvedValueOnce({});
    mocks.showDialog.mockImplementation(
      async (options: { title?: string; onPrimaryActivation?: () => void }) => {
        if (options.title === 'pro.claim_existing_account_title') {
          options.onPrimaryActivation?.();
          return { action: 'ok' };
        }
        return { action: 'ok' };
      },
    );

    await expect(enterProRoomFromSetup(ROOM_CODE)).resolves.toBe(true);

    // The sign-in prompt is the only dialog: the link asks for no PIN.
    expect(mocks.showDialog).toHaveBeenCalledOnce();
    expect(mocks.loginPopup).toHaveBeenCalledOnce();
    expect(mocks.transferOwner).toHaveBeenCalledTimes(2);
    const inputs = mocks.transferOwner.mock.calls.map(([input]) => input);
    expect(inputs.map((input) => input.claimToken)).toEqual([CLAIM, CLAIM]);
    expect(inputs[1]?.requestId).toBe(inputs[0]?.requestId);
    expect(mocks.resume).not.toHaveBeenCalled();
  });

  it('keeps a transfer claim in memory while an incomplete account chooses the linked Google account', async () => {
    mocks.takeClaims.mockReturnValue({
      activationClaimToken: null,
      activationClaimPresent: false,
      ownerRecoveryClaimToken: null,
      ownerRecoveryClaimPresent: false,
      ownerTransferClaimToken: CLAIM,
      ownerTransferClaimPresent: true,
    });
    mocks.bootstrap.mockResolvedValue({ roomCode: ROOM_CODE, status: 'suspended' });
    mocks.transferOwner
      .mockRejectedValueOnce(new ProRoomApiError('ACCOUNT_SESSION_REQUIRED', 401))
      .mockResolvedValueOnce({});
    mocks.loginPopup
      .mockResolvedValueOnce('profile-incomplete')
      .mockResolvedValueOnce('authenticated');
    mocks.showDialog.mockImplementation(
      async (options: { title?: string; onPrimaryActivation?: () => void }) => {
        if (options.title === 'pro.claim_existing_account_title') {
          options.onPrimaryActivation?.();
          return { action: 'ok' };
        }
        return { action: 'ok' };
      },
    );

    await expect(enterProRoomFromSetup(ROOM_CODE)).resolves.toBe(true);

    expect(mocks.loginPopup).toHaveBeenNthCalledWith(1, {
      acceptIncompleteProfile: true,
      forceGoogleAccountChooser: false,
    });
    expect(mocks.loginPopup).toHaveBeenNthCalledWith(2, {
      acceptIncompleteProfile: true,
      forceGoogleAccountChooser: true,
    });
    expect(mocks.showDialog).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        title: 'pro.claim_existing_account_title',
        message: 'pro.claim_existing_account_message',
        buttonText: 'pro.claim_login_button',
        secondaryText: 'common.cancel',
      }),
    );
    expect(mocks.showDialog).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'pro.claim_existing_account_title',
        message: 'pro.claim_existing_account_message',
        buttonText: 'pro.claim_choose_account_button',
        secondaryText: 'common.cancel',
      }),
    );
    expect(mocks.transferOwner).toHaveBeenCalledTimes(2);
    expect(mocks.transferOwner.mock.calls.map(([input]) => input.claimToken)).toEqual([
      CLAIM,
      CLAIM,
    ]);
    expect(sessionStorage.length).toBe(0);
    expect(localStorage.length).toBe(0);
  });

  it('cancels an incomplete-account transfer without opening generic login guidance or replaying the claim', async () => {
    mocks.takeClaims.mockReturnValue({
      activationClaimToken: null,
      activationClaimPresent: false,
      ownerRecoveryClaimToken: null,
      ownerRecoveryClaimPresent: false,
      ownerTransferClaimToken: CLAIM,
      ownerTransferClaimPresent: true,
    });
    mocks.bootstrap.mockResolvedValue({ roomCode: ROOM_CODE, status: 'suspended' });
    mocks.transferOwner.mockRejectedValue(new ProRoomApiError('ACCOUNT_SESSION_REQUIRED', 401));
    mocks.loginPopup.mockResolvedValueOnce('profile-incomplete');
    mocks.showDialog.mockImplementation(
      async (options: { title?: string; onPrimaryActivation?: () => void }) => {
        if (options.title === 'pro.claim_existing_account_title') {
          if (mocks.loginPopup.mock.calls.length === 0) {
            options.onPrimaryActivation?.();
            return { action: 'ok' };
          }
          return { action: 'secondary' };
        }
        return { action: 'ok' };
      },
    );

    await expect(enterProRoomFromSetup(ROOM_CODE)).resolves.toBe(false);

    expect(mocks.loginPopup).toHaveBeenCalledOnce();
    expect(mocks.transferOwner).toHaveBeenCalledOnce();
    expect(mocks.showDialog).toHaveBeenLastCalledWith(
      expect.objectContaining({ title: 'pro.claim_existing_account_title' }),
    );
    expect(mocks.showDialog).not.toHaveBeenCalledWith(
      expect.objectContaining({ message: 'account.login_cancelled' }),
    );
    expect(sessionStorage.length).toBe(0);
    expect(localStorage.length).toBe(0);
  });

  it('transfers ownership without a PIN and with one memory-only request id across retries', async () => {
    mocks.takeClaims.mockReturnValue({
      activationClaimToken: null,
      ownerRecoveryClaimToken: null,
      ownerRecoveryClaimPresent: false,
      ownerTransferClaimToken: CLAIM,
      ownerTransferClaimPresent: true,
    });
    mocks.bootstrap.mockResolvedValue({ roomCode: ROOM_CODE, status: 'pin_required' });
    mocks.transferOwner
      .mockRejectedValueOnce(new ProRoomApiError('HTTP_503', 503))
      .mockResolvedValueOnce({});
    mocks.resume.mockRejectedValue(new ProRoomApiError('SESSION_REQUIRED', 401));
    mocks.showDialog.mockResolvedValueOnce({ action: 'ok' });

    await expect(enterProRoomFromSetup(ROOM_CODE)).resolves.toBe(true);

    // The retry offer is the only dialog.
    expect(mocks.showDialog).toHaveBeenCalledOnce();
    expect(mocks.showDialog).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'pro.claim_retry_title' }),
    );
    expect(mocks.transferOwner).toHaveBeenCalledTimes(2);
    const inputs = mocks.transferOwner.mock.calls.map(([input]) => input);
    expect(inputs.map((input) => input.claimToken)).toEqual([CLAIM, CLAIM]);
    expect(inputs.map((input) => Object.keys(input).sort())).toEqual([
      ['claimToken', 'code', 'requestId'],
      ['claimToken', 'code', 'requestId'],
    ]);
    expect(inputs[0]?.requestId).toMatch(/^mxqr-pro-[a-f0-9]{48}$/);
    expect(inputs[1]?.requestId).toBe(inputs[0]?.requestId);
    expect(mocks.resume).not.toHaveBeenCalled();
    expect(mocks.takeClaims).toHaveBeenCalledOnce();
    expect(JSON.stringify(sessionStorage)).not.toContain(CLAIM);
    expect(JSON.stringify(localStorage)).not.toContain(CLAIM);
  });

  it('shows one account-conflict confirmation for a transfer target mismatch', async () => {
    mocks.takeClaims.mockReturnValue({
      activationClaimToken: null,
      ownerRecoveryClaimToken: null,
      ownerRecoveryClaimPresent: false,
      ownerTransferClaimToken: CLAIM,
      ownerTransferClaimPresent: true,
    });
    mocks.bootstrap.mockResolvedValue({ roomCode: ROOM_CODE, status: 'pin_required' });
    mocks.transferOwner.mockRejectedValue(
      new ProRoomApiError('OWNER_TRANSFER_TARGET_ACCOUNT_MISMATCH', 409),
    );
    mocks.showDialog.mockResolvedValueOnce({ action: 'ok' });

    await expect(enterProRoomFromSetup(ROOM_CODE)).resolves.toBe(false);

    expect(mocks.transferOwner).toHaveBeenCalledOnce();
    expect(mocks.showDialog).toHaveBeenCalledOnce();
    expect(mocks.showDialog).toHaveBeenLastCalledWith({
      title: 'pro.claim_account_conflict_title',
      message: 'pro.claim_account_conflict_message',
      buttonText: 'common.ok',
    });
  });

  it('does not retry a transfer link rejected by an unknown 4xx or rate limit', async () => {
    mocks.takeClaims.mockReturnValue({
      activationClaimToken: null,
      ownerRecoveryClaimToken: null,
      ownerRecoveryClaimPresent: false,
      ownerTransferClaimToken: CLAIM,
      ownerTransferClaimPresent: true,
    });
    mocks.bootstrap.mockResolvedValue({ roomCode: ROOM_CODE, status: 'pin_required' });
    mocks.transferOwner.mockRejectedValue(new ProRoomApiError('RATE_LIMITED', 429));
    mocks.showDialog.mockResolvedValueOnce({ action: 'ok' });

    await expect(enterProRoomFromSetup(ROOM_CODE)).resolves.toBe(false);

    expect(mocks.transferOwner).toHaveBeenCalledOnce();
    expect(mocks.showDialog).toHaveBeenCalledOnce();
    expect(mocks.showDialog).toHaveBeenLastCalledWith({
      title: 'pro.claim_failed_title',
      message: 'pro.claim_failed_message',
      buttonText: 'common.ok',
    });
  });

  it('asks for nothing before the transfer request and shows no dialog when it succeeds', async () => {
    mocks.takeClaims.mockReturnValue({
      activationClaimToken: null,
      ownerRecoveryClaimToken: null,
      ownerRecoveryClaimPresent: false,
      ownerTransferClaimToken: CLAIM,
      ownerTransferClaimPresent: true,
    });
    mocks.bootstrap.mockResolvedValue({ roomCode: ROOM_CODE, status: 'pin_required' });

    await expect(enterProRoomFromSetup(ROOM_CODE)).resolves.toBe(true);

    expect(mocks.showDialog).not.toHaveBeenCalled();
    expect(mocks.transferOwner).toHaveBeenCalledOnce();
    expect(mocks.transferOwner.mock.calls[0]?.[0]).toEqual({
      code: ROOM_CODE,
      claimToken: CLAIM,
      requestId: expect.stringMatching(/^mxqr-pro-[a-f0-9]{48}$/),
    });
  });

  it.each(['OWNER_TRANSFER_CLAIM_EXPIRED', 'OWNER_TRANSFER_CLAIM_USED'])(
    'treats %s as terminal without retrying it',
    async (errorCode) => {
      mocks.takeClaims.mockReturnValue({
        activationClaimToken: null,
        ownerRecoveryClaimToken: null,
        ownerRecoveryClaimPresent: false,
        ownerTransferClaimToken: CLAIM,
        ownerTransferClaimPresent: true,
      });
      mocks.bootstrap.mockResolvedValue({ roomCode: ROOM_CODE, status: 'pin_required' });
      mocks.transferOwner.mockRejectedValue(new ProRoomApiError(errorCode, 409));
      mocks.showDialog.mockResolvedValueOnce({ action: 'ok' });

      await expect(enterProRoomFromSetup(ROOM_CODE)).resolves.toBe(false);

      expect(mocks.transferOwner).toHaveBeenCalledOnce();
      expect(mocks.showDialog).toHaveBeenCalledOnce();
      expect(mocks.showDialog).toHaveBeenLastCalledWith({
        title: 'pro.claim_unavailable_title',
        message: 'pro.new_link_message',
        buttonText: 'common.ok',
      });
    },
  );

  it.each([
    ['PRO_ROOM_NOT_FOUND', 404],
    ['PRO_ROOM_DECOMMISSIONED', 410],
  ])(
    'treats claim HTTP %i responses as unavailable without retrying',
    async (errorCode, status) => {
      mocks.takeClaims.mockReturnValue({
        activationClaimToken: null,
        ownerRecoveryClaimToken: null,
        ownerRecoveryClaimPresent: false,
        ownerTransferClaimToken: CLAIM,
        ownerTransferClaimPresent: true,
      });
      mocks.bootstrap.mockResolvedValue({ roomCode: ROOM_CODE, status: 'pin_required' });
      mocks.transferOwner.mockRejectedValue(new ProRoomApiError(errorCode, status));
      mocks.showDialog.mockResolvedValueOnce({ action: 'ok' });

      await expect(enterProRoomFromSetup(ROOM_CODE)).resolves.toBe(false);

      expect(mocks.transferOwner).toHaveBeenCalledOnce();
      expect(mocks.showDialog).toHaveBeenCalledOnce();
      expect(mocks.showDialog).toHaveBeenLastCalledWith({
        title: 'pro.claim_unavailable_title',
        message: 'pro.new_link_message',
        buttonText: 'common.ok',
      });
    },
  );

  it('discards a used owner recovery claim and directs the user to a new link', async () => {
    mocks.takeClaims.mockReturnValue({
      activationClaimToken: null,
      ownerRecoveryClaimToken: CLAIM,
      ownerRecoveryClaimPresent: true,
    });
    mocks.bootstrap.mockResolvedValue({ roomCode: ROOM_CODE, status: 'pin_required' });
    mocks.recoverOwner.mockRejectedValue(new ProRoomApiError('RECOVERY_CLAIM_USED', 409));
    mocks.showDialog.mockResolvedValue({ action: 'ok' });

    await expect(enterProRoomFromSetup(ROOM_CODE)).resolves.toBe(false);

    expect(mocks.showDialog).toHaveBeenCalledWith({
      title: 'pro.claim_unavailable_title',
      message: 'pro.new_link_message',
      buttonText: 'common.ok',
    });
    expect(mocks.resume).not.toHaveBeenCalled();
    expect(mocks.join).not.toHaveBeenCalled();
  });

  it('does not retry a recovery claim when the room recovery ledger is full', async () => {
    mocks.takeClaims.mockReturnValue({
      activationClaimToken: null,
      ownerRecoveryClaimToken: CLAIM,
      ownerRecoveryClaimPresent: true,
    });
    mocks.bootstrap.mockResolvedValue({ roomCode: ROOM_CODE, status: 'pin_required' });
    mocks.recoverOwner.mockRejectedValue(new ProRoomApiError('RECOVERY_CAPACITY_EXCEEDED', 409));
    mocks.showDialog.mockResolvedValue({ action: 'ok' });

    await expect(enterProRoomFromSetup(ROOM_CODE)).resolves.toBe(false);

    expect(mocks.recoverOwner).toHaveBeenCalledOnce();
    expect(mocks.showDialog).toHaveBeenCalledOnce();
    expect(mocks.showDialog).toHaveBeenCalledWith({
      title: 'pro.claim_unavailable_title',
      message: 'pro.new_link_message',
      buttonText: 'common.ok',
    });
  });

  it('scrubs and rejects a malformed recovery fragment as the same generic failure', async () => {
    mocks.takeClaims.mockReturnValue({
      activationClaimToken: null,
      ownerRecoveryClaimToken: null,
      ownerRecoveryClaimPresent: true,
    });
    mocks.bootstrap.mockResolvedValue({ roomCode: ROOM_CODE, status: 'pin_required' });
    mocks.showDialog.mockResolvedValue({ action: 'ok' });

    await expect(enterProRoomFromSetup(ROOM_CODE)).resolves.toBe(false);

    expect(mocks.recoverOwner).not.toHaveBeenCalled();
    expect(mocks.resume).not.toHaveBeenCalled();
    expect(mocks.join).not.toHaveBeenCalled();
    expect(mocks.showDialog).toHaveBeenCalledWith({
      title: 'pro.claim_unavailable_title',
      message: 'pro.new_link_message',
      buttonText: 'common.ok',
    });
  });

  it('retains an activation claim in memory across a transient retry only', async () => {
    mocks.takeClaims.mockReturnValue({
      activationClaimToken: CLAIM,
      ownerRecoveryClaimToken: null,
      ownerRecoveryClaimPresent: false,
    });
    mocks.bootstrap.mockResolvedValue({
      roomCode: ROOM_CODE,
      status: 'activation_required',
    });
    mocks.showDialog.mockResolvedValueOnce({ action: 'ok' });
    mocks.activate
      .mockRejectedValueOnce(new ProRoomApiError('HTTP_503', 503))
      .mockResolvedValueOnce({});

    await expect(enterProRoomFromSetup(ROOM_CODE)).resolves.toBe(true);

    expect(mocks.takeClaims).toHaveBeenCalledOnce();
    expect(mocks.activate).toHaveBeenCalledTimes(2);
    expect(mocks.activate.mock.calls.map(([input]) => input.claimToken)).toEqual([CLAIM, CLAIM]);
    expect(mocks.showDialog.mock.calls[0]?.[0]).toMatchObject({
      title: 'pro.claim_retry_title',
      message: 'pro.claim_retry_message',
      buttonText: 'common.retry',
      secondaryText: 'common.close',
    });
    expect(JSON.stringify(sessionStorage)).not.toContain(CLAIM);
    expect(JSON.stringify(localStorage)).not.toContain(CLAIM);
  });

  it('retains a scrubbed claim when the initial bootstrap request must be retried', async () => {
    mocks.takeClaims.mockReturnValue({
      activationClaimToken: CLAIM,
      ownerRecoveryClaimToken: null,
      ownerRecoveryClaimPresent: false,
    });
    mocks.bootstrap
      .mockRejectedValueOnce(new ProRoomApiError('HTTP_503', 503))
      .mockResolvedValueOnce({ roomCode: ROOM_CODE, status: 'activation_required' });
    mocks.showDialog
      .mockResolvedValueOnce({ action: 'ok' })
      .mockResolvedValueOnce({ action: 'ok', inputValue: '87654321' });

    await expect(enterProRoomFromSetup(ROOM_CODE)).resolves.toBe(true);

    expect(mocks.takeClaims).toHaveBeenCalledOnce();
    expect(mocks.bootstrap).toHaveBeenCalledTimes(2);
    expect(mocks.activate).toHaveBeenCalledWith(
      expect.objectContaining({ claimToken: CLAIM }),
      expect.any(AbortSignal),
    );
  });

  it('recovers an uncertain activation success through its cookie before replaying the claim', async () => {
    mocks.takeClaims.mockReturnValue({
      activationClaimToken: CLAIM,
      ownerRecoveryClaimToken: null,
      ownerRecoveryClaimPresent: false,
    });
    mocks.bootstrap
      .mockResolvedValueOnce({ roomCode: ROOM_CODE, status: 'activation_required' })
      .mockResolvedValueOnce({ roomCode: ROOM_CODE, status: 'pin_required' });
    mocks.showDialog.mockResolvedValueOnce({ action: 'ok' });
    mocks.activate.mockRejectedValueOnce(new ProRoomApiError('PRO_ROOM_ENTRY_TIMEOUT', 408));
    mocks.resume.mockResolvedValueOnce({});

    await expect(enterProRoomFromSetup(ROOM_CODE)).resolves.toBe(true);

    expect(mocks.activate).toHaveBeenCalledOnce();
    expect(mocks.resume).toHaveBeenCalledWith(ROOM_CODE, {
      signal: expect.any(AbortSignal),
    });
  });

  it('retains a recovery claim across a transient failure and explicit retry', async () => {
    mocks.takeClaims.mockReturnValue({
      activationClaimToken: null,
      ownerRecoveryClaimToken: CLAIM,
      ownerRecoveryClaimPresent: true,
    });
    mocks.bootstrap.mockResolvedValue({ roomCode: ROOM_CODE, status: 'pin_required' });
    mocks.recoverOwner
      .mockRejectedValueOnce(new ProRoomApiError('HTTP_503', 503))
      .mockResolvedValueOnce({});
    mocks.resume.mockRejectedValue(new ProRoomApiError('SESSION_REQUIRED', 401));
    mocks.showDialog.mockResolvedValueOnce({ action: 'ok' });

    await expect(enterProRoomFromSetup(ROOM_CODE)).resolves.toBe(true);

    expect(mocks.recoverOwner).toHaveBeenCalledTimes(2);
    expect(mocks.recoverOwner.mock.calls.map(([input]) => input.claimToken)).toEqual([
      CLAIM,
      CLAIM,
    ]);
  });

  it('closes a transient retry prompt without adding terminal-link guidance', async () => {
    mocks.takeClaims.mockReturnValue({
      activationClaimToken: CLAIM,
      ownerRecoveryClaimToken: null,
      ownerRecoveryClaimPresent: false,
    });
    mocks.bootstrap.mockResolvedValue({
      roomCode: ROOM_CODE,
      status: 'activation_required',
    });
    mocks.showDialog.mockResolvedValueOnce({ action: 'secondary' });
    mocks.activate.mockRejectedValueOnce(new ProRoomApiError('HTTP_503', 503));

    await expect(enterProRoomFromSetup(ROOM_CODE)).resolves.toBe(false);

    expect(mocks.activate).toHaveBeenCalledOnce();
    expect(mocks.showDialog).toHaveBeenCalledTimes(1);
    expect(mocks.showDialog.mock.calls[0]?.[0]).toMatchObject({
      title: 'pro.claim_retry_title',
      secondaryText: 'common.close',
    });
    expect(JSON.stringify(sessionStorage)).not.toContain(CLAIM);
    expect(JSON.stringify(localStorage)).not.toContain(CLAIM);
  });

  it('does not connect a suspended room', async () => {
    mocks.bootstrap.mockResolvedValue({ roomCode: ROOM_CODE, status: 'suspended' });
    mocks.showDialog.mockResolvedValue({ action: 'ok' });

    await expect(enterProRoomFromSetup(ROOM_CODE)).resolves.toBe(false);
    expect(mocks.resume).not.toHaveBeenCalled();
  });

  it('allows a valid transfer claim to recover a suspended room', async () => {
    mocks.takeClaims.mockReturnValue({
      activationClaimToken: null,
      ownerRecoveryClaimToken: null,
      ownerRecoveryClaimPresent: false,
      ownerTransferClaimToken: CLAIM,
      ownerTransferClaimPresent: true,
    });
    mocks.bootstrap.mockResolvedValue({ roomCode: ROOM_CODE, status: 'suspended' });

    await expect(enterProRoomFromSetup(ROOM_CODE)).resolves.toBe(true);

    expect(mocks.transferOwner).toHaveBeenCalledOnce();
    // Neither a PIN prompt nor the suspended-room notice.
    expect(mocks.showDialog).not.toHaveBeenCalled();
  });

  it('rejects a transfer URL that also carries another ownership claim', async () => {
    mocks.takeClaims.mockReturnValue({
      activationClaimToken: null,
      ownerRecoveryClaimToken: CLAIM,
      ownerRecoveryClaimPresent: true,
      ownerTransferClaimToken: CLAIM,
      ownerTransferClaimPresent: true,
    });
    mocks.bootstrap.mockResolvedValue({ roomCode: ROOM_CODE, status: 'suspended' });
    mocks.showDialog.mockResolvedValueOnce({ action: 'ok' });

    await expect(enterProRoomFromSetup(ROOM_CODE)).resolves.toBe(false);

    expect(mocks.transferOwner).not.toHaveBeenCalled();
    expect(mocks.recoverOwner).not.toHaveBeenCalled();
    expect(mocks.showDialog).toHaveBeenCalledWith({
      title: 'pro.claim_unavailable_title',
      message: 'pro.new_link_message',
      buttonText: 'common.ok',
    });
  });
});

describe('PRO room setup after the owner ended this session', () => {
  const ACK_KEY = 'mxqr_pro_removed_ack';
  const PENDING_KEY = `mxqr-pro-session-request:${ROOM_CODE}`;
  const ended = (reason: 'PIN_ENABLED' | 'PIN_CHANGED' | 'REMOVED' | 'DEVICE_REMOVED' | null) =>
    new ProRoomApiError('SESSION_REQUIRED', 401, null, reason);
  const rendered = (text: unknown) =>
    typeof text === 'function' ? (text as () => string)() : text;

  beforeEach(() => {
    mocks.bootstrap.mockResolvedValue({
      roomCode: ROOM_CODE,
      status: 'open',
      passwordRequired: false,
    });
    vi.spyOn(sessionReset, 'scheduleSessionReset').mockReturnValue(null);
  });

  it.each([
    ['REMOVED', 'pro.removed_title', 'pro.removed_message'],
    ['DEVICE_REMOVED', 'network.disconnected', 'pro.device_removed_message'],
  ] as const)(
    'explains a %s removal once, never re-admits silently, and leaves for home',
    async (reason, title, message) => {
      sessionStorage.setItem(PENDING_KEY, 'mxqr-pro-' + 'a'.repeat(48));
      sessionStorage.setItem(`${PENDING_KEY}:mode`, `mxqr-pro-${'a'.repeat(48)}:no-pin`);
      mocks.resume.mockRejectedValue(ended(reason));
      mocks.showDialog.mockResolvedValueOnce({ action: 'ok' });
      await expect(enterProRoomFromSetup(ROOM_CODE)).resolves.toBe(false);
      expect(mocks.showDialog).toHaveBeenCalledOnce();
      const options = mocks.showDialog.mock.calls[0]![0];
      expect(rendered(options.title)).toBe(title);
      expect(rendered(options.message)).toBe(message);
      expect(mocks.probeJoin).not.toHaveBeenCalled();
      expect(mocks.join).not.toHaveBeenCalled();
      expect(sessionStorage.getItem(ACK_KEY)).toBe(ROOM_CODE);
      expect(sessionStorage.getItem(PENDING_KEY)).toBeNull();
      expect(sessionReset.scheduleSessionReset).toHaveBeenCalledExactlyOnceWith(
        'dialog.leaving_session',
        navigation.navigateToAppHome,
      );
    },
  );

  it('treats a deliberate second open in the same tab as an ordinary admission', async () => {
    sessionStorage.setItem(ACK_KEY, ROOM_CODE);
    mocks.resume.mockRejectedValue(ended('REMOVED'));
    mocks.probeJoin.mockResolvedValueOnce({});
    await expect(enterProRoomFromSetup(ROOM_CODE)).resolves.toBe(true);
    expect(mocks.showDialog).not.toHaveBeenCalled();
    expect(mocks.probeJoin).toHaveBeenCalledOnce();
    expect(sessionReset.scheduleSessionReset).not.toHaveBeenCalled();
    // A successful entry clears the acknowledgement for the next removal.
    expect(sessionStorage.getItem(ACK_KEY)).toBeNull();
  });

  it('keeps another room removal acknowledgement from silencing this room', async () => {
    sessionStorage.setItem(ACK_KEY, '000002');
    mocks.resume.mockRejectedValue(ended('REMOVED'));
    mocks.showDialog.mockResolvedValueOnce({ action: 'ok' });
    await expect(enterProRoomFromSetup(ROOM_CODE)).resolves.toBe(false);
    expect(mocks.probeJoin).not.toHaveBeenCalled();
    expect(sessionStorage.getItem(ACK_KEY)).toBe(ROOM_CODE);
  });

  it.each([
    ['PIN_ENABLED', 'pro.pin_enabled_removed_message'],
    ['PIN_CHANGED', 'pro.pin_changed_removed_message'],
  ] as const)(
    'probes, then explains a %s removal in the first PIN prompt only',
    async (reason, firstMessage) => {
      mocks.bootstrap.mockResolvedValue({
        roomCode: ROOM_CODE,
        status: 'pin_required',
        passwordRequired: true,
      });
      mocks.resume.mockRejectedValue(ended(reason));
      mocks.showDialog
        .mockResolvedValueOnce({ action: 'ok', inputValue: '11111111' })
        .mockResolvedValueOnce({ action: 'ok', inputValue: '22222222' });
      mocks.join
        .mockRejectedValueOnce(new ProRoomApiError('PIN_INVALID', 401))
        .mockResolvedValueOnce({});
      await expect(enterProRoomFromSetup(ROOM_CODE)).resolves.toBe(true);
      expect(mocks.probeJoin).toHaveBeenCalledOnce();
      expect(
        mocks.showDialog.mock.calls.map(([options]) => [
          options.message,
          options.inputField.initialError,
        ]),
      ).toEqual([
        [firstMessage, undefined],
        ['pro.pin_message', 'pro.pin_retry_message'],
      ]);
      expect(mocks.showDialog.mock.calls[0]![0]).toMatchObject({ title: 'pro.pin_title' });
      expect(sessionReset.scheduleSessionReset).not.toHaveBeenCalled();
    },
  );

  it('lets the verified owner account in after a PIN change without any prompt', async () => {
    mocks.bootstrap.mockResolvedValue({
      roomCode: ROOM_CODE,
      status: 'pin_required',
      passwordRequired: true,
    });
    mocks.resume.mockRejectedValue(ended('PIN_CHANGED'));
    mocks.probeJoin.mockResolvedValueOnce({});
    await expect(enterProRoomFromSetup(ROOM_CODE)).resolves.toBe(true);
    expect(mocks.showDialog).not.toHaveBeenCalled();
    expect(mocks.join).not.toHaveBeenCalled();
  });

  it('keeps the ordinary probe and prompt when the server gives no reason', async () => {
    mocks.bootstrap.mockResolvedValue({
      roomCode: ROOM_CODE,
      status: 'pin_required',
      passwordRequired: true,
    });
    mocks.resume.mockRejectedValue(ended(null));
    mocks.showDialog.mockResolvedValueOnce({ action: 'ok', inputValue: '11111111' });
    await expect(enterProRoomFromSetup(ROOM_CODE)).resolves.toBe(true);
    expect(mocks.probeJoin).toHaveBeenCalledOnce();
    expect(mocks.showDialog).toHaveBeenCalledOnce();
    expect(mocks.showDialog.mock.calls[0]![0]).toMatchObject({ message: 'pro.pin_message' });
    expect(sessionReset.scheduleSessionReset).not.toHaveBeenCalled();
  });
});

describe('PRO join failure copy', () => {
  const ROOM_FULL_COPY = 'pro.room_full\npro.room_full_detail';
  const pendingRequestKey = `mxqr-pro-session-request:${ROOM_CODE}`;

  async function enterAndCatch(): Promise<unknown> {
    try {
      await enterProRoomFromSetup(ROOM_CODE);
    } catch (error) {
      return error;
    }
    throw new Error('Expected the PRO room entry to fail');
  }

  it('explains a full room when a fresh public-room admission is refused', async () => {
    mocks.bootstrap.mockResolvedValue({ roomCode: ROOM_CODE, status: 'open' });
    mocks.resume.mockRejectedValue(new ProRoomApiError('SESSION_REQUIRED', 401));
    mocks.probeJoin.mockReset().mockRejectedValue(new ProRoomApiError('ROOM_FULL', 409));

    const failure = await enterAndCatch();

    expect(failure).toMatchObject({ code: 'ROOM_FULL', status: 409 });
    expect(mocks.probeJoin).toHaveBeenCalledOnce();
    expect(mocks.showDialog).not.toHaveBeenCalled();
    // A definitive refusal must not leave a replayable admission behind.
    expect(sessionStorage.getItem(pendingRequestKey)).toBeNull();
    expect(describeProRoomJoinFailure(failure)).toBe(ROOM_FULL_COPY);
  });

  it('explains a full room when a PIN admission is refused', async () => {
    mocks.bootstrap.mockResolvedValue({ roomCode: ROOM_CODE, status: 'pin_required' });
    mocks.resume.mockRejectedValue(new ProRoomApiError('SESSION_REQUIRED', 401));
    mocks.showDialog.mockResolvedValue({ action: 'ok', inputValue: '12345678' });
    mocks.join.mockRejectedValueOnce(new ProRoomApiError('ROOM_FULL', 409));

    const failure = await enterAndCatch();

    expect(failure).toMatchObject({ code: 'ROOM_FULL', status: 409 });
    expect(mocks.join).toHaveBeenCalledOnce();
    expect(sessionStorage.getItem(pendingRequestKey)).toBeNull();
    expect(describeProRoomJoinFailure(failure)).toBe(ROOM_FULL_COPY);
  });

  it('explains a full room when a cookie resume is refused', async () => {
    mocks.bootstrap.mockResolvedValue({ roomCode: ROOM_CODE, status: 'open' });
    mocks.resume.mockRejectedValue(new ProRoomApiError('ROOM_FULL', 409));

    const failure = await enterAndCatch();

    expect(failure).toMatchObject({ code: 'ROOM_FULL', status: 409 });
    expect(mocks.resume).toHaveBeenCalledOnce();
    expect(mocks.probeJoin).not.toHaveBeenCalled();
    expect(mocks.join).not.toHaveBeenCalled();
    expect(mocks.showDialog).not.toHaveBeenCalled();
    expect(describeProRoomJoinFailure(failure)).toBe(ROOM_FULL_COPY);
  });

  it('shows the throttle wait from a refused admission in whole minutes', async () => {
    mocks.bootstrap.mockResolvedValue({ roomCode: ROOM_CODE, status: 'open' });
    mocks.resume.mockRejectedValue(new ProRoomApiError('SESSION_REQUIRED', 401));
    mocks.probeJoin.mockReset().mockRejectedValue(new ProRoomApiError('RATE_LIMITED', 429, 125));

    const failure = await enterAndCatch();

    expect(failure).toMatchObject({ code: 'RATE_LIMITED', status: 429, retryAfterSeconds: 125 });
    expect(sessionStorage.getItem(pendingRequestKey)).toBeNull();
    expect(describeProRoomJoinFailure(failure)).toBe('pro.join_rate_limited:{"count":3}');
  });

  it('shows the PIN-failure lockout wait after a refused PIN admission', async () => {
    mocks.bootstrap.mockResolvedValue({ roomCode: ROOM_CODE, status: 'pin_required' });
    mocks.resume.mockRejectedValue(new ProRoomApiError('SESSION_REQUIRED', 401));
    mocks.showDialog.mockResolvedValue({ action: 'ok', inputValue: '12345678' });
    mocks.join.mockRejectedValueOnce(new ProRoomApiError('RATE_LIMITED', 429, 3_600));

    const failure = await enterAndCatch();

    expect(describeProRoomJoinFailure(failure)).toBe('pro.join_rate_limited:{"count":60}');
  });

  it.each([
    [1, 1],
    [59, 1],
    [60, 1],
    [61, 2],
    [599, 10],
    [600, 10],
  ])('rounds a %i-second Retry-After up to %i whole minutes', (seconds, minutes) => {
    expect(describeProRoomJoinFailure(new ProRoomApiError('RATE_LIMITED', 429, seconds))).toBe(
      `pro.join_rate_limited:${JSON.stringify({ count: minutes })}`,
    );
  });

  it.each([
    ['without Retry-After', null],
    ['with a zero Retry-After', 0],
  ])('asks to try again later %s', async (_label, retryAfterSeconds) => {
    mocks.bootstrap.mockResolvedValue({ roomCode: ROOM_CODE, status: 'open' });
    mocks.resume.mockRejectedValue(new ProRoomApiError('SESSION_REQUIRED', 401));
    mocks.probeJoin
      .mockReset()
      .mockRejectedValue(new ProRoomApiError('RATE_LIMITED', 429, retryAfterSeconds));

    const failure = await enterAndCatch();

    expect(describeProRoomJoinFailure(failure)).toBe('pro.join_rate_limited_later');
  });

  it.each([
    ['an entry timeout', new ProRoomApiError('PRO_ROOM_ENTRY_TIMEOUT', 408)],
    ['a full receipt ledger', new ProRoomApiError('ROOM_STATE_CAPACITY_EXCEEDED', 409)],
    ['a full account member list', new ProRoomApiError('ACCOUNT_MEMBER_CAPACITY_EXCEEDED', 409)],
    ['an uncoded 429', new ProRoomApiError('HTTP_429', 429, 30)],
    ['a service outage', new ProRoomApiError('PRO_ROOM_API_UNAVAILABLE', 502)],
    ['a transport failure', new TypeError('Failed to fetch')],
    ['an untyped error with the same text', new Error('ROOM_FULL')],
    ['a non-error value', 'RATE_LIMITED'],
  ])('keeps the generic connection message for %s', (_label, error) => {
    expect(describeProRoomJoinFailure(error)).toBe('pro.connect_failed');
  });

  it('keeps the generic connection message for other refused admissions', async () => {
    mocks.bootstrap.mockResolvedValue({ roomCode: ROOM_CODE, status: 'open' });
    mocks.resume.mockRejectedValue(new ProRoomApiError('SESSION_REQUIRED', 401));
    mocks.probeJoin
      .mockReset()
      .mockRejectedValue(new ProRoomApiError('ACCOUNT_MEMBER_CAPACITY_EXCEEDED', 409));

    const failure = await enterAndCatch();

    expect(describeProRoomJoinFailure(failure)).toBe('pro.connect_failed');
  });

  it.each([
    ['a request with no answer', new ProRoomApiError('NETWORK_ERROR')],
    ['a signaling socket that could not start', new Error('PRO_SIGNALING_START_FAILED')],
    ['a signaling socket that did not open in time', new Error('PRO_ROOM_CONNECT_TIMEOUT')],
  ])(
    'keeps the generic connection message for %s while the browser reports a network',
    (_label, error) => {
      expect(describeProRoomJoinFailure(error)).toBe('pro.connect_failed');
    },
  );

  // Offline room guidance: a PRO entry that no server answered names the
  // network when the browser reports no network at that moment. Every answer
  // that reaches the page with its code or HTTP status keeps its own copy.
  describe('with no network', () => {
    beforeEach(() => setOnline(false));
    afterEach(() => {
      Reflect.deleteProperty(navigator, 'onLine');
    });

    it.each([
      ['a request with no answer', new ProRoomApiError('NETWORK_ERROR')],
      ['an entry timeout', new ProRoomApiError('PRO_ROOM_ENTRY_TIMEOUT', 408)],
      ['a signaling socket that could not start', new Error('PRO_SIGNALING_START_FAILED')],
      ['a signaling socket that did not open in time', new Error('PRO_ROOM_CONNECT_TIMEOUT')],
    ])('names the network for %s', (_label, error) => {
      expect(describeProRoomJoinFailure(error)).toBe('error.network_issue');
    });

    it('names the network when the bootstrap read fails offline', async () => {
      vi.useFakeTimers();
      mocks.bootstrap.mockRejectedValue(new ProRoomApiError('NETWORK_ERROR'));

      const failure = await settleEntry();

      expect(failure).toMatchObject({ code: 'NETWORK_ERROR', status: 0 });
      expect(mocks.bootstrap).toHaveBeenCalledTimes(ENTRY_ATTEMPTS);
      expect(describeProRoomJoinFailure(failure)).toBe('error.network_issue');
      expect(mocks.showDialog).not.toHaveBeenCalled();
    });

    it.each([
      ['a full room', new ProRoomApiError('ROOM_FULL', 409), ROOM_FULL_COPY],
      [
        'the join throttle',
        new ProRoomApiError('RATE_LIMITED', 429, 125),
        'pro.join_rate_limited:{"count":3}',
      ],
      [
        'the join throttle with no wait',
        new ProRoomApiError('RATE_LIMITED', 429),
        'pro.join_rate_limited_later',
      ],
      ['a service outage answer', new ProRoomApiError('HTTP_503', 503), 'pro.connect_failed'],
      [
        'an unavailable PRO service',
        new ProRoomApiError('PRO_ROOM_API_UNAVAILABLE', 502),
        'pro.connect_failed',
      ],
      ['a server timeout answer', new ProRoomApiError('HTTP_408', 408), 'pro.connect_failed'],
      ['a request the caller aborted', new ProRoomApiError('ABORTED'), 'pro.connect_failed'],
      ['a raw TypeError', new TypeError('Failed to fetch'), 'pro.connect_failed'],
      ['an untyped error with the same text', new Error('ROOM_FULL'), 'pro.connect_failed'],
    ])('keeps its own copy for %s', (_label, error, copy) => {
      expect(describeProRoomJoinFailure(error)).toBe(copy);
    });

    // A recorded limit: a claim link keeps its own retry dialog, which already
    // says the connection was interrupted and that the link is kept.
    it('keeps the claim retry dialog for a claim link whose bootstrap fails offline', async () => {
      vi.useFakeTimers();
      mocks.takeClaims.mockReturnValue({
        activationClaimToken: CLAIM,
        ownerRecoveryClaimToken: null,
        ownerRecoveryClaimPresent: false,
      });
      mocks.bootstrap.mockRejectedValue(new ProRoomApiError('NETWORK_ERROR'));
      mocks.showDialog.mockResolvedValueOnce({ action: 'secondary' });

      await expect(settleEntry()).resolves.toBe(false);

      // The read is retried automatically before the dialog offers the claim again.
      expect(mocks.bootstrap).toHaveBeenCalledTimes(ENTRY_ATTEMPTS);
      expect(mocks.showDialog).toHaveBeenCalledOnce();
      expect(mocks.showDialog.mock.calls[0]?.[0]).toMatchObject({
        title: 'pro.claim_retry_title',
        message: 'pro.claim_retry_message',
        buttonText: 'common.retry',
        secondaryText: 'common.close',
      });
    });
  });
});

/**
 * Automatic retry of transient entry failures (owner decision 2026-12-01). A
 * bootstrap read, a cookie resume or an admission that the network or a
 * server refused for a moment (no answer, the App giving up on the PRO room
 * Worker, an unreadable maintenance state or account authority) runs again
 * after 1 to 3 s, at most twice, inside the same 20 s entry deadline, before
 * the existing error shows. Answers about this entry itself are never retried,
 * and a one-time claim keeps its own retry dialog.
 */
describe('PRO entry retries after a transient failure', () => {
  const transientFailures = [
    ['no answer', () => new ProRoomApiError('NETWORK_ERROR')],
    ['the App giving up', () => new ProRoomApiError('PRO_ROOM_API_UNAVAILABLE', 502)],
    [
      'an unreadable maintenance state',
      () => new ProRoomApiError('SERVICE_MAINTENANCE_STATUS_UNAVAILABLE', 503),
    ],
    [
      'an unreadable account authority',
      () => new ProRoomApiError('ACCOUNT_AUTHORITY_UNAVAILABLE', 503),
    ],
  ] as const;

  beforeEach(() => {
    vi.useFakeTimers();
    // 0.5 draws the middle of the 1 to 3 s window: each retry waits 2 s.
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    // Each row queues its own answers; none may reach the next row.
    mocks.bootstrap.mockReset().mockResolvedValue({ roomCode: ROOM_CODE, status: 'pin_required' });
    mocks.resume.mockReset().mockResolvedValue({});
    mocks.join.mockReset().mockResolvedValue({});
  });

  it.each(transientFailures)(
    'resumes the cookie session after a moment when it met %s',
    async (_label, failure) => {
      mocks.resume.mockRejectedValueOnce(failure()).mockResolvedValueOnce({});

      const entering = enterProRoomFromSetup(ROOM_CODE);
      await vi.advanceTimersByTimeAsync(0);
      expect(mocks.resume).toHaveBeenCalledOnce();
      await vi.advanceTimersByTimeAsync(1_999);
      expect(mocks.resume).toHaveBeenCalledOnce();
      await vi.advanceTimersByTimeAsync(1);

      await expect(entering).resolves.toBe(true);
      expect(mocks.resume).toHaveBeenCalledTimes(2);
      expect(mocks.resume).toHaveBeenNthCalledWith(2, ROOM_CODE, {
        signal: expect.any(AbortSignal),
      });
      expect(mocks.showDialog).not.toHaveBeenCalled();
    },
  );

  it.each(transientFailures)(
    'reads the bootstrap again when it met %s',
    async (_label, failure) => {
      mocks.bootstrap
        .mockReset()
        .mockRejectedValueOnce(failure())
        .mockResolvedValueOnce({ roomCode: ROOM_CODE, status: 'pin_required' });

      await expect(settleEntry()).resolves.toBe(true);
      expect(mocks.bootstrap).toHaveBeenCalledTimes(2);
      expect(mocks.resume).toHaveBeenCalledOnce();
      expect(mocks.showDialog).not.toHaveBeenCalled();
    },
  );

  it('replays a refused PIN admission with the same request id and asks once', async () => {
    mocks.resume.mockRejectedValue(new ProRoomApiError('SESSION_REQUIRED', 401));
    mocks.showDialog.mockResolvedValue({ action: 'ok', inputValue: '12345678' });
    mocks.join
      .mockRejectedValueOnce(new ProRoomApiError('SERVICE_MAINTENANCE_STATUS_UNAVAILABLE', 503))
      .mockResolvedValueOnce({});

    await expect(settleEntry()).resolves.toBe(true);
    expect(mocks.join).toHaveBeenCalledTimes(2);
    expect(mocks.join.mock.calls[1]?.[0]).toEqual(mocks.join.mock.calls[0]?.[0]);
    expect(mocks.showDialog).toHaveBeenCalledOnce();
    expect(sessionStorage.getItem(`mxqr-pro-session-request:${ROOM_CODE}`)).toBeNull();
  });

  it('shows the existing error after two retries', async () => {
    const refusal = new ProRoomApiError('SERVICE_MAINTENANCE_STATUS_UNAVAILABLE', 503);
    mocks.resume.mockRejectedValue(refusal);

    const entering = enterProRoomFromSetup(ROOM_CODE).catch((error: unknown) => error);
    await vi.advanceTimersByTimeAsync(0);
    expect(mocks.resume).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(2_000);
    expect(mocks.resume).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(mocks.resume).toHaveBeenCalledTimes(3);
    await vi.advanceTimersByTimeAsync(10_000);

    expect(await entering).toBe(refusal);
    expect(mocks.resume).toHaveBeenCalledTimes(3);
    expect(describeProRoomJoinFailure(refusal)).toBe('pro.connect_failed');
    expect(mocks.showDialog).not.toHaveBeenCalled();
  });

  it.each([
    ['a full room', new ProRoomApiError('ROOM_FULL', 409)],
    ['the join throttle', new ProRoomApiError('RATE_LIMITED', 429, 60)],
    ['a maintenance window', new ProRoomApiError('SERVICE_MAINTENANCE', 503)],
    ['an uncoded service answer', new ProRoomApiError('HTTP_503', 503)],
    ['an entry timeout', new ProRoomApiError('PRO_ROOM_ENTRY_TIMEOUT', 408)],
    ['a request the caller aborted', new ProRoomApiError('ABORTED')],
    ['a signaling socket that could not start', new Error('PRO_SIGNALING_START_FAILED')],
  ])('never retries %s', async (_label, error) => {
    mocks.resume.mockRejectedValue(error);

    await expect(settleEntry()).resolves.toBe(error);
    expect(mocks.resume).toHaveBeenCalledOnce();
  });

  it('never retries an update requirement', async () => {
    const refusal = new ProRoomApiError('APP_UPDATE_REQUIRED', 426, null, null, 786);
    mocks.resume.mockRejectedValue(refusal);

    await settleEntry();
    expect(mocks.resume).toHaveBeenCalledOnce();
  });

  it('never retries a refused PIN', async () => {
    mocks.resume.mockRejectedValue(new ProRoomApiError('SESSION_REQUIRED', 401));
    mocks.showDialog
      .mockResolvedValueOnce({ action: 'ok', inputValue: '11111111' })
      .mockResolvedValueOnce({ action: 'secondary' });
    mocks.join.mockRejectedValueOnce(new ProRoomApiError('PIN_INVALID', 401));

    await expect(settleEntry()).resolves.toBe(false);
    expect(mocks.resume).toHaveBeenCalledOnce();
    expect(mocks.join).toHaveBeenCalledOnce();
    expect(mocks.showDialog).toHaveBeenCalledTimes(2);
  });

  it('keeps the other-tab handling for a presence that is active elsewhere', async () => {
    mocks.resume.mockRejectedValue(new ProRoomApiError('PRESENCE_ACTIVE_ELSEWHERE', 409));
    mocks.showDialog.mockResolvedValueOnce({ action: 'secondary' });

    await expect(settleEntry()).resolves.toBe(false);
    // The first answer and the one retry after the 750 ms grace window.
    expect(mocks.resume).toHaveBeenCalledTimes(2);
    expect(mocks.showDialog).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'pro.active_tab_title' }),
    );
  });

  it('leaves a one-time claim to its own retry dialog', async () => {
    mocks.takeClaims.mockReturnValue({
      activationClaimToken: CLAIM,
      ownerRecoveryClaimToken: null,
      ownerRecoveryClaimPresent: false,
    });
    mocks.bootstrap.mockResolvedValue({ roomCode: ROOM_CODE, status: 'activation_required' });
    mocks.activate.mockRejectedValueOnce(new ProRoomApiError('PRO_ROOM_API_UNAVAILABLE', 502));
    mocks.showDialog.mockResolvedValueOnce({ action: 'secondary' });

    await expect(settleEntry()).resolves.toBe(false);
    expect(mocks.activate).toHaveBeenCalledOnce();
    expect(mocks.showDialog).toHaveBeenCalledOnce();
    expect(mocks.showDialog.mock.calls[0]?.[0]).toMatchObject({ title: 'pro.claim_retry_title' });
  });

  it('starts no retry that the 20 s entry deadline could cut short', async () => {
    const noAnswer = new ProRoomApiError('NETWORK_ERROR');
    // A request the API client gave up on after its own 15 s deadline.
    mocks.resume.mockImplementationOnce(
      () =>
        new Promise((_resolve, reject) => {
          globalThis.setTimeout(() => reject(noAnswer), 15_000);
        }),
    );

    await expect(settleEntry()).resolves.toBe(noAnswer);
    expect(mocks.resume).toHaveBeenCalledOnce();
  });

  it('ends a retry that does not answer at the same 20 s entry deadline', async () => {
    const resumeSignals: AbortSignal[] = [];
    mocks.resume
      .mockRejectedValueOnce(new ProRoomApiError('PRO_ROOM_API_UNAVAILABLE', 502))
      .mockImplementationOnce((_code: string, options: { signal: AbortSignal }) => {
        resumeSignals.push(options.signal);
        return new Promise<never>(() => undefined);
      });

    const entering = enterProRoomFromSetup(ROOM_CODE).catch((error: unknown) => error);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(mocks.resume).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(17_999);
    expect(resumeSignals[0]?.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);

    expect(await entering).toMatchObject({ code: 'PRO_ROOM_ENTRY_TIMEOUT', status: 408 });
    expect(resumeSignals[0]?.aborted).toBe(true);
    expect(mocks.resume).toHaveBeenCalledTimes(2);
  });

  /** An operation that the App gives up on after `failAtMs`. */
  function appGivesUpAfter(failAtMs: number) {
    return () =>
      new Promise<never>((_resolve, reject) => {
        globalThis.setTimeout(
          () => reject(new ProRoomApiError('PRO_ROOM_API_UNAVAILABLE', 502)),
          failAtMs,
        );
      });
  }

  // A resume or an admission runs the whole entry: the entry request and the
  // ticket request, each answered within the App's 5 s wait for the PRO room
  // Worker, and the socket's open. Its retry starts only while 12 s of the
  // 20 s deadline are left, so the deadline never cuts a committed entry.
  it.each([
    [6_000, 2],
    [6_001, 1],
  ])(
    'starts a resume retry only while the whole entry fits (first failure at %i ms: %i attempts)',
    async (failAtMs, attempts) => {
      mocks.resume.mockImplementationOnce(appGivesUpAfter(failAtMs)).mockResolvedValueOnce({});

      await settleEntry();
      expect(mocks.resume).toHaveBeenCalledTimes(attempts);
    },
  );

  it.each([
    [6_000, 2],
    [6_001, 1],
  ])(
    'starts an admission retry only while the whole entry fits (first failure at %i ms: %i attempts)',
    async (failAtMs, attempts) => {
      mocks.resume.mockRejectedValue(new ProRoomApiError('SESSION_REQUIRED', 401));
      mocks.showDialog.mockResolvedValue({ action: 'ok', inputValue: '12345678' });
      mocks.join.mockImplementationOnce(appGivesUpAfter(failAtMs)).mockResolvedValueOnce({});

      await settleEntry();
      expect(mocks.join).toHaveBeenCalledTimes(attempts);
    },
  );

  it('lets a bootstrap read retry while one request still fits', async () => {
    // A read is one request: 13 s + 2 s + 5 s still fits the 20 s deadline.
    mocks.bootstrap.mockImplementationOnce(appGivesUpAfter(13_000));

    await expect(settleEntry()).resolves.toBe(true);
    expect(mocks.bootstrap).toHaveBeenCalledTimes(2);
  });

  it('keeps its copy of the App wait for the PRO room Worker equal to the App Worker value', () => {
    const declared = (path: string): number[] =>
      [
        ...readFileSync(resolve(path), 'utf8').matchAll(
          /\bconst PRO_ROOM_SERVICE_RESPONSE_TIMEOUT_MS = ([\d_]+);/gu,
        ),
      ].map((match) => Number(match[1]!.replaceAll('_', '')));
    const home = declared('cloudflare/app-worker.ts');
    expect(home).toHaveLength(1);
    expect(declared('src/pro-room/setup-flow.ts')).toEqual(home);
  });
});

/**
 * The entry retry through the real session controller: a cookie resume whose
 * entry request the App gives up on twice at its 5 s wait (owner decision
 * 2026-12-01, the conditions of the 2026-11-27 event). The second retry would
 * start with less of the 20 s deadline left than a whole entry needs, so it is
 * not started: the entry deadline never cuts an attempt after its presence
 * entry committed, which would send the fenced close and revoke the cookie
 * session.
 */
describe('PRO entry retry through the session controller', () => {
  const PRESENCE = 'presence_0000000009';

  function enteredSnapshot(): ProRoomSnapshot {
    const capabilities = [...capabilitiesForProRoomRole('owner')];
    return proSnapshot({
      roomCode: ROOM_CODE,
      status: 'active',
      runtime: 'awake',
      revision: 7,
      playlistRevision: 0,
      effectsRevision: 0,
      queueModeRevision: 0,
      playlist: [],
      currentQueueItemId: null,
      playback: {
        coordinatorEpoch: 1,
        revision: 0,
        state: 'idle',
        queueItemId: null,
        positionSeconds: 0,
        youtubeVideoId: null,
        youtubeSubIndex: null,
        updatedAtMs: 1,
      },
      presence: {
        coordinatorEpoch: 1,
        revision: 1,
        participants: [
          {
            participantId: 'participant_00001',
            memberId: 'member_0000000001',
            memberDisplayNumber: 0,
            isAuthenticated: true,
            displayName: 'Owner',
            devicePlatform: 'other',
            role: 'owner',
            capabilities,
            joinedAtMs: 1,
          },
        ],
      },
      quota: {
        limitBytes: PRO_ROOM_QUOTA_BYTES,
        perAssetLimitBytes: PRO_ROOM_MAX_ASSET_BYTES,
        usedBytes: 0,
        reservedBytes: 0,
      },
      viewer: {
        memberId: 'member_0000000001',
        memberDisplayNumber: 0,
        isAuthenticated: true,
        participantId: 'participant_00001',
        presenceIncarnationId: PRESENCE,
        displayName: 'Owner',
        role: 'owner',
        capabilities,
      },
      administrators: [
        {
          memberId: 'member_0000000001',
          memberDisplayNumber: 0,
          isAuthenticated: true,
          displayName: 'Owner',
          role: 'owner',
          permissions: {
            'media.add': true,
            'playback.control': true,
            'members.kick': true,
            'chat.notice': true,
          },
          inheritedPermissions: ['media.add', 'playback.control', 'members.kick', 'chat.notice'],
          onlineDeviceCount: 1,
        },
      ],
    });
  }

  function access(): ProRoomSignalingAccess {
    return {
      ticket: `v1.${'a'.repeat(32)}.${'B'.repeat(43)}` as ProRoomSignalingAccess['ticket'],
      expiresAtMs: Date.now() + 60_000,
      role: 'member',
      coordinatorEpoch: 1,
      presenceIncarnationId: PRESENCE,
      ticketSequence: 1,
      pendingPlaybackTransition: null,
    };
  }

  /** Resolve after `ms`, or reject when the entry deadline aborts the request. */
  function answerAfter<T>(ms: number, signal: AbortSignal | undefined, answer: () => T) {
    return new Promise<T>((resolveAnswer, reject) => {
      const timer = globalThis.setTimeout(() => {
        try {
          resolveAnswer(answer());
        } catch (error) {
          reject(error);
        }
      }, ms);
      signal?.addEventListener(
        'abort',
        () => {
          globalThis.clearTimeout(timer);
          reject(new ProRoomApiError('ABORTED'));
        },
        { once: true },
      );
    });
  }

  beforeEach(() => {
    vi.useFakeTimers();
    // 0.45 draws a 1.9 s wait before each retry.
    vi.spyOn(Math, 'random').mockReturnValue(0.45);
    mocks.bootstrap.mockReset().mockResolvedValue({ roomCode: ROOM_CODE, status: 'pin_required' });
  });

  it('starts no resume retry that the entry deadline could cut after its entry committed', async () => {
    const startedAt = Date.now();
    const entryStarts: number[] = [];
    // The App gives up at 5.1 s on the first two entries; a third would commit
    // after 4 s and then wait 3 s for its ticket.
    const entryAnswerMs = [5_100, 5_100, 4_000];
    const api = {
      enterPresence: vi.fn<ProRoomSessionApiForTests['enterPresence']>((_code, options = {}) => {
        const attempt = entryStarts.push(Date.now() - startedAt) - 1;
        return answerAfter(entryAnswerMs[attempt] ?? 4_000, options.signal, () => {
          if (attempt < 2) throw new ProRoomApiError('PRO_ROOM_API_UNAVAILABLE', 502);
          return enteredSnapshot();
        });
      }),
      createSignalingTicket: vi.fn<ProRoomSessionApiForTests['createSignalingTicket']>(
        (_code, signal) => answerAfter(3_000, signal, access),
      ),
      closeSessionFenced: vi.fn<ProRoomSessionApiForTests['closeSessionFenced']>(
        async () => undefined,
      ),
    };
    const transport = {
      connect: vi.fn(async () => undefined),
      reconfigure: vi.fn(async () => undefined),
      disconnect: vi.fn(),
    } satisfies ProRoomTransportBridge;
    const controller = new ProRoomSessionController(
      api as unknown as ProRoomSessionApiForTests,
      transport,
      { snapshot: vi.fn(), authority: vi.fn(), cleared: vi.fn() },
    );
    mocks.resume
      .mockReset()
      .mockImplementation((code: string, options) =>
        controller.resume(code, options as { signal?: AbortSignal }),
      );

    const failure = await settleEntry();

    // The first retry starts at 7 s with 13 s left; the second would start
    // at 14 s with 6 s left, less than a whole entry needs.
    expect(entryStarts).toEqual([0, 7_000]);
    expect(failure).toMatchObject({ code: 'PRO_ROOM_API_UNAVAILABLE', status: 502 });
    expect(api.createSignalingTicket).not.toHaveBeenCalled();
    expect(api.closeSessionFenced).not.toHaveBeenCalled();
    expect(controller.snapshot).toBeNull();
  });
});

/**
 * Forced update (train 9.0.14): a PRO entry refused below the App build floor
 * (426 APP_UPDATE_REQUIRED from bootstrap, sessions or presence/enter) opens
 * the forced update dialog through the port, never the claim-failed or
 * connection error, and keeps a one-time claim for that dialog's reload. The
 * update machine here is the real one in a jsdom page without service-worker
 * support, so its early handler presents (src/sw-register.ts).
 */
describe('PRO entry below the App build floor', () => {
  const refusal = () => new ProRoomApiError('APP_UPDATE_REQUIRED', 426, null, null, 786);
  const isForcedDialog = (options: unknown) =>
    (options as { title?: unknown; closeOnBack?: unknown }).title === 'dialog.sw_update_title' &&
    (options as { closeOnBack?: unknown }).closeOnBack === false;

  beforeEach(async () => {
    // A guest on this room's /CODE start screen, before the room is entered.
    mocks.getState.mockImplementation((key: string) => {
      if (key === 'setup.sessionStarted') return false;
      if (key === 'network.appRole') return 'guest';
      if (key === 'network.lastJoinCode') return ROOM_CODE;
      if (key === 'room.context') return { kind: 'standard', roomId: null };
      if (key === 'demo.active' || key === 'demo.loading') return false;
      return 'Peer 1';
    });
    // Dialogs stay open unless a row answers them.
    mocks.showDialog.mockImplementation(() => new Promise(() => undefined));
    // A fresh update machine (and forced latch) for each row.
    const { registerServiceWorker } = await import('../../sw-register.ts');
    registerServiceWorker();
  });

  it('opens the forced dialog for a refused bootstrap and returns to /CODE on Apply', async () => {
    const sinks = stubNavigationSinks();
    mocks.bootstrap.mockRejectedValue(refusal());
    mocks.showDialog.mockImplementationOnce(async () => ({ action: 'ok' }));

    await expect(enterProRoomFromSetup(ROOM_CODE)).resolves.toBe('reload-required');

    expect(mocks.showDialog).toHaveBeenCalledOnce();
    expect(isForcedDialog(mocks.showDialog.mock.calls[0]?.[0])).toBe(true);
    await vi.waitFor(() =>
      expect(sinks.calls.map((call) => `${call.op} ${call.url}`)).toEqual([`href /${ROOM_CODE}`]),
    );
  });

  it.each([
    {
      name: 'a cookie resume (presence/enter)',
      arrange: () => {
        mocks.bootstrap.mockResolvedValue({ roomCode: ROOM_CODE, status: 'pin_required' });
        mocks.resume.mockRejectedValue(refusal());
      },
    },
    {
      name: 'an admission (sessions)',
      arrange: () => {
        mocks.bootstrap.mockResolvedValue({ roomCode: ROOM_CODE, status: 'open' });
        mocks.resume.mockRejectedValue(new ProRoomApiError('SESSION_REQUIRED', 401));
        mocks.probeJoin.mockRejectedValue(refusal());
      },
    },
  ])('opens the forced dialog for a refused $name', async ({ arrange }) => {
    arrange();
    await expect(enterProRoomFromSetup(ROOM_CODE)).resolves.toBe('reload-required');
    expect(mocks.showDialog).toHaveBeenCalledOnce();
    expect(isForcedDialog(mocks.showDialog.mock.calls[0]?.[0])).toBe(true);
  });

  it('shows the ordinary connection failure when the loop guard declines (one forced apply per lineage)', async () => {
    // This page already applied a forced update for this build and floor.
    sessionStorage.setItem('mxqr-forced-apply', '0:786');
    mocks.bootstrap.mockRejectedValue(refusal());

    const entering = enterProRoomFromSetup(ROOM_CODE);
    await expect(entering).rejects.toMatchObject({ code: 'APP_UPDATE_REQUIRED' });
    const error = await entering.catch((reason: unknown) => reason);
    expect(describeProRoomJoinFailure(error)).toBe('pro.connect_failed');
    expect(mocks.showDialog).not.toHaveBeenCalled();
  });

  it('opens the forced dialog for a refused claim link instead of the claim-failed dialog, and keeps the claim for its reload', async () => {
    mocks.takeClaims.mockReturnValue({
      activationClaimToken: CLAIM,
      activationClaimPresent: true,
      ownerRecoveryClaimToken: null,
      ownerRecoveryClaimPresent: false,
      ownerTransferClaimToken: null,
      ownerTransferClaimPresent: false,
    });
    mocks.bootstrap.mockRejectedValue(refusal());
    const prepare = vi.fn(() => vi.fn());
    registerPendingClaimReloadPreparation(prepare);
    const sinks = stubNavigationSinks();
    mocks.showDialog.mockImplementationOnce(async () => ({ action: 'ok' }));

    await expect(enterProRoomFromSetup(ROOM_CODE)).resolves.toBe('reload-required');

    expect(mocks.showDialog).toHaveBeenCalledOnce();
    expect(isForcedDialog(mocks.showDialog.mock.calls[0]?.[0])).toBe(true);
    // The page is already on /CODE: Apply reloads it in place, and the claim
    // fence restores the retained claim for that reload.
    await vi.waitFor(() => expect(sinks.reload).toHaveBeenCalledOnce());
    expect(prepare).toHaveBeenCalledOnce();
    expect(sinks.calls.map((call) => call.op)).toEqual(['reload']);
  });

  it('rethrows a refused claim link when the loop guard declines, without the claim-failed dialog', async () => {
    sessionStorage.setItem('mxqr-forced-apply', '0:786');
    mocks.takeClaims.mockReturnValue({
      activationClaimToken: CLAIM,
      activationClaimPresent: true,
      ownerRecoveryClaimToken: null,
      ownerRecoveryClaimPresent: false,
      ownerTransferClaimToken: null,
      ownerTransferClaimPresent: false,
    });
    mocks.bootstrap.mockRejectedValue(refusal());

    await expect(enterProRoomFromSetup(ROOM_CODE)).rejects.toMatchObject({
      code: 'APP_UPDATE_REQUIRED',
    });
    expect(mocks.showDialog).not.toHaveBeenCalled();
  });

  // Offline room guidance: a refusal is a server answer, so the forced update
  // stays first and the network is never named for it.
  describe('with no network', () => {
    beforeEach(() => setOnline(false));
    afterEach(() => {
      Reflect.deleteProperty(navigator, 'onLine');
    });

    it('opens the forced dialog for a refused bootstrap', async () => {
      mocks.bootstrap.mockRejectedValue(refusal());

      await expect(enterProRoomFromSetup(ROOM_CODE)).resolves.toBe('reload-required');

      expect(mocks.showDialog).toHaveBeenCalledOnce();
      expect(isForcedDialog(mocks.showDialog.mock.calls[0]?.[0])).toBe(true);
    });

    it('opens the forced dialog for a refused admission', async () => {
      mocks.bootstrap.mockResolvedValue({ roomCode: ROOM_CODE, status: 'open' });
      mocks.resume.mockRejectedValue(new ProRoomApiError('SESSION_REQUIRED', 401));
      mocks.probeJoin.mockRejectedValue(refusal());

      await expect(enterProRoomFromSetup(ROOM_CODE)).resolves.toBe('reload-required');

      expect(mocks.showDialog).toHaveBeenCalledOnce();
      expect(isForcedDialog(mocks.showDialog.mock.calls[0]?.[0])).toBe(true);
    });

    it('shows the ordinary connection failure when the loop guard declines', async () => {
      sessionStorage.setItem('mxqr-forced-apply', '0:786');
      mocks.bootstrap.mockRejectedValue(refusal());

      const error = await enterProRoomFromSetup(ROOM_CODE).catch((reason: unknown) => reason);

      expect(error).toMatchObject({ code: 'APP_UPDATE_REQUIRED' });
      expect(describeProRoomJoinFailure(error)).toBe('pro.connect_failed');
      expect(mocks.showDialog).not.toHaveBeenCalled();
    });
  });
});
