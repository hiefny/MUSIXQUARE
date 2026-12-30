/**
 * @vitest-environment jsdom
 */
import { readFile } from 'node:fs/promises';
import { parse as parseCss } from 'postcss';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { playUiTouchSoundForPress } from '../../audio/ui-sounds.ts';
import { bus } from '../../core/events.ts';
import { getState, resetState, setState } from '../../core/state.ts';
import { APP_DICTIONARIES } from '../../i18n/catalogs.ts';
import { setLanguageMode, t } from '../../i18n/index.ts';
import { LANGUAGE_OPTIONS } from '../../i18n/locales.ts';
import type { ConnectedPeer, DataConnection, RoomContext } from '../../types/index.ts';
import {
  changeActiveProRoomPin,
  getActiveProRoomAdministrators,
  kickActiveProRoomMember,
  kickActiveProRoomPresence,
  revokeActiveProRoomAdministrator,
  updateActiveProRoomAdministrator,
} from '../../pro-room/runtime.ts';
import { showLoader, showToast } from '../toast.ts';
import { showDialog, type DialogResult } from '../dialog.ts';
import {
  __resetModalStackForTests,
  copyTextToClipboard,
  offerBackToTopWindow,
  whenBackSurfaceSettled,
} from '../dom.ts';
import { initConnect } from '../connect.ts';
import { MATERIAL_ELASTIC_SPINNER_PARTS } from '../material-elastic-spinner.ts';
import { retryPeerSignalingConnection } from '../../network/peer.ts';
import { changeStandardRoomPin } from '../../network/standard-room-pin.ts';
import { restartProRoomTransportRecovery } from '../../pro-room/transport-recovery.ts';
import { setRoomContext } from '../../rooms/authority.ts';
import { __resetAccountStateForTests, applyAccountSession } from '../../account/state.ts';
import { ProRoomApiError } from '../../pro-room/api.ts';
import type { ProRoomAdministrator } from '../../pro-room/contracts.ts';
import { log } from '../../core/log.ts';
import { navigateHome, returnToRoomStart } from '../../core/navigation.ts';

vi.mock('../../core/navigation.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../core/navigation.ts')>()),
  navigateHome: vi.fn(),
  returnToRoomStart: vi.fn(() => true),
}));

vi.mock('../../core/log.ts', () => ({
  log: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

vi.mock('../toast.ts', () => ({
  showToast: vi.fn(),
  showLoader: vi.fn(),
}));

vi.mock('../dialog.ts', () => ({
  showDialog: vi.fn(),
}));

vi.mock('../dom.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../dom.ts')>();
  return {
    ...actual,
    copyTextToClipboard: vi.fn(async () => true),
  };
});

vi.mock('../../audio/ui-sounds.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../audio/ui-sounds.ts')>()),
  playUiTouchSoundForPress: vi.fn(),
}));

vi.mock('../../network/peer.ts', () => ({
  retryPeerSignalingConnection: vi.fn(() => true),
}));

vi.mock('../../pro-room/transport-recovery.ts', () => ({
  restartProRoomTransportRecovery: vi.fn(() => true),
}));

vi.mock('../../network/standard-room-pin.ts', () => ({
  changeStandardRoomPin: vi.fn(),
}));

vi.mock('../../pro-room/runtime.ts', () => ({
  changeActiveProRoomPin: vi.fn(),
  getActiveProRoomAdministrators: vi.fn(() => []),
  kickActiveProRoomMember: vi.fn(),
  kickActiveProRoomPresence: vi.fn(),
  revokeActiveProRoomAdministrator: vi.fn(),
  updateActiveProRoomAdministrator: vi.fn(),
}));

const mockedShowDialog = vi.mocked(showDialog);
const mockedCopyTextToClipboard = vi.mocked(copyTextToClipboard);
const mockedRetryPeerSignalingConnection = vi.mocked(retryPeerSignalingConnection);
const mockedRestartProRoomTransportRecovery = vi.mocked(restartProRoomTransportRecovery);
const mockedChangeActiveProRoomPin = vi.mocked(changeActiveProRoomPin);
const mockedChangeStandardRoomPin = vi.mocked(changeStandardRoomPin);
const mockedGetActiveProRoomAdministrators = vi.mocked(getActiveProRoomAdministrators);
const mockedKickActiveProRoomMember = vi.mocked(kickActiveProRoomMember);
const mockedKickActiveProRoomPresence = vi.mocked(kickActiveProRoomPresence);
const mockedRevokeActiveProRoomAdministrator = vi.mocked(revokeActiveProRoomAdministrator);
const mockedUpdateActiveProRoomAdministrator = vi.mocked(updateActiveProRoomAdministrator);
/**
 * Every rule whose selector list holds exactly `selector` (not a longer
 * selector that merely contains it), with its full selector list and its
 * declarations in source order.
 */
function cssRulesWithSelector(stylesheet: string, selector: string) {
  const rules: { selectors: string[]; declarations: string[] }[] = [];
  parseCss(stylesheet).walkRules((rule) => {
    if (!rule.selectors.includes(selector)) return;
    const declarations: string[] = [];
    rule.each((node) => {
      if (node.type === 'decl') declarations.push(`${node.prop}: ${node.value}`);
    });
    rules.push({ selectors: rule.selectors, declarations });
  });
  return rules;
}

/** The longest substring of `source` that `target` contains and `accept` allows. */
function longestSharedText(
  source: string,
  target: string,
  accept: (text: string) => boolean = () => true,
): string {
  let best = '';
  for (let start = 0; start < source.length; start += 1) {
    for (let end = start + best.length + 1; end <= source.length; end += 1) {
      const text = source.slice(start, end);
      if (!target.includes(text)) break;
      if (accept(text)) best = text;
    }
  }
  return best;
}

/** Resolve literal or locale-refreshing dialog copy as the dialog renders it. */
function renderedDialogText(text: unknown): unknown {
  return typeof text === 'function' ? (text as () => string)() : text;
}

function lastDialogOptions() {
  const options = mockedShowDialog.mock.calls.at(-1)?.[0];
  if (!options || typeof options === 'string') throw new Error('expected dialog options');
  return options;
}

const FULL_ADMIN_PERMISSIONS_FOR_TEST = {
  'media.add': true,
  'playback.control': true,
  'members.kick': true,
  'chat.notice': true,
} as const;

// Korean is a lazy dictionary; once loaded, switching to it is synchronous.
beforeAll(async () => {
  setLanguageMode('ko');
  await vi.dynamicImportSettled();
  setLanguageMode('en');
});

beforeEach(() => {
  __resetAccountStateForTests();
  applyAccountSession({
    configured: true,
    authenticated: true,
    account: { nickname: 'Tester', profileComplete: true },
    statsScope: 's'.repeat(43),
  });
  resetState();
  bus.clear();
  vi.clearAllMocks();
  mockedCopyTextToClipboard.mockResolvedValue(true);
  mockedRetryPeerSignalingConnection.mockReturnValue(true);
  mockedRestartProRoomTransportRecovery.mockReturnValue(true);
  localStorage.clear();
  document.body.innerHTML = `
    <div id="qr-container"></div>
    <div id="desktop-qr-container"></div>
    <div class="section-group room-password-section">
      <span class="section-title" data-i18n="connect.room_password_title"></span>
      <button type="button" class="room-password-toggle" id="room-password-toggle">
        <span class="room-password-toggle-knob"></span>
      </button>
      <button type="button" id="room-password-code" aria-hidden="true" disabled></button>
      <span class="sr-only" id="room-password-status"></span>
      <button type="button" class="room-password-refresh" id="room-password-refresh">
        <svg><path d="refresh"></path></svg>
      </button>
      <div id="room-password-code-row"></div>
    </div>
    <div id="connect-device-title"></div>
    <div id="desktop-device-title"></div>
    <section id="connect-administrator-section" hidden>
      <div id="connect-administrator-title"></div>
      <div id="connect-administrator-list"></div>
    </section>
    <section id="desktop-administrator-section" hidden>
      <div id="desktop-administrator-title"></div>
      <div id="desktop-administrator-list"></div>
    </section>
    <div id="connect-device-list"></div>
    <div id="desktop-device-list"></div>
    <button id="btn-change-nickname"></button>
    <button id="desktop-btn-change-nickname"></button>
    <div id="signaling-recovery-overlay" aria-hidden="true">
      <div
        id="signaling-recovery-dialog"
        role="dialog"
        aria-busy="false"
        data-state="failed"
        tabindex="-1"
      >
        <span id="signaling-recovery-title"></span>
        <div id="signaling-recovery-message"></div>
        <div id="signaling-recovery-actions">
          <button id="btn-signaling-recovery-confirm"></button>
          <button id="btn-signaling-recovery-retry"></button>
        </div>
      </div>
    </div>
    <div id="administrator-permissions-overlay" aria-hidden="true">
      <div
        id="administrator-permissions-dialog"
        aria-busy="false"
        aria-labelledby="administrator-permissions-title"
      >
        <span id="administrator-permissions-title"></span>
        <button data-administrator-permission="media.add" role="switch" aria-checked="false"></button>
        <button data-administrator-permission="playback.control" role="switch" aria-checked="false"></button>
        <button data-administrator-permission="members.kick" role="switch" aria-checked="false"></button>
        <button data-administrator-permission="chat.notice" role="switch" aria-checked="false"></button>
        <button id="btn-administrator-permissions-cancel"></button>
        <button id="btn-administrator-permissions-save"></button>
      </div>
    </div>
  `;
  setLanguageMode('ko');
});

function makeConnection(peer = 'host-1'): DataConnection {
  return { peer, open: true } as DataConnection;
}

async function startHostSessionWithQR(): Promise<HTMLButtonElement> {
  setState('network.appRole', 'host');
  initConnect();
  setState('network.sessionCode', '123456');
  setState('setup.sessionStarted', true);
  await vi.waitFor(() => {
    expect(document.querySelectorAll('.qr-svg + .btn-copy-invite-link')).toHaveLength(2);
  });
  return document.querySelector<HTMLButtonElement>('.btn-copy-invite-link')!;
}

