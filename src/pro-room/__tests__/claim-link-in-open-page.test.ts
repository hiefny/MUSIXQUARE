/** @vitest-environment jsdom */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { registerPendingClaimReloadPreparation } from '../../core/document-reload.ts';
import {
  NAVIGATION_COMMIT_TIMEOUT_MS,
  RESET_PAINT_FALLBACK_MS,
} from '../../core/navigation-contract.ts';
import { __resetPageNavigationForTests, scheduleDocumentReload } from '../../core/session-reset.ts';
import {
  stubNavigationSinks,
  type NavigationSinks,
} from '../../core/__tests__/__helpers__/navigation-sinks.ts';

const mocks = vi.hoisted(() => ({
  confirmLeave: vi.fn<() => Promise<boolean>>(),
  showGuidance: vi.fn(async () => undefined),
}));

vi.mock('../setup-flow.ts', () => ({ showNewClaimLinkGuidance: mocks.showGuidance }));

import { hasPendingProRoomClaim, takeProRoomClaimsFromFragment } from '../claim-fragment.ts';
import { initClaimLinkInOpenPage } from '../claim-link-in-open-page.ts';

const ROOM = 'http://localhost:3000/000001';
const CLAIM = `${'a'.repeat(32)}.${'b'.repeat(43)}`;
const OTHER_CLAIM = `${'c'.repeat(32)}.${'d'.repeat(43)}`;
const originalRequestAnimationFrame = Object.getOwnPropertyDescriptor(
  window,
  'requestAnimationFrame',
);
let sinks: NavigationSinks;
let inRoom = false;
let page: { dispose(): void };

/** What the address bar does with a link that differs only in its fragment. */
async function paste(hash: string): Promise<void> {
  history.pushState(null, '', `${location.pathname}${location.search}${hash}`);
  window.dispatchEvent(new HashChangeEvent('hashchange'));
  await vi.advanceTimersByTimeAsync(0);
}

async function reloadRuns(): Promise<void> {
  await vi.advanceTimersByTimeAsync(RESET_PAINT_FALLBACK_MS);
}

beforeEach(() => {
  vi.useFakeTimers();
  // Frames suspended: the reset runs its action on the paint fallback.
  Object.defineProperty(window, 'requestAnimationFrame', { configurable: true, value: undefined });
  sinks = stubNavigationSinks();
  mocks.confirmLeave.mockReset();
  mocks.showGuidance.mockClear();
  inRoom = false;
  history.replaceState(null, '', '/000001');
  page = initClaimLinkInOpenPage({ isInRoom: () => inRoom, confirmLeave: mocks.confirmLeave });
});

afterEach(() => {
  page.dispose();
  // A claim kept for the next Start lives in the module: take it back out.
  takeProRoomClaimsFromFragment();
  __resetPageNavigationForTests();
  vi.unstubAllGlobals();
  if (originalRequestAnimationFrame) {
    Object.defineProperty(window, 'requestAnimationFrame', originalRequestAnimationFrame);
  }
  vi.clearAllTimers();
  vi.useRealTimers();
  document.body.innerHTML = '';
  history.replaceState(null, '', '/');
});

describe('a claim link opened in a page that already shows its PRO room', () => {
  it.each(['pro-claim', 'pro-recovery', 'pro-transfer'])(
    'scrubs a %s link and reloads the start screen with it',
    async (key) => {
      await paste(`#${key}=${CLAIM}`);
      expect(location.href).toBe(ROOM);

      await reloadRuns();
      expect(sinks.calls).toEqual([
        { op: 'reload', url: null, hrefAtCall: `${ROOM}#${key}=${CLAIM}` },
      ]);
      expect(mocks.confirmLeave).not.toHaveBeenCalled();

      // A reload that never leaves this document keeps the claim for its Start.
      await vi.advanceTimersByTimeAsync(NAVIGATION_COMMIT_TIMEOUT_MS);
      expect(location.href).toBe(ROOM);
      expect(hasPendingProRoomClaim()).toBe(true);
    },
  );

  it('asks before it leaves a room, and Stay keeps the room and drops the claim', async () => {
    inRoom = true;
    mocks.confirmLeave.mockResolvedValue(false);
    await paste(`#pro-transfer=${CLAIM}`);

    expect(location.href).toBe(ROOM);
    expect(mocks.confirmLeave).toHaveBeenCalledOnce();
    await reloadRuns();
    expect(sinks.calls).toEqual([]);
    expect(hasPendingProRoomClaim()).toBe(false);

    // Nothing of the dropped claim rides on a later reload of the room.
    scheduleDocumentReload('Refreshing');
    await reloadRuns();
    expect(sinks.calls).toEqual([{ op: 'reload', url: null, hrefAtCall: ROOM }]);
  });

  it('leaves with the newest link when another one arrives while it asks', async () => {
    inRoom = true;
    let answer!: (leave: boolean) => void;
    mocks.confirmLeave.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    await paste(`#pro-transfer=${CLAIM}`);
    await paste(`#pro-transfer=${OTHER_CLAIM}`);
    expect(location.href).toBe(ROOM);
    expect(mocks.confirmLeave).toHaveBeenCalledOnce();

    answer(true);
    await reloadRuns();
    expect(sinks.calls).toEqual([
      { op: 'reload', url: null, hrefAtCall: `${ROOM}#pro-transfer=${OTHER_CLAIM}` },
    ]);
  });

  it.each([
    ['a damaged token', '#pro-claim=short'],
    ['two claims', `#pro-claim=${CLAIM}&pro-transfer=${CLAIM}`],
  ])('explains %s without touching the page', async (_case, hash) => {
    inRoom = true;
    await paste(hash);
    expect(location.href).toBe(ROOM);
    expect(mocks.showGuidance).toHaveBeenCalledOnce();
    expect(mocks.confirmLeave).not.toHaveBeenCalled();
    await reloadRuns();
    expect(sinks.calls).toEqual([]);
  });

  it('only scrubs while an earlier claim is at the server', async () => {
    const running = registerPendingClaimReloadPreparation(() => () => undefined);
    await running.fenceOutcomeUnknownMutation();
    await paste(`#pro-claim=${CLAIM}`);
    expect(location.href).toBe(ROOM);
    running.release();
    await reloadRuns();
    expect(sinks.calls).toEqual([]);
  });

  it('leaves other fragments and other pages alone', async () => {
    await paste('#section');
    expect(location.hash).toBe('#section');
    history.replaceState(null, '', '/123456');
    await paste(`#pro-claim=${CLAIM}`);
    expect(location.hash).toBe('');
    await reloadRuns();
    expect(sinks.calls).toEqual([]);
    expect(mocks.showGuidance).not.toHaveBeenCalled();
  });
});
