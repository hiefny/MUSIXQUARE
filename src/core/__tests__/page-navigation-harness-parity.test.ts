/**
 * Source parity for the copies inside __helpers__/page-navigation-harness.ts
 * (C6-2). The harness wires the real owners the way src/app.ts bootstrap does
 * and replays the logo action of src/ui/player-controls.ts, because neither
 * can run in isolation. The pins in page-navigation-owner.integration.test.ts
 * that C6-6, C6-8 and C6-12 flip or keep therefore run on those copies.
 *
 * The copied regions are pinned whole: initBackButtonGuard, the PageLifecycle
 * init block and the logo action must equal the text below, so an inserted,
 * removed or changed line fails, including the parts the harness replaces
 * (the leave dialog, core/log). The bootstrap init order is pinned as an
 * ordered subsequence only: other inits run between these three. When a pin
 * fails, update the harness copy in the same change, then the text here.
 * Whitespace and full-line comments are ignored. The logo request has a second
 * copy, in sw-update-transitions.integration.test.ts (the update machine's
 * transition table); both copies are pinned against the same text, read with
 * their own names for the owner, the chunk load and the home intent.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

function readSquashed(path: string): string {
  return readFileSync(resolve(path), 'utf8')
    .replace(/^\s*\/\/.*$/gmu, '')
    .replace(/\s+/gu, ' ');
}

const appSource = readSquashed('src/app.ts');
const playerControlsSource = readSquashed('src/ui/player-controls.ts');
const harnessSource = readSquashed('src/core/__tests__/__helpers__/page-navigation-harness.ts');
const transitionTableSource = readSquashed(
  'src/core/__tests__/sw-update-transitions.integration.test.ts',
);

/** Each snippet appears after the end of the previous one. */
function expectInOrder(source: string, snippets: readonly string[]): void {
  let from = 0;
  for (const snippet of snippets) {
    const index = source.indexOf(snippet, from);
    expect(index, `not found in order: ${snippet}`).toBeGreaterThanOrEqual(0);
    from = index + snippet.length;
  }
}

/** `head` and the block its last `{` opens, through the matching `}`. */
function block(source: string, head: string): string {
  const from = source.indexOf(head);
  expect(from, `not found: ${head}`).toBeGreaterThanOrEqual(0);
  let depth = 0;
  for (let index = source.indexOf('{', from + head.length - 1); index < source.length; index += 1) {
    if (source[index] === '{') depth += 1;
    else if (source[index] === '}' && --depth === 0) return source.slice(from, index + 1);
  }
  throw new Error(`unclosed block: ${head}`);
}

/** The source from `start` up to, not including, the next `end`. */
function between(source: string, start: string, end: string): string {
  const from = source.indexOf(start);
  expect(from, `not found: ${start}`).toBeGreaterThanOrEqual(0);
  const to = source.indexOf(end, from + start.length);
  expect(to, `not found after the start: ${end}`).toBeGreaterThanOrEqual(0);
  return source.slice(from, to).trim();
}