describe('connect signaling health status', () => {
  it.each(['host', 'guest'] as const)(
    'lets an expired %s keep playback until explicit fresh entry',
    async (role) => {
      const button = await startHostSessionWithQR();
      setState('network.appRole', role);
      setState('playback.activity', 'playing');
      const stopMedia = vi.fn();
      bus.on('player:stop-all-media', stopMedia);
      setState('network.signalingHealth', { status: 'expired', attempt: 0, maxAttempts: 5 });
      expect(button.dataset.mode).toBe('expired');
      expect(button.getAttribute('aria-busy')).toBe('false');
      expect(button.textContent).toBe('방 연결이 끝났어요');
      expect(vi.mocked(returnToRoomStart)).not.toHaveBeenCalled();

      button.click();
      expect(document.getElementById('signaling-recovery-dialog')?.dataset.state).toBe('expired');
      expect(document.getElementById('signaling-recovery-message')?.textContent).toContain(
        '현재 재생은 유지돼요',
      );
      expect(document.getElementById('btn-signaling-recovery-retry')?.textContent).toBe(
        '새로 입장',
      );
      document.getElementById('btn-signaling-recovery-confirm')?.click();
      expect(vi.mocked(returnToRoomStart)).not.toHaveBeenCalled();
      expect(stopMedia).not.toHaveBeenCalled();
      expect(getState('playback.activity')).toBe('playing');
      expect(mockedRetryPeerSignalingConnection).not.toHaveBeenCalled();
      expect(mockedCopyTextToClipboard).not.toHaveBeenCalled();

      button.click();
      document.getElementById('btn-signaling-recovery-retry')?.click();
      // Owner decision (2026-10-24): joining again is a reconnect, so a missing
      // host reads error.host_left rather than "check the code".
      expect(vi.mocked(returnToRoomStart)).toHaveBeenCalledExactlyOnceWith(
        '123456',
        expect.objectContaining({ reconnect: true }),
      );
      expect(mockedRetryPeerSignalingConnection).not.toHaveBeenCalled();
    },
  );

  it('turns an open failure dialog into the expiry dialog at the same boundary', async () => {
    const button = await startHostSessionWithQR();
    setState('network.appRole', 'guest');
    setState('network.signalingHealth', { status: 'exhausted', attempt: 0, maxAttempts: 5 });
    mockedRetryPeerSignalingConnection.mockImplementationOnce(() => {
      setState('network.signalingHealth', { status: 'reconnecting', attempt: 1, maxAttempts: 5 });
      return true;
    });
    button.click();
    await vi.waitFor(() => expect(mockedRetryPeerSignalingConnection).toHaveBeenCalledOnce());
    setState('network.signalingHealth', { status: 'exhausted', attempt: 0, maxAttempts: 5 });

    const overlay = document.getElementById('signaling-recovery-overlay')!;
    const dialog = document.getElementById('signaling-recovery-dialog')!;
    const retry = document.getElementById('btn-signaling-recovery-retry')!;
    expect(overlay.classList.contains('show')).toBe(true);
    expect(dialog.dataset.state).toBe('failed');
    expect(retry.textContent).toBe('재시도');

    // Confirmed expiry arrives while the failure dialog is still open. Without
    // the in-place switch the dialog would close, or keep a Retry that can
    // never succeed.
    setState('network.signalingHealth', { status: 'expired', attempt: 0, maxAttempts: 5 });
    expect(overlay.classList.contains('show')).toBe(true);
    expect(dialog.dataset.state).toBe('expired');
    expect(document.getElementById('signaling-recovery-title')?.textContent).toBe(
      '방 연결이 끝났어요',
    );
    expect(retry.textContent).toBe('새로 입장');
    expect(button.dataset.mode).toBe('expired');

    // Owner decision (2026-10-28): Escape behaves exactly like Back, which
    // closes this dialog as its plain close, without a retry. The key used to
    // do nothing here.
    retry.focus();
    const escape = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    retry.dispatchEvent(escape);
    expect(escape.defaultPrevented).toBe(true);
    expect(overlay.classList.contains('show')).toBe(false);
    expect(vi.mocked(returnToRoomStart)).not.toHaveBeenCalled();
    button.click();
    expect(overlay.classList.contains('show')).toBe(true);
    expect(dialog.dataset.state).toBe('expired');

    retry.click();
    expect(mockedRetryPeerSignalingConnection).toHaveBeenCalledOnce();
    expect(vi.mocked(returnToRoomStart)).toHaveBeenCalledExactlyOnceWith(
      '123456',
      expect.objectContaining({ reconnect: true }),
    );
    expect(overlay.classList.contains('show')).toBe(false);
  });

  it('settles an in-flight manual recovery as expired without showing retry failure', async () => {
    const button = await startHostSessionWithQR();
    setState('network.signalingHealth', { status: 'exhausted', attempt: 0, maxAttempts: 5 });
    button.click();
    setState('network.signalingHealth', { status: 'expired', attempt: 0, maxAttempts: 5 });
    await Promise.resolve();
    await Promise.resolve();
    expect(button.dataset.mode).toBe('expired');
    expect(document.getElementById('signaling-recovery-overlay')?.classList.contains('show')).toBe(
      false,
    );
  });

  it.each(['unchanged', 'current-account', 'room-epoch', 'target-account', 'disconnected'])(
    'rechecks person removal after the actual confirmation dialog: %s',
    async (transition) => {
      const actualDialog = await vi.importActual<typeof import('../dialog.ts')>('../dialog.ts');
      mockedShowDialog.mockImplementationOnce(actualDialog.showDialog);
      const page = new DOMParser().parseFromString(
        await readFile('index.html', 'utf8'),
        'text/html',
      );
      document.body.innerHTML = page.body.innerHTML;
      setState('network.appRole', 'host');
      setState('network.myId', 'standard-host-current');
      setState('network.hostConn', null);
      const room: RoomContext = {
        kind: 'standard',
        roomId: '123456',
        role: 'coordinator',
        coordinatorId: 'standard-host-current',
        epoch: 0,
        snapshotRevision: 0,
        capabilities: [],
      };
      setState('room.context', room);
      const requestKick = vi.fn();
      bus.on('network:request-kick-standard-room-member', requestKick);
      initConnect();
      const devices = [
        {
          id: 'standard-host-current',
          label: 'HOST',
          joinOrder: 0,
          status: 'connected',
          isHost: true,
          isOp: true,
          isAuthenticated: false,
        },
        {
          id: 'guest-account-a',
          label: 'Account A',
          joinOrder: 1,
          status: 'connected',
          isHost: false,
          isOp: false,
          memberId: 'account-a',
          memberDisplayNumber: 1,
          isAuthenticated: true,
        },
      ];
      bus.emit('network:device-list-update', devices);
      const targetSelector = '#connect-device-list .device-entry[data-member-id="account-a"]';
      const button = document.querySelector<HTMLButtonElement>(
        `${targetSelector} .btn-kick-device`,
      );
      expect(button).not.toBeNull();
      button!.click();
      expect(document.getElementById('dialog-overlay')!.classList.contains('show')).toBe(true);

      if (transition === 'current-account') {
        // Verified room-identity updates the physical host before its next directory projection.
        setState('network.myMemberId', 'account-a');
        setState('network.myMemberAuthenticated', true);
        bus.emit(
          'network:device-list-update',
          devices.map((device) =>
            device.isHost
              ? {
                  ...device,
                  label: 'Account A',
                  memberId: 'account-a',
                  memberDisplayNumber: 1,
                  isAuthenticated: true,
                }
              : device,
          ),
        );
        const entry = document.querySelector(targetSelector)!;
        expect(entry.querySelector('.device-row')!.classList.contains('is-current-member')).toBe(
          true,
        );
        expect(entry.querySelector('.btn-kick-device')).toBeNull();
      } else if (transition === 'room-epoch') {
        setState('room.context', { ...room, epoch: 1 });
      } else if (transition === 'target-account' || transition === 'disconnected') {
        bus.emit(
          'network:device-list-update',
          devices.map((device) =>
            device.isHost
              ? device
              : {
                  ...device,
                  ...(transition === 'target-account'
                    ? { memberId: 'account-b' }
                    : { status: 'disconnected' }),
                },
          ),
        );
      }
      document.getElementById('btn-dialog-ok')!.click();
      await Promise.resolve();
      await Promise.resolve();
      if (transition === 'unchanged') {
        expect(requestKick).toHaveBeenCalledExactlyOnceWith({ memberId: 'account-a' });
      } else {
        expect(requestKick).not.toHaveBeenCalled();
      }
    },
  );

  it('keeps a shared Material Elastic spinner in generated recovery buttons', async () => {
    const button = await startHostSessionWithQR();
    const spinner = button.querySelector<HTMLElement>(
      '.signaling-recovery-spinner.material-elastic-spinner',
    );

    expect(spinner).not.toBeNull();
    expect(spinner?.getAttribute('aria-hidden')).toBe('true');
    // The shared loader's turning parts (src/ui/material-elastic-spinner.ts).
    expect(spinner?.innerHTML).toBe(
      new DOMParser().parseFromString(`<span>${MATERIAL_ELASTIC_SPINNER_PARTS}</span>`, 'text/html')
        .body.firstElementChild?.innerHTML,
    );
    expect(spinner?.querySelector('circle')).toBeNull();
    expect(button.querySelector('span[data-i18n]')?.textContent).toBe('초대 링크 복사하기');
  });

  it('does not render a persistent server-health indicator in the QR area', async () => {
    await startHostSessionWithQR();

    expect(document.querySelector('.signaling-health-status')).toBeNull();
    expect(document.querySelector('.signaling-health-indicator')).toBeNull();
    expect(document.querySelector('.signaling-health-message')).toBeNull();
  });

  it('maps automatic reconnecting to the unavailable invite action and recovered back to copy', async () => {
    const firstButton = await startHostSessionWithQR();

    setState('network.signalingHealth', {
      status: 'reconnecting',
      attempt: 2,
      maxAttempts: 5,
    });

    const buttons = document.querySelectorAll<HTMLButtonElement>('.btn-copy-invite-link');
    expect(buttons).toHaveLength(2);
    for (const button of buttons) {
      expect(button.dataset.mode).toBe('recovering');
      expect(button.disabled).toBe(false);
      expect(button.getAttribute('aria-disabled')).toBe('true');
      expect(button.getAttribute('aria-busy')).toBe('true');
      expect(button.getAttribute('aria-live')).toBe('polite');
      expect(button.getAttribute('aria-atomic')).toBe('true');
      expect(button.getAttribute('aria-label')).toBe('다시 연결 중…');
      expect(button.textContent).toBe('다시 연결 중…');
    }
    firstButton.click();
    expect(mockedCopyTextToClipboard).not.toHaveBeenCalled();
    expect(mockedRetryPeerSignalingConnection).not.toHaveBeenCalled();

    setState('network.signalingHealth', {
      status: 'recovered',
      attempt: 0,
      maxAttempts: 5,
    });

    for (const button of buttons) {
      expect(button.dataset.mode).toBe('copy');
      expect(button.getAttribute('aria-disabled')).toBe('false');
      expect(button.getAttribute('aria-busy')).toBe('false');
      expect(button.getAttribute('aria-label')).toBe('초대 링크 복사하기');
      expect(button.textContent).toBe('초대 링크 복사하기');
    }
  });

  it('replaces both invite buttons with one recovery action after exhaustion', async () => {
    await startHostSessionWithQR();
    setState('network.signalingHealth', {
      status: 'exhausted',
      attempt: 0,
      maxAttempts: 5,
    });

    bus.emit('ui:connect-tab-opened');
    await vi.waitFor(() => {
      const regenerated = document.querySelectorAll<HTMLButtonElement>('.btn-copy-invite-link');
      expect(regenerated).toHaveLength(2);
      for (const button of regenerated) expect(button.dataset.mode).toBe('recover');
    });
    const buttons = document.querySelectorAll<HTMLButtonElement>('.btn-copy-invite-link');
    expect(buttons).toHaveLength(2);
    for (const button of buttons) {
      expect(button.previousElementSibling?.classList.contains('qr-svg')).toBe(true);
      expect(button.dataset.mode).toBe('recover');
      expect(button.disabled).toBe(false);
      expect(button.getAttribute('aria-disabled')).toBe('false');
      expect(button.textContent).toBe('다시 연결');
    }
  });

  it('uses only the invite action and dedicated recovery dialog shell', async () => {
    const [stylesheet, markup, domSource] = await Promise.all([
      readFile('css/style.css', 'utf8'),
      readFile('index.html', 'utf8'),
      readFile('src/ui/dom.ts', 'utf8'),
    ]);
    const qrContainerRules = stylesheet.match(/\.qr-container\s*\{([^}]*)\}/)?.[1] ?? '';
    const inviteButtonRules = stylesheet.match(/\.btn-copy-invite-link\s*\{([^}]*)\}/)?.[1] ?? '';
    const recoveryButtonRules =
      stylesheet.match(
        /\.btn-copy-invite-link\[data-mode='recover'\],\s*\.btn-copy-invite-link\[data-mode='recovering'\]\s*\{([^}]*)\}/,
      )?.[1] ?? '';
    const recoveringIconRules =
      stylesheet.match(
        /\.btn-copy-invite-link\[data-mode='recovering'\] > svg\s*\{([^}]*)\}/,
      )?.[1] ?? '';
    const recoveringSpinnerRules =
      stylesheet.match(/\.signaling-recovery-spinner\s*\{([^}]*)\}/)?.[1] ?? '';
    const activeRecoveringSpinnerRules =
      stylesheet.match(
        /\.btn-copy-invite-link\[data-mode='recovering'\] \.signaling-recovery-spinner\s*\{([^}]*)\}/,
      )?.[1] ?? '';

    expect(qrContainerRules).toContain('gap: 12px');
    expect(inviteButtonRules).toContain('margin: 0');
    expect(inviteButtonRules).toContain('border: none');
    expect(recoveryButtonRules).toContain('border: none');
    expect(recoveryButtonRules).toContain('background: var(--warning-tint)');
    expect(stylesheet).toContain('--warning-tint: rgba(245, 158, 11, 0.08);');
    expect(recoveryButtonRules).toContain('color: var(--warning-foreground)');
    expect(recoveryButtonRules).toContain('box-shadow: none');
    expect(stylesheet).not.toContain('.signaling-health-status');
    expect(stylesheet).not.toContain('.signaling-health-indicator');
    expect(stylesheet).not.toContain('.signaling-health-message');
    expect(stylesheet).not.toContain('@keyframes signaling-health-pulse');
    expect(recoveringIconRules).toContain('display: none');
    expect(recoveringIconRules).not.toContain('animation:');
    expect(recoveringSpinnerRules).toContain('--material-elastic-size: 20px');
    expect(recoveringSpinnerRules).toContain('display: none');
    expect(activeRecoveringSpinnerRules).toContain('display: block');
    expect(stylesheet).not.toContain(".btn-copy-invite-link[data-mode='recovering']::before");
    expect(stylesheet).toContain('@keyframes material-elastic-arc');
    expect(markup).toContain('id="signaling-recovery-overlay"');
    expect(markup).toContain('aria-labelledby="signaling-recovery-title"');
    expect(markup).not.toContain('signaling-recovery-visual');
    expect(domSource).toContain("{ id: 'signaling-recovery-overlay', cls: 'show'");
    expect(stylesheet).not.toContain(".signaling-recovery-dialog[data-state='retrying']");
    expect(stylesheet).not.toContain('.signaling-recovery-header');
    // Copy and expired links share the same neutral surface in both themes.
    const sheet = parseCss(stylesheet);
    for (const mode of ['copy', 'expired']) {
      const button = document.createElement('button');
      button.className = 'btn-copy-invite-link';
      button.dataset.mode = mode;
      button.dataset.testState = 'true';
      for (const [state, token] of [
        ['hover', '--surface-2-hover'],
        ['active', '--surface-2-press'],
      ] as const) {
        const backgrounds = new Set<string>();
        sheet.walkRules((rule) => {
          for (const selector of rule.selectors) {
            if (!selector.includes('.btn-copy-invite-link') || !selector.includes(':' + state))
              continue;
            const subject = selector.slice(selector.indexOf('.btn-copy-invite-link'));
            if (!button.matches(subject.replace(':' + state, '[data-test-state]'))) continue;
            if (state === 'hover')
              expect(selector).toMatch(/^:where\(html\[data-hover-pointer\]\)/u);
            rule.walkDecls('background', (decl) => {
              backgrounds.add(decl.value);
            });
          }
        });
        expect([...backgrounds], mode + ' ' + state).toEqual([`var(${token})`]);
      }
    }
  });

  it('caps the recovery dialog like the generic dialog so short screens scroll to its actions', async () => {
    const stylesheet = await readFile('css/style.css', 'utf8');
    // The expiry copy outgrows a 568x320 landscape phone in el, ml, ru and ta;
    // e2e/dialog-locale-layout.test.ts checks the real layout.
    const cap = cssRulesWithSelector(stylesheet, '#signaling-recovery-overlay .dialog');
    expect(cap).toHaveLength(1);
    expect(cap[0]!.selectors).toContain('#dialog-overlay .dialog');
    // The padded overlay ends above mobile navigation, so viewport height
    // would let the actions extend past its actual available space.
    expect(cap[0]!.declarations).toEqual(['max-height: 100%', 'overflow-y: auto']);
    const children = cssRulesWithSelector(stylesheet, '#signaling-recovery-overlay .dialog > *');
    expect(children).toHaveLength(1);
    expect(children[0]!.selectors).toContain('#dialog-overlay .dialog > *');
    expect(children[0]!.declarations).toEqual(['flex-shrink: 0']);
  });

  // The 9.0.5 expiry detail (owner decision 2026-10-24) ends, in every locale,
  // on "<current playback continues>. <Joining again> + that locale's own
  // dialog.return_home_detail wording + <and playback stops>". Check that
  // construction so no locale silently drops the join-again warning.
  it.each(Object.keys(APP_DICTIONARIES))(
    'keeps the join-again disconnect and playback-stop warning in the %s expiry detail',
    (code) => {
      const dictionary = APP_DICTIONARIES[code as keyof typeof APP_DICTIONARIES] as Record<
        string,
        string
      >;
      const htmlLang = LANGUAGE_OPTIONS.find((locale) => locale.code === code)!.htmlLang;
      const fold = (text: string) => text.normalize('NFC').toLocaleLowerCase(htmlLang);
      const disconnect = fold(dictionary['dialog.return_home_detail']!).replace(/[\s\p{P}]+$/u, '');
      const warning = fold(dictionary['connect.signaling_expired_detail']!.split('\n').at(-1)!);

      // The last line reuses the return-home wording, allowing the small
      // changes one sentence needs (en "disconnects you", the inverted subject
      // in de, nb and sv, the ko connective ending): its shared runs of four or
      // more characters cover at least 60% of it.
      let unmatched = disconnect;
      let remaining = warning;
      let covered = 0;
      for (
        let run = longestSharedText(unmatched, remaining);
        run.trim().length >= 4;
        run = longestSharedText(unmatched, remaining)
      ) {
        covered += run.length;
        unmatched = unmatched.replace(run, '\u0000');
        remaining = remaining.replace(run, '\u0001');
      }
      expect(covered / disconnect.length).toBeGreaterThanOrEqual(0.6);

      // After that wording the sentence goes on to stop playback: it names
      // again the playback the line opened with ("Current playback continues").
      const core = longestSharedText(disconnect, warning);
      const at = warning.indexOf(core);
      const playback = longestSharedText(
        warning.slice(0, at),
        warning.slice(at + core.length),
        (text) =>
          /^\p{L}(?:[\p{L}\p{M}\s]*[\p{L}\p{M}])?$/u.test(text) && !disconnect.includes(text),
      );
      expect([...playback].length).toBeGreaterThanOrEqual(2);
    },
  );

  it('opens the requested failure dialog only after a manual recovery fails', async () => {
    const button = await startHostSessionWithQR();
    setState('network.signalingHealth', {
      status: 'exhausted',
      attempt: 0,
      maxAttempts: 5,
    });
    mockedRetryPeerSignalingConnection.mockImplementationOnce(() => {
      setState('network.signalingHealth', {
        status: 'reconnecting',
        attempt: 1,
        maxAttempts: 5,
      });
      return true;
    });

    button.focus();
    button.click();
    // Re-rendering while the dynamic import is still pending must not treat
    // the inherited exhausted state as the result of the new retry.
    setState('network.signalingHealth', {
      status: 'exhausted',
      attempt: 0,
      maxAttempts: 5,
    });
    expect(document.activeElement).toBe(button);
    expect(document.getElementById('signaling-recovery-overlay')?.classList.contains('show')).toBe(
      false,
    );
    await vi.waitFor(() => expect(mockedRetryPeerSignalingConnection).toHaveBeenCalledOnce());
    expect(mockedCopyTextToClipboard).not.toHaveBeenCalled();
    expect(button.dataset.mode).toBe('recovering');
    expect(button.disabled).toBe(false);
    expect(button.getAttribute('aria-disabled')).toBe('true');
    expect(button.getAttribute('aria-busy')).toBe('true');
    expect(document.getElementById('signaling-recovery-overlay')?.classList.contains('show')).toBe(
      false,
    );

    setState('network.signalingHealth', {
      status: 'exhausted',
      attempt: 0,
      maxAttempts: 5,
    });

    const overlay = document.getElementById('signaling-recovery-overlay')!;
    expect(overlay.classList.contains('show')).toBe(true);
    expect(overlay.getAttribute('aria-hidden')).toBe('false');
    expect(document.getElementById('signaling-recovery-dialog')?.dataset.state).toBe('failed');
    expect(document.getElementById('signaling-recovery-title')?.textContent).toBe('연결 복구 실패');
    expect(document.getElementById('signaling-recovery-message')?.textContent).toBe(
      '연결 서버가 응답하지 않아요.\n새 참여자를 초대할 수 없어요.',
    );
    expect(document.getElementById('btn-signaling-recovery-confirm')?.textContent).toBe('확인');
    expect(document.getElementById('btn-signaling-recovery-retry')?.textContent).toBe('재시도');

    document.getElementById('btn-signaling-recovery-confirm')?.click();
    expect(overlay.classList.contains('show')).toBe(false);
    expect(document.activeElement).toBe(button);
    expect(getState('network.sessionCode')).toBe('123456');
    expect(getState('setup.sessionStarted')).toBe(true);
    expect(getState('network.signalingHealth').status).toBe('exhausted');
  });

  it('tells a host on the invite screen once when every attempt failed, and closes on recovery', async () => {
    await startHostSessionWithQR();
    setState('setup.sessionStarted', false);
    const overlay = document.getElementById('signaling-recovery-overlay')!;
    const publish = (status: 'reconnecting' | 'exhausted' | 'recovered') =>
      setState('network.signalingHealth', {
        status,
        attempt: status === 'reconnecting' ? 1 : 0,
        maxAttempts: 5,
      });

    publish('reconnecting');
    expect(overlay.classList.contains('show')).toBe(false);
    publish('exhausted');
    expect(overlay.classList.contains('show')).toBe(true);
    expect(document.getElementById('signaling-recovery-title')?.textContent).toBe('연결 복구 실패');

    // Dismissed, it stays closed while the same outage goes on.
    document.getElementById('btn-signaling-recovery-confirm')?.click();
    publish('exhausted');
    bus.emit('i18n:changed', 'ko');
    expect(overlay.classList.contains('show')).toBe(false);

    // A retry that fails tells again, and the recovery closes that dialog.
    publish('reconnecting');
    publish('exhausted');
    expect(overlay.classList.contains('show')).toBe(true);
    mockedRetryPeerSignalingConnection.mockImplementationOnce(() => {
      publish('reconnecting');
      return true;
    });
    document.getElementById('btn-signaling-recovery-retry')?.click();
    await vi.waitFor(() => expect(mockedRetryPeerSignalingConnection).toHaveBeenCalledOnce());
    expect(overlay.classList.contains('show')).toBe(false);
    publish('exhausted');
    expect(overlay.classList.contains('show')).toBe(true);
    publish('recovered');
    expect(overlay.classList.contains('show')).toBe(false);
    expect(getState('network.sessionCode')).toBe('123456');
  });

  it('keeps a focused in-flight recovery trigger while its QR is drawn again', async () => {
    const originalButton = await startHostSessionWithQR();
    setState('network.signalingHealth', {
      status: 'exhausted',
      attempt: 0,
      maxAttempts: 5,
    });
    mockedRetryPeerSignalingConnection.mockImplementationOnce(() => {
      setState('network.signalingHealth', {
        status: 'reconnecting',
        attempt: 1,
        maxAttempts: 5,
      });
      return true;
    });

    originalButton.focus();
    originalButton.click();
    await vi.waitFor(() => expect(mockedRetryPeerSignalingConnection).toHaveBeenCalledOnce());

    const area = originalButton.parentElement!;
    area.querySelector('.qr-svg')!.remove();
    bus.emit('ui:connect-tab-opened');
    expect(document.activeElement).toBe(originalButton);
    await vi.waitFor(() => expect(area.querySelector('.qr-svg')).not.toBeNull());
    expect(area.querySelectorAll('.btn-copy-invite-link')).toHaveLength(1);
    expect(document.activeElement).toBe(originalButton);
    expect(originalButton.getAttribute('aria-disabled')).toBe('true');
  });

  it('fades the QR and code only on the host whose room nobody new can join', async () => {
    await startHostSessionWithQR();
    const paused = () => document.documentElement.classList.contains('room-invites-paused');
    expect(paused()).toBe(false);

    setState('network.signalingHealth', { status: 'exhausted', attempt: 0, maxAttempts: 5 });
    expect(paused()).toBe(true);

    // A guest's own lost link says nothing about the room.
    setState('network.appRole', 'guest');
    expect(paused()).toBe(false);

    setState('network.appRole', 'host');
    expect(paused()).toBe(true);
    setState('network.signalingHealth', { status: 'recovered', attempt: 0, maxAttempts: 5 });
    expect(paused()).toBe(false);
  });

  it('keeps the same recovery action available to a PRO room member', async () => {
    setState('network.appRole', 'guest');
    setState('room.context', {
      kind: 'pro',
      roomId: '123456',
      role: 'member',
      coordinatorId: null,
      epoch: 1,
      snapshotRevision: 1,
      capabilities: [],
    });
    initConnect();
    setState('network.sessionCode', '123456');
    setState('setup.sessionStarted', true);
    await vi.waitFor(() => {
      expect(document.querySelectorAll('.btn-copy-invite-link')).toHaveLength(2);
    });
    setState('network.signalingHealth', {
      status: 'exhausted',
      attempt: 0,
      maxAttempts: 5,
    });
    mockedRestartProRoomTransportRecovery.mockImplementationOnce(() => {
      setState('network.signalingHealth', {
        status: 'reconnecting',
        attempt: 1,
        maxAttempts: 5,
      });
      return true;
    });

    document.querySelector<HTMLButtonElement>('.btn-copy-invite-link')?.click();
    await vi.waitFor(() => expect(mockedRestartProRoomTransportRecovery).toHaveBeenCalledOnce());
    expect(mockedRetryPeerSignalingConnection).not.toHaveBeenCalled();

    const currentRoom = getState('room.context');
    setState('room.context', {
      ...currentRoom,
      epoch: currentRoom.epoch + 1,
      snapshotRevision: currentRoom.snapshotRevision + 1,
    });
    expect(document.querySelector<HTMLButtonElement>('.btn-copy-invite-link')?.dataset.mode).toBe(
      'recovering',
    );

    setState('network.signalingHealth', {
      status: 'exhausted',
      attempt: 0,
      maxAttempts: 5,
    });
    expect(document.getElementById('signaling-recovery-overlay')?.classList.contains('show')).toBe(
      true,
    );
    // Not the host's words: this member's own device lost its way.
    expect(document.getElementById('signaling-recovery-message')?.textContent).toBe(
      '연결 서버가 응답하지 않아요.\n인터넷 연결을 확인해 주세요.',
    );
  });

  it('names maintenance in the failure window of a PRO room, not this device', async () => {
    const { markProRoomTransportRecovered } = await vi.importActual<
      typeof import('../../pro-room/transport-recovery.ts')
    >('../../pro-room/transport-recovery.ts');
    const health = (status: 'reconnecting' | 'exhausted') =>
      setState('network.signalingHealth', { status, attempt: 0, maxAttempts: 5 });
    setState('network.appRole', 'guest');
    setState('room.context', {
      kind: 'pro',
      roomId: '000001',
      role: 'member',
      coordinatorId: null,
      epoch: 1,
      snapshotRevision: 1,
      capabilities: [],
    });
    initConnect();
    setState('network.sessionCode', '000001');
    setState('setup.sessionStarted', true);
    await vi.waitFor(() => {
      expect(document.querySelectorAll('.btn-copy-invite-link')).toHaveLength(2);
    });
    setState('network.proRoomMaintenance', true);
    health('exhausted');
    mockedRestartProRoomTransportRecovery.mockImplementationOnce(() => {
      health('reconnecting');
      return true;
    });
    document.querySelector<HTMLButtonElement>('.btn-copy-invite-link')?.click();
    await vi.waitFor(() => expect(mockedRestartProRoomTransportRecovery).toHaveBeenCalledOnce());
    health('exhausted');

    const overlay = document.getElementById('signaling-recovery-overlay')!;
    const message = document.getElementById('signaling-recovery-message')!;
    const maintenance = '지금 서비스 점검 중이에요. 잠시 후 다시 시도해 주세요.';
    expect(overlay.classList.contains('show')).toBe(true);
    expect(message.textContent).toBe(maintenance);

    // The room answers again before this device has its channel back.
    setState('network.proRoomMaintenance', false);
    expect(message.textContent).toBe('연결 서버가 응답하지 않아요.\n인터넷 연결을 확인해 주세요.');

    // A window that closes because the channel is back leaves with its words.
    setState('network.proRoomMaintenance', true);
    expect(message.textContent).toBe(maintenance);
    markProRoomTransportRecovered();
    expect(getState('network.proRoomMaintenance')).toBe(false);
    expect(overlay.classList.contains('show')).toBe(false);
    expect(message.textContent).toBe(maintenance);
  });

  describe('PRO reconnect notice in the header', () => {
    const healthOf = (status: 'healthy' | 'reconnecting' | 'exhausted' | 'recovered') =>
      setState('network.signalingHealth', { status, attempt: 1, maxAttempts: 5 });
    const notices = () =>
      vi.mocked(showLoader).mock.calls.filter(([, , id]) => id === 'pro-room-reconnecting');

    function enterRoom(kind: 'pro' | 'standard'): void {
      setState('network.appRole', 'guest');
      setState('room.context', {
        kind,
        roomId: '000001',
        role: 'member',
        coordinatorId: null,
        epoch: 1,
        snapshotRevision: 1,
        capabilities: [],
      });
      initConnect();
      setState('network.sessionCode', '000001');
      setState('setup.sessionStarted', true);
    }

    beforeEach(() => {
      vi.useFakeTimers();
    });

    afterEach(() => {
      healthOf('healthy');
      vi.restoreAllMocks();
      vi.useRealTimers();
    });

    it('says it is reconnecting after a few seconds and stops once connected', () => {
      enterRoom('pro');
      healthOf('reconnecting');
      vi.advanceTimersByTime(2_000);
      // Another attempt does not start the wait over.
      healthOf('reconnecting');
      expect(notices()).toEqual([]);
      vi.advanceTimersByTime(1_000);
      expect(notices()).toEqual([[true, expect.any(Function), 'pro-room-reconnecting']]);
      expect((notices()[0]![1] as () => string)()).toBe('다시 연결 중...');

      healthOf('exhausted');
      expect(notices().at(-1)?.[0]).toBe(true);
      healthOf('recovered');
      expect(notices().at(-1)).toEqual([false, undefined, 'pro-room-reconnecting']);
    });

    it('says that maintenance is on while the room refuses requests for it', () => {
      const text = () => (notices().at(-1)?.[1] as () => string)();
      enterRoom('pro');
      // The connection still stands when the first request is refused.
      setState('network.proRoomMaintenance', true);
      vi.advanceTimersByTime(3_000);
      expect(notices()).toHaveLength(1);
      expect(text()).toBe('지금 서비스 점검 중이에요');
      healthOf('reconnecting');
      expect(text()).toBe('지금 서비스 점검 중이에요');

      // The room answers again before the channel is back.
      setState('network.proRoomMaintenance', false);
      expect(text()).toBe('다시 연결 중...');
      healthOf('recovered');
      expect(notices().at(-1)).toEqual([false, undefined, 'pro-room-reconnecting']);
    });

    it('leaves with the words it shows when the channel is back during maintenance', async () => {
      const { markProRoomTransportRecovered } = await vi.importActual<
        typeof import('../../pro-room/transport-recovery.ts')
      >('../../pro-room/transport-recovery.ts');
      enterRoom('pro');
      setState('network.proRoomMaintenance', true);
      healthOf('reconnecting');
      vi.advanceTimersByTime(3_000);
      const words: string[] = [];
      vi.mocked(showLoader).mockImplementationOnce((_show, text) => {
        words.push((text as () => string)());
      });
      markProRoomTransportRecovered();
      expect(words).toEqual(['지금 서비스 점검 중이에요']);
      expect(notices().at(-1)).toEqual([false, undefined, 'pro-room-reconnecting']);
    });

    it('shows nothing for a short gap, a hidden page or an ordinary room', () => {
      enterRoom('pro');
      healthOf('reconnecting');
      vi.advanceTimersByTime(2_000);
      healthOf('recovered');
      vi.advanceTimersByTime(10_000);
      expect(notices()).toEqual([]);

      const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
      healthOf('reconnecting');
      vi.advanceTimersByTime(10_000);
      hidden.mockReturnValue(false);
      document.dispatchEvent(new Event('visibilitychange'));
      vi.advanceTimersByTime(2_000);
      expect(notices()).toEqual([]);
      healthOf('recovered');

      setState('room.context', { ...getState('room.context'), kind: 'standard' });
      healthOf('reconnecting');
      vi.advanceTimersByTime(10_000);
      expect(notices()).toEqual([]);
    });
  });

  it('closes the failure modal during retry and reopens it only after another failure', async () => {
    const button = await startHostSessionWithQR();
    const reconnecting = () => {
      setState('network.signalingHealth', {
        status: 'reconnecting',
        attempt: 1,
        maxAttempts: 5,
      });
      return true;
    };
    mockedRetryPeerSignalingConnection.mockImplementation(reconnecting);
    setState('network.signalingHealth', {
      status: 'exhausted',
      attempt: 0,
      maxAttempts: 5,
    });

    button.click();
    await vi.waitFor(() => expect(mockedRetryPeerSignalingConnection).toHaveBeenCalledTimes(1));
    setState('network.signalingHealth', {
      status: 'exhausted',
      attempt: 0,
      maxAttempts: 5,
    });

    document.getElementById('btn-signaling-recovery-retry')?.click();
    const overlay = document.getElementById('signaling-recovery-overlay')!;
    const dialog = document.getElementById('signaling-recovery-dialog')!;
    const actions = document.getElementById('signaling-recovery-actions')!;
    expect(overlay.classList.contains('show')).toBe(false);
    expect(button.dataset.mode).toBe('recovering');
    expect(button.getAttribute('aria-busy')).toBe('true');
    expect(button.getAttribute('aria-disabled')).toBe('true');
    expect(document.activeElement).toBe(button);
    await vi.waitFor(() => expect(mockedRetryPeerSignalingConnection).toHaveBeenCalledTimes(2));

    setState('network.signalingHealth', {
      status: 'exhausted',
      attempt: 0,
      maxAttempts: 5,
    });
    expect(overlay.classList.contains('show')).toBe(true);
    expect(dialog.dataset.state).toBe('failed');
    expect(dialog.getAttribute('aria-busy')).toBe('false');
    expect(actions.hidden).toBe(false);

    document.getElementById('btn-signaling-recovery-retry')?.click();
    await vi.waitFor(() => expect(mockedRetryPeerSignalingConnection).toHaveBeenCalledTimes(3));
    expect(overlay.classList.contains('show')).toBe(false);
    expect(button.dataset.mode).toBe('recovering');
    setState('network.signalingHealth', {
      status: 'recovered',
      attempt: 0,
      maxAttempts: 5,
    });

    expect(overlay.classList.contains('show')).toBe(false);
    expect(button.dataset.mode).toBe('copy');
    expect(button.disabled).toBe(false);
    expect(button.textContent).toBe('초대 링크 복사하기');
  });

  it('plays the recovery dialog exit only when shown, and a reopen ends it first', async () => {
    // As in css/style.css, only the closing class starts the exit. jsdom
    // computes animation longhands from a stylesheet and runs no animation.
    const exitStyle = document.createElement('style');
    exitStyle.textContent =
      '#signaling-recovery-overlay.is-closing { animation-name: dialogBackdropOut; animation-duration: 0.22s; }';
    document.head.appendChild(exitStyle);
    __resetModalStackForTests();
    try {
      const button = await startHostSessionWithQR();
      setState('network.signalingHealth', { status: 'expired', attempt: 0, maxAttempts: 5 });
      const overlay = document.getElementById('signaling-recovery-overlay')!;
      const dialog = document.getElementById('signaling-recovery-dialog')!;
      const confirm = document.getElementById('btn-signaling-recovery-confirm')!;

      // A programmatic close of the dialog that is not shown plays nothing.
      confirm.click();
      expect(overlay.classList.contains('is-closing')).toBe(false);

      button.click();
      confirm.click();
      expect(overlay.classList.contains('show')).toBe(false);
      expect(overlay.classList.contains('is-closing')).toBe(true);
      expect(overlay.getAttribute('aria-hidden')).toBe('true');
      // Nothing in the closing dialog changes while it leaves.
      expect(dialog.dataset.state).toBe('expired');

      button.click();
      expect(overlay.classList.contains('is-closing')).toBe(false);
      expect(overlay.classList.contains('show')).toBe(true);
      await whenBackSurfaceSettled();

      confirm.click();
      expect(overlay.classList.contains('is-closing')).toBe(true);
      const end = new Event('animationend');
      Object.defineProperty(end, 'animationName', { value: 'dialogBackdropOut' });
      overlay.dispatchEvent(end);
      expect(overlay.classList.contains('is-closing')).toBe(false);
      await whenBackSurfaceSettled();
    } finally {
      __resetModalStackForTests();
      exitStyle.remove();
    }
  });
});

