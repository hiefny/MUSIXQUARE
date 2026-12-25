/**
 * @vitest-environment jsdom
 */
/**
 * The plain `/debug` report: which app and device it came from, and the member
 * numbers the connection tab and `/users` show.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  addSystemChatMessage: vi.fn<(text: string) => void>(),
  isIos: false,
}));

vi.mock('../../ui/chat-render.ts', () => ({ addSystemChatMessage: mocks.addSystemChatMessage }));
vi.mock('../../ui/toast.ts', () => ({ showToast: vi.fn() }));
vi.mock('../../core/platform.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../core/platform.ts')>()),
  get IS_IOS() {
    return mocks.isIos;
  },
}));

import { resetState, setState } from '../../core/state.ts';
import { getDisplayedLanguage, setLanguageMode } from '../../i18n/index.ts';
import type { ConnectedPeer } from '../../types/index.ts';
import { cmdDebug } from '../debug-console.ts';

function report(): string[] {
  cmdDebug([]);
  return String(mocks.addSystemChatMessage.mock.lastCall?.[0]).split('\n');
}

function peer(id: string, joinOrder: number, memberDisplayNumber?: number): ConnectedPeer {
  return {
    id,
    label: `Device ${id}`,
    joinOrder,
    memberDisplayNumber,
    status: 'connected',
  } as ConnectedPeer;
}

beforeEach(() => {
  resetState();
  mocks.addSystemChatMessage.mockClear();
  mocks.isIos = false;
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('/debug', () => {
  it('names the app version under its heading', () => {
    vi.stubGlobal('__MXQR_APP_VERSION__', '9.0.123');
    expect(report().slice(0, 2)).toEqual(['SYSTEM DEBUG INFO', '[App] 9.0.123']);
  });

  it('names the language the app shows beside the browser language', async () => {
    setLanguageMode('ko');
    await vi.waitFor(() => expect(getDisplayedLanguage()).toBe('ko'));
    expect(report()).toContain(`[Lang] ko (browser:${navigator.language})`);
  });

  it('calls an iPad that asks for desktop sites an iPad, and a Mac a Mac', () => {
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15',
    );
    expect(report().join('\n')).toContain('macOS');
    mocks.isIos = true;
    const text = report().join('\n');
    expect(text).toContain('iPadOS');
    expect(text).not.toContain('macOS');
    vi.restoreAllMocks();
  });

  it('numbers members as the connection tab does', () => {
    setState('network.appRole', 'host');
    setState('network.myJoinOrder', 4);
    setState('network.myMemberDisplayNumber', 2);
    setState('network.connectedPeers', [peer('a', 7, 3), peer('b', 8)]);
    const text = report().join('\n');
    expect(text).toMatch(/#3 Device a/);
    expect(text).toMatch(/#8 Device b/);
    expect(text).not.toMatch(/#7 |#4\b|order:4/);
  });
});