describe('app.ts wiring copied by the page navigation harness', () => {
  it('initialises OverlayObservers, then PageLifecycle, then BackButtonGuard [updated: C6-6]', () => {
    // Since C6-6 no outcome depends on this order: the navigation owner's
    // page-transition dispatch uses the capture phase (the harness pins both
    // orders with `initOrder`). The copy still boots in this order.
    expectInOrder(appSource, [
      "safeInit('OverlayObservers', initOverlayObservers);",
      "safeInit('PageLifecycle', () => {",
      "safeInit('BackButtonGuard', initBackButtonGuard);",
    ]);
  });

  it('wires PageLifecycle with the window layer first, then the navigation owner with its bfcache reload [updated: C6-6, C6-11, Phase 7 7A-1] [keeps: C6-7]', () => {
    expect(block(appSource, "safeInit('PageLifecycle', () => {")).toBe(
      [
        "safeInit('PageLifecycle', () => {",
        'setSessionResetWindowLayer({',
        'release: syncOverlayStateAfterExternalLock,',
        'surfaceHost: fullscreenSurfaceHost,',
        'onSurfaceHostChange: onFullscreenSurfaceHostChange, });',
        'const lifecycle = {',
        "getRole: () => getState('network.appRole'),",
        'isRoomOpen: () => isRoomGuarded() || isStandardRoomOpenHere(),',
        'leaveSession: () => leaveSession({ preserveAccountLoginReturn: true }), };',
        'initPageLifecycleHandlers(lifecycle);',
        'takeAudioRecoveryFromPreviousPage();',
        'initPageNavigation({',
        'getRole: lifecycle.getRole,',
        "bfcacheReloadMessage: () => t('dialog.refreshing_session'),",
        'onPageHide: keepAudioRecoveryForNextPage,',
        'log, }); }',
      ].join(' '),
    );
  });

  it('asks for the same guarded room on Back and on closing the page', () => {
    expect(block(appSource, 'function isRoomGuarded(): boolean {')).toBe(
      [
        'function isRoomGuarded(): boolean {',
        'return isGuardedSession({',
        "sessionStarted: getState('setup.sessionStarted'),",
        "role: getState('network.appRole'),",
        'roomId: getRoomContext().roomId,',
        'hostsGuests: hasGuestsInStandardRoomHere(), }); }',
      ].join(' '),
    );
  });

  it('wires the Back guard, its leave recovery and its listeners exactly as copied [keeps: C6-6] [updated: C6-12, C6-14]', () => {
    expect(block(appSource, 'function initBackButtonGuard(): void {')).toBe(
      [
        'function initBackButtonGuard(): void {',
        'const backHistory = createBackButtonHistory({',
        'navigateHome: () => navigateToAppHome(),',
        // The harness's fake history carries its own addresses.
        "getCurrentUrl: () => currentRoomPageUrl(getRoomContext(), getState('setup.sessionStarted')),",
        "onNavigationError: (error) => log.warn('[App] Back navigation failed:', error), });",
        'const controller = createBackButtonGuardController({',
        'isSessionActive: isRoomGuarded,',
        'hasOpenWindow, closeTopWindow: offerBackToTopWindow, whenSurfaceSettled: whenBackSurfaceSettled,',
        "isSurfaceReady: () => !getState('setup.sessionStarted') || !document.getElementById('setup-overlay')?.classList.contains('active'),",
        "isDocumentVisible: () => document.visibilityState === 'visible',",
        'isNavigationPending: isSessionResetPending,',
        'currentHistoryPosition: backHistory.current,',
        'pushGuard: backHistory.pushGuard,',
        'navigateBack: () => history.back(),',
        'requestFrame: (callback) => window.requestAnimationFrame(callback),',
        'cancelFrame: (id) => window.cancelAnimationFrame(id),',
        // The harness answers the leave dialog itself. Its copy and labels
        // live in ui/leave-session-confirmation.ts (owner decision
        // 2026-10-29, items 9 and 12).
        "requestLeaveConfirmation: () => confirmLeaveSession('history'),",
        "onLeaveConfirmed: () => { const reset = scheduleSessionReset(t('dialog.leaving_session'), () => {",
        "try { leaveSession(); } catch (e) { log.warn('[App] leaveSession failed:', e); }",
        'backHistory.leave(); });',
        'reset?.onRecovered(() => { backHistory.cancelLeave(); controller.recoverNavigation(); }); },',
        "onSeedError: (error) => log.warn('[App] Back-button guard seed failed:', error),",
        "onConfirmationError: (error) => log.warn('[App] Back-button dialog failed:', error), });",
        "bus.on('state:network.appRole', controller.handleStateChange);",
        "bus.on('state:setup.sessionStarted', controller.handleStateChange);",
        "bus.on('state:room.context', controller.handleStateChange);",
        "bus.on('state:network.connectedPeers', controller.handleStateChange);",
        "bus.on('setup:app-entrance', controller.handleStateChange);",
        'onOverlayStackChange(controller.handleStateChange);',
        'onNavigationPendingChange(controller.handleStateChange);',
        "bus.on('ui:request-leave-session', controller.requestLeave);",
        "window.addEventListener('popstate', controller.handlePopState);",
        "window.addEventListener('pagehide', controller.suspend);",
        "window.addEventListener('pageshow', controller.resume);",
        "document.addEventListener('visibilitychange', () => {",
        "if (document.visibilityState === 'hidden') controller.suspend(); else controller.resume(); });",
        'controller.handleStateChange(); }',
      ].join(' '),
    );
  });
});

/** The logo request as src/ui/player-controls.ts writes it. */
const LOGO_REQUEST = [
  "scheduleSessionReset(t('dialog.leaving_session'), {",
  'async prepare(signal) {',
  "const hardReset = await import('../core/sw-hard-reset.ts');",
  'if (!signal.aborted) await hardReset.default(signal); },',
  'navigate: () => navigateToAppHome(), });',
].join(' ');

/**
 * A test copy of the logo request, read with player-controls.ts's names: the
 * copy's owner receiver, message constant, preloaded chunk and home intent.
 */
function copiedLogoRequest(source: string, head: string, names: Record<string, string>): string {
  let copy = `${between(source, head, '});')} });`;
  for (const [copyName, sourceName] of Object.entries(names)) {
    expect(copy, `not in the copy: ${copyName}`).toContain(copyName);
    copy = copy.replace(copyName, sourceName);
  }
  return copy;
}

describe('player-controls.ts logo request copied by the page navigation harness', () => {
  it('prepares with the hard-reset chunk and its promotion unless aborted, then navigates home [updated: C6-8, C6-10]', () => {
    expect(
      between(
        playerControlsSource,
        "scheduleSessionReset(t('dialog.leaving_session'), {",
        '} finally { _logoNavBusy = false; }',
      ),
    ).toBe(LOGO_REQUEST);
  });

  it('keeps both test copies equal to it: the harness and the update transition table [updated: C6-10]', () => {
    expect(
      copiedLogoRequest(harnessSource, 'scheduleSessionReset(MSG_LEAVING, {', {
        'scheduleSessionReset(MSG_LEAVING,': "scheduleSessionReset(t('dialog.leaving_session'),",
        'await loadHardReset()': "await import('../core/sw-hard-reset.ts')",
      }),
    ).toBe(LOGO_REQUEST);
    expect(
      copiedLogoRequest(transitionTableSource, 'owner.scheduleSessionReset(MSG_LEAVING, {', {
        'owner.scheduleSessionReset(MSG_LEAVING,':
          "scheduleSessionReset(t('dialog.leaving_session'),",
        'await loadHardReset()': "await import('../core/sw-hard-reset.ts')",
        'navigationIntents.navigateToAppHome()': 'navigateToAppHome()',
      }),
    ).toBe(LOGO_REQUEST);
  });
});