describe('connect i18n refresh', () => {
  it('keeps QR failures distinct from missing sessions in both invite panels', async () => {
    const qr = (await import('qrcode')).default;
    const encode = vi.spyOn(qr, 'toString').mockRejectedValue(new Error('QR unavailable'));
    const messages = () =>
      Array.from(document.querySelectorAll('.qr-placeholder'), (el) => el.textContent);
    try {
      setState('network.appRole', 'host');
      setState('network.sessionCode', '123456');
      initConnect();
      expect(messages()).toEqual(Array(2).fill('방을 먼저 시작하세요'));
      setState('setup.sessionStarted', true);
      expect(messages()).toEqual(Array(2).fill('QR 코드 생성 중...'));
      await vi.dynamicImportSettled();
      expect(messages()).toEqual(Array(2).fill('QR 코드를 불러올 수 없어요'));
      // The link needs no QR.
      const copy = document.querySelectorAll<HTMLButtonElement>('.btn-copy-invite-link');
      expect(copy).toHaveLength(2);
      copy[0]!.click();
      expect(mockedCopyTextToClipboard).toHaveBeenCalledWith(`${location.origin}/123456`);
      setLanguageMode('en');
      expect(messages()).toEqual(Array(2).fill("Couldn't load the QR code"));
    } finally {
      encode.mockRestore();
    }
    bus.emit('ui:connect-tab-opened');
    await vi.dynamicImportSettled();
    const codes = [...document.querySelectorAll('.qr-svg')];
    expect(codes.map((svg) => svg.getAttribute('role'))).toEqual(['img', 'img']);
    expect(codes.map((svg) => svg.getAttribute('aria-label'))).toEqual(
      Array(2).fill('Invite QR code'),
    );
    expect(messages()).toEqual([]);

    // A drawn QR stays when its tab opens again, and gives way to a new code.
    const drawn = document.querySelector('.qr-svg');
    bus.emit('ui:connect-tab-opened');
    expect(document.querySelector('.qr-svg')).toBe(drawn);
    setState('network.sessionCode', '654321');
    await vi.dynamicImportSettled();
    expect(document.querySelectorAll('.qr-svg')).toHaveLength(2);
    expect(document.querySelector('.qr-svg')).not.toBe(drawn);
  });

  it('draws both invite QRs when only the first encoder load fails', async () => {
    // Fresh modules: an earlier test may have loaded the encoder.
    vi.resetModules();
    let attempts = 0;
    vi.doMock('qrcode', () => {
      attempts += 1;
      if (attempts === 1) throw new Error('chunk unavailable');
      return { default: { toString: async () => '<svg><path d="M0 0h1v1z"/></svg>' } };
    });
    try {
      const state = await import('../../core/state.ts');
      const connect = await import('../connect.ts');
      state.setState('network.appRole', 'host');
      state.setState('network.sessionCode', '123456');
      state.setState('setup.sessionStarted', true);
      connect.initConnect();

      await vi.waitFor(() =>
        expect(document.querySelector('#desktop-qr-container .qr-svg')).not.toBeNull(),
      );
      expect(document.querySelector('#qr-container .qr-svg')).not.toBeNull();
      expect(document.querySelectorAll('.qr-placeholder')).toHaveLength(0);
      expect(attempts).toBe(2);
    } finally {
      vi.doUnmock('qrcode');
      vi.resetModules();
    }
  });

  it('keeps generated QR placeholders translatable', () => {
    initConnect();

    const placeholder = document.querySelector<HTMLElement>('#qr-container .qr-placeholder');
    expect(placeholder?.getAttribute('data-i18n')).toBe('connect.no_session');

    setLanguageMode('en');

    expect(placeholder?.textContent).toBe('Start a room first');
  });

  it('rerenders dynamic device actions on language changes', () => {
    setState('network.appRole', 'host');
    initConnect();

    bus.emit('network:device-list-update', [
      { id: 'peer-1', label: '', joinOrder: 1, status: 'connected', isHost: false, isOp: false },
    ]);

    setLanguageMode('en');

    expect(document.querySelector<HTMLElement>('.d-name')?.textContent).toContain('Peer');
    const grant = document.querySelector<HTMLButtonElement>('.d-op-btn');
    expect(grant?.tagName).toBe('BUTTON');
    expect(grant?.type).toBe('button');
    expect(grant?.textContent).toBe('');
    // Row actions name their target, so repeated rows never share one name.
    expect(grant?.ariaLabel).toBe('Grant administrator permissions to Peer');
    // Names are never repeated as tooltips (hover hint policy).
    expect(grant?.hasAttribute('title')).toBe(false);
    expect(document.querySelector<HTMLButtonElement>('.btn-kick-device')?.ariaLabel).toBe(
      'Kick Peer',
    );
  });

  it('normalizes nullable optional wire fields without dropping connected devices', () => {
    setState('network.appRole', 'guest');
    setState('network.myId', 'guest-device');
    initConnect();

    bus.emit('network:device-list-update', [
      {
        id: 'host-device',
        label: 'HOST',
        joinOrder: 0,
        status: 'connected',
        isHost: true,
        isOp: true,
        memberId: null,
        memberDisplayNumber: null,
        isAuthenticated: false,
        devicePlatform: 'windows',
      },
      {
        id: 'guest-device',
        label: 'Peer 1',
        joinOrder: 1,
        status: 'connected',
        isHost: false,
        isOp: false,
        memberId: null,
        memberDisplayNumber: null,
        isAuthenticated: false,
        devicePlatform: 'windows',
        capabilities: [],
      },
    ]);

    const rows = document.querySelectorAll('#connect-device-list .device-row');
    expect(rows).toHaveLength(2);
    expect([...rows].map((row) => row.querySelector('.d-name')?.textContent)).toEqual([
      'HOST',
      'Peer 1',
    ]);
  });

  it('removes inline ADMIN badges and keeps authority in the dedicated section', () => {
    setState('network.appRole', 'host');
    initConnect();

    const deviceList = [
      {
        id: 'peer-1',
        label: 'Peer 1',
        joinOrder: 1,
        status: 'connected',
        isHost: false,
        isOp: true,
      },
    ];
    setState('network.lastKnownDeviceList', deviceList);
    bus.emit('network:device-list-update', deviceList);

    expect(document.querySelector('.d-op-badge')).toBeNull();
    expect(document.querySelector('.d-op-btn')).toBeNull();

    setState('room.context', {
      kind: 'pro',
      roomId: '000001',
      role: 'coordinator',
      coordinatorId: 'host-1',
      epoch: 1,
      snapshotRevision: 1,
      capabilities: ['members.manage'],
    });

    expect(document.querySelector('.d-op-badge')).toBeNull();
    expect(document.querySelector('.d-op-btn')).toBeNull();
  });

  it('renders a translated crown grant and X revoke action without visible text', () => {
    const crownPath = 'M5 16 3 5l5.5 5L12 4l3.5 6L21 5l-2 11H5zm1 2h12v2H6z';
    const revokePath =
      'M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z';
    setLanguageMode('en');
    setState('network.appRole', 'host');
    setState(
      'network.standardRoomAdministrators',
      new Map([
        [
          'member-admin',
          {
            memberId: 'member-admin',
            memberDisplayNumber: 2,
            isAuthenticated: true,
            displayName: 'Admin',
            permissions: { ...FULL_ADMIN_PERMISSIONS_FOR_TEST },
          },
        ],
      ]),
    );
    initConnect();

    bus.emit('network:device-list-update', [
      {
        id: 'host-device',
        label: 'Host',
        joinOrder: 0,
        status: 'connected',
        isHost: true,
        isOp: true,
      },
      {
        id: 'member-device',
        label: 'Member',
        joinOrder: 1,
        status: 'connected',
        isHost: false,
        isOp: false,
        memberId: 'member-regular',
        memberDisplayNumber: 1,
        isAuthenticated: true,
      },
      {
        id: 'admin-device',
        label: 'Admin',
        joinOrder: 2,
        status: 'connected',
        isHost: false,
        isOp: true,
        memberId: 'member-admin',
        memberDisplayNumber: 2,
        isAuthenticated: true,
      },
    ]);

    const grant = document.querySelector<HTMLButtonElement>(
      '#connect-device-list .device-entry[data-member-id="member-regular"] .d-op-btn',
    );
    const revoke = document.querySelector<HTMLButtonElement>(
      '#connect-administrator-list .administrator-row[data-member-id="member-admin"] .administrator-action-button.revoke',
    );

    for (const button of [grant, revoke]) {
      expect(button?.tagName).toBe('BUTTON');
      expect(button?.type).toBe('button');
      expect(button?.textContent).toBe('');
      expect(button?.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
    }

    expect(grant?.ariaLabel).toBe('Grant administrator permissions to Member');
    // Names are never repeated as tooltips (hover hint policy).
    expect(grant?.hasAttribute('title')).toBe(false);
    expect(grant?.classList).toContain('administrator-state-button');
    expect(grant?.dataset.administratorState).toBe('inactive');
    expect(grant?.querySelector(`path[d="${crownPath}"]`)).not.toBeNull();
    expect(revoke?.ariaLabel).toBe('Revoke administrator permissions from Admin');
    expect(revoke?.hasAttribute('title')).toBe(false);
    expect(revoke?.classList).not.toContain('administrator-state-button');
    expect(revoke?.dataset.administratorState).toBeUndefined();
    expect(revoke?.querySelector(`path[d="${revokePath}"]`)).not.toBeNull();

    const grantGraphics = grant?.querySelectorAll('svg :is(path, line, polyline)') ?? [];
    const revokeGraphics = revoke?.querySelectorAll('svg :is(path, line, polyline)') ?? [];
    expect(grantGraphics).toHaveLength(1);
    expect(revokeGraphics).toHaveLength(1);
    expect(revoke?.innerHTML).not.toBe(grant?.innerHTML);
    // The device list right below removes with the same X.
    expect(revoke?.innerHTML).toBe(
      document.querySelector('#connect-device-list .btn-kick-device')?.innerHTML,
    );
  });

  describe('a double press on a crown', () => {
    const member = (id: string, number: number, isOp = false) => ({
      id: `${id}-device`,
      label: id,
      joinOrder: number,
      status: 'connected',
      isHost: false,
      isOp,
      memberId: `member-${id}`,
      memberDisplayNumber: number,
      isAuthenticated: true,
    });
    const publish = (...list: ReturnType<typeof member>[]) => {
      setState('network.lastKnownDeviceList', list);
      bus.emit('network:device-list-update', list);
    };
    const crownOf = (id: string) =>
      document.querySelector<HTMLButtonElement>(
        `#connect-device-list .device-entry[data-member-id="member-${id}"] .d-op-btn`,
      )!;

    let startMs = Date.UTC(2020, 0, 1);

    beforeEach(() => {
      // Each test starts after the guard of the one before it has ended.
      startMs += 60_000;
      vi.useFakeTimers({ toFake: ['Date'], now: startMs });
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    it('makes only the pressed person an administrator in a Standard room', () => {
      setState('network.appRole', 'host');
      initConnect();
      const grants: string[] = [];
      bus.on('network:grant-standard-room-administrator', ({ memberId }) => {
        grants.push(memberId);
        // The host answers inside the press and the list moves down a row.
        const administrators = new Map(getState('network.standardRoomAdministrators'));
        administrators.set(memberId, {
          memberId,
          memberDisplayNumber: 2,
          displayName: 'below',
          isAuthenticated: true,
          permissions: {
            'media.add': true,
            'playback.control': true,
            'members.kick': true,
            'chat.notice': true,
          },
        });
        setState('network.standardRoomAdministrators', administrators);
        publish(member('above', 1), member('below', 2, true));
      });
      publish(member('above', 1), member('below', 2));

      crownOf('below').click();
      crownOf('above').click();
      vi.setSystemTime(Date.now() + 499);
      crownOf('above').click();
      expect(grants).toEqual(['member-below']);

      vi.setSystemTime(Date.now() + 1);
      crownOf('above').click();
      expect(grants).toEqual(['member-below', 'member-above']);
    });

    it('counts from the moment the PRO list moves, not from the press', async () => {
      setState('network.appRole', 'guest');
      setState('room.context', {
        kind: 'pro',
        roomId: '000001',
        role: 'member',
        coordinatorId: null,
        epoch: 1,
        snapshotRevision: 1,
        capabilities: ['members.manage', 'room.configure'],
      });
      mockedUpdateActiveProRoomAdministrator.mockResolvedValue([]);
      initConnect();
      publish(member('above', 1), member('below', 2));
      crownOf('below').click();
      await vi.waitFor(() =>
        expect(mockedUpdateActiveProRoomAdministrator).toHaveBeenCalledTimes(1),
      );

      vi.setSystemTime(Date.now() + 2_000);
      bus.emit('pro-room:administrators-updated', [
        {
          memberId: 'member-below',
          memberDisplayNumber: 2,
          displayName: 'below',
          isAuthenticated: true,
          role: 'controller',
          permissions: {
            'media.add': true,
            'playback.control': true,
            'members.kick': true,
            'chat.notice': true,
          },
          inheritedPermissions: [],
          onlineDeviceCount: 1,
        },
      ]);
      crownOf('above').click();
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(mockedUpdateActiveProRoomAdministrator).toHaveBeenCalledTimes(1);

      vi.setSystemTime(Date.now() + 500);
      crownOf('above').click();
      await vi.waitFor(() =>
        expect(mockedUpdateActiveProRoomAdministrator).toHaveBeenCalledTimes(2),
      );
    });

    it('frees the crown and guards nothing after the PRO room refused', async () => {
      setState('network.appRole', 'guest');
      setState('room.context', {
        kind: 'pro',
        roomId: '000001',
        role: 'member',
        coordinatorId: null,
        epoch: 1,
        snapshotRevision: 1,
        capabilities: ['members.manage', 'room.configure'],
      });
      let refuse!: (reason: unknown) => void;
      mockedUpdateActiveProRoomAdministrator.mockImplementationOnce(
        () =>
          new Promise((_resolve, reject) => {
            refuse = reject;
          }),
      );
      initConnect();
      publish(member('upper', 1), member('lower', 2));
      crownOf('lower').click();
      await vi.waitFor(() =>
        expect(mockedUpdateActiveProRoomAdministrator).toHaveBeenCalledTimes(1),
      );
      publish(member('upper', 1), member('lower', 2));
      expect(crownOf('lower').disabled).toBe(true);
      refuse(new Error('refused'));
      await vi.waitFor(() => expect(crownOf('lower').disabled).toBe(false));

      // Another device makes that person an administrator a moment later.
      bus.emit('pro-room:administrators-updated', [
        {
          memberId: 'member-lower',
          memberDisplayNumber: 2,
          displayName: 'lower',
          isAuthenticated: true,
          role: 'controller',
          permissions: {
            'media.add': true,
            'playback.control': true,
            'members.kick': true,
            'chat.notice': true,
          },
          inheritedPermissions: [],
          onlineDeviceCount: 1,
        },
      ]);
      mockedUpdateActiveProRoomAdministrator.mockResolvedValue([]);
      crownOf('upper').click();
      await vi.waitFor(() =>
        expect(mockedUpdateActiveProRoomAdministrator).toHaveBeenCalledTimes(2),
      );
    });
  });

  it('lets a capable PRO member request another member kick through the room server', async () => {
    setState('network.appRole', 'guest');
    setState('network.myId', 'controller-device');
    setState('network.hostConn', null);
    setState('room.context', {
      kind: 'pro',
      roomId: '000001',
      role: 'member',
      coordinatorId: null,
      epoch: 1,
      snapshotRevision: 1,
      capabilities: ['members.manage'],
    });
    mockedShowDialog.mockResolvedValue({ action: 'ok' });
    initConnect();
    bus.emit('pro-room:administrators-updated', [
      {
        memberId: 'owner-member',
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
      {
        memberId: 'controller-member',
        memberDisplayNumber: 1,
        isAuthenticated: true,
        displayName: 'Me',
        role: 'controller',
        permissions: {
          'media.add': true,
          'playback.control': true,
          'members.kick': true,
          'chat.notice': false,
        },
        inheritedPermissions: ['playback.control'],
        onlineDeviceCount: 1,
      },
    ]);

    bus.emit('network:device-list-update', [
      {
        id: 'controller-device',
        label: 'Me',
        joinOrder: 0,
        status: 'connected',
        isHost: false,
        isOp: true,
        memberId: 'controller-member',
        memberDisplayNumber: 1,
        isAuthenticated: true,
      },
      {
        id: 'target-device',
        label: 'Friend',
        joinOrder: 1,
        status: 'connected',
        isHost: false,
        isOp: false,
        memberId: 'target-member',
        memberDisplayNumber: 2,
        isAuthenticated: true,
      },
      {
        id: 'offline-member',
        label: 'Offline',
        joinOrder: 2,
        status: 'disconnected',
        isHost: false,
        isOp: false,
        memberId: 'offline-member',
        memberDisplayNumber: 3,
        isAuthenticated: true,
      },
    ]);

    const kickButtons = document.querySelectorAll<HTMLButtonElement>('.btn-kick-device');
    expect(kickButtons).toHaveLength(2);
    vi.mocked(playUiTouchSoundForPress).mockClear();
    kickButtons[0]?.click();
    expect(playUiTouchSoundForPress).toHaveBeenCalledOnce();

    expect(kickButtons[0]?.getAttribute('aria-label')).toBe('Friend 님 내보내기');
    expect(mockedShowDialog).toHaveBeenCalledWith({
      title: '기기 내보내기',
      message: 'Friend 님의 기기를 모두 내보낼까요?\n방 코드를 알면 다시 들어올 수 있어요.',
      buttonText: '내보내기',
      secondaryText: '취소',
    });

    await vi.waitFor(() =>
      expect(mockedKickActiveProRoomMember).toHaveBeenCalledWith('target-member'),
    );
  });

  it('locks a pressed kick button until the PRO room answers, also in a rebuilt list', async () => {
    setState('network.appRole', 'guest');
    setState('network.myId', 'owner-device');
    setState('room.context', {
      kind: 'pro',
      roomId: '000001',
      role: 'member',
      coordinatorId: null,
      epoch: 1,
      snapshotRevision: 1,
      capabilities: ['members.manage', 'room.configure'],
    });
    mockedShowDialog.mockResolvedValue({ action: 'ok' });
    let answer!: (reason: unknown) => void;
    mockedKickActiveProRoomMember.mockImplementationOnce(
      () =>
        new Promise((_resolve, reject) => {
          answer = reject;
        }),
    );
    initConnect();
    const devices = ['friend', 'other'].map((name, index) => ({
      id: `${name}-device`,
      label: name,
      joinOrder: index + 1,
      status: 'connected' as const,
      isHost: false,
      isOp: false,
      memberId: `${name}-member`,
      memberDisplayNumber: index + 1,
      isAuthenticated: true,
    }));
    const kickButton = (name: string) =>
      document.querySelector<HTMLButtonElement>(
        `#connect-device-list [data-member-id="${name}-member"] .btn-kick-device`,
      )!;
    bus.emit('network:device-list-update', devices);

    kickButton('friend').click();
    await vi.waitFor(() => expect(kickButton('friend').disabled).toBe(true));
    const pressed = kickButton('friend');
    // Only a list with something new in it is drawn again.
    bus.emit('network:device-list-update', [
      ...devices,
      { ...devices[1]!, id: 'third-device', memberId: 'third-member', memberDisplayNumber: 3 },
    ]);
    expect(kickButton('friend')).not.toBe(pressed);
    expect(kickButton('friend').disabled).toBe(true);
    expect(kickButton('other').disabled).toBe(false);

    answer(new Error('refused'));
    await vi.waitFor(() => expect(kickButton('friend').disabled).toBe(false));
  });

  it('lets the PRO owner atomically kick an online administrator', async () => {
    setState('network.appRole', 'guest');
    setState('network.myId', 'owner-device');
    setState('room.context', {
      kind: 'pro',
      roomId: '000001',
      role: 'member',
      coordinatorId: null,
      epoch: 1,
      snapshotRevision: 1,
      capabilities: ['members.manage', 'room.configure'],
    });
    mockedShowDialog.mockResolvedValue({ action: 'ok' });
    initConnect();
    bus.emit('pro-room:administrators-updated', [
      {
        memberId: 'owner-member',
        memberDisplayNumber: 0,
        isAuthenticated: true,
        displayName: 'Owner',
        role: 'owner',
        permissions: { ...FULL_ADMIN_PERMISSIONS_FOR_TEST },
        inheritedPermissions: ['media.add', 'playback.control', 'members.kick', 'chat.notice'],
        onlineDeviceCount: 1,
      },
      {
        memberId: 'admin-member',
        memberDisplayNumber: 1,
        isAuthenticated: true,
        displayName: 'Admin',
        role: 'controller',
        permissions: { ...FULL_ADMIN_PERMISSIONS_FOR_TEST },
        inheritedPermissions: ['playback.control'],
        onlineDeviceCount: 1,
      },
    ]);
    bus.emit('network:device-list-update', [
      {
        id: 'owner-device',
        label: 'Owner',
        joinOrder: 0,
        status: 'connected',
        isHost: false,
        isOp: true,
        memberId: 'owner-member',
        memberDisplayNumber: 0,
        isAuthenticated: true,
      },
      {
        id: 'admin-device',
        label: 'Admin',
        joinOrder: 1,
        status: 'connected',
        isHost: false,
        isOp: true,
        memberId: 'admin-member',
        memberDisplayNumber: 1,
        isAuthenticated: true,
      },
    ]);

    document
      .querySelector<HTMLButtonElement>(
        '#connect-device-list [data-member-id="admin-member"] .btn-kick-device',
      )
      ?.click();

    await vi.waitFor(() =>
      expect(mockedKickActiveProRoomMember).toHaveBeenCalledWith('admin-member'),
    );
  });

  it('keeps another administrator protected from a delegated PRO administrator', () => {
    setState('network.appRole', 'guest');
    setState('network.myId', 'controller-device');
    setState('room.context', {
      kind: 'pro',
      roomId: '000001',
      role: 'member',
      coordinatorId: null,
      epoch: 1,
      snapshotRevision: 1,
      capabilities: ['members.manage'],
    });
    initConnect();
    bus.emit('pro-room:administrators-updated', [
      {
        memberId: 'owner-member',
        memberDisplayNumber: 0,
        isAuthenticated: true,
        displayName: 'Owner',
        role: 'owner',
        permissions: { ...FULL_ADMIN_PERMISSIONS_FOR_TEST },
        inheritedPermissions: ['media.add', 'playback.control', 'members.kick', 'chat.notice'],
        onlineDeviceCount: 0,
      },
      {
        memberId: 'controller-member',
        memberDisplayNumber: 1,
        isAuthenticated: true,
        displayName: 'Me',
        role: 'controller',
        permissions: { ...FULL_ADMIN_PERMISSIONS_FOR_TEST },
        inheritedPermissions: ['playback.control'],
        onlineDeviceCount: 1,
      },
      {
        memberId: 'other-admin',
        memberDisplayNumber: 2,
        isAuthenticated: true,
        displayName: 'Other admin',
        role: 'controller',
        permissions: { ...FULL_ADMIN_PERMISSIONS_FOR_TEST },
        inheritedPermissions: ['playback.control'],
        onlineDeviceCount: 1,
      },
    ]);
    bus.emit('network:device-list-update', [
      {
        id: 'controller-device',
        label: 'Me',
        joinOrder: 1,
        status: 'connected',
        isHost: false,
        isOp: true,
        memberId: 'controller-member',
        memberDisplayNumber: 1,
        isAuthenticated: true,
      },
      {
        id: 'other-admin-device',
        label: 'Other admin',
        joinOrder: 2,
        status: 'connected',
        isHost: false,
        isOp: true,
        memberId: 'other-admin',
        memberDisplayNumber: 2,
        isAuthenticated: true,
      },
      {
        id: 'ordinary-device',
        label: 'Ordinary member',
        joinOrder: 3,
        status: 'connected',
        isHost: false,
        isOp: false,
        memberId: 'ordinary-member',
        memberDisplayNumber: 3,
        isAuthenticated: true,
      },
    ]);

    // Only an administrator who is away has the state said beside the name.
    const stateOf = (memberId: string) =>
      document.querySelector(
        `#connect-administrator-list [data-member-id="${memberId}"] > .sr-only`,
      )?.textContent;
    expect(stateOf('owner-member')).toBe(t('connect.administrator_offline'));
    expect(stateOf('other-admin')).toBeUndefined();

    expect(
      document.querySelector(
        '#connect-device-list [data-member-id="other-admin"] .btn-kick-device',
      ),
    ).toBeNull();
    expect(
      document.querySelector(
        '#connect-device-list [data-member-id="ordinary-member"] .btn-kick-device',
      ),
    ).not.toBeNull();
  });

  it('lets the ordinary-room host atomically kick an online administrator', async () => {
    setState('network.appRole', 'host');
    setState('network.myId', 'host-device');
    setState(
      'network.standardRoomAdministrators',
      new Map([
        [
          'admin-member',
          {
            memberId: 'admin-member',
            memberDisplayNumber: 1,
            isAuthenticated: true,
            displayName: 'Admin',
            permissions: { ...FULL_ADMIN_PERMISSIONS_FOR_TEST },
          },
        ],
      ]),
    );
    mockedShowDialog.mockResolvedValue({ action: 'ok' });
    const kick = vi.fn();
    bus.on('network:request-kick-standard-room-member', kick);
    initConnect();
    bus.emit('network:device-list-update', [
      {
        id: 'host-device',
        label: 'Host',
        joinOrder: 0,
        status: 'connected',
        isHost: true,
        isOp: true,
      },
      {
        id: 'admin-device',
        label: 'Admin',
        joinOrder: 1,
        status: 'connected',
        isHost: false,
        isOp: true,
        memberId: 'admin-member',
        memberDisplayNumber: 1,
        isAuthenticated: true,
      },
    ]);

    document
      .querySelector<HTMLButtonElement>(
        '#connect-device-list [data-member-id="admin-member"] .btn-kick-device',
      )
      ?.click();

    await vi.waitFor(() => expect(kick).toHaveBeenCalledWith({ memberId: 'admin-member' }));
  });

  it('never exposes PRO member management to an ordinary-room guest', () => {
    setState('network.appRole', 'guest');
    setState('network.myId', 'ordinary-guest');
    setState('network.hostConn', makeConnection('123456'));
    initConnect();

    bus.emit('network:device-list-update', [
      {
        id: '123456',
        label: 'Host',
        joinOrder: 0,
        status: 'connected',
        isHost: true,
        isOp: true,
      },
      {
        id: 'other-guest',
        label: 'Other',
        joinOrder: 2,
        status: 'connected',
        isHost: false,
        isOp: false,
      },
    ]);

    expect(document.querySelector('.btn-kick-device')).toBeNull();
  });
});

describe('keyboard place in the member lists', () => {
  const HOST_ROW = { id: 'host-device', label: 'Host', joinOrder: 0, isHost: true, isOp: true };
  const guestRow = (number: number) => ({
    id: `guest-device-${number}`,
    label: `Guest ${number}`,
    joinOrder: number,
    isHost: false,
    isOp: false,
    memberId: `guest-member-${number}`,
    memberDisplayNumber: number,
    isAuthenticated: true,
  });
  const showGuests = (...numbers: number[]) =>
    bus.emit(
      'network:device-list-update',
      [HOST_ROW, ...numbers.map(guestRow)].map((row) => ({ ...row, status: 'connected' })),
    );
  const button = (number: number, name: string) =>
    document.querySelector<HTMLButtonElement>(
      `#connect-device-list [data-member-id="guest-member-${number}"] .${name}`,
    )!;

  beforeEach(() => {
    setState('network.appRole', 'host');
    setState('network.myId', 'host-device');
    initConnect();
    showGuests(1, 2, 3);
  });

  it('leaves the list alone when an update brings nothing new', () => {
    const kick = button(2, 'btn-kick-device');
    kick.focus();

    showGuests(1, 2, 3);

    expect(kick.isConnected).toBe(true);
    expect(document.activeElement).toBe(kick);
  });

  it('keeps focus on the same button when someone else joins or leaves', () => {
    button(2, 'btn-kick-device').focus();

    showGuests(1, 2, 3, 4);
    expect(document.activeElement).toBe(button(2, 'btn-kick-device'));

    showGuests(2, 4);
    expect(document.activeElement).toBe(button(2, 'btn-kick-device'));
  });

  it('moves focus to the nearest row when its own row goes away', () => {
    button(3, 'btn-kick-device').focus();

    showGuests(1, 2);
    expect(document.activeElement).toBe(button(2, 'btn-kick-device'));

    showGuests();
    expect(document.activeElement).toBe(document.getElementById('connect-device-title'));
  });

  it('leaves focus outside the lists where it is', () => {
    const elsewhere = document.createElement('button');
    document.body.appendChild(elsewhere);
    elsewhere.focus();

    showGuests(1);

    expect(document.activeElement).toBe(elsewhere);
  });

  it('returns to the row when the list was drawn again behind the kick dialog', async () => {
    let answer: (value: DialogResult) => void = () => undefined;
    mockedShowDialog.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    );
    const kick = button(2, 'btn-kick-device');
    kick.focus();
    kick.click();
    // The open dialog holds focus, and the button it would go back to is replaced.
    const inDialog = document.createElement('button');
    document.body.appendChild(inDialog);
    inDialog.focus();
    showGuests(1, 2, 3, 4);
    expect(kick.isConnected).toBe(false);
    inDialog.setAttribute('aria-hidden', 'true');
    answer({ action: 'secondary' });

    await vi.waitFor(() => expect(document.activeElement).toBe(button(2, 'btn-kick-device')));
  });

  it('stays on the row after its crown made the person an administrator', async () => {
    const crown = button(2, 'administrator-state-button');
    crown.focus();
    crown.click();

    await vi.waitFor(() => expect(crown.disabled).toBe(false));
    await vi.waitFor(() => {
      const row = document.activeElement?.closest<HTMLElement>('.device-entry');
      expect(row?.dataset.memberId).toBe('guest-member-2');
    });
  });

  const setAdministrators = (...numbers: number[]) =>
    setState(
      'network.standardRoomAdministrators',
      new Map(
        numbers.map((number) => [
          `guest-member-${number}`,
          {
            memberId: `guest-member-${number}`,
            memberDisplayNumber: number,
            isAuthenticated: true,
            displayName: `Guest ${number}`,
            permissions: {
              'media.add': true,
              'playback.control': true,
              'members.kick': true,
              'chat.notice': true,
            },
          },
        ]),
      ),
    );
  const administratorButton = (number: number, name: string) =>
    document.querySelector<HTMLButtonElement>(
      `#connect-administrator-list [data-member-id="guest-member-${number}"] .${name}`,
    )!;

  it('moves from the crown to the settings of the new administrator, never to Remove', () => {
    button(2, 'administrator-state-button').focus();

    setAdministrators(2);
    showGuests(1, 2, 3);

    expect(button(2, 'btn-kick-device')).not.toBeNull();
    expect(document.activeElement).toBe(administratorButton(2, 'settings'));
  });

  it('moves to the list title after an administrator became an ordinary member', () => {
    setAdministrators(1, 2);
    showGuests(1, 2, 3);
    administratorButton(2, 'revoke').focus();

    setAdministrators(1);
    showGuests(1, 2, 3);

    expect(document.activeElement).toBe(document.getElementById('connect-administrator-title'));
  });

  it.each([
    'connect-administrator-list',
    'desktop-administrator-list',
    'connect-device-list',
    'desktop-device-list',
  ])('lets a held Enter press a button of #%s once', (listId) => {
    const pressed = document.createElement('button');
    document.getElementById(listId)!.appendChild(pressed);
    const keyDown = (key: string, repeat: boolean) => {
      const event = new KeyboardEvent('keydown', { key, repeat, bubbles: true, cancelable: true });
      pressed.dispatchEvent(event);
      return event;
    };

    expect(keyDown('Enter', false).defaultPrevented).toBe(false);
    // Browsers click the focused button on every repeat that is not prevented.
    expect(keyDown('Enter', true).defaultPrevented).toBe(true);
    expect(keyDown('Tab', true).defaultPrevented).toBe(false);
  });
});

describe('a member change confirmed after its reason is gone', () => {
  const row = (id: string, joinOrder: number, extra: Record<string, unknown> = {}) => ({
    id,
    label: joinOrder === 0 ? 'Host' : `Peer ${joinOrder}`,
    joinOrder,
    status: 'connected',
    isHost: joinOrder === 0,
    isOp: joinOrder === 0,
    ...extra,
  });
  const show = (...rows: ReturnType<typeof row>[]) =>
    bus.emit('network:device-list-update', [row('host-device', 0), ...rows]);
  const press = (selector: string) => {
    let confirm!: () => void;
    mockedShowDialog.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          confirm = () => resolve({ action: 'ok' });
        }),
    );
    document.querySelector<HTMLButtonElement>(selector)!.click();
    return confirm;
  };
  const expectToast = (text: string) =>
    vi.waitFor(() => expect(vi.mocked(showToast)).toHaveBeenCalledExactlyOnceWith(text));
  const KICK = '#connect-device-list .btn-kick-device';
  const REVOKE = '#connect-administrator-list .administrator-action-button.revoke';

  function enterProRoom(): void {
    setState('network.appRole', 'guest');
    setState('room.context', {
      kind: 'pro',
      roomId: '000001',
      role: 'member',
      coordinatorId: null,
      epoch: 1,
      snapshotRevision: 1,
      capabilities: ['members.manage', 'room.configure'],
    });
  }

  beforeEach(() => {
    setState('network.appRole', 'host');
    setState('network.myId', 'host-device');
    initConnect();
  });

  it('says that the person left, and leaves whoever has the same number now alone', async () => {
    const requestKick = vi.fn();
    bus.on('network:request-kick-standard-room-member', requestKick);
    show(row('first-visit', 1));
    const confirm = press(KICK);
    show(row('second-visit', 1));
    confirm();

    await expectToast(t('toast.already_left_room', { name: 'Peer 1' }));
    expect(requestKick).not.toHaveBeenCalled();
  });

  it('still removes a person who signed in on the same connection meanwhile', async () => {
    const requestKick = vi.fn();
    bus.on('network:request-kick-standard-room-member', requestKick);
    show(row('one-visit', 1));
    const confirm = press(KICK);
    show(row('one-visit', 1, { memberId: 'signed-in-member', isAuthenticated: true }));
    confirm();

    await vi.waitFor(() =>
      expect(requestKick).toHaveBeenCalledExactlyOnceWith({ memberId: 'signed-in-member' }),
    );
    expect(vi.mocked(showToast)).not.toHaveBeenCalled();
  });

  it.each([
    ['one device', ['one-visit'], []],
    ['another device gone', ['one-visit', 'two-visit'], ['two-visit']],
  ])('still removes a person who signed out meanwhile with %s', async (_name, before, gone) => {
    const requestKick = vi.fn();
    bus.on('network:request-kick-standard-room-member', requestKick);
    const signedIn = { memberId: 'signed-in-member', isAuthenticated: true };
    show(...before.map((id, index) => row(id, index + 1, signedIn)));
    const confirm = press(KICK);
    show(row('one-visit', 1), ...gone.map((id) => row(id, 2, { status: 'disconnected' })));
    confirm();

    await vi.waitFor(() =>
      expect(requestKick).toHaveBeenCalledExactlyOnceWith({ memberId: 'peer:one-visit' }),
    );
    expect(vi.mocked(showToast)).not.toHaveBeenCalled();
  });

  it('still removes a PRO-room person who signed out on the same connection meanwhile', async () => {
    enterProRoom();
    show(row('one-visit', 1, { memberId: 'signed-in-member', isAuthenticated: true }));
    const confirm = press(KICK);
    show(row('one-visit', 1, { memberId: 'anonymous-member', isAuthenticated: false }));
    confirm();

    await vi.waitFor(() =>
      expect(mockedKickActiveProRoomMember).toHaveBeenCalledExactlyOnceWith('anonymous-member'),
    );
    expect(vi.mocked(showToast)).not.toHaveBeenCalled();
  });

  it('removes the signed-in person, not a device that signed out meanwhile', async () => {
    const requestKick = vi.fn();
    bus.on('network:request-kick-standard-room-member', requestKick);
    const signedIn = { memberId: 'signed-in-member', isAuthenticated: true };
    show(row('one-visit', 1, signedIn), row('two-visit', 2, signedIn));
    const confirm = press(KICK);
    show(row('one-visit', 1), row('two-visit', 2, signedIn));
    confirm();

    await vi.waitFor(() =>
      expect(requestKick).toHaveBeenCalledExactlyOnceWith({ memberId: 'signed-in-member' }),
    );
  });

  it('says that the right to remove people is gone', async () => {
    enterProRoom();
    show(row('friend-device', 1, { memberId: 'friend-member', isAuthenticated: true }));
    const confirm = press(KICK);
    setState('room.context', { ...getState('room.context'), capabilities: [] });
    confirm();

    await expectToast(t('toast.member_management_required'));
    expect(mockedKickActiveProRoomMember).not.toHaveBeenCalled();
  });

  it('says that a Standard-room administrator was revoked already', async () => {
    const requestRevoke = vi.fn();
    bus.on('network:revoke-standard-room-administrator', requestRevoke);
    show(row('admin-device', 1, { isOp: true }));
    const confirm = press(REVOKE);
    confirm();

    await expectToast(t('toast.administrator_already_revoked'));
    expect(requestRevoke).not.toHaveBeenCalled();
  });

  it.each([
    ['PARTICIPANT_NOT_FOUND', 404, 'toast.already_left_room'],
    ['PERSISTENCE_UNAVAILABLE', 503, 'error.network_generic'],
    ['SERVICE_MAINTENANCE', 503, 'error.service_maintenance'],
  ] as const)('explains the refused removal %s', async (code, status, key) => {
    enterProRoom();
    mockedKickActiveProRoomMember.mockRejectedValueOnce(new ProRoomApiError(code, status));
    show(row('friend-device', 1, { memberId: 'friend-member', isAuthenticated: true }));
    press(KICK)();

    await expectToast(t(key, { name: 'Peer 1' }));
  });

  it('explains a PRO grant for a person who just left and a revoke that was already done', async () => {
    enterProRoom();
    const permissions = {
      'media.add': true,
      'playback.control': true,
      'members.kick': true,
      'chat.notice': true,
    };
    // The room's directory is read again when the room context changes.
    await vi.waitFor(() => expect(mockedGetActiveProRoomAdministrators).toHaveBeenCalled());
    bus.emit('pro-room:administrators-updated', [
      {
        memberId: 'admin-member',
        memberDisplayNumber: 2,
        isAuthenticated: true,
        displayName: 'Admin',
        role: 'administrator',
        permissions,
        inheritedPermissions: [],
        onlineDeviceCount: 1,
      } as unknown as ProRoomAdministrator,
    ]);
    show(row('friend-device', 1, { memberId: 'friend-member', isAuthenticated: true }));

    mockedUpdateActiveProRoomAdministrator.mockRejectedValueOnce(
      new ProRoomApiError('MEMBER_NOT_FOUND', 404),
    );
    document
      .querySelector<HTMLButtonElement>('#connect-device-list .administrator-state-button.grant')!
      .click();
    await expectToast(t('toast.already_left_room', { name: 'Peer 1' }));

    vi.mocked(showToast).mockClear();
    mockedRevokeActiveProRoomAdministrator.mockRejectedValueOnce(
      new ProRoomApiError('ADMINISTRATOR_NOT_FOUND', 404),
    );
    press(REVOKE)();
    await expectToast(t('toast.administrator_already_revoked'));
  });
});

describe('member-level connection and administrator UI', () => {
  it('gives mobile and desktop member/admin names their Han order', () => {
    setState('network.appRole', 'host');
    setState(
      'network.standardRoomAdministrators',
      new Map([
        [
          'member-zh',
          {
            memberId: 'member-zh',
            memberDisplayNumber: 2,
            isAuthenticated: true,
            displayName: '這本書',
            permissions: {
              'media.add': true,
              'playback.control': true,
              'members.kick': false,
              'chat.notice': false,
            },
          },
        ],
      ]),
    );
    initConnect();

    bus.emit('network:device-list-update', [
      {
        id: 'host',
        label: 'Host',
        joinOrder: 0,
        status: 'connected',
        isHost: true,
        isOp: true,
      },
      {
        id: 'peer-zh',
        label: '这本书',
        joinOrder: 1,
        status: 'connected',
        isHost: false,
        isOp: false,
      },
      {
        id: 'admin-zh',
        label: '這本書',
        joinOrder: 2,
        status: 'connected',
        isHost: false,
        isOp: true,
        memberId: 'member-zh',
        memberDisplayNumber: 2,
        isAuthenticated: true,
      },
    ]);

    for (const listId of ['connect-device-list', 'desktop-device-list']) {
      const simplifiedName = Array.from(
        document.querySelectorAll<HTMLElement>(`#${listId} .d-name-label`),
      ).find((element) => element.textContent === '这本书');
      expect(simplifiedName?.classList, listId).toContain('user-text-font-zh-hans');
    }
    for (const listId of ['connect-administrator-list', 'desktop-administrator-list']) {
      const traditionalName = Array.from(
        document.querySelectorAll<HTMLElement>(`#${listId} .d-name-label`),
      ).find((element) => element.textContent === '這本書');
      expect(traditionalName?.classList, listId).toContain('user-text-font-zh-hant');
    }
  });

  it('names a device of an unknown kind with a phrase of its own', async () => {
    setLanguageMode('sv');
    await vi.waitFor(() => expect(t('connect.kick_yes')).toBe('Ta bort'));
    setState('network.appRole', 'guest');
    setState('network.myId', 'viewer-device');
    setState('room.context', {
      kind: 'pro',
      roomId: '000077',
      role: 'member',
      coordinatorId: null,
      epoch: 1,
      snapshotRevision: 1,
      capabilities: [],
    });
    initConnect();
    bus.emit(
      'network:device-list-update',
      [
        ['device-0002', 'ios'],
        ['device-0003', 'other'],
      ].map(([id, devicePlatform], joinOrder) => ({
        id,
        label: 'Friend',
        joinOrder,
        status: 'connected',
        isHost: false,
        isOp: false,
        memberId: 'friend-member',
        memberDisplayNumber: 2,
        isAuthenticated: true,
        devicePlatform,
      })),
    );
    const names = [...document.querySelectorAll('#connect-device-list .device-sub-name')];
    expect(names.map((name) => name.textContent)).toEqual([
      'iOS-enhet (0002)',
      'Annan enhet (0003)',
    ]);
  });

  it.each([
    [9, undefined],
    [12, '2'],
    [100, '3'],
  ])('sizes every number of the list for the longest one, #%i', (longest, digits) => {
    initConnect();
    const show = (memberDisplayNumber: number) =>
      bus.emit(
        'network:device-list-update',
        [3, memberDisplayNumber].map((number, index) => ({
          id: `device-${number}`,
          label: `Friend ${number}`,
          joinOrder: index + 1,
          status: 'connected',
          isHost: false,
          isOp: false,
          memberId: `member-${number}`,
          memberDisplayNumber: number,
          isAuthenticated: true,
        })),
      );
    show(longest);
    const list = document.getElementById('connect-device-list')!;
    const administrators = document.getElementById('connect-administrator-list')!;
    expect(list.dataset.orderDigits).toBe(digits);
    expect(administrators.dataset.orderDigits).toBe(digits);
    expect(list.querySelectorAll('.d-order')).toHaveLength(2);

    show(4);
    expect(list.dataset.orderDigits).toBeUndefined();
    expect(administrators.dataset.orderDigits).toBeUndefined();
  });

  it('asks once, with the name, before it revokes an administrator', async () => {
    setState('network.appRole', 'host');
    setState(
      'network.standardRoomAdministrators',
      new Map(
        ['Admin', 'Away'].map((displayName, index) => [
          `member-${displayName}`,
          {
            memberId: `member-${displayName}`,
            memberDisplayNumber: index + 1,
            isAuthenticated: true,
            displayName,
            permissions: { ...FULL_ADMIN_PERMISSIONS_FOR_TEST },
          },
        ]),
      ),
    );
    initConnect();
    bus.emit(
      'network:device-list-update',
      ['Host', 'Admin'].map((label, joinOrder) => ({
        id: `device-${joinOrder}`,
        label,
        joinOrder,
        status: 'connected',
        isHost: joinOrder === 0,
        isOp: true,
        ...(joinOrder === 0
          ? {}
          : { memberId: 'member-Admin', memberDisplayNumber: 1, isAuthenticated: true }),
      })),
    );
    const buttons = document.querySelectorAll<HTMLButtonElement>(
      '#connect-administrator-list .administrator-action-button.revoke',
    );
    expect(buttons).toHaveLength(2);
    const next = `\n${t('connect.administrator_revoke_next')}`;
    for (const [index, [name, second]] of [
      ['Admin', next],
      // Someone who is away does not stay in the room.
      ['Away', ''],
    ].entries()) {
      mockedShowDialog.mockClear();
      mockedShowDialog.mockResolvedValueOnce({ action: 'cancel' } as DialogResult);
      buttons[index]!.click();
      await vi.waitFor(() => expect(mockedShowDialog).toHaveBeenCalledOnce());
      const { title, message } = mockedShowDialog.mock.calls[0]![0] as {
        title: string;
        message: string;
      };
      expect(title).toBe(t('connect.administrator_revoke_title'));
      expect(message).toBe(
        `${t('connect.administrator_revoke_message', { name: name! })}${second}`,
      );
      expect(message).toContain(name);
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  });

  it('keeps the current member blue without a display-row background', async () => {
    const stylesheet = await readFile('css/style.css', 'utf8');
    expect(stylesheet).toMatch(
      /\.device-row\.is-current-member\s*{\s*background:\s*transparent;\s*}/,
    );
    expect(stylesheet).toMatch(
      /\.device-row\.is-current-member \.d-order,\s*\.device-row\.is-current-member \.d-name\s*{[^}]*color:\s*var\(--primary\);/s,
    );
  });

  it('groups only matching memberIds, keeps duplicate nicknames separate, and highlights my row', () => {
    setState('network.appRole', 'guest');
    setState('network.myId', 'minsu-phone');
    initConnect();

    bus.emit('network:device-list-update', [
      {
        id: 'host',
        label: 'Host',
        joinOrder: 0,
        status: 'connected',
        isHost: true,
        isOp: true,
      },
      {
        id: 'minsu-laptop',
        label: 'Minsu',
        joinOrder: 1,
        status: 'connected',
        isHost: false,
        isOp: false,
        memberId: 'member-minsu',
        memberDisplayNumber: 1,
        isAuthenticated: true,
        devicePlatform: 'windows',
      },
      {
        id: 'minsu-phone',
        label: 'Minsu',
        joinOrder: 2,
        status: 'connected',
        isHost: false,
        isOp: false,
        memberId: 'member-minsu',
        memberDisplayNumber: 1,
        isAuthenticated: true,
        devicePlatform: 'ios',
      },
      {
        id: 'minsu-tablet',
        label: 'Minsu',
        joinOrder: 3,
        status: 'connected',
        isHost: false,
        isOp: false,
        memberId: 'member-minsu',
        memberDisplayNumber: 1,
        isAuthenticated: true,
        devicePlatform: 'android',
      },
      {
        id: 'same-name-other-account',
        label: 'Minsu',
        joinOrder: 4,
        status: 'connected',
        isHost: false,
        isOp: false,
        memberId: 'member-other',
        memberDisplayNumber: 4,
        isAuthenticated: true,
      },
      {
        id: 'anonymous',
        label: 'Peer 5',
        joinOrder: 5,
        status: 'connected',
        isHost: false,
        isOp: false,
      },
    ]);

    const rows = document.querySelectorAll<HTMLElement>('#connect-device-list .device-row');
    expect(rows).toHaveLength(4);
    expect(document.getElementById('connect-device-title')?.textContent).toBe('연결된 기기 6대');
    expect([...rows].filter((row) => row.textContent?.includes('Minsu'))).toHaveLength(2);
    const mine = document.querySelector<HTMLElement>(
      '#connect-device-list .device-row.is-current-member',
    );
    expect(mine?.textContent).toContain('#1');
    expect(mine?.querySelector('.d-name-label')?.textContent).toBe('Minsu');
    expect(mine?.getAttribute('aria-current')).toBe('true');
    const mineEntry = mine?.closest<HTMLElement>('.device-entry');
    const toggle = mineEntry?.querySelector<HTMLButtonElement>('.device-expand-toggle');
    expect(toggle?.getAttribute('aria-expanded')).toBe('false');
    // The list sits closed in the shared downward reveal: never the hidden
    // attribute, which cannot slide.
    const reveal = mineEntry?.querySelector<HTMLElement>(':scope > .device-sublist-reveal');
    const sublist = mineEntry?.querySelector<HTMLElement>('.device-sublist');
    expect(reveal?.classList.contains('reveal-panel')).toBe(true);
    expect(reveal?.classList.contains('collapsed')).toBe(true);
    expect(reveal?.hasAttribute('inert')).toBe(true);
    expect(reveal?.children).toHaveLength(1);
    expect(reveal?.firstElementChild).toBe(sublist);
    expect(sublist?.hasAttribute('hidden')).toBe(false);
    expect(document.getElementById(toggle?.getAttribute('aria-controls') ?? '')).toBe(sublist);
    toggle?.click();
    expect(toggle?.getAttribute('aria-expanded')).toBe('true');
    expect(mineEntry?.querySelector(':scope > .device-sublist-reveal')).toBe(reveal);
    expect(reveal?.classList.contains('collapsed')).toBe(false);
    expect(reveal?.hasAttribute('inert')).toBe(false);
    expect(sublist?.hasAttribute('hidden')).toBe(false);
    const devices = mineEntry?.querySelectorAll<HTMLElement>('.device-subrow');
    expect(devices).toHaveLength(3);
    expect(devices?.[0]?.textContent).toContain('Windows');
    expect(devices?.[1]?.textContent).toContain('iOS');
    expect(devices?.[1]?.querySelector('.device-sub-name')?.textContent).toBe('iOS 기기 (HONE)');
    expect(devices?.[1]?.classList.contains('is-current-device')).toBe(true);
    expect(devices?.[1]?.getAttribute('aria-current')).toBe('true');
    expect(devices?.[2]?.textContent).toContain('Android');
  });

  it('keeps an expanded device sublist open across heartbeat rerenders and syncs both layouts', () => {
    setState('network.appRole', 'guest');
    setState('network.myId', 'viewer-device');
    setState('room.context', {
      kind: 'pro',
      roomId: '000077',
      role: 'member',
      coordinatorId: null,
      epoch: 1,
      snapshotRevision: 1,
      capabilities: [],
    });
    initConnect();
    const deviceList = [
      {
        id: 'viewer-device',
        label: 'Viewer',
        joinOrder: 0,
        status: 'connected',
        isHost: false,
        isOp: false,
        memberId: 'viewer-member',
        memberDisplayNumber: 1,
        isAuthenticated: true,
      },
      {
        id: 'friend-ios-A7F2',
        label: 'Friend',
        joinOrder: 1,
        status: 'connected',
        isHost: false,
        isOp: false,
        memberId: 'friend-member',
        memberDisplayNumber: 2,
        isAuthenticated: true,
        devicePlatform: 'ios',
      },
      {
        id: 'friend-windows-B9C4',
        label: 'Friend',
        joinOrder: 2,
        status: 'connected',
        isHost: false,
        isOp: false,
        memberId: 'friend-member',
        memberDisplayNumber: 2,
        isAuthenticated: true,
        devicePlatform: 'windows',
      },
    ];

    bus.emit('network:device-list-update', deviceList);
    const revealIn = (listId: string) =>
      document.querySelector<HTMLElement>(
        `#${listId} [data-member-id="friend-member"].device-entry > .device-sublist-reveal`,
      );
    const closedRevealsBefore = ['connect-device-list', 'desktop-device-list'].map(revealIn);
    const classChanges: { target: Node; oldValue: string | null }[] = [];
    const observer = new MutationObserver((records) => {
      for (const record of records) {
        classChanges.push({ target: record.target, oldValue: record.oldValue });
      }
    });
    observer.observe(document.body, {
      subtree: true,
      attributes: true,
      attributeFilter: ['class'],
      attributeOldValue: true,
    });
    document
      .querySelector<HTMLButtonElement>(
        '#connect-device-list [data-member-id="friend-member"] .device-expand-toggle',
      )
      ?.click();

    for (const [index, listId] of ['connect-device-list', 'desktop-device-list'].entries()) {
      const entry = document.querySelector<HTMLElement>(
        `#${listId} [data-member-id="friend-member"].device-entry`,
      );
      expect(entry?.querySelector('.device-expand-toggle')?.getAttribute('aria-expanded')).toBe(
        'true',
      );
      // The toggle opens the live list in both layouts, so it slides open.
      expect(revealIn(listId)).toBe(closedRevealsBefore[index]);
      expect(revealIn(listId)?.classList.contains('collapsed')).toBe(false);
      expect(revealIn(listId)?.hasAttribute('inert')).toBe(false);
      expect(entry?.querySelector('.device-sublist')?.hasAttribute('hidden')).toBe(false);
    }
    observer.takeRecords().forEach((record) => {
      classChanges.push({ target: record.target, oldValue: record.oldValue });
    });
    expect(
      classChanges.filter(
        (change) =>
          change.target instanceof HTMLElement &&
          change.target.matches('.device-sublist-reveal') &&
          change.oldValue?.split(' ').includes('collapsed'),
      ),
    ).toHaveLength(2);

    classChanges.length = 0;
    bus.emit('network:device-list-update', deviceList);
    observer.takeRecords().forEach((record) => {
      classChanges.push({ target: record.target, oldValue: record.oldValue });
    });
    observer.disconnect();

    for (const listId of ['connect-device-list', 'desktop-device-list']) {
      const entry = document.querySelector<HTMLElement>(
        `#${listId} [data-member-id="friend-member"].device-entry`,
      );
      expect(entry?.querySelector('.device-expand-toggle')?.getAttribute('aria-expanded')).toBe(
        'true',
      );
      // A rebuilt open list starts open: the update never replays the motion.
      expect(revealIn(listId)?.classList.contains('collapsed')).toBe(false);
      expect(revealIn(listId)?.hasAttribute('inert')).toBe(false);
      expect(entry?.querySelector('.device-sublist')?.hasAttribute('hidden')).toBe(false);
      expect(entry?.querySelectorAll('.device-subrow')).toHaveLength(2);
    }
    expect(
      classChanges.filter(
        (change) =>
          change.target instanceof HTMLElement && change.target.matches('.device-sublist-reveal'),
      ),
    ).toEqual([]);
    const mobileControls = document
      .querySelector<HTMLButtonElement>(
        '#connect-device-list [data-member-id="friend-member"] .device-expand-toggle',
      )
      ?.getAttribute('aria-controls');
    const desktopControls = document
      .querySelector<HTMLButtonElement>(
        '#desktop-device-list [data-member-id="friend-member"] .device-expand-toggle',
      )
      ?.getAttribute('aria-controls');
    expect(mobileControls).not.toBe(desktopControls);
    for (const controls of [mobileControls, desktopControls]) {
      const sublist = document.getElementById(controls ?? '');
      expect(sublist?.matches('ul.device-sublist')).toBe(true);
      expect(sublist?.parentElement?.matches('.device-sublist-reveal')).toBe(true);
      expect(sublist?.parentElement?.children).toHaveLength(1);
    }
  });

  it('closes an open device list in place in both layouts, its rows leaving the tab order at once', () => {
    setState('network.appRole', 'guest');
    setState('network.myId', 'viewer-device');
    setState('room.context', {
      kind: 'pro',
      roomId: '000000',
      role: 'member',
      coordinatorId: null,
      epoch: 1,
      snapshotRevision: 1,
      capabilities: [],
    });
    initConnect();
    const proofDevice = (id: string, joinOrder: number) => ({
      id,
      label: 'proof-member',
      joinOrder,
      status: 'connected',
      isHost: false,
      isOp: false,
      memberId: 'proof-member',
      memberDisplayNumber: 2,
      isAuthenticated: true,
    });
    bus.emit('network:device-list-update', [
      {
        id: 'viewer-device',
        label: 'Viewer',
        joinOrder: 0,
        status: 'connected',
        isHost: false,
        isOp: false,
        memberId: 'viewer-member',
        memberDisplayNumber: 1,
        isAuthenticated: true,
      },
      proofDevice('proof-device-1', 1),
      proofDevice('proof-device-2', 2),
      proofDevice('proof-device-3', 3),
    ]);
    const layouts = ['connect-device-list', 'desktop-device-list'];
    const entryIn = (listId: string) =>
      document.querySelector<HTMLElement>(
        `#${listId} [data-member-id="proof-member"].device-entry`,
      );
    const toggleIn = (listId: string) =>
      entryIn(listId)?.querySelector<HTMLButtonElement>('.device-expand-toggle');
    const revealIn = (listId: string) =>
      entryIn(listId)?.querySelector<HTMLElement>(':scope > .device-sublist-reveal');

    toggleIn('desktop-device-list')?.click();
    const openEntries = layouts.map(entryIn);
    const openToggles = layouts.map(toggleIn);
    const openReveals = layouts.map(revealIn);
    for (const reveal of openReveals) {
      expect(reveal?.classList.contains('collapsed')).toBe(false);
      expect(reveal?.querySelectorAll('.device-subrow')).toHaveLength(3);
    }

    toggleIn('connect-device-list')?.click();
    for (const [index, listId] of layouts.entries()) {
      // The same live nodes close, so the list slides shut instead of
      // vanishing with a rebuild.
      expect(entryIn(listId)).toBe(openEntries[index]);
      expect(toggleIn(listId)).toBe(openToggles[index]);
      expect(revealIn(listId)).toBe(openReveals[index]);
      expect(toggleIn(listId)?.getAttribute('aria-expanded')).toBe('false');
      expect(toggleIn(listId)?.classList.contains('active')).toBe(false);
      expect(revealIn(listId)?.classList.contains('collapsed')).toBe(true);
      expect(revealIn(listId)?.hasAttribute('inert')).toBe(true);
      expect(revealIn(listId)?.querySelector('.device-sublist')?.hasAttribute('hidden')).toBe(
        false,
      );
    }
  });

  it('disconnects one selected PRO device without using the account-wide kick action', async () => {
    setState('network.appRole', 'guest');
    setState('network.myId', 'owner-device');
    setState('room.context', {
      kind: 'pro',
      roomId: '000078',
      role: 'coordinator',
      coordinatorId: null,
      epoch: 1,
      snapshotRevision: 1,
      capabilities: ['members.manage', 'room.configure'],
    });
    mockedShowDialog.mockResolvedValue({ action: 'ok' });
    initConnect();
    bus.emit('pro-room:administrators-updated', [
      {
        memberId: 'owner-member',
        memberDisplayNumber: 0,
        isAuthenticated: true,
        displayName: 'Owner',
        role: 'owner',
        permissions: { ...FULL_ADMIN_PERMISSIONS_FOR_TEST },
        inheritedPermissions: ['media.add', 'playback.control', 'members.kick', 'chat.notice'],
        onlineDeviceCount: 1,
      },
    ]);
    const supportedDeviceList: Array<Record<string, unknown>> = [
      {
        id: 'owner-device',
        label: 'Owner',
        joinOrder: 0,
        status: 'connected',
        isHost: true,
        isOp: true,
        memberId: 'owner-member',
        memberDisplayNumber: 0,
        isAuthenticated: true,
        devicePlatform: 'windows',
      },
      {
        id: 'friend-ios-A7F2',
        label: 'Friend',
        joinOrder: 1,
        status: 'connected',
        isHost: false,
        isOp: false,
        memberId: 'friend-member',
        memberDisplayNumber: 2,
        isAuthenticated: true,
        devicePlatform: 'ios',
      },
      {
        id: 'friend-windows-B9C4',
        label: 'Friend',
        joinOrder: 2,
        status: 'connected',
        isHost: false,
        isOp: false,
        memberId: 'friend-member',
        memberDisplayNumber: 2,
        isAuthenticated: true,
        devicePlatform: 'windows',
      },
    ];
    bus.emit('network:device-list-update', supportedDeviceList);
    const targetEntry = document.querySelector<HTMLElement>(
      '#connect-device-list [data-member-id="friend-member"].device-entry',
    );
    vi.mocked(playUiTouchSoundForPress).mockClear();
    targetEntry?.querySelector<HTMLButtonElement>('.device-expand-toggle')?.click();
    expect(targetEntry?.querySelector('.device-expand-toggle')?.getAttribute('aria-expanded')).toBe(
      'true',
    );
    const kickPhysicalDeviceButton = targetEntry?.querySelector<HTMLButtonElement>(
      '.btn-kick-physical-device',
    );
    expect(kickPhysicalDeviceButton?.getAttribute('aria-label')).toBe('iOS 기기 (A7F2) 내보내기');
    kickPhysicalDeviceButton?.click();
    // Both stop their click, so both report the press to the touch sound.
    expect(playUiTouchSoundForPress).toHaveBeenCalledTimes(2);

    expect(mockedShowDialog).toHaveBeenCalledWith({
      title: '기기 내보내기',
      message: 'iOS 기기 (A7F2)를 내보낼까요?\n방 코드를 알면 다시 들어올 수 있어요.',
      buttonText: '내보내기',
      secondaryText: '취소',
    });

    await vi.waitFor(() =>
      expect(mockedKickActiveProRoomPresence).toHaveBeenCalledWith('friend-ios-A7F2'),
    );
    expect(mockedKickActiveProRoomMember).not.toHaveBeenCalled();
  });

  it('lets the PRO owner disconnect only a sibling device while protecting the current and offline devices', async () => {
    setState('network.appRole', 'guest');
    setState('network.myId', 'owner-current-A7F1');
    setState('room.context', {
      kind: 'pro',
      roomId: '000079',
      role: 'coordinator',
      coordinatorId: null,
      epoch: 1,
      snapshotRevision: 1,
      capabilities: ['members.manage', 'room.configure'],
    });
    mockedShowDialog.mockResolvedValue({ action: 'ok' });
    initConnect();
    bus.emit('pro-room:administrators-updated', [
      {
        memberId: 'owner-member',
        memberDisplayNumber: 0,
        isAuthenticated: true,
        displayName: 'Owner',
        role: 'owner',
        permissions: { ...FULL_ADMIN_PERMISSIONS_FOR_TEST },
        inheritedPermissions: ['media.add', 'playback.control', 'members.kick', 'chat.notice'],
        onlineDeviceCount: 2,
      },
    ]);
    bus.emit('network:device-list-update', [
      {
        id: 'owner-current-A7F1',
        label: 'Owner',
        joinOrder: 0,
        status: 'connected',
        isHost: true,
        isOp: true,
        memberId: 'owner-member',
        memberDisplayNumber: 0,
        isAuthenticated: true,
        devicePlatform: 'windows',
      },
      {
        id: 'owner-sibling-A7F2',
        label: 'Owner',
        joinOrder: 1,
        status: 'connected',
        // Every owner presence is projected as a host-like product role in
        // PRO rooms. That must not hide the exact action for my other device.
        isHost: true,
        isOp: true,
        memberId: 'owner-member',
        memberDisplayNumber: 0,
        isAuthenticated: true,
        devicePlatform: 'ios',
      },
      {
        id: 'owner-offline-A7F3',
        label: 'Owner',
        joinOrder: 2,
        status: 'disconnected',
        isHost: true,
        isOp: true,
        memberId: 'owner-member',
        memberDisplayNumber: 0,
        isAuthenticated: true,
        devicePlatform: 'android',
      },
    ]);

    const ownerEntry = document.querySelector<HTMLElement>(
      '#connect-device-list [data-member-id="owner-member"].device-entry',
    );
    ownerEntry?.querySelector<HTMLButtonElement>('.device-expand-toggle')?.click();
    const current = ownerEntry?.querySelector<HTMLElement>('[data-device-id="owner-current-A7F1"]');
    const sibling = ownerEntry?.querySelector<HTMLElement>('[data-device-id="owner-sibling-A7F2"]');
    const offline = ownerEntry?.querySelector<HTMLElement>('[data-device-id="owner-offline-A7F3"]');

    expect(current?.getAttribute('aria-current')).toBe('true');
    expect(current?.querySelector('.btn-kick-physical-device')).toBeNull();
    expect(current?.querySelector('.sr-only')?.textContent).toContain('현재');
    expect(offline?.querySelector('.btn-kick-physical-device')).toBeNull();
    expect(ownerEntry?.querySelector('.btn-kick-device')).toBeNull();

    const kickSibling = sibling?.querySelector<HTMLButtonElement>('.btn-kick-physical-device');
    expect(kickSibling?.getAttribute('aria-label')).toContain('iOS');
    expect(kickSibling?.getAttribute('aria-label')).toContain('A7F2');
    kickSibling?.click();

    await vi.waitFor(() =>
      expect(mockedKickActiveProRoomPresence).toHaveBeenCalledWith('owner-sibling-A7F2'),
    );
    expect(mockedKickActiveProRoomPresence).toHaveBeenCalledTimes(1);
    expect(mockedKickActiveProRoomMember).not.toHaveBeenCalled();
  });

  it('lets the standard-room host disconnect an authenticated sibling without targeting itself', async () => {
    setState('network.appRole', 'host');
    setState('network.myId', 'standard-host-current');
    setState('network.hostConn', null);
    setState('room.context', {
      kind: 'standard',
      roomId: '123456',
      role: 'coordinator',
      coordinatorId: 'standard-host-current',
      epoch: 0,
      snapshotRevision: 0,
      capabilities: [],
    });
    mockedShowDialog.mockResolvedValue({ action: 'ok' });
    const requestExactKick = vi.fn();
    bus.on('network:request-kick-standard-room-device', requestExactKick);
    initConnect();
    const devices: Array<Record<string, unknown>> = [
      {
        id: 'standard-host-current',
        label: 'Standard owner',
        joinOrder: 0,
        status: 'connected',
        isHost: true,
        isOp: true,
        memberId: 'standard-owner-member',
        memberDisplayNumber: 0,
        isAuthenticated: true,
        devicePlatform: 'windows',
      },
      {
        id: 'standard-owner-sibling',
        label: 'Standard owner',
        joinOrder: 1,
        status: 'connected',
        isHost: false,
        isOp: true,
        memberId: 'standard-owner-member',
        memberDisplayNumber: 0,
        isAuthenticated: true,
        devicePlatform: 'ios',
      },
    ];
    bus.emit('network:device-list-update', devices);

    const ownerEntry = document.querySelector<HTMLElement>(
      '#connect-device-list [data-member-id="standard-owner-member"].device-entry',
    );
    ownerEntry?.querySelector<HTMLButtonElement>('.device-expand-toggle')?.click();
    expect(
      ownerEntry?.querySelector(
        '[data-device-id="standard-host-current"] .btn-kick-physical-device',
      ),
    ).toBeNull();

    const siblingKick = ownerEntry?.querySelector<HTMLButtonElement>(
      '[data-device-id="standard-owner-sibling"] .btn-kick-physical-device',
    );
    siblingKick?.click();

    await vi.waitFor(() =>
      expect(requestExactKick).toHaveBeenCalledWith({ peerId: 'standard-owner-sibling' }),
    );
    expect(requestExactKick).toHaveBeenCalledTimes(1);

    let resolveOfflineDialog!: (result: DialogResult) => void;
    mockedShowDialog.mockReturnValueOnce(
      new Promise<DialogResult>((resolve) => {
        resolveOfflineDialog = resolve;
      }),
    );
    const siblingName = siblingKick
      ?.closest('.device-subrow')
      ?.querySelector('.device-sub-name')?.textContent;
    siblingKick?.click();
    bus.emit(
      'network:device-list-update',
      devices.map((device) =>
        device.id === 'standard-owner-sibling' ? { ...device, status: 'disconnected' } : device,
      ),
    );
    resolveOfflineDialog({ action: 'ok' });
    await vi.waitFor(() =>
      // One device is gone, and its person may still be in the room.
      expect(vi.mocked(showToast)).toHaveBeenCalledExactlyOnceWith(
        t('toast.device_disconnected', { name: siblingName! }),
      ),
    );
    expect(requestExactKick).toHaveBeenCalledTimes(1);

    bus.emit('network:device-list-update', devices);
    const refreshedEntry = document.querySelector<HTMLElement>(
      '#connect-device-list [data-member-id="standard-owner-member"].device-entry',
    );
    refreshedEntry?.querySelector<HTMLButtonElement>('.device-expand-toggle')?.click();
    const refreshedSiblingKick = refreshedEntry?.querySelector<HTMLButtonElement>(
      '[data-device-id="standard-owner-sibling"] .btn-kick-physical-device',
    );
    let resolveRoomSwitchDialog!: (result: DialogResult) => void;
    mockedShowDialog.mockReturnValueOnce(
      new Promise<DialogResult>((resolve) => {
        resolveRoomSwitchDialog = resolve;
      }),
    );
    refreshedSiblingKick?.click();
    setState('room.context', {
      kind: 'standard',
      roomId: '654321',
      role: 'coordinator',
      coordinatorId: 'standard-host-current',
      epoch: 1,
      snapshotRevision: 0,
      capabilities: [],
    });
    resolveRoomSwitchDialog({ action: 'ok' });
    await Promise.resolve();
    expect(requestExactKick).toHaveBeenCalledTimes(1);
  });

  it('keeps sibling exact actions capability-gated and protects other PRO authorities', () => {
    setState('network.appRole', 'guest');
    setState('network.myId', 'controller-current');
    const authorizedContext: RoomContext = {
      kind: 'pro',
      roomId: '000080',
      role: 'member',
      coordinatorId: null,
      epoch: 1,
      snapshotRevision: 1,
      capabilities: ['members.manage'],
    };
    setState('room.context', authorizedContext);
    initConnect();
    bus.emit('pro-room:administrators-updated', [
      {
        memberId: 'owner-member',
        memberDisplayNumber: 0,
        isAuthenticated: true,
        displayName: 'Owner',
        role: 'owner',
        permissions: { ...FULL_ADMIN_PERMISSIONS_FOR_TEST },
        inheritedPermissions: ['media.add', 'playback.control', 'members.kick', 'chat.notice'],
        onlineDeviceCount: 2,
      },
      {
        memberId: 'controller-member',
        memberDisplayNumber: 1,
        isAuthenticated: true,
        displayName: 'Controller',
        role: 'controller',
        permissions: { ...FULL_ADMIN_PERMISSIONS_FOR_TEST },
        inheritedPermissions: [],
        onlineDeviceCount: 2,
      },
      {
        memberId: 'other-controller-member',
        memberDisplayNumber: 2,
        isAuthenticated: true,
        displayName: 'Other controller',
        role: 'controller',
        permissions: { ...FULL_ADMIN_PERMISSIONS_FOR_TEST },
        inheritedPermissions: [],
        onlineDeviceCount: 2,
      },
    ]);
    const devices = [
      {
        id: 'owner-a',
        label: 'Owner',
        joinOrder: 0,
        status: 'connected',
        isHost: true,
        isOp: true,
        memberId: 'owner-member',
        memberDisplayNumber: 0,
        isAuthenticated: true,
        devicePlatform: 'windows',
      },
      {
        id: 'owner-b',
        label: 'Owner',
        joinOrder: 1,
        status: 'connected',
        isHost: true,
        isOp: true,
        memberId: 'owner-member',
        memberDisplayNumber: 0,
        isAuthenticated: true,
        devicePlatform: 'ios',
      },
      {
        id: 'controller-current',
        label: 'Controller',
        joinOrder: 2,
        status: 'connected',
        isHost: false,
        isOp: true,
        memberId: 'controller-member',
        memberDisplayNumber: 1,
        isAuthenticated: true,
        devicePlatform: 'windows',
      },
      {
        id: 'controller-sibling',
        label: 'Controller',
        joinOrder: 3,
        status: 'connected',
        isHost: false,
        isOp: true,
        memberId: 'controller-member',
        memberDisplayNumber: 1,
        isAuthenticated: true,
        devicePlatform: 'ios',
      },
      {
        id: 'other-controller-a',
        label: 'Other controller',
        joinOrder: 4,
        status: 'connected',
        isHost: false,
        isOp: true,
        memberId: 'other-controller-member',
        memberDisplayNumber: 2,
        isAuthenticated: true,
        devicePlatform: 'android',
      },
      {
        id: 'other-controller-b',
        label: 'Other controller',
        joinOrder: 5,
        status: 'connected',
        isHost: false,
        isOp: true,
        memberId: 'other-controller-member',
        memberDisplayNumber: 2,
        isAuthenticated: true,
        devicePlatform: 'linux',
      },
    ];
    bus.emit('network:device-list-update', devices);

    const entry = (memberId: string) =>
      document.querySelector<HTMLElement>(
        `#connect-device-list [data-member-id="${memberId}"].device-entry`,
      );
    for (const memberId of ['owner-member', 'controller-member', 'other-controller-member']) {
      entry(memberId)?.querySelector<HTMLButtonElement>('.device-expand-toggle')?.click();
    }

    expect(
      entry('controller-member')?.querySelector(
        '[data-device-id="controller-sibling"] .btn-kick-physical-device',
      ),
    ).not.toBeNull();
    expect(entry('owner-member')?.querySelector('.btn-kick-physical-device')).toBeNull();
    expect(entry('other-controller-member')?.querySelector('.btn-kick-physical-device')).toBeNull();

    setState('room.context', { ...authorizedContext, capabilities: [] });
    bus.emit('network:device-list-update', devices);
    expect(entry('controller-member')?.querySelector('.btn-kick-physical-device')).toBeNull();
  });

  it('shows connected standard administrators to non-host participants from the live projection', () => {
    setState('network.appRole', 'guest');
    setState('network.myId', 'viewer');
    setState('network.hostConn', makeConnection('host'));
    setState(
      'network.standardRoomAdministrators',
      new Map([
        [
          'stale-host-local-entry',
          {
            memberId: 'stale-host-local-entry',
            memberDisplayNumber: 9,
            isAuthenticated: true,
            displayName: 'Must not leak from old host state',
            permissions: {
              'media.add': true,
              'playback.control': true,
              'members.kick': true,
              'chat.notice': true,
            },
          },
        ],
      ]),
    );
    initConnect();

    bus.emit('network:device-list-update', [
      {
        id: 'host',
        label: 'Host',
        joinOrder: 0,
        status: 'connected',
        isHost: true,
        isOp: true,
      },
      {
        id: 'admin-phone',
        label: 'Minsu',
        joinOrder: 1,
        status: 'connected',
        isHost: false,
        isOp: true,
        memberId: 'member-minsu',
        memberDisplayNumber: 1,
        isAuthenticated: true,
        capabilities: ['media.add', 'playback.control', 'chat.notice'],
      },
      {
        id: 'viewer',
        label: 'Viewer',
        joinOrder: 2,
        status: 'connected',
        isHost: false,
        isOp: false,
      },
    ]);

    const rows = document.querySelectorAll<HTMLElement>(
      '#connect-administrator-list .administrator-row',
    );
    expect(rows).toHaveLength(2);
    expect(document.body.textContent).not.toContain('Must not leak from old host state');
    expect(rows[1]?.dataset.memberId).toBe('member-minsu');
    expect(rows[1]?.textContent).toContain('Minsu');
    expect(rows[1]?.querySelector('.administrator-action-button')).toBeNull();
    expect(rows[0]?.querySelector('.administrator-crown')?.getAttribute('aria-label')).toBe(
      '방 소유자',
    );
    expect(rows[1]?.querySelector('.administrator-crown')?.getAttribute('aria-label')).toBe(
      '관리자',
    );
  });

  // Old-version removal train 2 (A-4): a live administrator row grants media
  // and playback only from its listed capabilities; there is no default for a
  // row that lists none.
  it.each([
    ['no capabilities', [] as string[]],
    ['effects.control only', ['effects.control']],
  ])(
    'grants a live administrator row with %s no media or playback permission',
    (_label, capabilities) => {
      setState('network.appRole', 'host');
      setState('network.myId', 'host-device');
      initConnect();

      bus.emit('network:device-list-update', [
        {
          id: 'host-device',
          label: 'Host',
          joinOrder: 0,
          status: 'connected',
          isHost: true,
          isOp: true,
        },
        {
          id: 'admin-device',
          label: 'Admin',
          joinOrder: 1,
          status: 'connected',
          isHost: false,
          isOp: true,
          memberId: 'admin-member',
          memberDisplayNumber: 1,
          isAuthenticated: true,
          capabilities,
        },
      ]);

      document
        .querySelector<HTMLButtonElement>(
          '#connect-administrator-list [data-member-id="admin-member"] .administrator-action-button.settings',
        )
        ?.click();

      expect(
        document.getElementById('administrator-permissions-overlay')?.classList.contains('show'),
      ).toBe(true);
      for (const key of ['media.add', 'playback.control', 'members.kick', 'chat.notice']) {
        expect(
          document
            .querySelector(`[data-administrator-permission="${key}"]`)
            ?.getAttribute('aria-checked'),
        ).toBe('false');
      }
    },
  );

  it('groups the owner account while keeping the current device physically non-host', () => {
    setState('network.appRole', 'guest');
    setState('network.myId', 'guest-phone');
    initConnect();

    bus.emit('network:device-list-update', [
      {
        id: 'host-browser',
        label: 'Minsu',
        joinOrder: 0,
        status: 'connected',
        isHost: true,
        isOp: true,
        memberId: 'member-minsu',
        memberDisplayNumber: 0,
        isAuthenticated: true,
      },
      {
        id: 'guest-phone',
        label: 'Minsu',
        joinOrder: 1,
        status: 'connected',
        isHost: false,
        isOp: true,
        memberId: 'member-minsu',
        memberDisplayNumber: 0,
        isAuthenticated: true,
        capabilities: [
          'media.add',
          'queue.mutate',
          'playback.control',
          'effects.control',
          'asset.upload',
          'members.manage',
          'chat.notice',
          'room.configure',
        ],
      },
    ]);

    const current = document.querySelector<HTMLElement>(
      '#connect-device-list .device-row.is-current-member',
    );
    const owner = document.querySelector<HTMLElement>(
      '#connect-administrator-list .administrator-row',
    );
    expect(current?.dataset.currentDeviceRole).toBe('administrator');
    expect(owner?.dataset.memberId).toBe('member-minsu');
  });

  it('includes the owner in the administrator count and keeps offline accounts visible', () => {
    setState('network.appRole', 'host');
    setState(
      'network.standardRoomAdministrators',
      new Map([
        [
          'member-online',
          {
            memberId: 'member-online',
            memberDisplayNumber: 1,
            isAuthenticated: true,
            displayName: 'Online admin',
            permissions: {
              'media.add': true,
              'playback.control': true,
              'members.kick': false,
              'chat.notice': false,
            },
          },
        ],
        [
          'member-offline',
          {
            memberId: 'member-offline',
            memberDisplayNumber: 2,
            isAuthenticated: true,
            displayName: 'Offline admin',
            permissions: {
              'media.add': true,
              'playback.control': false,
              'members.kick': false,
              'chat.notice': false,
            },
          },
        ],
      ]),
    );
    initConnect();

    bus.emit('network:device-list-update', [
      {
        id: 'host',
        label: 'Host',
        joinOrder: 0,
        status: 'connected',
        isHost: true,
        isOp: true,
      },
      {
        id: 'admin-device',
        label: 'Online admin',
        joinOrder: 1,
        status: 'connected',
        isHost: false,
        isOp: true,
        memberId: 'member-online',
        memberDisplayNumber: 1,
        isAuthenticated: true,
      },
    ]);

    expect(document.getElementById('connect-administrator-title')?.textContent).toBe('관리자 3명');
    const rows = document.querySelectorAll<HTMLElement>(
      '#connect-administrator-list .administrator-row',
    );
    expect(rows).toHaveLength(3);
    expect(rows[0]?.querySelector('.administrator-crown.owner')).not.toBeNull();
    expect(rows[2]?.classList.contains('is-offline')).toBe(true);
    expect(rows[2]?.textContent).toContain('Offline admin');
    expect(rows[0]?.querySelector('.administrator-action-button')).toBeNull();
    expect(rows[1]?.querySelectorAll('.administrator-action-button')).toHaveLength(2);
    expect(
      rows[1]?.querySelector('.administrator-action-button.revoke > svg > path')?.getAttribute('d'),
    ).toBe(
      'M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z',
    );
    expect(
      rows[1]?.querySelector<HTMLElement>('.administrator-action-button.revoke')?.dataset
        .administratorState,
    ).toBeUndefined();
  });

  it('orders ordinary-room administrators by presence and deterministic offline nickname', () => {
    setState('network.appRole', 'host');
    const administrator = (memberId: string, memberDisplayNumber: number, displayName: string) => ({
      memberId,
      memberDisplayNumber,
      isAuthenticated: true,
      displayName,
      permissions: { ...FULL_ADMIN_PERMISSIONS_FOR_TEST },
    });
    setState(
      'network.standardRoomAdministrators',
      new Map([
        ['member-zulu', administrator('member-zulu', 1, 'Zulu Offline')],
        ['member-korean', administrator('member-korean', 3, '가나다 Offline')],
        ['member-same-z', administrator('member-same-z', 4, 'Same Offline')],
        ['member-online-high', administrator('member-online-high', 7, 'Online High')],
        ['member-alpha', administrator('member-alpha', 8, 'Alpha Offline')],
        ['member-same-a', administrator('member-same-a', 9, 'Same Offline')],
        ['member-online-low', administrator('member-online-low', 2, 'Online Low')],
      ]),
    );
    initConnect();

    bus.emit('network:device-list-update', [
      {
        id: 'host',
        label: 'Host',
        joinOrder: 0,
        status: 'connected',
        isHost: true,
        isOp: true,
      },
      {
        id: 'online-high-device',
        label: 'Online High',
        joinOrder: 7,
        status: 'connected',
        isHost: false,
        isOp: true,
        memberId: 'member-online-high',
        memberDisplayNumber: 7,
        isAuthenticated: true,
      },
      {
        id: 'online-low-device',
        label: 'Online Low',
        joinOrder: 2,
        status: 'connected',
        isHost: false,
        isOp: true,
        memberId: 'member-online-low',
        memberDisplayNumber: 2,
        isAuthenticated: true,
      },
    ]);

    const expectedMemberIds = [
      'peer:host',
      'member-online-low',
      'member-online-high',
      'member-alpha',
      'member-same-a',
      'member-same-z',
      'member-zulu',
      'member-korean',
    ];
    for (const listId of ['connect-administrator-list', 'desktop-administrator-list']) {
      const rows = Array.from(
        document.querySelectorAll<HTMLElement>(`#${listId} .administrator-row`),
      );
      expect(
        rows.map((row) => row.dataset.memberId),
        listId,
      ).toEqual(expectedMemberIds);
      expect(rows.slice(1, 3).every((row) => !row.classList.contains('is-offline'))).toBe(true);
      expect(rows.slice(3).every((row) => row.classList.contains('is-offline'))).toBe(true);
    }
  });

  it('shows one administrator for an owner-only PRO room', () => {
    setState('network.appRole', 'guest');
    setState('network.myId', 'owner-device');
    setState('room.context', {
      kind: 'pro',
      roomId: '000001',
      role: 'member',
      coordinatorId: null,
      epoch: 1,
      snapshotRevision: 1,
      capabilities: ['room.configure'],
    });
    initConnect();

    bus.emit('pro-room:administrators-updated', [
      {
        memberId: 'owner-member',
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
    ]);

    expect(document.getElementById('connect-administrator-title')?.textContent).toBe('관리자 1명');
    expect(
      document.querySelectorAll('#connect-administrator-list .administrator-row'),
    ).toHaveLength(1);
  });

  it('preserves the PRO server order on mobile and desktop and keeps actions member-bound', async () => {
    setState('network.appRole', 'guest');
    setState('network.myId', 'owner-device');
    setState('room.context', {
      kind: 'pro',
      roomId: '000001',
      role: 'member',
      coordinatorId: null,
      epoch: 1,
      snapshotRevision: 1,
      capabilities: ['room.configure'],
    });
    const administrator = (
      memberId: string,
      memberDisplayNumber: number,
      displayName: string,
      onlineDeviceCount: number,
      role: 'owner' | 'controller' = 'controller',
    ): ProRoomAdministrator => ({
      memberId,
      memberDisplayNumber,
      isAuthenticated: true,
      displayName,
      role,
      permissions: { ...FULL_ADMIN_PERMISSIONS_FOR_TEST },
      inheritedPermissions:
        role === 'owner' ? ['media.add', 'playback.control', 'members.kick', 'chat.notice'] : [],
      onlineDeviceCount,
    });
    // This fixture is deliberately not locally sortable by presence, member
    // number, or nickname. The client must treat the Worker projection as the
    // canonical sequence instead of introducing a second ordering policy.
    const projection = [
      administrator('owner-member', 0, 'Owner', 0, 'owner'),
      administrator('member-online-high', 7, 'Online High', 2),
      administrator('member-alpha', 1, 'Alpha Offline', 0),
      administrator('member-online-low', 2, 'Online Low', 1),
      administrator('member-same-z', 4, 'Same Offline', 0),
      administrator('member-same-a', 9, 'Same Offline', 0),
    ];
    const expectedMemberIds = projection.map(({ memberId }) => memberId);
    mockedGetActiveProRoomAdministrators.mockReturnValue(projection);
    mockedShowDialog.mockResolvedValue({ action: 'ok' });
    initConnect();
    bus.emit('pro-room:administrators-updated', projection);

    for (const listId of ['connect-administrator-list', 'desktop-administrator-list']) {
      const rows = Array.from(
        document.querySelectorAll<HTMLElement>(`#${listId} .administrator-row`),
      );
      expect(
        rows.map((row) => row.dataset.memberId),
        listId,
      ).toEqual(expectedMemberIds);
    }

    const mobileRows = document.querySelectorAll<HTMLElement>(
      '#connect-administrator-list .administrator-row',
    );
    expect(mobileRows[5]?.dataset.memberId).toBe('member-same-a');
    mobileRows[5]
      ?.querySelector<HTMLButtonElement>('.administrator-action-button.settings')
      ?.click();
    document.getElementById('btn-administrator-permissions-save')?.click();
    await vi.waitFor(() =>
      expect(mockedUpdateActiveProRoomAdministrator).toHaveBeenCalledWith(
        'member-same-a',
        FULL_ADMIN_PERMISSIONS_FOR_TEST,
      ),
    );

    const desktopRows = document.querySelectorAll<HTMLElement>(
      '#desktop-administrator-list .administrator-row',
    );
    expect(desktopRows[2]?.dataset.memberId).toBe('member-alpha');
    vi.mocked(playUiTouchSoundForPress).mockClear();
    desktopRows[2]
      ?.querySelector<HTMLButtonElement>('.administrator-action-button.revoke')
      ?.click();
    await vi.waitFor(() =>
      expect(mockedRevokeActiveProRoomAdministrator).toHaveBeenCalledWith('member-alpha'),
    );
    expect(playUiTouchSoundForPress).toHaveBeenCalledOnce();
  });

  it('uses the edited member name as the localized accessible permission-dialog title', async () => {
    setState('network.appRole', 'guest');
    setState('network.myId', 'owner-device');
    setState('room.context', {
      kind: 'pro',
      roomId: '000001',
      role: 'member',
      coordinatorId: null,
      epoch: 1,
      snapshotRevision: 1,
      capabilities: ['room.configure'],
    });
    const administrators: ProRoomAdministrator[] = [
      {
        memberId: 'owner-member',
        memberDisplayNumber: 0,
        isAuthenticated: true,
        displayName: 'Owner',
        role: 'owner',
        permissions: { ...FULL_ADMIN_PERMISSIONS_FOR_TEST },
        inheritedPermissions: ['media.add', 'playback.control', 'members.kick', 'chat.notice'],
        onlineDeviceCount: 1,
      },
      {
        memberId: 'admin-member',
        memberDisplayNumber: 1,
        isAuthenticated: true,
        displayName: 'MUSIXQUARE',
        role: 'controller',
        permissions: { ...FULL_ADMIN_PERMISSIONS_FOR_TEST },
        inheritedPermissions: [],
        onlineDeviceCount: 1,
      },
    ];
    initConnect();
    bus.emit('pro-room:administrators-updated', administrators);
    document
      .querySelector<HTMLButtonElement>(
        '#connect-administrator-list .administrator-action-button.settings',
      )
      ?.click();

    const dialog = document.getElementById('administrator-permissions-dialog');
    const title = document.getElementById('administrator-permissions-title');
    expect(title?.textContent).toBe('MUSIXQUARE님의 권한');
    expect(dialog?.getAttribute('aria-labelledby')).toBe('administrator-permissions-title');
    expect(dialog?.hasAttribute('aria-describedby')).toBe(false);
    expect(document.getElementById('administrator-permissions-member')).toBeNull();

    setLanguageMode('en');
    await vi.waitFor(() => expect(title?.textContent).toBe('MUSIXQUARE’s permissions'));
  });

  it('keeps administrator layout aligned and permission rows free of pill hover fills', async () => {
    const stylesheet = await readFile('css/style.css', 'utf8');
    const markup = await readFile('index.html', 'utf8');
    const desktopStylesheet = await readFile('css/desktop.css', 'utf8');
    const deviceSubrowRules = stylesheet.match(/\.device-subrow\s*\{([^}]*)\}/)?.[1] ?? '';
    const nameLabelRules = stylesheet.match(/\.device-row \.d-name-label\s*\{([^}]*)\}/)?.[1] ?? '';
    const administratorRowRules = stylesheet.match(/\.administrator-row\s*\{([^}]*)\}/)?.[1] ?? '';
    const administratorNameRules =
      stylesheet.match(/\.administrator-row \.d-name\s*\{([^}]*)\}/)?.[1] ?? '';
    const dialogRules =
      stylesheet.match(/\.dialog\.administrator-permissions-dialog\s*\{([^}]*)\}/)?.[1] ?? '';
    const shownDialogRules =
      stylesheet.match(
        /\.administrator-permissions-overlay\.show\s+\.administrator-permissions-dialog\s*\{([^}]*)\}/,
      )?.[1] ?? '';
    const headerRules =
      stylesheet.match(
        /\.dialog\.administrator-permissions-dialog\s+\.administrator-permissions-header\s*\{([^}]*)\}/,
      )?.[1] ?? '';
    const titleRules =
      stylesheet.match(/\.administrator-permissions-header \.dialog-title\s*\{([^}]*)\}/)?.[1] ??
      '';
    const listRules = stylesheet.match(/\.administrator-permissions-list\s*\{([^}]*)\}/)?.[1] ?? '';
    const actionRules =
      stylesheet.match(
        /\.administrator-permissions-dialog\s+\.dialog-actions\s*\{([^}]*)\}/,
      )?.[1] ?? '';
    const permissionRowRules =
      stylesheet.match(/\.administrator-permission-row\s*\{([^}]*)\}/)?.[1] ?? '';
    expect(desktopStylesheet).toMatch(
      /#desktop-connect-content \.qr-container,\s*#desktop-connect-content \.administrator-list,\s*#desktop-connect-content \.device-list,/,
    );
    // The row itself paints nothing in any state: only its switch answers.
    expect(permissionRowRules).toContain('background: transparent');
    expect(stylesheet).not.toMatch(/\.administrator-permission-row:hover\s*[,{]/);
    expect(stylesheet).not.toContain('.d-device-count');
    expect(deviceSubrowRules).toContain('font-size: 13px');
    expect(deviceSubrowRules).toContain('color: var(--text-sub)');
    expect(stylesheet).toContain('.device-subrow.is-current-device');
    expect(nameLabelRules).toContain('display: block');
    // Keep the disclosure control in the action rail while still allowing a
    // long nickname to shrink into the existing ellipsis boundary.
    expect(nameLabelRules).toContain('flex: 0 1 auto');
    expect(nameLabelRules).toContain('text-overflow: ellipsis');
    expect(nameLabelRules).toContain('white-space: nowrap');
    expect(administratorRowRules).toContain('min-width: 0');
    expect(administratorNameRules).toContain('overflow: hidden');
    expect(dialogRules).toContain('transform: translateY(18px)');
    expect(dialogRules).not.toContain('scale(');
    expect(shownDialogRules).toContain('transform: translateY(0)');
    expect(shownDialogRules).not.toContain('scale(');
    expect(headerRules).toContain(
      'padding: var(--dialog-inset) 32px calc(26px - var(--dialog-squeeze) * 0.22)',
    );
    expect(titleRules).toContain('width: 100%');
    expect(titleRules).toContain('overflow-wrap: anywhere');
    expect(markup).toContain('aria-labelledby="administrator-permissions-title"');
    expect(markup).not.toContain('administrator-permissions-member');
    expect(listRules).toContain('flex: 1 1 auto');
    expect(listRules).toContain('padding: 8px 32px calc(24px - var(--dialog-squeeze) * 0.16)');
    expect(listRules).toContain('gap: calc(4px - var(--dialog-squeeze) * 0.04)');
    expect(listRules).toContain('overflow-y: auto');
    expect(listRules).toContain('-webkit-overflow-scrolling: touch');
    expect(permissionRowRules).toContain('min-height: calc(48px - var(--dialog-squeeze) * 0.04)');
    expect(permissionRowRules).toContain('padding: 0 8px');
    expect(actionRules).toContain('padding-top: calc(8px - var(--dialog-squeeze) * 0.08)');
  });

  it('matches main-row removal icons to expand chevrons without enlarging device subrow removal', async () => {
    const stylesheet = await readFile('css/style.css', 'utf8');
    const expandIconRules =
      stylesheet.match(/\.expand-toggle svg,\s*\.device-expand-toggle svg\s*\{([^}]*)\}/)?.[1] ??
      '';
    // The chevrons share their line weight with the playlist minus.
    const lineIconWeightRules =
      stylesheet.match(
        /\.expand-toggle svg,\s*\.device-expand-toggle svg,\s*\.playlist-select-minus\s*\{([^}]*)\}/,
      )?.[1] ?? '';
    const playlistExpandButtonRules = stylesheet.match(/\.expand-toggle\s*\{([^}]*)\}/)?.[1] ?? '';
    const playlistRemoveIconRules =
      stylesheet.match(/\.pro-upload-cancel svg\s*\{([^}]*)\}/)?.[1] ?? '';
    const playlistRemoveButtonRules =
      stylesheet.match(/\.pro-upload-cancel\s*\{([^}]*)\}/)?.[1] ?? '';
    const memberKickIconRules = stylesheet.match(/\.btn-kick-device svg\s*\{([^}]*)\}/)?.[1] ?? '';
    // Selector by selector: an unanchored `.btn-kick-device {` pattern reads
    // whichever rule first ends in that compound, such as a row-hover rule.
    const memberKickButtonRules = cssRulesWithSelector(stylesheet, '.btn-kick-device');
    const kickButtonBaseRules =
      stylesheet.match(/\.btn-kick-device,\s*\.btn-kick-physical-device\s*\{([^}]*)\}/)?.[1] ?? '';
    const physicalDeviceKickIconRules =
      stylesheet.match(/\.btn-kick-physical-device svg\s*\{([^}]*)\}/)?.[1] ?? '';

    expect(expandIconRules).toContain('width: 22px');
    expect(expandIconRules).toContain('height: 22px');
    expect(expandIconRules).toContain('fill: none');
    expect(expandIconRules).toContain('stroke: currentColor');
    expect(lineIconWeightRules).toContain('stroke-width: 1.8');
    expect(expandIconRules).toContain('stroke-linecap: butt');
    expect(expandIconRules).toContain('stroke-linejoin: miter');
    expect(playlistExpandButtonRules).toContain('width: 44px');
    expect(playlistExpandButtonRules).toContain('height: 44px');
    expect(playlistExpandButtonRules).toContain('margin: -8px');
    expect(playlistExpandButtonRules).toContain('flex: 0 0 44px');
    expect(playlistRemoveButtonRules).toContain('opacity: 1');
    expect(playlistRemoveButtonRules).toContain('color: var(--text-muted)');
    expect(playlistRemoveIconRules).toContain('width: 16px');
    expect(playlistRemoveIconRules).toContain('height: 16px');
    expect(playlistRemoveIconRules).toContain('stroke: currentColor');
    expect(playlistRemoveIconRules).toContain('stroke-width: 0.5');
    expect(memberKickIconRules).toContain('width: 16px');
    expect(memberKickIconRules).toContain('height: 16px');
    expect(memberKickIconRules).toContain('stroke: currentColor');
    expect(memberKickIconRules).toContain('stroke-width: 0.5');
    // The member button keeps only the rule it shares with the physical-device
    // button, and nothing dims either, so neither declares an opacity.
    expect(memberKickButtonRules.map((rule) => rule.selectors)).toEqual([
      ['.btn-kick-device', '.btn-kick-physical-device'],
    ]);
    expect(memberKickButtonRules[0]!.declarations.join('\n')).not.toContain('opacity');
    expect(kickButtonBaseRules).toContain('color: var(--text-muted)');
    expect(physicalDeviceKickIconRules).toContain('width: 16px');
    expect(physicalDeviceKickIconRules).toContain('height: 16px');
    expect(physicalDeviceKickIconRules).not.toContain('stroke-width');
  });

  it('shares crown colors with chat and distinguishes online from offline administrators', async () => {
    const stylesheet = await readFile('css/style.css', 'utf8');
    const grantActionRules =
      stylesheet.match(/\.d-op-btn\.administrator-state-button\s*\{([^}]*)\}/)?.[1] ?? '';
    const administratorActionRules =
      stylesheet.match(/\.administrator-action-button\s*\{([^}]*)\}/)?.[1] ?? '';
    const administratorActionHoverRules =
      stylesheet.match(
        /:where\(html\[data-hover-pointer\]\) \.administrator-action-button:not\(:disabled\):hover,\s*:where\(html:not\(\[data-keyboard-navigation='off'\]\)\)\s+\.administrator-action-button:not\(:disabled\):focus-visible\s*\{([^}]*)\}/,
      )?.[1] ?? '';
    const administratorStateHoverRules =
      stylesheet.match(
        /:where\(html\[data-hover-pointer\]\) \.d-op-btn\.administrator-state-button:not\(:disabled\):hover,\s*:where\(html:not\(\[data-keyboard-navigation='off'\]\)\)\s+\.d-op-btn\.administrator-state-button:not\(:disabled\):focus-visible\s*\{([^}]*)\}/,
      )?.[1] ?? '';
    const revokeActionRules =
      stylesheet.match(/\.administrator-action-button\.revoke\s*\{([^}]*)\}/)?.[1] ?? '';
    const revokeIconRules =
      stylesheet.match(/\.administrator-action-button\.revoke svg\s*\{([^}]*)\}/)?.[1] ?? '';
    const revokeHoverRules =
      stylesheet.match(
        /\.administrator-action-button\.revoke:hover,\s*:where\(html:not\(\[data-keyboard-navigation='off'\]\)\)\s+\.administrator-action-button\.revoke:focus-visible\s*\{([^}]*)\}/,
      )?.[1] ?? '';
    const administratorCrownRules =
      stylesheet.match(/\.administrator-crown\s*\{([^}]*)\}/)?.[1] ?? '';
    const ownerCrownRules =
      stylesheet.match(/\.administrator-crown\.owner\s*\{([^}]*)\}/)?.[1] ?? '';
    const chatHostCrownRules = stylesheet.match(/\.chat-badge-host\s*\{([^}]*)\}/)?.[1] ?? '';
    const chatAdministratorCrownRules =
      stylesheet.match(/\.chat-badge-op\s*\{([^}]*)\}/)?.[1] ?? '';
    const chatCrownRules = stylesheet.match(/\.chat-crown\s*\{([^}]*)\}/)?.[1] ?? '';
    const onlineAdministratorNameRules =
      stylesheet.match(/\.administrator-row:not\(\.is-offline\)\s+\.d-name\s*\{([^}]*)\}/)?.[1] ??
      '';
    const offlineAdministratorNameRules =
      stylesheet.match(/\.administrator-row\.is-offline\s+\.d-name\s*\{([^}]*)\}/)?.[1] ?? '';

    expect(ownerCrownRules).toContain('color: #f5c842');
    expect(chatHostCrownRules).toContain('color: #f5c842');
    expect(grantActionRules).toContain('color: var(--text-muted)');
    expect(administratorActionRules).toContain('color: var(--text-muted)');
    // Both rules only clear the circle and color the icon. Any outline
    // declaration would hide the shared keyboard ring on the grant crown, the
    // settings gear and the revoke X again.
    const declarationsOf = (body: string): string[] =>
      body
        .split(';')
        .map((entry) => entry.trim())
        .filter(Boolean);
    expect(declarationsOf(administratorActionHoverRules)).toEqual([
      'background: transparent',
      'color: var(--primary)',
    ]);
    expect(declarationsOf(administratorStateHoverRules)).toEqual([
      'background: transparent',
      'color: var(--primary)',
    ]);
    // The generic blue and the revoke red have the same specificity (0,3,0),
    // so the revoke X stays red only while its rule comes after the generic one.
    const genericHoverAt = stylesheet.indexOf(
      ':where(html[data-hover-pointer]) .administrator-action-button:not(:disabled):hover,',
    );
    expect(genericHoverAt).toBeGreaterThan(-1);
    expect(
      stylesheet.indexOf(
        ':where(html[data-hover-pointer]) .administrator-action-button.revoke:hover,',
      ),
    ).toBeGreaterThan(genericHoverAt);
    expect(revokeActionRules).toContain('width: 28px');
    expect(revokeActionRules).toContain('height: 28px');
    expect(revokeIconRules).toContain('width: 16px');
    expect(revokeIconRules).toContain('height: 16px');
    expect(revokeHoverRules).toContain('background: transparent');
    expect(revokeHoverRules).toContain('color: var(--danger-foreground)');
    expect(stylesheet).not.toContain('administrator-crown-slash');
    expect(stylesheet).not.toContain(
      '.administrator-action-button.revoke.administrator-state-button',
    );
    expect(administratorCrownRules).toContain('color: var(--text-muted)');
    expect(chatAdministratorCrownRules).toContain('color: var(--text-muted)');
    expect(chatCrownRules).toContain('top: -1px');
    // Online and offline administrators differ by color; both names take the
    // member list's unselected weight (weight roles, 2026-10-28), since the
    // administrator list has no selected row.
    expect(onlineAdministratorNameRules).toContain('color: var(--text-main)');
    expect(onlineAdministratorNameRules).not.toContain('font-weight');
    expect(offlineAdministratorNameRules).toContain('color: var(--text-muted)');
    expect(offlineAdministratorNameRules).not.toContain('font-weight');
  });

  it('focuses the permission switches without scrolling the modal', async () => {
    setState('network.appRole', 'guest');
    setState('network.myId', 'owner-device');
    setState('room.context', {
      kind: 'pro',
      roomId: '000001',
      role: 'member',
      coordinatorId: null,
      epoch: 1,
      snapshotRevision: 1,
      capabilities: ['room.configure'],
    });
    const fullPermissions = {
      'media.add': true,
      'playback.control': true,
      'members.kick': true,
      'chat.notice': true,
    } as const;
    const administrators = [
      {
        memberId: 'owner-member',
        memberDisplayNumber: 0,
        isAuthenticated: true,
        displayName: 'Owner',
        role: 'owner' as const,
        permissions: { ...fullPermissions },
        inheritedPermissions: [
          'media.add' as const,
          'playback.control' as const,
          'members.kick' as const,
          'chat.notice' as const,
        ],
        onlineDeviceCount: 1,
      },
      {
        memberId: 'admin-member',
        memberDisplayNumber: 1,
        isAuthenticated: true,
        displayName: 'Admin',
        role: 'controller' as const,
        permissions: { ...fullPermissions },
        inheritedPermissions: [],
        onlineDeviceCount: 1,
      },
    ];
    initConnect();
    bus.emit('pro-room:administrators-updated', administrators);

    const firstSwitch = document.querySelector<HTMLButtonElement>(
      '[data-administrator-permission="media.add"]',
    );
    const focus = vi.spyOn(firstSwitch!, 'focus');
    document
      .querySelector<HTMLButtonElement>(
        '#connect-administrator-list .administrator-action-button.settings',
      )
      ?.click();
    await Promise.resolve();

    expect(focus).toHaveBeenCalledWith({ preventScroll: true });
  });

  it('preserves an unsaved permission draft across revision-only room context pulses', () => {
    setState('network.appRole', 'guest');
    setState('network.myId', 'owner-device');
    const context = {
      kind: 'pro' as const,
      roomId: '000001',
      role: 'member' as const,
      coordinatorId: null,
      epoch: 1,
      snapshotRevision: 1,
      capabilities: ['room.configure' as const],
    };
    setState('room.context', context);
    const administrators: ProRoomAdministrator[] = [
      {
        memberId: 'owner-member',
        memberDisplayNumber: 0,
        isAuthenticated: true,
        displayName: 'Owner',
        role: 'owner',
        permissions: { ...FULL_ADMIN_PERMISSIONS_FOR_TEST },
        inheritedPermissions: ['media.add', 'playback.control', 'members.kick', 'chat.notice'],
        onlineDeviceCount: 1,
      },
      {
        memberId: 'admin-member',
        memberDisplayNumber: 1,
        isAuthenticated: true,
        displayName: 'Admin',
        role: 'controller',
        permissions: { ...FULL_ADMIN_PERMISSIONS_FOR_TEST },
        inheritedPermissions: [],
        onlineDeviceCount: 1,
      },
    ];
    initConnect();
    bus.emit('pro-room:administrators-updated', administrators);
    const oldSettings = document.querySelector<HTMLButtonElement>(
      '#connect-administrator-list .administrator-action-button.settings',
    );
    oldSettings?.click();
    const mediaPermission = document.querySelector<HTMLButtonElement>(
      '[data-administrator-permission="media.add"]',
    )!;
    mediaPermission.click();

    setState('room.context', { ...context, snapshotRevision: 2 });

    expect(
      document.getElementById('administrator-permissions-overlay')?.classList.contains('show'),
    ).toBe(true);
    expect(mediaPermission.getAttribute('aria-checked')).toBe('false');
    expect(oldSettings?.isConnected).toBe(true);
  });

  it('keeps an unsaved permission draft through an outside click until Cancel', () => {
    setState('network.appRole', 'guest');
    setState('network.myId', 'owner-device');
    setState('room.context', {
      kind: 'pro',
      roomId: '000001',
      role: 'member',
      coordinatorId: null,
      epoch: 1,
      snapshotRevision: 1,
      capabilities: ['room.configure'],
    });
    initConnect();
    bus.emit('pro-room:administrators-updated', [
      {
        memberId: 'owner-member',
        memberDisplayNumber: 0,
        isAuthenticated: true,
        displayName: 'Owner',
        role: 'owner',
        permissions: { ...FULL_ADMIN_PERMISSIONS_FOR_TEST },
        inheritedPermissions: ['media.add', 'playback.control', 'members.kick', 'chat.notice'],
        onlineDeviceCount: 1,
      },
      {
        memberId: 'admin-member',
        memberDisplayNumber: 1,
        isAuthenticated: true,
        displayName: 'Admin',
        role: 'controller',
        permissions: { ...FULL_ADMIN_PERMISSIONS_FOR_TEST },
        inheritedPermissions: [],
        onlineDeviceCount: 1,
      },
    ] satisfies ProRoomAdministrator[]);
    document
      .querySelector<HTMLButtonElement>(
        '#connect-administrator-list .administrator-action-button.settings',
      )
      ?.click();
    const overlay = document.getElementById('administrator-permissions-overlay')!;
    const mediaPermission = document.querySelector<HTMLButtonElement>(
      '[data-administrator-permission="media.add"]',
    )!;
    mediaPermission.click();
    expect(mediaPermission.getAttribute('aria-checked')).toBe('false');

    // Owner policy (2026-10-28): a modal never closes on an outside click or
    // tap, including a press that starts on a row and ends off the panel.
    overlay.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));

    expect(overlay.classList.contains('show')).toBe(true);
    expect(mediaPermission.getAttribute('aria-checked')).toBe('false');
    document.getElementById('btn-administrator-permissions-cancel')!.click();
    expect(overlay.classList.contains('show')).toBe(false);
  });

  // A press on the backdrop moves focus off the editor to the page body,
  // where a listener on the overlay never hears the key. Back still closes
  // the editor from there, and Escape behaves exactly like Back (owner
  // decision 2026-10-28): it closes without saving, as Cancel does.
  it('closes the permission editor on Escape after a backdrop click, as Back does', () => {
    setState('network.appRole', 'guest');
    setState('network.myId', 'owner-device');
    setState('room.context', {
      kind: 'pro',
      roomId: '000001',
      role: 'member',
      coordinatorId: null,
      epoch: 1,
      snapshotRevision: 1,
      capabilities: ['room.configure'],
    });
    initConnect();
    bus.emit('pro-room:administrators-updated', [
      {
        memberId: 'owner-member',
        memberDisplayNumber: 0,
        isAuthenticated: true,
        displayName: 'Owner',
        role: 'owner',
        permissions: { ...FULL_ADMIN_PERMISSIONS_FOR_TEST },
        inheritedPermissions: ['media.add', 'playback.control', 'members.kick', 'chat.notice'],
        onlineDeviceCount: 1,
      },
      {
        memberId: 'admin-member',
        memberDisplayNumber: 1,
        isAuthenticated: true,
        displayName: 'Admin',
        role: 'controller',
        permissions: { ...FULL_ADMIN_PERMISSIONS_FOR_TEST },
        inheritedPermissions: [],
        onlineDeviceCount: 1,
      },
    ] satisfies ProRoomAdministrator[]);
    const openEditor = () =>
      document
        .querySelector<HTMLButtonElement>(
          '#connect-administrator-list .administrator-action-button.settings',
        )
        ?.click();
    openEditor();
    const overlay = document.getElementById('administrator-permissions-overlay')!;
    const mediaPermission = () =>
      document.querySelector<HTMLButtonElement>('[data-administrator-permission="media.add"]')!;
    mediaPermission().focus();
    mediaPermission().click();
    expect(mediaPermission().getAttribute('aria-checked')).toBe('false');

    overlay.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    overlay.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    expect(overlay.classList.contains('show')).toBe(true);
    expect(document.activeElement).toBe(document.body);
    const escape = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    document.body.dispatchEvent(escape);

    expect(escape.defaultPrevented).toBe(true);
    expect(overlay.classList.contains('show')).toBe(false);
    expect(mockedUpdateActiveProRoomAdministrator).not.toHaveBeenCalled();
    openEditor();
    expect(mediaPermission().getAttribute('aria-checked')).toBe('true');
  });

  it('closes a permission draft when its room incarnation or management authority is lost', () => {
    setState('network.appRole', 'guest');
    setState('network.myId', 'owner-device');
    const context = {
      kind: 'pro' as const,
      roomId: '000001',
      role: 'member' as const,
      coordinatorId: null,
      epoch: 1,
      snapshotRevision: 1,
      capabilities: ['room.configure' as const],
    };
    setState('room.context', context);
    const administrators: ProRoomAdministrator[] = [
      {
        memberId: 'owner-member',
        memberDisplayNumber: 0,
        isAuthenticated: true,
        displayName: 'Owner',
        role: 'owner',
        permissions: { ...FULL_ADMIN_PERMISSIONS_FOR_TEST },
        inheritedPermissions: ['media.add', 'playback.control', 'members.kick', 'chat.notice'],
        onlineDeviceCount: 1,
      },
      {
        memberId: 'admin-member',
        memberDisplayNumber: 1,
        isAuthenticated: true,
        displayName: 'Admin',
        role: 'controller',
        permissions: { ...FULL_ADMIN_PERMISSIONS_FOR_TEST },
        inheritedPermissions: [],
        onlineDeviceCount: 1,
      },
    ];
    initConnect();
    bus.emit('pro-room:administrators-updated', administrators);
    document
      .querySelector<HTMLButtonElement>(
        '#connect-administrator-list .administrator-action-button.settings',
      )
      ?.click();

    setState('room.context', { ...context, epoch: 2, snapshotRevision: 2 });
    expect(
      document.getElementById('administrator-permissions-overlay')?.classList.contains('show'),
    ).toBe(false);

    setState('room.context', { ...context, epoch: 2, snapshotRevision: 3 });
    bus.emit('pro-room:administrators-updated', administrators);
    document
      .querySelector<HTMLButtonElement>(
        '#connect-administrator-list .administrator-action-button.settings',
      )
      ?.click();
    setState('room.context', { ...context, roomId: '000002', snapshotRevision: 1 });
    expect(
      document.getElementById('administrator-permissions-overlay')?.classList.contains('show'),
    ).toBe(false);

    setState('room.context', { ...context, snapshotRevision: 4 });
    bus.emit('pro-room:administrators-updated', administrators);
    document
      .querySelector<HTMLButtonElement>(
        '#connect-administrator-list .administrator-action-button.settings',
      )
      ?.click();
    setState('room.context', { ...context, snapshotRevision: 5, capabilities: [] });

    expect(
      document.getElementById('administrator-permissions-overlay')?.classList.contains('show'),
    ).toBe(false);
  });

  describe('a permission draft while the same room is entered again', () => {
    const context = {
      kind: 'pro' as const,
      roomId: '000001',
      role: 'member' as const,
      coordinatorId: null,
      epoch: 1,
      snapshotRevision: 1,
      capabilities: ['room.configure' as const],
    };
    const directory = (admin: Partial<ProRoomAdministrator> = {}): ProRoomAdministrator[] => [
      {
        memberId: 'owner-member',
        memberDisplayNumber: 0,
        isAuthenticated: true,
        displayName: 'Owner',
        role: 'owner',
        permissions: { ...FULL_ADMIN_PERMISSIONS_FOR_TEST },
        inheritedPermissions: ['media.add', 'playback.control', 'members.kick', 'chat.notice'],
        onlineDeviceCount: 1,
      },
      {
        memberId: 'admin-member',
        memberDisplayNumber: 1,
        isAuthenticated: true,
        displayName: 'Admin',
        role: 'controller',
        permissions: { ...FULL_ADMIN_PERMISSIONS_FOR_TEST },
        inheritedPermissions: [],
        onlineDeviceCount: 1,
        ...admin,
      },
    ];
    const isOpen = () =>
      document.getElementById('administrator-permissions-overlay')!.classList.contains('show');
    const kick = () =>
      document.querySelector<HTMLButtonElement>('[data-administrator-permission="members.kick"]')!;
    const save = () => document.getElementById('btn-administrator-permissions-save')!.click();

    /** The owner turned one right off and did not save yet. */
    function openDraft(): void {
      setState('network.appRole', 'host');
      setState('network.myId', 'owner-device');
      setRoomContext(context);
      mockedGetActiveProRoomAdministrators.mockReturnValue(directory());
      initConnect();
      bus.emit('pro-room:administrators-updated', directory());
      document
        .querySelector<HTMLButtonElement>(
          '#connect-administrator-list .administrator-action-button.settings',
        )
        ?.click();
      kick().click();
      expect(isOpen()).toBe(true);
    }

    afterEach(() => mockedGetActiveProRoomAdministrators.mockReturnValue([]));

    it('keeps the draft, holds its save, and saves it once the room answered', async () => {
      openDraft();
      setRoomContext(context, 'pending');
      setState('network.myId', null);
      bus.emit('network:device-list-update', []);
      await Promise.resolve();
      expect(isOpen()).toBe(true);
      save();
      expect(mockedUpdateActiveProRoomAdministrator).not.toHaveBeenCalled();
      expect(showToast).toHaveBeenLastCalledWith(t('toast.room_owner_checking'));

      // The room slept meanwhile: it is back with a new epoch.
      setRoomContext({ ...context, epoch: 2, snapshotRevision: 2 });
      setState('network.myId', 'owner-device');
      await vi.waitFor(() => expect(mockedGetActiveProRoomAdministrators).toHaveBeenCalled());
      expect(isOpen()).toBe(true);
      expect(kick().getAttribute('aria-checked')).toBe('false');
      mockedUpdateActiveProRoomAdministrator.mockResolvedValueOnce([]);
      save();
      await vi.waitFor(() => expect(isOpen()).toBe(false));
      expect(mockedUpdateActiveProRoomAdministrator).toHaveBeenCalledWith('admin-member', {
        ...FULL_ADMIN_PERMISSIONS_FOR_TEST,
        'members.kick': false,
      });
    });

    const changedElsewhere = () =>
      directory({ permissions: { ...FULL_ADMIN_PERMISSIONS_FOR_TEST, 'media.add': false } });

    it('says that the draft was not saved when another device changed the same administrator', () => {
      openDraft();
      bus.emit('pro-room:administrators-updated', changedElsewhere());
      expect(isOpen()).toBe(false);
      expect(showToast).toHaveBeenCalledExactlyOnceWith(t('connect.change_not_saved'));
    });

    it('says nothing when the room already has the draft, or the owner cancels', () => {
      openDraft();
      bus.emit(
        'pro-room:administrators-updated',
        directory({ permissions: { ...FULL_ADMIN_PERMISSIONS_FOR_TEST, 'members.kick': false } }),
      );
      expect(isOpen()).toBe(false);
      openDraft();
      document.getElementById('btn-administrator-permissions-cancel')!.click();
      expect(isOpen()).toBe(false);
      expect(showToast).not.toHaveBeenCalled();
    });

    it.each([
      ['the right is gone', () => setRoomContext({ ...context, capabilities: [] }), true],
      ['another room opened', () => setRoomContext({ ...context, roomId: '000002' }), false],
      [
        'the permissions changed on another device',
        () => {
          bus.emit(
            'pro-room:administrators-updated',
            directory({
              permissions: { ...FULL_ADMIN_PERMISSIONS_FOR_TEST, 'media.add': false },
            }),
          );
          expect(isOpen()).toBe(true);
          setRoomContext({ ...context, epoch: 2, snapshotRevision: 2 });
        },
        true,
      ],
      [
        'the administrator is gone',
        () => {
          bus.emit('pro-room:administrators-updated', directory().slice(0, 1));
          setRoomContext({ ...context, snapshotRevision: 2 });
        },
        true,
      ],
    ])('closes the draft when it turns out that %s', (_label, answer, tells) => {
      openDraft();
      setRoomContext(context, 'pending');
      expect(isOpen()).toBe(true);
      answer();
      expect(isOpen()).toBe(false);
      expect(mockedUpdateActiveProRoomAdministrator).not.toHaveBeenCalled();
      expect(vi.mocked(showToast).mock.calls).toEqual(
        tells ? [[t('connect.change_not_saved')]] : [],
      );
    });
  });

  it("turns an administrator's playback control off like any other permission", async () => {
    setState('network.appRole', 'guest');
    setState('network.myId', 'owner-device');
    setState('room.context', {
      kind: 'pro',
      roomId: '000001',
      role: 'member',
      coordinatorId: null,
      epoch: 1,
      snapshotRevision: 1,
      capabilities: ['room.configure'],
    });
    const administrators = [
      {
        memberId: 'owner-member',
        memberDisplayNumber: 0,
        isAuthenticated: true,
        displayName: 'Owner',
        role: 'owner' as const,
        permissions: {
          'media.add': true,
          'playback.control': true,
          'members.kick': true,
          'chat.notice': true,
        },
        inheritedPermissions: [
          'media.add' as const,
          'playback.control' as const,
          'members.kick' as const,
          'chat.notice' as const,
        ],
        onlineDeviceCount: 1,
      },
      {
        memberId: 'admin-member',
        memberDisplayNumber: 1,
        isAuthenticated: true,
        displayName: 'Admin',
        role: 'controller' as const,
        permissions: {
          'media.add': true,
          'playback.control': true,
          'members.kick': false,
          'chat.notice': false,
        },
        inheritedPermissions: [],
        onlineDeviceCount: 0,
      },
    ];
    mockedGetActiveProRoomAdministrators.mockReturnValue(administrators);
    initConnect();
    bus.emit('pro-room:administrators-updated', administrators);

    document
      .querySelector<HTMLButtonElement>(
        '#connect-administrator-list .administrator-action-button.settings',
      )
      ?.click();

    const playback = document.querySelector<HTMLButtonElement>(
      '[data-administrator-permission="playback.control"]',
    );
    const media = document.querySelector<HTMLButtonElement>(
      '[data-administrator-permission="media.add"]',
    );
    expect(playback?.disabled).toBe(false);
    expect(playback?.getAttribute('aria-checked')).toBe('true');
    playback?.click();
    media?.click();
    document.getElementById('btn-administrator-permissions-save')?.click();

    await vi.waitFor(() =>
      expect(mockedUpdateActiveProRoomAdministrator).toHaveBeenCalledWith('admin-member', {
        'media.add': false,
        'playback.control': false,
        'members.kick': false,
        'chat.notice': false,
      }),
    );
  });

  it('restores focus to a replacement settings button after the administrator list rerenders', async () => {
    setState('network.appRole', 'guest');
    setState('network.myId', 'owner-device');
    setState('room.context', {
      kind: 'pro',
      roomId: '000001',
      role: 'member',
      coordinatorId: null,
      epoch: 1,
      snapshotRevision: 1,
      capabilities: ['room.configure'],
    });
    const administrators = [
      {
        memberId: 'owner-member',
        memberDisplayNumber: 0,
        isAuthenticated: true,
        displayName: 'Owner',
        role: 'owner' as const,
        permissions: {
          'media.add': true,
          'playback.control': true,
          'members.kick': true,
          'chat.notice': true,
        },
        inheritedPermissions: [
          'media.add' as const,
          'playback.control' as const,
          'members.kick' as const,
          'chat.notice' as const,
        ],
        onlineDeviceCount: 1,
      },
      {
        memberId: 'admin-member',
        memberDisplayNumber: 1,
        isAuthenticated: true,
        displayName: 'Admin',
        role: 'controller' as const,
        permissions: {
          'media.add': true,
          'playback.control': true,
          'members.kick': false,
          'chat.notice': false,
        },
        inheritedPermissions: ['playback.control' as const],
        onlineDeviceCount: 1,
      },
    ];
    initConnect();
    bus.emit('pro-room:administrators-updated', administrators);
    const oldSettings = document.querySelector<HTMLButtonElement>(
      '#connect-administrator-list .administrator-action-button.settings',
    );
    oldSettings?.focus();
    oldSettings?.click();

    bus.emit(
      'pro-room:administrators-updated',
      administrators.map((item) => ({ ...item, onlineDeviceCount: 2 })),
    );
    expect(oldSettings?.isConnected).toBe(false);
    document.getElementById('btn-administrator-permissions-cancel')?.click();
    await Promise.resolve();

    expect(document.activeElement).toBe(
      document.querySelector('#connect-administrator-list .administrator-action-button.settings'),
    );
  });

  it('restores focus to the visible connection control when the edited administrator disappears', async () => {
    setState('network.appRole', 'guest');
    setState('network.myId', 'owner-device');
    setState('room.context', {
      kind: 'pro',
      roomId: '000001',
      role: 'member',
      coordinatorId: null,
      epoch: 1,
      snapshotRevision: 1,
      capabilities: ['room.configure'],
    });
    const connectionControl = document.createElement('button');
    connectionControl.id = 'nav-connect';
    Object.defineProperty(connectionControl, 'offsetParent', { get: () => document.body });
    document.body.appendChild(connectionControl);
    const fullPermissions = {
      'media.add': true,
      'playback.control': true,
      'members.kick': true,
      'chat.notice': true,
    } as const;
    const administrators = [
      {
        memberId: 'owner-member',
        memberDisplayNumber: 0,
        isAuthenticated: true,
        displayName: 'Owner',
        role: 'owner' as const,
        permissions: { ...fullPermissions },
        inheritedPermissions: [
          'media.add' as const,
          'playback.control' as const,
          'members.kick' as const,
          'chat.notice' as const,
        ],
        onlineDeviceCount: 1,
      },
      {
        memberId: 'admin-member',
        memberDisplayNumber: 1,
        isAuthenticated: false,
        displayName: 'Admin',
        role: 'controller' as const,
        permissions: { ...fullPermissions },
        inheritedPermissions: ['playback.control' as const],
        onlineDeviceCount: 1,
      },
    ];
    initConnect();
    bus.emit('pro-room:administrators-updated', administrators);
    const settingsButton = document.querySelector<HTMLButtonElement>(
      '#desktop-administrator-list .administrator-action-button.settings',
    );
    settingsButton?.focus();
    settingsButton?.click();
    expect(
      document.getElementById('administrator-permissions-overlay')?.classList.contains('show'),
    ).toBe(true);

    // The edited anonymous administrator leaves while a responsive breakpoint
    // also hides the desktop administrator section that opened the dialog.
    bus.emit('pro-room:administrators-updated', [administrators[0]]);
    document.getElementById('desktop-administrator-section')?.setAttribute('hidden', '');
    expect(
      document.getElementById('administrator-permissions-overlay')?.classList.contains('show'),
    ).toBe(false);
    await Promise.resolve();
    await Promise.resolve();

    expect(document.activeElement).toBe(connectionControl);
  });
});

describe('connect host-owned room password controls', () => {
  it('hides the room password controls from guests', () => {
    setState('network.appRole', 'guest');
    setState('network.hostConn', makeConnection());

    initConnect();

    expect(document.querySelector<HTMLElement>('.room-password-section')?.hidden).toBe(true);
  });

  it('shows the room password controls on the host', () => {
    setState('network.appRole', 'host');

    initConnect();

    expect(document.querySelector<HTMLElement>('.room-password-section')?.hidden).toBe(false);
  });

  it('never generates a Standard-room PIN for the host', async () => {
    setState('network.appRole', 'host');
    const random = vi.spyOn(crypto, 'getRandomValues');
    mockedShowDialog.mockResolvedValueOnce({ action: 'secondary' });
    initConnect();

    document.getElementById('room-password-toggle')?.click();

    await vi.waitFor(() => expect(mockedShowDialog).toHaveBeenCalledOnce());
    expect(random).not.toHaveBeenCalled();
    expect(lastDialogOptions().inputField?.defaultValue).toBeUndefined();
    random.mockRestore();
  });

  it('shows the protected toggle and masked PIN editing to a PRO owner', () => {
    setState('network.roomPasswordRequired', true);
    setState('network.appRole', 'guest');
    setState('network.hostConn', makeConnection('coordinator'));
    setState('room.context', {
      kind: 'pro',
      roomId: '000001',
      role: 'member',
      coordinatorId: 'coordinator',
      epoch: 1,
      snapshotRevision: 1,
      capabilities: ['room.configure'],
    });

    initConnect();

    expect(document.querySelector<HTMLElement>('.room-password-section')?.hidden).toBe(false);
    expect(document.getElementById('room-password-toggle')?.hidden).toBe(false);
    expect(document.getElementById('room-password-code')?.textContent).toBe('••••-••••');
    expect(document.getElementById('room-password-refresh')?.getAttribute('aria-label')).toBe(
      '방 암호 변경',
    );
    expect(document.querySelector('.room-password-refresh path')?.getAttribute('d')).toContain(
      'M3 17.25',
    );
  });

  it('keeps owner-only PRO settings hidden from regular PRO members', () => {
    setState('network.appRole', 'guest');
    setState('network.hostConn', makeConnection('coordinator'));
    setState('room.context', {
      kind: 'pro',
      roomId: '000001',
      role: 'member',
      coordinatorId: 'coordinator',
      epoch: 1,
      snapshotRevision: 1,
      capabilities: ['media.add', 'asset.upload'],
    });

    initConnect();

    expect(document.querySelector<HTMLElement>('.room-password-section')?.hidden).toBe(true);
  });

  it('changes the active PRO PIN through the owner-only pencil action', async () => {
    setState('network.roomPasswordRequired', true);
    setState('network.appRole', 'guest');
    setState('network.hostConn', makeConnection('coordinator'));
    setState('room.context', {
      kind: 'pro',
      roomId: '000001',
      role: 'member',
      coordinatorId: 'coordinator',
      epoch: 1,
      snapshotRevision: 1,
      capabilities: ['room.configure'],
    });
    mockedShowDialog.mockResolvedValue({ action: 'ok', inputValue: '12345678' });
    mockedChangeActiveProRoomPin.mockResolvedValue();
    initConnect();

    document.getElementById('room-password-refresh')?.click();

    await vi.waitFor(() =>
      expect(mockedChangeActiveProRoomPin).toHaveBeenCalledWith(
        '12345678',
        expect.any(AbortSignal),
        'keep_present',
      ),
    );
    const options = lastDialogOptions();
    expect(renderedDialogText(options.title)).toBe('방 암호 변경');
    expect(renderedDialogText(options.message)).toBe(
      '새 암호를 설정해 주세요.\n이 암호를 아는 사람만 들어올 수 있어요.',
    );
    expect(options.inputField).toEqual(
      expect.objectContaining({ maxLength: 8, inputMode: 'numeric' }),
    );
    await vi.waitFor(() => expect(showToast).toHaveBeenCalledWith('방 암호를 변경했어요'));
  });
});

describe('PRO optional entry password controls', () => {
  const ownerContext: RoomContext = {
    kind: 'pro',
    roomId: '000001',
    role: 'member',
    coordinatorId: null,
    epoch: 1,
    snapshotRevision: 1,
    capabilities: ['room.configure'],
  };
  function openOwnerSettings(required: boolean, othersPresent = true) {
    setState('network.appRole', 'guest');
    setState('network.myId', 'owner-device');
    setState('room.context', { ...ownerContext });
    setState('network.roomPasswordRequired', required);
    initConnect();
    bus.emit('network:device-list-update', [
      { id: 'owner-device', label: 'Owner', status: 'connected', isHost: false, isOp: true },
      ...(othersPresent
        ? [{ id: 'guest-device', label: 'Guest', status: 'connected', isHost: false, isOp: false }]
        : []),
    ]);
  }

  it('keeps the toggle off while prompting and after cancellation without generating a random PIN', async () => {
    openOwnerSettings(false);
    const random = vi.spyOn(crypto, 'getRandomValues');
    mockedShowDialog.mockResolvedValueOnce({ action: 'secondary' });
    document.getElementById('room-password-toggle')?.click();
    await vi.waitFor(() => expect(mockedShowDialog).toHaveBeenCalledOnce());
    await vi.waitFor(() =>
      expect((document.getElementById('room-password-toggle') as HTMLButtonElement).disabled).toBe(
        false,
      ),
    );
    expect(mockedChangeActiveProRoomPin).not.toHaveBeenCalled();
    expect(getState('network.roomPasswordRequired')).toBe(false);
    expect(random).not.toHaveBeenCalled();
    random.mockRestore();
  });

  it('enables protection only after a manual PIN and an authoritative state update', async () => {
    openOwnerSettings(false);
    let complete: () => void = () => undefined;
    mockedShowDialog.mockResolvedValueOnce({ action: 'ok', inputValue: '0000-0034' });
    mockedChangeActiveProRoomPin.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          complete = resolve;
        }),
    );
    document.getElementById('room-password-toggle')?.click();
    await vi.waitFor(() =>
      expect(mockedChangeActiveProRoomPin).toHaveBeenCalledWith(
        '00000034',
        expect.any(AbortSignal),
        'keep_present',
      ),
    );
    expect(getState('network.roomPasswordRequired')).toBe(false);
    expect(document.getElementById('room-password-toggle')?.getAttribute('aria-checked')).toBe(
      'false',
    );
    setState('network.roomPasswordRequired', true);
    complete();
    await vi.waitFor(() =>
      expect((document.getElementById('room-password-toggle') as HTMLButtonElement).disabled).toBe(
        false,
      ),
    );
    expect(document.getElementById('room-password-toggle')?.getAttribute('aria-checked')).toBe(
      'true',
    );
    // The on look comes from the class and aria-checked rules in the
    // stylesheet, never from inline styles: an inline knob travel would not
    // mirror in a right-to-left page.
    const onToggle = document.getElementById('room-password-toggle') as HTMLButtonElement;
    const onKnob = onToggle.querySelector<HTMLElement>('.room-password-toggle-knob')!;
    expect(onToggle.classList.contains('active')).toBe(true);
    expect({
      toggleBackground: onToggle.style.background,
      toggleTransform: onToggle.style.transform,
      knobBackground: onKnob.style.background,
      knobTransform: onKnob.style.transform,
    }).toEqual({
      toggleBackground: '',
      toggleTransform: '',
      knobBackground: '',
      knobTransform: '',
    });
    expect(document.getElementById('room-password-code')?.textContent).toBe('••••-••••');
    expect(showToast).toHaveBeenCalledWith(t('pro.pin_enabled'));
  });

  it.each([
    { required: false, title: 'pro.pin_enable_title', toast: 'pro.pin_enabled' },
    { required: true, title: 'pro.pin_change_title', toast: 'pro.pin_changed' },
  ] as const)(
    'asks for the PIN with Next, then who stays on its own page, keeping people by default (protected: $required)',
    async ({ required, title, toast }) => {
      openOwnerSettings(required);
      mockedShowDialog.mockResolvedValueOnce({
        action: 'ok',
        inputValue: '11223344',
        choiceValue: 'keep_present',
      });
      mockedChangeActiveProRoomPin.mockResolvedValueOnce();
      document.getElementById(required ? 'room-password-refresh' : 'room-password-toggle')?.click();
      await vi.waitFor(() =>
        expect(mockedChangeActiveProRoomPin).toHaveBeenCalledWith(
          '11223344',
          expect.any(AbortSignal),
          'keep_present',
        ),
      );
      expect(mockedShowDialog).toHaveBeenCalledOnce();
      expect(mockedChangeActiveProRoomPin).toHaveBeenCalledOnce();
      const options = lastDialogOptions();
      // Step 1 is the minimal PIN page: title, one-line message, input, Cancel / Next.
      expect(renderedDialogText(options.title)).toBe(t(title));
      expect(renderedDialogText(options.message)).toBe(t('pro.pin_change_message'));
      expect(renderedDialogText(options.buttonText)).toBe(t('dialog.step_next'));
      expect(renderedDialogText(options.secondaryText)).toBe(t('common.cancel'));
      expect(options).not.toHaveProperty('choiceField');
      // Step 2 asks who stays, with no subtitle, and Back / OK.
      const step = options.choiceStep!;
      expect(renderedDialogText(step.title)).toBe(t('pro.pin_members_title'));
      expect(step).not.toHaveProperty('message');
      expect(step.defaultValue).toBe('keep_present');
      expect(renderedDialogText(step.buttonText)).toBe(t('common.ok'));
      expect(renderedDialogText(step.backText)).toBe(t('dialog.step_back'));
      expect(
        step.options.map((option) => [
          option.value,
          renderedDialogText(option.label),
          renderedDialogText(option.detail),
        ]),
      ).toEqual([
        ['keep_present', t('pro.pin_members_keep'), t('pro.pin_members_keep_detail')],
        ['revoke_all', t('pro.pin_members_reenter'), t('pro.pin_members_reenter_detail')],
      ]);
      await vi.waitFor(() => expect(showToast).toHaveBeenCalledWith(t(toast)));
    },
  );

  it.each(['back', 'secondary', 'superseded'])(
    'sends nothing when the two-step dialog ends with %s',
    async (action) => {
      openOwnerSettings(false);
      mockedShowDialog.mockResolvedValueOnce({
        action,
        inputValue: '11223344',
        choiceValue: 'revoke_all',
      });
      document.getElementById('room-password-toggle')?.click();
      await vi.waitFor(() => expect(mockedShowDialog).toHaveBeenCalledOnce());
      await vi.waitFor(() =>
        expect(
          (document.getElementById('room-password-toggle') as HTMLButtonElement).disabled,
        ).toBe(false),
      );
      expect(mockedChangeActiveProRoomPin).not.toHaveBeenCalled();
      expect(showToast).not.toHaveBeenCalled();
      expect(getState('network.roomPasswordRequired')).toBe(false);
    },
  );

  /** The PIN dialog, answered by the test. */
  function holdPinDialog(): (result: DialogResult) => void {
    let answer!: (result: DialogResult) => void;
    mockedShowDialog.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    );
    return (result) => answer(result);
  }

  const typedPin: DialogResult = {
    action: 'ok',
    inputValue: '11223344',
    choiceValue: 'revoke_all',
  };

  it('keeps the PIN dialog open while the same room is entered again', async () => {
    openOwnerSettings(true);
    const answer = holdPinDialog();
    mockedChangeActiveProRoomPin.mockResolvedValueOnce();
    document.getElementById('room-password-refresh')?.click();
    const { signal } = lastDialogOptions();
    setRoomContext(ownerContext, 'pending');
    setState('network.myId', null);
    expect(signal?.aborted).toBe(false);
    setRoomContext({ ...ownerContext, epoch: 2, snapshotRevision: 2 });
    setState('network.myId', 'owner-device');
    expect(signal?.aborted).toBe(false);
    answer(typedPin);
    await vi.waitFor(() => expect(showToast).toHaveBeenCalledWith(t('pro.pin_changed')));
    expect(mockedChangeActiveProRoomPin).toHaveBeenCalledOnce();
  });

  it('asks again with the typed PIN when the room has not answered yet', async () => {
    openOwnerSettings(true);
    const answer = holdPinDialog();
    mockedChangeActiveProRoomPin.mockResolvedValueOnce();
    document.getElementById('room-password-refresh')?.click();
    setRoomContext(ownerContext, 'pending');
    setState('network.myId', null);
    const answerAgain = holdPinDialog();
    answer(typedPin);
    await vi.waitFor(() => expect(mockedShowDialog).toHaveBeenCalledTimes(2));
    expect(showToast).toHaveBeenLastCalledWith(t('toast.room_owner_checking'));
    expect(mockedChangeActiveProRoomPin).not.toHaveBeenCalled();
    const options = lastDialogOptions();
    expect(options.inputField?.defaultValue).toBe('11223344');
    expect(options.choiceStep?.defaultValue).toBe('revoke_all');

    setRoomContext({ ...ownerContext, snapshotRevision: 2 });
    setState('network.myId', 'owner-device');
    answerAgain(typedPin);
    await vi.waitFor(() =>
      expect(mockedChangeActiveProRoomPin).toHaveBeenCalledWith(
        '11223344',
        expect.any(AbortSignal),
      ),
    );
  });

  it.each([
    ['the right is gone', () => setRoomContext({ ...ownerContext, capabilities: [] }), true],
    ['another room opened', () => setRoomContext({ ...ownerContext, roomId: '000002' }), false],
    ['this is another device now', () => setState('network.myId', 'other-device'), true],
  ])('closes the PIN dialog when it turns out that %s', async (_label, answerRoom, tells) => {
    openOwnerSettings(true);
    const answer = holdPinDialog();
    document.getElementById('room-password-refresh')?.click();
    const { signal } = lastDialogOptions();
    setRoomContext(ownerContext, 'pending');
    expect(signal?.aborted).toBe(false);
    answerRoom();
    expect(signal?.aborted).toBe(true);
    answer({ action: 'superseded' });
    await vi.waitFor(() =>
      expect(vi.mocked(showToast).mock.calls).toEqual(
        tells ? [[t('connect.change_not_saved')]] : [],
      ),
    );
    expect(mockedChangeActiveProRoomPin).not.toHaveBeenCalled();
  });

  it('reports no change when the room was entered again during the request', async () => {
    openOwnerSettings(true);
    mockedShowDialog.mockResolvedValueOnce(typedPin);
    let settle!: () => void;
    mockedChangeActiveProRoomPin.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          settle = resolve;
        }),
    );
    document.getElementById('room-password-refresh')?.click();
    await vi.waitFor(() => expect(mockedChangeActiveProRoomPin).toHaveBeenCalledOnce());
    setRoomContext(ownerContext, 'pending');
    setRoomContext({ ...ownerContext, snapshotRevision: 2 });
    settle();
    await vi.waitFor(() => expect(showToast).toHaveBeenCalledWith(t('error.network_generic')));
    expect(showToast).not.toHaveBeenCalledWith(t('pro.pin_changed'));
  });

  it('sends "make everyone rejoin" without a membership choice', async () => {
    openOwnerSettings(true);
    mockedShowDialog.mockResolvedValueOnce({
      action: 'ok',
      inputValue: '11223344',
      choiceValue: 'revoke_all',
    });
    mockedChangeActiveProRoomPin.mockResolvedValueOnce();
    document.getElementById('room-password-refresh')?.click();
    await vi.waitFor(() => expect(mockedChangeActiveProRoomPin).toHaveBeenCalledOnce());
    expect(mockedChangeActiveProRoomPin.mock.calls[0]).toEqual([
      '11223344',
      expect.any(AbortSignal),
    ]);
    await vi.waitFor(() => expect(showToast).toHaveBeenCalledWith(t('pro.pin_changed')));
  });

  it('skips who-stays when the owner is alone, with OK on the PIN page and keep sent', async () => {
    openOwnerSettings(false, false);
    mockedShowDialog.mockResolvedValueOnce({ action: 'ok', inputValue: '11223344' });
    mockedChangeActiveProRoomPin.mockResolvedValueOnce();
    document.getElementById('room-password-toggle')?.click();
    await vi.waitFor(() =>
      expect(mockedChangeActiveProRoomPin).toHaveBeenCalledWith(
        '11223344',
        expect.any(AbortSignal),
        'keep_present',
      ),
    );
    const options = lastDialogOptions();
    expect(options.choiceStep).toBeUndefined();
    expect(renderedDialogText(options.buttonText)).toBe(t('common.ok'));
    expect(renderedDialogText(options.secondaryText)).toBe(t('common.cancel'));
    await vi.waitFor(() => expect(showToast).toHaveBeenCalledWith(t('pro.pin_enabled')));
  });

  it('shows the generic failure for a refused keep and leaves the room protection unchanged', async () => {
    openOwnerSettings(false);
    mockedShowDialog.mockResolvedValueOnce({
      action: 'ok',
      inputValue: '11223344',
      choiceValue: 'keep_present',
    });
    mockedChangeActiveProRoomPin.mockRejectedValueOnce(new ProRoomApiError('INVALID_REQUEST', 400));
    document.getElementById('room-password-toggle')?.click();
    await vi.waitFor(() => expect(showToast).toHaveBeenCalledWith(t('error.network_generic')));
    expect(mockedChangeActiveProRoomPin).toHaveBeenCalledOnce();
    expect(mockedChangeActiveProRoomPin).toHaveBeenCalledWith(
      '11223344',
      expect.any(AbortSignal),
      'keep_present',
    );
    expect(mockedShowDialog).toHaveBeenCalledOnce();
    await vi.waitFor(() =>
      expect((document.getElementById('room-password-toggle') as HTMLButtonElement).disabled).toBe(
        false,
      ),
    );
    expect(getState('network.roomPasswordRequired')).toBe(false);
    expect(document.getElementById('room-password-toggle')?.getAttribute('aria-checked')).toBe(
      'false',
    );
  });

  it('says that maintenance is on when it refuses the PIN change', async () => {
    openOwnerSettings(false, false);
    mockedShowDialog.mockResolvedValueOnce({ action: 'ok', inputValue: '11223344' });
    mockedChangeActiveProRoomPin.mockRejectedValueOnce(
      new ProRoomApiError('SERVICE_MAINTENANCE', 503),
    );
    document.getElementById('room-password-toggle')?.click();
    await vi.waitFor(() => expect(showToast).toHaveBeenCalledWith(t('error.service_maintenance')));
    expect(showToast).not.toHaveBeenCalledWith(t('error.network_generic'));
  });

  it('never resends a refused keep as the plain change when the owner is alone', async () => {
    openOwnerSettings(false, false);
    mockedShowDialog.mockResolvedValueOnce({ action: 'ok', inputValue: '11223344' });
    mockedChangeActiveProRoomPin.mockRejectedValueOnce(new ProRoomApiError('INVALID_REQUEST', 400));
    document.getElementById('room-password-toggle')?.click();
    await vi.waitFor(() => expect(showToast).toHaveBeenCalledWith(t('error.network_generic')));
    expect(mockedChangeActiveProRoomPin).toHaveBeenCalledOnce();
    expect(mockedChangeActiveProRoomPin).toHaveBeenCalledWith(
      '11223344',
      expect.any(AbortSignal),
      'keep_present',
    );
    expect(mockedShowDialog).toHaveBeenCalledOnce();
    expect(getState('network.roomPasswordRequired')).toBe(false);
  });

  it('disables protection through the server without revealing or replacing the saved PIN', async () => {
    openOwnerSettings(true);
    mockedChangeActiveProRoomPin.mockImplementationOnce(async () => {
      setState('network.roomPasswordRequired', false);
    });
    document.getElementById('room-password-toggle')?.click();
    await vi.waitFor(() =>
      expect(mockedChangeActiveProRoomPin).toHaveBeenCalledWith(null, expect.any(AbortSignal)),
    );
    await vi.waitFor(() =>
      expect(showToast).toHaveBeenCalledWith(t('connect.room_password_disabled')),
    );
    expect(mockedShowDialog).not.toHaveBeenCalled();
    expect(document.getElementById('room-password-code')?.textContent).toBe('- - - - - - - -');
  });

  it('keeps a protected room protected in the UI when disabling fails', async () => {
    openOwnerSettings(true);
    mockedChangeActiveProRoomPin.mockRejectedValueOnce(new Error('request failed'));
    document.getElementById('room-password-toggle')?.click();
    await vi.waitFor(() => expect(showToast).toHaveBeenCalled());
    expect(getState('network.roomPasswordRequired')).toBe(true);
    expect(document.getElementById('room-password-toggle')?.getAttribute('aria-checked')).toBe(
      'true',
    );
  });

  it('does not apply a pending PIN to a different room after navigation', async () => {
    openOwnerSettings(false);
    let answer: (value: DialogResult) => void = () => undefined;
    mockedShowDialog.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    );
    document.getElementById('room-password-toggle')?.click();
    setState('room.context', { ...ownerContext, roomId: '000002' });
    answer({ action: 'ok', inputValue: '12345678' });
    await vi.waitFor(() =>
      expect((document.getElementById('room-password-toggle') as HTMLButtonElement).disabled).toBe(
        false,
      ),
    );
    expect(mockedChangeActiveProRoomPin).not.toHaveBeenCalled();
    expect(mockedShowDialog.mock.calls[0]?.[0]).toEqual(
      expect.objectContaining({ signal: expect.objectContaining({ aborted: true }) }),
    );
  });
});

describe('Standard-room owner PIN controls', () => {
  function presentPeer(id: string, status = 'connected'): ConnectedPeer {
    return {
      id,
      slot: 1,
      label: id,
      conn: makeConnection(id),
      isOp: false,
      preloadedQueueItemIds: new Set(),
      status,
      isDataTarget: true,
      joinOrder: 1,
      connectionType: 'local',
      lastHeartbeat: 0,
    };
  }
  function openHostSettings(required = false, peers: ConnectedPeer[] = []) {
    setState('network.appRole', 'host');
    setState('network.myId', 'host-device');
    setState('network.sessionCode', '123456');
    setState('room.context', {
      kind: 'standard',
      roomId: '123456',
      role: 'coordinator',
      coordinatorId: 'host-device',
      epoch: 1,
      snapshotRevision: 0,
      capabilities: [],
    } as RoomContext);
    setState('network.connectedPeers', peers);
    setState('network.roomPasswordRequired', required);
    initConnect();
  }
  const toggle = () => document.getElementById('room-password-toggle') as HTMLButtonElement;
  // Standard rooms show an eye here; PRO rooms keep the pencil.
  const pencil = () => document.getElementById('room-password-refresh') as HTMLButtonElement;

  it('asks for the first PIN on one page when nobody else is in the room and keeps the host', async () => {
    openHostSettings(false);
    mockedShowDialog.mockResolvedValueOnce({ action: 'ok', inputValue: '0000-0000' });
    mockedChangeStandardRoomPin.mockResolvedValueOnce('applied');
    toggle().click();

    await vi.waitFor(() =>
      expect(mockedChangeStandardRoomPin).toHaveBeenCalledWith('00000000', {
        membership: 'keep_present',
      }),
    );
    const options = lastDialogOptions();
    expect(renderedDialogText(options.title)).toBe(t('pro.pin_enable_title'));
    expect(renderedDialogText(options.message)).toBe(t('pro.pin_change_message'));
    expect(renderedDialogText(options.buttonText)).toBe(t('common.ok'));
    expect(renderedDialogText(options.secondaryText)).toBe(t('common.cancel'));
    expect(options.choiceStep).toBeUndefined();
    expect(options.inputField).toEqual(
      expect.objectContaining({ maxLength: 8, inputMode: 'numeric', splitEvery: 4 }),
    );
    // No weak-PIN refusal: any 8 digits are accepted.
    expect(options.inputField?.validator?.('0000-0000')).toBeNull();
    expect(options.inputField?.validator?.('1234567')).toBe(t('connect.room_password_invalid'));
    await vi.waitFor(() => expect(showToast).toHaveBeenCalledWith(t('pro.pin_enabled')));
    expect(getState('network.roomPasswordRequired')).toBe(true);
    expect(document.getElementById('room-password-code')?.textContent).toBe('••••-••••');
    expect(document.getElementById('room-password-code')?.getAttribute('aria-hidden')).toBe('true');
    expect(document.getElementById('room-password-status')?.textContent).toBe(
      t('connect.room_password_on'),
    );
    expect(toggle().getAttribute('aria-checked')).toBe('true');
  });

  it('asks who stays when someone else is present, keeping them by default', async () => {
    openHostSettings(false, [presentPeer('guest-1')]);
    mockedShowDialog.mockResolvedValueOnce({
      action: 'ok',
      inputValue: '11223344',
      choiceValue: 'keep_present',
    });
    mockedChangeStandardRoomPin.mockResolvedValueOnce('applied');
    toggle().click();

    await vi.waitFor(() =>
      expect(mockedChangeStandardRoomPin).toHaveBeenCalledWith('11223344', {
        membership: 'keep_present',
      }),
    );
    const options = lastDialogOptions();
    expect(renderedDialogText(options.buttonText)).toBe(t('dialog.step_next'));
    const step = options.choiceStep!;
    expect(step.name).toBe('room-pin-existing-participants');
    expect(step.defaultValue).toBe('keep_present');
    expect(renderedDialogText(step.title)).toBe(t('pro.pin_members_title'));
    expect(renderedDialogText(step.buttonText)).toBe(t('common.ok'));
    expect(renderedDialogText(step.backText)).toBe(t('dialog.step_back'));
    expect(step.options.map((option) => option.value)).toEqual(['keep_present', 'revoke_all']);
  });

  it('masks the PIN this host set and shows or hides it with the eye', async () => {
    openHostSettings(false, [presentPeer('guest-1')]);
    expect(pencil().hidden).toBe(true);
    mockedShowDialog.mockResolvedValueOnce({
      action: 'ok',
      inputValue: '55667788',
      choiceValue: 'revoke_all',
    });
    mockedChangeStandardRoomPin.mockResolvedValueOnce('applied');
    toggle().click();
    await vi.waitFor(() =>
      expect(mockedChangeStandardRoomPin).toHaveBeenCalledWith('55667788', {
        membership: 'revoke_all',
      }),
    );
    await vi.waitFor(() => expect(showToast).toHaveBeenCalledWith(t('pro.pin_enabled')));

    const code = () => document.getElementById('room-password-code') as HTMLButtonElement;
    expect(code().textContent).toBe('••••-••••');
    expect(code().disabled).toBe(true);
    expect(pencil().hidden).toBe(false);
    expect(pencil().getAttribute('aria-label')).toBe(t('connect.room_password_show'));
    expect(pencil().hasAttribute('aria-pressed')).toBe(false);
    expect(pencil().querySelector('path')?.getAttribute('d')).toContain('M12 4.5');

    pencil().click();
    expect(code().textContent).toBe('5566-7788');
    expect(code().getAttribute('aria-hidden')).toBe('false');
    code().click();
    expect(mockedCopyTextToClipboard).toHaveBeenCalledExactlyOnceWith('55667788');
    await vi.waitFor(() =>
      expect(showToast).toHaveBeenLastCalledWith(t('connect.room_password_copied')),
    );
    expect(pencil().getAttribute('aria-label')).toBe(t('connect.room_password_hide'));
    expect(pencil().hasAttribute('aria-pressed')).toBe(false);
    expect(mockedShowDialog).toHaveBeenCalledOnce();

    pencil().click();
    expect(code().textContent).toBe('••••-••••');
    expect(code().getAttribute('aria-hidden')).toBe('true');
    expect(code().disabled).toBe(true);

    // Another room never shows this PIN.
    setState('network.sessionCode', '654321');
    setState('room.context', {
      kind: 'standard',
      roomId: '654321',
      role: 'coordinator',
      coordinatorId: 'host-device',
      epoch: 2,
      snapshotRevision: 0,
      capabilities: [],
    } as RoomContext);
    initConnect();
    expect(pencil().hidden).toBe(true);
  });

  it('offers no eye when this tab does not know the PIN', () => {
    openHostSettings(true);
    // A room this tab never set a PIN for, e.g. after a reload.
    setState('network.sessionCode', '777777');
    setState('room.context', {
      kind: 'standard',
      roomId: '777777',
      role: 'coordinator',
      coordinatorId: 'host-device',
      epoch: 1,
      snapshotRevision: 0,
      capabilities: [],
    } as RoomContext);
    initConnect();
    expect(document.getElementById('room-password-code')?.textContent).toBe('••••-••••');
    expect(pencil().hidden).toBe(true);
  });

  it('treats a peer that is still connecting as nobody else present', async () => {
    openHostSettings(false, [presentPeer('guest-1', 'connecting')]);
    mockedShowDialog.mockResolvedValueOnce({ action: 'ok', inputValue: '11223344' });
    mockedChangeStandardRoomPin.mockResolvedValueOnce('applied');
    toggle().click();
    await vi.waitFor(() => expect(mockedChangeStandardRoomPin).toHaveBeenCalledOnce());
    expect(lastDialogOptions().choiceStep).toBeUndefined();
  });

  it.each(['secondary', 'back', 'superseded'])(
    'sends nothing and leaves the room open when the dialog ends with %s',
    async (action) => {
      openHostSettings(false, [presentPeer('guest-1')]);
      mockedShowDialog.mockResolvedValueOnce({
        action,
        inputValue: '11223344',
        choiceValue: 'revoke_all',
      });
      toggle().click();
      await vi.waitFor(() => expect(mockedShowDialog).toHaveBeenCalledOnce());
      await vi.waitFor(() => expect(toggle().disabled).toBe(false));
      expect(mockedChangeStandardRoomPin).not.toHaveBeenCalled();
      expect(getState('network.roomPasswordRequired')).toBe(false);
      expect(document.getElementById('room-password-code')?.textContent).toBe('- - - - - - - -');
      expect(document.getElementById('room-password-status')?.textContent).toBe('');
      expect(showToast).not.toHaveBeenCalled();
    },
  );

  it('locks the toggle and eye while the dialog and the commit are open', async () => {
    openHostSettings(false);
    let answer: (value: DialogResult) => void = () => undefined;
    let commit: (value: 'applied') => void = () => undefined;
    mockedShowDialog.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    );
    mockedChangeStandardRoomPin.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          commit = resolve;
        }),
    );
    toggle().click();
    await vi.waitFor(() => expect(toggle().disabled).toBe(true));
    toggle().click();
    expect(mockedShowDialog).toHaveBeenCalledOnce();
    answer({ action: 'ok', inputValue: '12345678' });
    await vi.waitFor(() => expect(mockedChangeStandardRoomPin).toHaveBeenCalledOnce());
    expect(toggle().disabled).toBe(true);
    expect(pencil().disabled).toBe(true);
    commit('applied');
    await vi.waitFor(() => expect(toggle().disabled).toBe(false));
    expect(pencil().disabled).toBe(false);
  });

  it.each([
    ['cancelled', { action: 'secondary' }],
    ['applied', { action: 'ok', inputValue: '12345678' }],
  ])('gives focus back to the pressed toggle once a %s change is over', async (_name, result) => {
    openHostSettings(false);
    if (result.action === 'ok') mockedChangeStandardRoomPin.mockResolvedValueOnce('applied');
    mockedShowDialog.mockImplementationOnce(async () => {
      // Browsers move focus off a control that is disabled; jsdom keeps it.
      const inDialog = document.body.appendChild(document.createElement('button'));
      inDialog.focus();
      inDialog.remove();
      return result as DialogResult;
    });
    toggle().focus();
    toggle().click();

    await vi.waitFor(() => expect(toggle().disabled).toBe(false));
    expect(document.activeElement).toBe(toggle());
  });

  it('tells the host when the change waits for the connection to recover', async () => {
    openHostSettings(false);
    mockedShowDialog.mockResolvedValueOnce({ action: 'ok', inputValue: '12345678' });
    mockedChangeStandardRoomPin.mockResolvedValueOnce('pending');
    toggle().click();
    await vi.waitFor(() =>
      expect(showToast).toHaveBeenCalledWith(t('connect.room_password_apply_pending')),
    );
    expect(getState('network.roomPasswordRequired')).toBe(true);
  });

  it('restores the previous state when this tab cannot apply the PIN', async () => {
    openHostSettings(false);
    mockedShowDialog.mockResolvedValueOnce({ action: 'ok', inputValue: '12345678' });
    mockedChangeStandardRoomPin.mockResolvedValueOnce('unsupported');
    toggle().click();
    await vi.waitFor(() => expect(showToast).toHaveBeenCalledWith(t('error.network_generic')));
    expect(getState('network.roomPasswordRequired')).toBe(false);
    expect(toggle().getAttribute('aria-checked')).toBe('false');
  });

  it('turns protection off at once, with no dialog and no choice', () => {
    openHostSettings(true, [presentPeer('guest-1')]);
    mockedChangeStandardRoomPin.mockResolvedValueOnce('applied');
    toggle().click();

    expect(mockedShowDialog).not.toHaveBeenCalled();
    expect(mockedChangeStandardRoomPin).toHaveBeenCalledExactlyOnceWith(null);
    expect(getState('network.roomPasswordRequired')).toBe(false);
    expect(showToast).toHaveBeenCalledWith(t('connect.room_password_disabled'));
    expect(document.getElementById('room-password-code')?.textContent).toBe('- - - - - - - -');
    expect(pencil().hidden).toBe(true);
  });

  it('does not apply a PIN typed for a session that has since ended', async () => {
    openHostSettings(false);
    let answer: (value: DialogResult) => void = () => undefined;
    mockedShowDialog.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    );
    toggle().click();
    await vi.waitFor(() => expect(mockedShowDialog).toHaveBeenCalledOnce());
    setState('network.sessionCode', '654321');
    answer({ action: 'ok', inputValue: '12345678' });
    await vi.waitFor(() => expect(toggle().disabled).toBe(false));
    expect(mockedChangeStandardRoomPin).not.toHaveBeenCalled();
    expect(getState('network.roomPasswordRequired')).toBe(false);
    expect(mockedShowDialog.mock.calls[0]?.[0]).toEqual(
      expect.objectContaining({ signal: expect.objectContaining({ aborted: true }) }),
    );
  });
});

describe('connect lazy PRO authority refresh', () => {
  it('contains a runtime load/read failure and clears the stale presentation', async () => {
    await vi.dynamicImportSettled();
    const context: RoomContext = {
      kind: 'pro',
      roomId: '000001',
      role: 'member',
      coordinatorId: null,
      epoch: 1,
      snapshotRevision: 1,
      capabilities: ['room.configure'],
    };
    setState('room.context', context);
    initConnect();
    bus.emit('pro-room:administrators-updated', [
      {
        memberId: 'stale-admin',
        memberDisplayNumber: 1,
        isAuthenticated: true,
        displayName: 'Stale administrator',
        role: 'controller',
        permissions: { ...FULL_ADMIN_PERMISSIONS_FOR_TEST },
        inheritedPermissions: [],
        onlineDeviceCount: 1,
      },
    ]);
    const rows = () => document.querySelectorAll('.administrator-row');
    expect(rows()).toHaveLength(2);
    const error = new Error('runtime chunk unavailable');
    mockedGetActiveProRoomAdministrators.mockImplementationOnce(() => {
      throw error;
    });

    setState('room.context', { ...context, roomId: '000002' });

    await vi.waitFor(() =>
      expect(log.warn).toHaveBeenCalledWith(
        '[Connect] Could not refresh PRO administrators after authority change',
        error,
      ),
    );
    expect(showToast).toHaveBeenCalledWith(expect.any(String));
    expect(rows()).toHaveLength(0);
  });
});

describe('administrator permission operation ownership', () => {
  function startPermissionDraft() {
    setState('network.appRole', 'guest');
    setState('network.myId', 'owner-device');
    const context: RoomContext = {
      kind: 'pro',
      roomId: '000001',
      role: 'member',
      coordinatorId: null,
      epoch: 1,
      snapshotRevision: 1,
      capabilities: ['room.configure'],
    };
    setState('room.context', context);
    const administrators: ProRoomAdministrator[] = [
      {
        memberId: 'admin-member',
        memberDisplayNumber: 1,
        isAuthenticated: true,
        displayName: 'Admin',
        role: 'controller',
        permissions: { ...FULL_ADMIN_PERMISSIONS_FOR_TEST },
        inheritedPermissions: [],
        onlineDeviceCount: 1,
      },
    ];
    initConnect();
    bus.emit('pro-room:administrators-updated', administrators);
    const open = () =>
      document
        .querySelector<HTMLButtonElement>(
          '#connect-administrator-list .administrator-action-button.settings',
        )!
        .click();
    open();
    return { context, administrators, open };
  }

  it('marks a permission list that continues below, and starts it at the top', () => {
    const dialog = document.getElementById('administrator-permissions-dialog')!;
    const list = document.createElement('div');
    list.className = 'administrator-permissions-list';
    dialog.append(list);
    let visible = 120;
    Object.defineProperty(list, 'scrollHeight', { get: () => 200 });
    Object.defineProperty(list, 'clientHeight', { get: () => visible });
    list.scrollTop = 80;

    startPermissionDraft();
    expect(list.scrollTop).toBe(0);
    expect([...list.classList]).toContain('can-scroll-down');

    list.scrollTop = 80;
    list.dispatchEvent(new Event('scroll'));
    expect([...list.classList]).toContain('can-scroll-up');
    expect([...list.classList]).not.toContain('can-scroll-down');

    visible = 200;
    window.dispatchEvent(new Event('resize'));
    expect([...list.classList]).toEqual(['administrator-permissions-list']);
  });

  it('waits for the permissions fade and cancels a superseded close on reopen', async () => {
    const { open } = startPermissionDraft();
    const overlay = document.getElementById('administrator-permissions-overlay')!;
    overlay.style.transitionProperty = 'opacity, visibility';
    overlay.style.transitionDuration = '0.2s, 0s';
    overlay.style.transitionDelay = '0s, 0.2s';
    const first = offerBackToTopWindow();
    expect(first.handled).toBe(true);
    const observed = vi.fn();
    const pending = first.settled.then(observed);
    await Promise.resolve();
    expect(observed).not.toHaveBeenCalled();
    open();
    await pending;
    document.getElementById('btn-administrator-permissions-cancel')!.click();
    const settled = whenBackSurfaceSettled();
    const end = new Event('transitionend');
    Object.defineProperty(end, 'propertyName', { value: 'opacity' });
    overlay.dispatchEvent(end);
    await settled;
  });

  it.each(['resolve', 'reject'])(
    'keeps a successor save owned when the retired save %s settles',
    async (outcome) => {
      await vi.dynamicImportSettled();
      mockedUpdateActiveProRoomAdministrator.mockReset();
      const { administrators, open } = startPermissionDraft();
      let resolveOld!: (value: ProRoomAdministrator[]) => void;
      let rejectOld!: (error: Error) => void;
      let resolveNew!: (value: ProRoomAdministrator[]) => void;
      mockedUpdateActiveProRoomAdministrator
        .mockImplementationOnce(
          () =>
            new Promise((resolve, reject) => {
              resolveOld = resolve;
              rejectOld = reject;
            }),
        )
        .mockImplementationOnce(
          () =>
            new Promise((resolve) => {
              resolveNew = resolve;
            }),
        );
      document.getElementById('btn-administrator-permissions-save')!.click();
      await vi.waitFor(() => expect(mockedUpdateActiveProRoomAdministrator).toHaveBeenCalledOnce());

      const updated = administrators.map((admin) => ({
        ...admin,
        permissions: { ...admin.permissions, 'chat.notice': false },
      }));
      bus.emit('pro-room:administrators-updated', updated);
      const overlay = document.getElementById('administrator-permissions-overlay')!;
      const dialog = document.getElementById('administrator-permissions-dialog')!;
      expect(overlay.classList.contains('show')).toBe(false);
      expect(dialog.getAttribute('aria-busy')).toBe('false');
      open();
      const media = document.querySelector<HTMLButtonElement>(
        '[data-administrator-permission="media.add"]',
      )!;
      media.click();
      expect(media.getAttribute('aria-checked')).toBe('false');
      document.getElementById('btn-administrator-permissions-save')!.click();
      await vi.waitFor(() =>
        expect(mockedUpdateActiveProRoomAdministrator).toHaveBeenCalledTimes(2),
      );
      if (outcome === 'resolve') resolveOld(administrators);
      else rejectOld(new Error('retired save failed'));
      await vi.dynamicImportSettled();
      expect(overlay.classList.contains('show')).toBe(true);
      expect(dialog.getAttribute('aria-busy')).toBe('true');
      expect(showToast).not.toHaveBeenCalled();

      resolveNew(updated);
      await vi.waitFor(() => expect(overlay.classList.contains('show')).toBe(false));
      expect(dialog.getAttribute('aria-busy')).toBe('false');
    },
  );

  it('retires activation and focus work before a delayed import dispatches', async () => {
    await vi.dynamicImportSettled();
    mockedUpdateActiveProRoomAdministrator.mockReset();
    const { context } = startPermissionDraft();
    const firstRow = document.querySelector<HTMLButtonElement>(
      '[data-administrator-permission="media.add"]',
    )!;
    const focus = vi.spyOn(firstRow, 'focus');
    document.getElementById('btn-administrator-permissions-save')!.click();
    setState('room.context', { ...context, epoch: 2 });
    await vi.dynamicImportSettled();
    expect(mockedUpdateActiveProRoomAdministrator).not.toHaveBeenCalled();
    expect(focus).not.toHaveBeenCalled();
    expect(
      document.getElementById('administrator-permissions-overlay')!.classList.contains('show'),
    ).toBe(false);
  });
});

describe('connect permission toasts', () => {
  it('tells guests that only the host can change the room password setting', () => {
    setState('network.appRole', 'guest');
    setState('network.hostConn', makeConnection());

    initConnect();

    const toggle = document.getElementById('room-password-toggle') as HTMLButtonElement;
    expect(toggle.disabled).toBe(false);
    expect(toggle.getAttribute('aria-disabled')).toBe('true');

    toggle.click();

    expect(showToast).toHaveBeenCalledWith('방장만 이 설정을 변경할 수 있어요');
    expect(getState('network.roomPasswordRequired')).toBe(false);
  });
});

describe('connect account nickname authority', () => {
  it('keeps the server-owned Peer N namespace unavailable in the PRO nickname dialog', async () => {
    setState('network.appRole', 'host');
    setState('network.hostConn', null);
    setState('network.myId', 'member-1');
    setState('network.myDeviceLabel', 'Peer 1');
    setState('network.lastKnownDeviceList', [
      {
        id: 'member-1',
        label: 'Peer 1',
        joinOrder: 0,
        status: 'connected',
        isHost: false,
        isOp: true,
      },
    ]);
    setState('room.context', {
      kind: 'pro',
      roomId: '000001',
      role: 'member',
      coordinatorId: null,
      epoch: 1,
      snapshotRevision: 1,
      capabilities: ['room.configure'],
    });
    mockedShowDialog.mockResolvedValue({ action: 'cancel' });
    initConnect();

    document.getElementById('btn-change-nickname')?.click();

    await vi.waitFor(() => expect(mockedShowDialog).toHaveBeenCalled());
    const options = mockedShowDialog.mock.calls.at(-1)?.[0];
    if (!options || typeof options === 'string')
      throw new Error('expected nickname dialog options');
    const validator = options.inputField?.validator;
    expect(validator?.('pEeR')).toBe(validator?.('HOST'));
    expect(validator?.('Studio_Tab')).toBeNull();
  });

  it('does not treat a server-authority PRO owner as the reserved HOST identity', async () => {
    setState('network.appRole', 'host');
    setState('network.hostConn', null);
    setState('network.myId', 'owner-member');
    setState('network.myDeviceLabel', 'Owner');
    setState('network.lastKnownDeviceList', [
      {
        id: 'owner-member',
        label: 'Owner',
        joinOrder: 0,
        status: 'connected',
        isHost: false,
        isOp: true,
      },
    ]);
    setState('room.context', {
      kind: 'pro',
      roomId: '000001',
      role: 'member',
      coordinatorId: null,
      epoch: 1,
      snapshotRevision: 1,
      capabilities: ['room.configure'],
    });
    mockedShowDialog.mockResolvedValue({ action: 'cancel' });
    initConnect();

    document.getElementById('btn-change-nickname')?.click();

    await vi.waitFor(() => expect(mockedShowDialog).toHaveBeenCalled());
    const options = mockedShowDialog.mock.calls.at(-1)?.[0];
    if (!options || typeof options === 'string')
      throw new Error('expected nickname dialog options');
    expect(options?.inputField?.validator?.('HOST')).toBe('사용할 수 없는 이름이에요');
  });
});

describe('connect leave session request', () => {
  // Owner decision (2026-10-28): a guest who cannot end the room's demo
  // leaves through one confirmation for the tour's visible exit, Escape and
  // Back alike: the [Stay | Leave] one an unused Back opens (app.ts). The
  // connect tab's own Leave Session confirmation stays on its own buttons.
  it("leaves the demo's request to leave to the Back confirmation", async () => {
    setState('network.appRole', 'guest');
    setState('network.hostConn', makeConnection());
    initConnect();

    bus.emit('ui:request-leave-session');
    await Promise.resolve();
    await Promise.resolve();

    expect(mockedShowDialog).not.toHaveBeenCalled();
    expect(navigateHome).not.toHaveBeenCalled();
  });
});
