/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { bus } from '../../core/events.ts';
import { log } from '../../core/log.ts';
import { PLAYBACK_STATE } from '../../core/constants.ts';
import { getState, resetState, setState } from '../../core/state.ts';
import { clearAllManagedTimers, getManagedTimer } from '../../core/timers.ts';
import { getResolvedLanguage, setLanguageMode, t } from '../../i18n/index.ts';
import {
  isLocalFilePaused,
  setCurrentAudioBuffer,
  setLocalFilePaused,
} from '../../player/_state.ts';
import {
  cancelEndedAdvance,
  isEndedAdvanceWaiting,
  waitForEndedAdvance,
} from '../../player/ended-advance.ts';
import * as fileTransport from '../../player/transport.ts';
import * as audioContext from '../../audio/context.ts';
import {
  claimPlaybackOwner,
  createSystemAudioTrackMeta,
  setPlaybackIdle,
  setPlaybackSystemAudioPlaying,
  setPlaybackYouTubePaused,
  setPlaybackYouTubePlaying,
  setSystemAudioLocallyPaused,
  setSystemAudioReceiving,
} from '../../player/ownership.ts';
import { markQueueAuthorityReady } from '../../network/queue-authority.ts';
import { STANDARD_ROOM_OWNER_PRODUCT_CAPABILITIES } from '../../network/standard-room-authority.ts';
import { markStandardRoomAuthorityConfirmed, setRoomContext } from '../../rooms/authority.ts';
import { roomCapabilityFeedbackTip } from '../../rooms/permission-feedback.ts';
import type { DataConnection, RoomCapability, TrackMeta } from '../../types/index.ts';
import { registerYouTubeStartClaim } from '../../youtube/start-ownership.ts';
import { setYtLoadInProgress } from '../../youtube/_state.ts';
import { broadcastYouTubeSync, guestRendezvousSync } from '../../youtube/sync.ts';
import {
  isYouTubeZeroStartInFlight,
  isYouTubeZeroStartProtocolActive,
} from '../../youtube/zero-start.ts';
import {
  clearYouTubeInputState,
  fetchYouTubePreview,
  getSelectedYouTubeSearchResult,
  getYouTubeInputIntent,
  searchYouTubeFromInput,
} from '../../youtube/search.ts';
import { showToast } from '../toast.ts';
import { __resetAccountStateForTests, applyAccountSession } from '../../account/state.ts';
import { initSettings } from '../settings.ts';
import { closeDialog, showDialog } from '../dialog.ts';
import { __resetModalStackForTests } from '../dom.ts';
import { destroyCustomScrollbarForTests, initCustomScrollbar } from '../custom-scrollbar.ts';
import {
  configureSystemAudioCaptureActivityProbe,
  configureSystemAudioCapturedStartProbe,
  configureSystemAudioCaptureStartProbe,
} from '../../audio/system-audio-policy.ts';
import type { SystemAudioSurface } from '../../core/system-audio-profile.ts';
import { keepUiTouchSoundForPress, playUiTouchSoundForPress } from '../../audio/ui-sounds.ts';
import { createSharingActionMotion } from '../sharing-action-motion.ts';
import { registerSharingActionMotion } from '../sharing-action-motion-port.ts';
import {
  commitControlVolume,
  getStandardRolePreset,
  getInviteCode,
  initPlayerControls,
  isPlaybackControlReady,
  requestControlledPlayback,
  updateRoleBadge,
} from '../player-controls.ts';

const PLAY_QUEUE_ITEM_ID = '00000000-0000-4000-8000-000000000001';
const PAUSE_QUEUE_ITEM_ID = '00000000-0000-4000-8000-000000000002';
const LISTED_TRACK = {
  queueItemId: PLAY_QUEUE_ITEM_ID,
  type: 'file' as const,
  name: 'listed.mp3',
  videoId: null,
  playlistId: null,
};

const zeroStartFacade = vi.hoisted(() => ({ fallback: false, active: false, inFlight: false }));
/** The recovery's pending claim, as the start ledger reads it. */
const recoveryPending = vi.hoisted(() => vi.fn(() => zeroStartFacade.fallback));
const platform = vi.hoisted(() => ({ android: false, iphone: false, systemAudioCapture: false }));
const youtubePrimer = vi.hoisted(() => ({
  prime: vi.fn((_options?: { retryPending?: boolean }) => false),
  wait: vi.fn(async () => true),
  preload: vi.fn(),
}));
const retryGuestYouTubeLoad = vi.hoisted(() => vi.fn(() => false));

const proPlaybackRuntime = vi.hoisted(() => ({
  reconcile: vi.fn<() => Promise<boolean>>(),
}));

const hardResetNavigation = vi.hoisted(() => ({
  activatePendingServiceWorkerForHardReset: vi.fn<(signal: AbortSignal) => Promise<undefined>>(),
  navigateToAppHome: vi.fn(),
}));

const proSystemAudio = vi.hoisted(() => ({
  view: {
    roomCode: '000001',
    initialized: true,
    phase: 'idle' as 'idle' | 'preparing' | 'live',
    generation: 0 as number | null,
    ownerParticipantId: null as string | null,
    isLocalOwner: false,
    localRequestPending: false,
    canStart: true,
    canStop: false,
    claimExpiresAt: null as number | null,
    liveExpiresAt: null as number | null,
    publication: null,
  },
  ownerName: null as string | null,
  coordinatorCompatible: true,
}));

vi.mock('../../youtube/sync.ts', () => ({
  broadcastYouTubeSync: vi.fn(),
  guestRendezvousSync: vi.fn(() => ({ status: 'completed' })),
}));

vi.mock('../../core/platform.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../core/platform.ts')>()),
  get IS_ANDROID() {
    return platform.android;
  },
  get IS_IPHONE() {
    return platform.iphone;
  },
  // jsdom is not desktop Chromium; a test opts in to the capture path.
  canCaptureSystemAudio: () => platform.systemAudioCapture,
}));

vi.mock('../../youtube/zero-start.ts', () => ({
  isYouTubeZeroStartProtocolActive: vi.fn(() => zeroStartFacade.active),
  isYouTubeZeroStartAwaitingCommit: () => false,
  isYouTubeZeroStartInFlight: vi.fn(() => zeroStartFacade.inFlight),
}));

vi.mock('../../youtube/handlers.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../youtube/handlers.ts')>()),
  retryGuestYouTubeLoad,
}));

vi.mock('../../youtube/iframe.ts', () => ({
  preloadYouTubeApi: youtubePrimer.preload,
  primeYouTubePlayer: youtubePrimer.prime,
  waitForPendingYouTubePrimeBounce: youtubePrimer.wait,
}));

vi.mock('../../pro-room/runtime.ts', () => ({
  requestActiveProRoomPlaybackReconciliation: proPlaybackRuntime.reconcile,
}));

vi.mock('../../core/sw-hard-reset.ts', () => ({
  default: hardResetNavigation.activatePendingServiceWorkerForHardReset,
}));

vi.mock('../../core/navigation.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../core/navigation.ts')>()),
  navigateToAppHome: hardResetNavigation.navigateToAppHome,
}));

vi.mock('../toast.ts', () => ({
  showToast: vi.fn(),
  showLoader: vi.fn(),
}));

vi.mock('../../audio/ui-sounds.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../audio/ui-sounds.ts')>()),
  keepUiTouchSoundForPress: vi.fn(),
  playUiTouchSoundForPress: vi.fn(),
}));

vi.mock('../../pro-room/system-audio-bridge.ts', () => ({
  canPublishProSystemAudioWithCurrentCoordinator: vi.fn(() => proSystemAudio.coordinatorCompatible),
  getProSystemAudioOwnerDisplayName: vi.fn(() => proSystemAudio.ownerName),
  getProSystemAudioViewState: vi.fn(() => ({ ...proSystemAudio.view })),
  isLocalProSystemAudioOwner: vi.fn(() => proSystemAudio.view.isLocalOwner),
}));

beforeEach(() => {
  registerSharingActionMotion(createSharingActionMotion);
  __resetAccountStateForTests();
  resetState();
  bus.clear();
  clearAllManagedTimers();
  setCurrentAudioBuffer(null);
  vi.clearAllMocks();
  Object.assign(proSystemAudio.view, {
    roomCode: '000001',
    initialized: true,
    phase: 'idle',
    generation: 0,
    ownerParticipantId: null,
    isLocalOwner: false,
    localRequestPending: false,
    canStart: true,
    canStop: false,
    claimExpiresAt: null,
    liveExpiresAt: null,
    publication: null,
  });
  proSystemAudio.ownerName = null;
  proSystemAudio.coordinatorCompatible = true;
  zeroStartFacade.active = false;
  zeroStartFacade.fallback = false;
  platform.android = false;
  platform.iphone = false;
  platform.systemAudioCapture = false;
  zeroStartFacade.inFlight = false;
  // The start ledger reads the run's two exports and the recovery's pending
  // stand-in; this replaces the claims the transitively loaded player.ts
  // registered over its own recovery.
  registerYouTubeStartClaim('standard-run', [
    () => isYouTubeZeroStartInFlight(),
    () => isYouTubeZeroStartProtocolActive(),
    () => false,
  ]);
  registerYouTubeStartClaim('standard-recovery', [() => false, recoveryPending]);
  proPlaybackRuntime.reconcile.mockResolvedValue(true);
  hardResetNavigation.activatePendingServiceWorkerForHardReset.mockResolvedValue(undefined);
  document.body.innerHTML = '';
});

afterEach(() => {
  vi.restoreAllMocks();
  clearAllManagedTimers();
  setCurrentAudioBuffer(null);
  bus.clear();
  delete (document as unknown as Record<string, unknown>).fullscreenElement;
  delete (document as unknown as Record<string, unknown>).exitFullscreen;
});

function makeConnection(peer: string): DataConnection {
  return { peer, open: true, send: vi.fn() } as unknown as DataConnection;
}

function setActiveStandardHost(): void {
  setState('network.appRole', 'host');
  setState('network.sessionCode', '123456');
  setState('setup.sessionStarted', true);
}

describe('YouTube search keyboard and result activation', () => {
  let queryNumber = 0;
  const results = [
    { videoId: 'AAAAAAAAAAA', title: 'First song', channelTitle: 'First channel' },
    { videoId: 'BBBBBBBBBBB', title: 'Second song', channelTitle: 'Second channel' },
  ];

  afterEach(() => {
    clearYouTubeInputState();
    vi.unstubAllGlobals();
  });

  function setup(searchResponse: Promise<Response> = Promise.resolve(Response.json({ results }))) {
    document.body.innerHTML = `
      <div id="youtube-url-overlay" class="active">
        <div id="youtube-url-input" contenteditable="true"></div>
        <div id="youtube-preview" hidden></div>
        <div id="youtube-preview-status"></div>
        <div id="youtube-search-results" hidden></div>
        <button id="youtube-search-btn" disabled></button>
        <button id="youtube-play-btn" disabled></button>
        <button id="btn-yt-cancel"></button>
      </div>
    `;
    clearYouTubeInputState();
    youtubePrimer.prime.mockReturnValue(false);
    vi.stubGlobal(
      'fetch',
      vi.fn(async (request: RequestInfo | URL) => {
        const url = String(request);
        if (url.includes('/api/security-config'))
          return Response.json({ capabilityRequired: false });
        if (url.includes('/api/youtube-search')) return searchResponse;
        throw new Error(`Unexpected request: ${url}`);
      }),
    );
    const input = document.getElementById('youtube-url-input')!;
    const pending: Promise<void>[] = [];
    const search = vi.fn(() => {
      pending.push(searchYouTubeFromInput(input.textContent || ''));
    });
    const submit = vi.fn(() => {
      const videoId = getSelectedYouTubeSearchResult(input.textContent || '')?.videoId;
      // On acceptance the popup is cleared at once and then closes.
      clearYouTubeInputState();
      input.textContent = '';
      document.getElementById('youtube-url-overlay')!.classList.remove('active');
      return videoId;
    });
    bus.on('youtube:preview', fetchYouTubePreview);
    bus.on('youtube:search-from-input', search);
    bus.on('youtube:load-from-input', submit);
    initPlayerControls();
    input.textContent = `keyboard search ${++queryNumber}`;
    input.dispatchEvent(new InputEvent('input', { bubbles: true }));
    return { input, pending, search, submit };
  }

  function enter(target: HTMLElement, extra: KeyboardEventInit = {}): KeyboardEvent {
    const event = new KeyboardEvent('keydown', {
      key: 'Enter',
      bubbles: true,
      cancelable: true,
      ...extra,
    });
    target.dispatchEvent(event);
    return event;
  }

  it('refuses text styles in the address field', () => {
    const { input } = setup();
    const bold = new InputEvent('beforeinput', { inputType: 'formatBold', cancelable: true });
    expect(input.dispatchEvent(bold)).toBe(false);
  });

  it('brings the picked first row into view when a short screen starts the list below its edge', async () => {
    const { input, pending } = setup();
    const sheet = document.getElementById('youtube-url-overlay')!;
    sheet.style.overflowY = 'auto';
    vi.spyOn(sheet, 'clientHeight', 'get').mockReturnValue(200);
    const rects = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect');
    rects.mockImplementation(function (this: HTMLElement) {
      const top = this.classList.contains('yt-search-result') ? 250 - sheet.scrollTop : 0;
      return new DOMRect(0, top, 300, 74);
    });
    try {
      enter(input);
      await Promise.all(pending);
      expect(sheet.scrollTop).toBe(124);
    } finally {
      rects.mockRestore();
    }
  });

  it('brings the card of a found link into view when a short screen starts it below its edge', () => {
    setup();
    const sheet = document.getElementById('youtube-url-overlay')!;
    sheet.style.overflowY = 'auto';
    const card = document.getElementById('youtube-preview')!;
    card.className = 'yt-preview-card';
    vi.spyOn(sheet, 'clientHeight', 'get').mockReturnValue(200);
    vi.spyOn(card, 'getBoundingClientRect').mockImplementation(
      () => new DOMRect(0, 180 - sheet.scrollTop, 300, 80),
    );
    bus.emit('youtube:link-preview-ready');
    expect(sheet.scrollTop).toBe(60);
  });

  it('brings the line that refuses a link into view once the button has its new label', () => {
    const { input } = setup();
    const sheet = document.getElementById('youtube-url-overlay')!;
    const button = document.getElementById('youtube-play-btn')!;
    const line = document.getElementById('youtube-preview-status')!;
    line.className = 'yt-preview-meta';
    sheet.style.overflowY = 'auto';
    // The label of the button that is off takes a second row of the buttons.
    vi.spyOn(sheet, 'clientHeight', 'get').mockImplementation(() =>
      button.dataset.mode === 'off' ? 100 : 200,
    );
    vi.spyOn(line, 'getBoundingClientRect').mockImplementation(
      () => new DOMRect(0, 90 - sheet.scrollTop, 300, 60),
    );
    input.focus();
    input.textContent = 'https://youtube.example/abc';
    input.dispatchEvent(new InputEvent('input', { bubbles: true }));

    expect(line.dataset.i18n).toBe('youtube.invalid_link');
    expect(button.dataset.mode).toBe('off');
    expect(sheet.scrollTop).toBe(50);
    expect(document.activeElement).toBe(input);
  });

  it('closes after an accepted add as Cancel does, with focus back on the opener', async () => {
    const { input } = setup();
    document.body.insertAdjacentHTML(
      'beforeend',
      `<button id="btn-media-source"></button>
       <div id="media-source-overlay"></div>
       <button id="btn-youtube-source"></button>`,
    );
    setActiveStandardHost();
    initPlayerControls();
    const overlay = document.getElementById('youtube-url-overlay')!;
    overlay.classList.remove('active');
    const opener = document.getElementById('btn-media-source')!;
    opener.focus();
    opener.click();
    document.getElementById('btn-youtube-source')!.click();
    await vi.waitFor(() => expect(overlay.classList.contains('active')).toBe(true));
    input.focus();
    input.textContent = 'https://youtu.be/AAAAAAAAAAA';

    bus.emit('youtube:input-accepted');
    // The add that follows in the same press must find an empty box.
    expect(input.textContent).toBe('');
    await vi.waitFor(() => expect(overlay.classList.contains('active')).toBe(false));
    await vi.waitFor(() => expect(document.activeElement).toBe(opener));
  });

  it('searches on the first Enter and adds the default first result on the next Enter', async () => {
    let resolve!: (response: Response) => void;
    const { input, pending, search, submit } = setup(
      new Promise((done) => {
        resolve = done;
      }),
    );
    enter(input);
    expect(search).toHaveBeenCalledOnce();
    expect(document.querySelectorAll('.yt-search-skeleton')).toHaveLength(5);
    enter(input);
    enter(input, { repeat: true });
    expect(search).toHaveBeenCalledOnce();
    expect(submit).not.toHaveBeenCalled();
    resolve(Response.json({ results }));
    await pending[0];
    expect(document.querySelector('.yt-search-result')?.getAttribute('aria-pressed')).toBe('true');
    enter(input, { repeat: true });
    expect(submit).not.toHaveBeenCalled();
    enter(input);
    expect(search).toHaveBeenCalledOnce();
    expect(submit).toHaveReturnedWith('AAAAAAAAAAA');
    expect(youtubePrimer.prime).toHaveBeenCalledOnce();
    expect(youtubePrimer.wait).not.toHaveBeenCalled();
  });

  it.each(['input-enter', 'row-enter', 'double-click'] as const)(
    'adds the chosen result once through Add using %s',
    async (activation) => {
      const { input, pending, submit } = setup();
      enter(input);
      await pending[0];
      const row = document.querySelectorAll<HTMLButtonElement>('.yt-search-result')[1];
      const add = document.getElementById('youtube-play-btn') as HTMLButtonElement;
      const addClick = vi.spyOn(add, 'click');
      row.click();
      expect(submit).not.toHaveBeenCalled();
      if (activation === 'input-enter') enter(input);
      else if (activation === 'row-enter') expect(enter(row).defaultPrevented).toBe(true);
      else {
        row.click();
        row
          .querySelector('.yt-search-title')!
          .dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
      }
      expect(addClick).toHaveBeenCalledOnce();
      expect(submit).toHaveBeenCalledOnce();
      expect(submit).toHaveReturnedWith('BBBBBBBBBBB');
      row.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
      enter(input, { repeat: true });
      expect(submit).toHaveBeenCalledOnce();
    },
  );

  it.each(['composing', 'legacy', 'composition-session'] as const)(
    'does not search or add on %s IME Enter',
    async (mode) => {
      const { input, pending, search, submit } = setup();
      const extra = { isComposing: mode === 'composing', keyCode: mode === 'legacy' ? 229 : 0 };
      if (mode === 'composition-session')
        input.dispatchEvent(new CompositionEvent('compositionstart'));
      enter(input, extra);
      expect(search).not.toHaveBeenCalled();
      input.dispatchEvent(new CompositionEvent('compositionend'));
      enter(input);
      await pending[0];
      if (mode === 'composition-session')
        input.dispatchEvent(new CompositionEvent('compositionstart'));
      enter(input, extra);
      enter(document.querySelector<HTMLButtonElement>('.yt-search-result')!, extra);
      expect(submit).not.toHaveBeenCalled();
      input.dispatchEvent(new CompositionEvent('compositionend'));
      enter(input);
      expect(submit).toHaveBeenCalledOnce();
    },
  );

  it('keeps a disabled Add gate for both result Enter and double-click', async () => {
    const { input, pending, submit } = setup();
    enter(input);
    await pending[0];
    const row = document.querySelector<HTMLButtonElement>('.yt-search-result')!;
    (document.getElementById('youtube-play-btn') as HTMLButtonElement).disabled = true;
    enter(row);
    row.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    expect(submit).not.toHaveBeenCalled();
    expect(youtubePrimer.prime).not.toHaveBeenCalled();
  });

  it('coalesces result activation and Enter while the gesture prime is pending', async () => {
    const { input, pending, submit } = setup();
    enter(input);
    await pending[0];
    let resolve!: (ready: boolean) => void;
    youtubePrimer.prime.mockReturnValueOnce(true);
    youtubePrimer.wait.mockReturnValueOnce(
      new Promise((done) => {
        resolve = done;
      }),
    );
    const row = document.querySelector<HTMLButtonElement>('.yt-search-result')!;
    row.click();
    row.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    row.click();
    row.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    enter(input);
    expect(youtubePrimer.prime).toHaveBeenCalledOnce();
    expect(submit).not.toHaveBeenCalled();
    resolve(true);
    await vi.waitFor(() => expect(submit).toHaveBeenCalledOnce());
    expect(submit).toHaveReturnedWith('AAAAAAAAAAA');
  });

  it('does not silently replace a pending submission when another result is selected', async () => {
    const { input, pending, submit } = setup();
    enter(input);
    await pending[0];
    let resolve!: (ready: boolean) => void;
    youtubePrimer.prime.mockReturnValueOnce(true);
    youtubePrimer.wait.mockReturnValueOnce(
      new Promise((done) => {
        resolve = done;
      }),
    );
    enter(input);
    document.querySelectorAll<HTMLButtonElement>('.yt-search-result')[1].click();
    // The new pick owns the big button at once (owner decision 2026-11-03:
    // one writer); the wait's own release then leaves it alone.
    const playButton = document.getElementById('youtube-play-btn')!;
    expect(playButton.dataset.mode).toBe('add');
    resolve(true);
    // One macrotask: the prime wait and its release settle first.
    await new Promise((settled) => setTimeout(settled, 0));
    expect(playButton.hasAttribute('aria-busy')).toBe(false);
    expect(playButton.dataset.mode).toBe('add');
    expect(submit).not.toHaveBeenCalled();
    enter(input);
    expect(submit).toHaveReturnedWith('BBBBBBBBBBB');
  });

  it('rejects old result activation after input changes and can search the new query', async () => {
    const { input, pending, search, submit } = setup();
    enter(input);
    await pending[0];
    const oldRow = document.querySelector<HTMLButtonElement>('.yt-search-result')!;
    input.textContent = 'a different query';
    input.dispatchEvent(new InputEvent('input', { bubbles: true }));
    oldRow.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    expect(submit).not.toHaveBeenCalled();
    enter(input);
    await pending[1];
    expect(search).toHaveBeenCalledTimes(2);
    expect(submit).not.toHaveBeenCalled();
  });

  // Owner decision (2026-11-03, the input system): the big button reads
  // Search while a query is typed and nothing is picked and runs the same
  // search as Enter and the magnifier; it reads Please wait... while busy and
  // Add to Playlist once a result is picked.
  function primaryButton() {
    const primary = document.getElementById('youtube-play-btn') as HTMLButtonElement;
    return {
      primary,
      state: () => ({
        mode: primary.dataset.mode,
        disabled: primary.disabled,
        i18n: primary.getAttribute('data-i18n'),
        text: primary.textContent,
        busy: primary.getAttribute('aria-busy'),
      }),
      tap: (detail: number) =>
        primary.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail })),
    };
  }
  const SEARCH_STATE = {
    mode: 'search',
    disabled: false,
    i18n: 'youtube.search_button',
    busy: null,
  } as const;
  const ADD_STATE = {
    mode: 'add',
    disabled: false,
    i18n: 'player.play_start',
    busy: null,
  } as const;
  const BUSY_STATE = { mode: 'busy', disabled: true, i18n: 'common.wait', busy: 'true' } as const;

  it('searches from the big button while a query is typed, without the iOS prime', async () => {
    const { pending, search, submit } = setup();
    const { primary, state } = primaryButton();
    expect(state()).toEqual({ ...SEARCH_STATE, text: t('youtube.search_button') });
    primary.click();
    expect(search).toHaveBeenCalledOnce();
    expect(state()).toEqual({ ...BUSY_STATE, text: t('common.wait') });
    primary.click();
    expect(search).toHaveBeenCalledOnce();
    await pending[0];
    expect(state()).toEqual({ ...ADD_STATE, text: t('player.play_start') });
    expect(submit).not.toHaveBeenCalled();
    expect(youtubePrimer.prime).not.toHaveBeenCalled();
    expect(youtubePrimer.wait).not.toHaveBeenCalled();
  });

  it('ignores the second tap of a double tap that lands on Add right after its search', async () => {
    const { input, pending, search, submit } = setup();
    const { state, tap } = primaryButton();
    // Fill the search cache, then type the query again: its next search
    // settles before the second tap of a double tap arrives.
    enter(input);
    await pending[0];
    const typed = input.textContent!;
    input.textContent = `${typed} live`;
    input.dispatchEvent(new InputEvent('input', { bubbles: true }));
    input.textContent = typed;
    input.dispatchEvent(new InputEvent('input', { bubbles: true }));
    expect(state()).toMatchObject(SEARCH_STATE);
    tap(1);
    expect(search).toHaveBeenCalledTimes(2);
    await pending[1];
    expect(state()).toMatchObject(ADD_STATE);
    tap(2);
    expect(submit).not.toHaveBeenCalled();
    tap(1);
    expect(submit).toHaveBeenCalledOnce();
    expect(submit).toHaveReturnedWith('AAAAAAAAAAA');
  });

  it('adds on a double tap once an edit came between the search and the tap', async () => {
    const { input, pending, submit } = setup();
    const { state, tap } = primaryButton();
    tap(1);
    await pending[0];
    // Any input clears the double-tap guard.
    input.dispatchEvent(new InputEvent('input', { bubbles: true }));
    expect(state()).toMatchObject(ADD_STATE);
    tap(2);
    expect(submit).toHaveReturnedWith('AAAAAAAAAAA');
  });

  it('adds on a double tap when Enter ran the search', async () => {
    const { input, pending, submit } = setup();
    enter(input);
    await pending[0];
    primaryButton().tap(2);
    expect(submit).toHaveReturnedWith('AAAAAAAAAAA');
  });

  it('shows Please wait during the iOS prime wait and returns to Add for the same pick', async () => {
    const { input, pending, submit } = setup();
    const { state } = primaryButton();
    enter(input);
    await pending[0];
    youtubePrimer.prime.mockReturnValueOnce(true);
    let resolve!: (ready: boolean) => void;
    youtubePrimer.wait.mockReturnValueOnce(
      new Promise((done) => {
        resolve = done;
      }),
    );
    enter(input);
    expect(state()).toEqual({ ...BUSY_STATE, text: t('common.wait') });
    // A room change ends the wait with the text and the pick unchanged.
    setState('network.sessionCode', '000001');
    expect(state()).toEqual({ ...ADD_STATE, text: t('player.play_start') });
    resolve(true);
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    expect(submit).not.toHaveBeenCalled();
    expect(state()).toMatchObject(ADD_STATE);
  });

  it('lets a new query take the big button over during the iOS prime wait', async () => {
    const { input, pending, submit } = setup();
    const { state } = primaryButton();
    enter(input);
    await pending[0];
    youtubePrimer.prime.mockReturnValueOnce(true);
    let resolve!: (ready: boolean) => void;
    youtubePrimer.wait.mockReturnValueOnce(
      new Promise((done) => {
        resolve = done;
      }),
    );
    enter(input);
    expect(state()).toMatchObject(BUSY_STATE);
    input.textContent = 'a newer query';
    input.dispatchEvent(new InputEvent('input', { bubbles: true }));
    expect(state()).toEqual({ ...SEARCH_STATE, text: t('youtube.search_button') });
    resolve(true);
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    expect(submit).not.toHaveBeenCalled();
    expect(state()).toMatchObject(SEARCH_STATE);
  });
});

describe('Android range scroll ownership', () => {
  beforeEach(() => {
    vi.stubGlobal('matchMedia', () => ({
      matches: false,
      addEventListener() {},
      removeEventListener() {},
    }));
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    );
  });
  afterEach(() => vi.unstubAllGlobals());

  function openActualEqualizer() {
    const markup = readFileSync('index.html', 'utf8');
    document.body.innerHTML = new DOMParser().parseFromString(markup, 'text/html').body.innerHTML;
    platform.android = true;
    setActiveStandardHost();
    initPlayerControls();
    initSettings();
    document.querySelector<HTMLElement>('#grid-eq [data-eq-type="advanced"]')!.click();
    expect(document.getElementById('eq-sliders-area')!.classList.contains('collapsed')).toBe(false);
    const first = document.getElementById('eq-slider-0') as HTMLInputElement;
    const second = document.getElementById('eq-slider-1') as HTMLInputElement;
    const parent = first.closest<HTMLElement>('.tab-content')!;
    expect(second.closest('.tab-content')).toBe(parent);
    expect(first.disabled || second.disabled).toBe(false);
    parent.style.overflowY = 'auto';
    return { first, second, parent };
  }

  function touch(identifier: number, target: HTMLElement): Touch {
    // jsdom has TouchEvent but no Touch constructor. Keep native list/target semantics.
    return {
      identifier,
      target,
      clientX: 10,
      clientY: 10,
      pageX: 10,
      pageY: 10,
      screenX: 10,
      screenY: 10,
      radiusX: 1,
      radiusY: 1,
      rotationAngle: 0,
      force: 1,
    };
  }

  function dispatchTouch(
    target: HTMLElement,
    type: 'touchstart' | 'touchend' | 'touchcancel',
    touches: Touch[],
    changedTouches: Touch[],
  ): void {
    target.dispatchEvent(
      new TouchEvent(type, {
        bubbles: true,
        touches,
        targetTouches: touches.filter((point) => point.target === target),
        changedTouches,
      }),
    );
  }

  it('keeps the settings parent locked until both touched equalizer ranges release', () => {
    const { first, second, parent } = openActualEqualizer();
    const a = touch(1, first);
    const b = touch(2, second);
    dispatchTouch(first, 'touchstart', [a], [a]);
    dispatchTouch(second, 'touchstart', [a, b], [b]);
    expect(parent.style.overflowY).toBe('hidden');
    dispatchTouch(first, 'touchend', [b], [a]);
    expect.soft(parent.style.overflowY).toBe('hidden');
    dispatchTouch(second, 'touchend', [], [b]);
    expect(parent.style.overflowY).toBe('auto');
  });

  it('keeps a range locked while a second contact on that range remains', () => {
    const { first, parent } = openActualEqualizer();
    const a = touch(1, first);
    const b = touch(2, first);
    dispatchTouch(first, 'touchstart', [a], [a]);
    dispatchTouch(first, 'touchstart', [a, b], [b]);
    dispatchTouch(first, 'touchend', [b], [a]);
    expect.soft(parent.style.overflowY).toBe('hidden');
    dispatchTouch(first, 'touchend', [], [b]);
    expect(parent.style.overflowY).toBe('auto');
  });

  it('leaves the page free to scroll under a horizontal slider', () => {
    const { parent } = openActualEqualizer();
    const cutoff = parent.querySelector<HTMLElement>('#cutoff-slider')!;
    const a = touch(1, cutoff);
    dispatchTouch(cutoff, 'touchstart', [a], [a]);
    expect(parent.style.overflowY).toBe('auto');
  });

  it('restores the original parent style for a single completed touch', () => {
    const { first, parent } = openActualEqualizer();
    const a = touch(1, first);
    dispatchTouch(first, 'touchstart', [a], [a]);
    expect(parent.style.overflowY).toBe('hidden');
    dispatchTouch(first, 'touchend', [], [a]);
    expect(parent.style.overflowY).toBe('auto');
  });

  it('preserves shared ownership when the newer range cancels first', () => {
    const { first, second, parent } = openActualEqualizer();
    parent.style.overflowY = '';
    const a = touch(1, first);
    const b = touch(2, second);
    dispatchTouch(first, 'touchstart', [a], [a]);
    dispatchTouch(second, 'touchstart', [a, b], [b]);
    dispatchTouch(second, 'touchcancel', [a], [b]);
    expect(parent.style.overflowY).toBe('hidden');
    dispatchTouch(first, 'touchend', [], [a]);
    expect(parent.style.overflowY).toBe('');
  });

  it('keeps a surviving contact on a range locked after another contact cancels', () => {
    const { first, parent } = openActualEqualizer();
    const a = touch(1, first);
    const b = touch(2, first);
    dispatchTouch(first, 'touchstart', [a], [a]);
    dispatchTouch(first, 'touchstart', [a, b], [b]);
    dispatchTouch(first, 'touchcancel', [b], [a]);
    expect(parent.style.overflowY).toBe('hidden');
    dispatchTouch(first, 'touchcancel', [], [b]);
    expect(parent.style.overflowY).toBe('auto');
  });

  it('restores overlapping owners on reinitialization and allows a fresh touch', () => {
    const { first, second, parent } = openActualEqualizer();
    const a = touch(1, first);
    const b = touch(2, second);
    dispatchTouch(first, 'touchstart', [a], [a]);
    dispatchTouch(second, 'touchstart', [a, b], [b]);
    expect(parent.style.overflowY).toBe('hidden');
    initPlayerControls();
    expect(parent.style.overflowY).toBe('auto');
    // Ending the retired gesture cannot undo the restored parent style.
    dispatchTouch(first, 'touchend', [b], [a]);
    dispatchTouch(second, 'touchend', [], [b]);
    expect(parent.style.overflowY).toBe('auto');
    const c = touch(3, first);
    dispatchTouch(first, 'touchstart', [c], [c]);
    expect(parent.style.overflowY).toBe('hidden');
    dispatchTouch(first, 'touchend', [], [c]);
    expect(parent.style.overflowY).toBe('auto');
  });

  // The custom scrollbar holds a pane it scrolls (compact landscape, or the
  // desktop Play pane) from a thumb press until that drag ends, under this
  // attribute. custom-scrollbar.ts keeps it as CUSTOM_SCROLL_HELD_ATTRIBUTE,
  // and that module's own tests read it by the same name.
  const HELD_ATTRIBUTE = 'data-custom-scroll-held';
  let releasePaneScrollbar: (() => void) | null = null;

  afterEach(() => {
    releasePaneScrollbar?.();
    releasePaneScrollbar = null;
  });

  /** Gives an overflowing pane its own custom scrollbar and returns the bar's thumb. */
  function adoptPaneScrollbar(pane: HTMLElement): HTMLElement {
    Object.defineProperty(pane, 'scrollHeight', { configurable: true, get: () => 1000 });
    Object.defineProperty(pane, 'clientHeight', { configurable: true, get: () => 200 });
    const host = pane.parentElement!;
    const hostPosition = host.style.position;
    initCustomScrollbar(pane);
    releasePaneScrollbar = () => {
      destroyCustomScrollbarForTests(pane);
      host.style.position = hostPosition;
    };
    const tracks = [...host.children].filter((child) => child.classList.contains('cscroll-track'));
    expect(tracks).toHaveLength(1);
    const thumb = tracks[0].querySelector<HTMLElement>(':scope > .cscroll-thumb');
    expect(thumb).not.toBeNull();
    return thumb!;
  }

  it('keeps a pane unscrollable while either the range lock or the thumb holds it, in both orders', () => {
    const { first, parent } = openActualEqualizer();
    const thumb = adoptPaneScrollbar(parent);
    const steps: Array<[string, string, boolean]> = [];
    const note = (step: string): void => {
      steps.push([step, parent.style.overflowY, parent.hasAttribute(HELD_ATTRIBUTE)]);
    };
    const range = touch(1, first);
    const finger = touch(2, thumb);

    // The range first, then the thumb; the range lets go first.
    dispatchTouch(first, 'touchstart', [range], [range]);
    note('range down');
    dispatchTouch(thumb, 'touchstart', [range, finger], [finger]);
    note('thumb down');
    dispatchTouch(first, 'touchend', [finger], [range]);
    note('range up');
    dispatchTouch(thumb, 'touchend', [], [finger]);
    note('thumb up');

    // The thumb first, then the range; the thumb lets go first.
    dispatchTouch(thumb, 'touchstart', [finger], [finger]);
    note('thumb down');
    dispatchTouch(first, 'touchstart', [finger, range], [range]);
    note('range down');
    dispatchTouch(thumb, 'touchend', [range], [finger]);
    note('thumb up');
    dispatchTouch(first, 'touchend', [], [range]);
    note('range up');

    // The controls initialize again while both hold: the range lock's old
    // scope restores the pane, and the thumb holds on until its finger lifts.
    dispatchTouch(thumb, 'touchstart', [finger], [finger]);
    dispatchTouch(first, 'touchstart', [finger, range], [range]);
    note('both down');
    initPlayerControls();
    note('controls initialized again');
    dispatchTouch(first, 'touchend', [finger], [range]);
    note('retired range up');
    dispatchTouch(thumb, 'touchend', [], [finger]);
    note('thumb up');

    // Each holder has its own channel, the range lock the inline value and the
    // thumb the attribute, so neither release can undo the other's hold.
    expect(steps).toEqual([
      ['range down', 'hidden', false],
      ['thumb down', 'hidden', true],
      ['range up', 'auto', true],
      ['thumb up', 'auto', false],
      ['thumb down', 'auto', true],
      ['range down', 'hidden', true],
      ['thumb up', 'hidden', false],
      ['range up', 'auto', false],
      ['both down', 'hidden', true],
      ['controls initialized again', 'auto', true],
      ['retired range up', 'auto', true],
      ['thumb up', 'auto', false],
    ]);
  });
});

describe('initPlayerControls storage errors', () => {
  it('uses the active non-English unknown label when a filename is missing', async () => {
    setLanguageMode('ja');
    await vi.waitFor(() => {
      expect(getResolvedLanguage()).toBe('ja');
      expect(t('common.unknown')).toBe('不明');
    });

    try {
      initPlayerControls();

      bus.emit('storage:error', 'save failed', '');
      bus.emit('storage:read-error', { error: 'read failed', filename: '' });

      const unknown = t('common.unknown');
      expect(showToast).toHaveBeenNthCalledWith(1, t('toast.file_save_error', { name: unknown }));
      expect(showToast).toHaveBeenNthCalledWith(2, t('toast.file_read_error', { name: unknown }));
    } finally {
      setLanguageMode('en');
      await vi.waitFor(() => expect(getResolvedLanguage()).toBe('en'));
    }
  });

  it('names a decomposed (NFD) file composed (NFC) in both toasts', () => {
    initPlayerControls();
    const name = '밤의 드라이브.mp3';

    bus.emit('storage:error', 'save failed', name.normalize('NFD'));
    bus.emit('storage:read-error', { error: 'read failed', filename: 'Fête.mp3'.normalize('NFD') });

    expect(showToast).toHaveBeenNthCalledWith(1, t('toast.file_save_error', { name }));
    expect(showToast).toHaveBeenNthCalledWith(2, t('toast.file_read_error', { name: 'Fête.mp3' }));
  });
});

// The logo request runs on the real navigation owner (C6-8): its prepare step
// is the lazy update hand-off, its navigation the home replace. The
// page-navigation harness (page-navigation-owner.integration.test.ts (f)) pins
// the timing against a service-worker fake.
describe('logo hard reset update hand-off', () => {
  let coordinator: typeof import('../../core/session-reset.ts');

  beforeEach(async () => {
    vi.useFakeTimers();
    coordinator = await import('../../core/session-reset.ts');
    document.body.innerHTML = `
      <button id="app-logo" type="button">MUSIXQUARE</button>
      <div id="setup-overlay"></div>
    `;
    initPlayerControls();
  });

  afterEach(() => {
    coordinator.__resetPageNavigationForTests();
    vi.useRealTimers();
  });

  async function tapLogoAndPaint(): Promise<void> {
    document.getElementById('app-logo')?.click();
    await vi.advanceTimersByTimeAsync(0);
    expect(coordinator.isSessionResetPending()).toBe(true);
    // Scheduling paints and blocks first; the owner runs the hand-off only
    // after the reset screen has painted.
    expect(hardResetNavigation.activatePendingServiceWorkerForHardReset).not.toHaveBeenCalled();
    expect(hardResetNavigation.navigateToAppHome).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(120);
    await vi.dynamicImportSettled();
  }

  it('hands service-worker activation to the navigation owner before navigating home', async () => {
    vi.mocked(playUiTouchSoundForPress).mockClear();
    await tapLogoAndPaint();
    // The logo stops its click, so it reports the press to the touch sound.
    expect(playUiTouchSoundForPress).toHaveBeenCalledOnce();
    expect(hardResetNavigation.activatePendingServiceWorkerForHardReset).toHaveBeenCalledOnce();
    // The prepare step's signal reaches the hand-off, which stops on it (C6-10).
    const [signal] = hardResetNavigation.activatePendingServiceWorkerForHardReset.mock.calls[0]!;
    expect(signal).toBeInstanceOf(AbortSignal);
    expect(signal.aborted).toBe(true);
    expect(hardResetNavigation.navigateToAppHome).toHaveBeenCalledOnce();
    expect(
      hardResetNavigation.activatePendingServiceWorkerForHardReset.mock.invocationCallOrder[0],
    ).toBeLessThan(hardResetNavigation.navigateToAppHome.mock.invocationCallOrder[0]!);
  });

  it('still navigates home when the deferred update hand-off fails', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    hardResetNavigation.activatePendingServiceWorkerForHardReset.mockRejectedValueOnce(
      new Error('activation unavailable'),
    );
    await tapLogoAndPaint();
    await vi.advanceTimersByTimeAsync(0);
    expect(hardResetNavigation.navigateToAppHome).toHaveBeenCalledOnce();
  });

  it.each(['resolve', 'reject'])(
    'navigates home once at the prepare deadline and ignores a late activation %s',
    async (outcome) => {
      vi.spyOn(console, 'warn').mockImplementation(() => undefined);
      let resolveActivation!: (value: undefined) => void;
      let rejectActivation!: (reason: Error) => void;
      hardResetNavigation.activatePendingServiceWorkerForHardReset.mockReturnValueOnce(
        new Promise((resolve, reject) => {
          resolveActivation = resolve;
          rejectActivation = reject;
        }),
      );
      await tapLogoAndPaint();
      expect(hardResetNavigation.activatePendingServiceWorkerForHardReset).toHaveBeenCalledOnce();
      expect(hardResetNavigation.navigateToAppHome).not.toHaveBeenCalled();

      // Until C6-8 the 2 s commit deadline, started with the action, recovered
      // the page here and the logo never went home.
      await vi.advanceTimersByTimeAsync(2_500);
      expect(hardResetNavigation.navigateToAppHome).toHaveBeenCalledOnce();
      expect(coordinator.isSessionResetPending()).toBe(true);

      if (outcome === 'resolve') resolveActivation(undefined);
      else rejectActivation(new Error('late activation failure'));
      await vi.advanceTimersByTimeAsync(0);
      expect(hardResetNavigation.navigateToAppHome).toHaveBeenCalledOnce();
    },
  );
});

describe('initPlayerControls empty-play media guidance', () => {
  it.each([390, 844, 1280, 1440])(
    'scrolls to, focuses, and restarts the three-pulse media hint at %ipx',
    (viewportWidth) => {
      const innerWidth = vi.spyOn(window, 'innerWidth', 'get').mockReturnValue(viewportWidth);
      try {
        document.body.innerHTML = '<button id="btn-media-source">Media</button>';
        const button = document.getElementById('btn-media-source') as HTMLButtonElement;
        const scrollIntoView = vi.fn();
        const forcedReflow = vi.fn(() => 56);
        button.scrollIntoView = scrollIntoView;
        Object.defineProperty(button, 'offsetWidth', { configurable: true, get: forcedReflow });
        button.classList.add('attention-hint');

        initPlayerControls();
        const removeClass = vi.spyOn(button.classList, 'remove');
        const addClass = vi.spyOn(button.classList, 'add');
        bus.emit('ui:reveal-media-source');

        expect(scrollIntoView).toHaveBeenCalledWith({
          behavior: 'smooth',
          block: 'nearest',
          inline: 'nearest',
        });
        expect(document.activeElement).toBe(button);
        expect(button.classList.contains('attention-hint')).toBe(true);
        expect(forcedReflow).toHaveBeenCalledTimes(1);
        expect(removeClass).toHaveBeenCalledWith('attention-hint');
        expect(addClass).toHaveBeenCalledWith('attention-hint');

        bus.emit('ui:reveal-media-source');
        expect(scrollIntoView).toHaveBeenCalledTimes(2);
        expect(forcedReflow).toHaveBeenCalledTimes(2);
        expect(button.classList.contains('attention-hint')).toBe(true);

        const animationEnd = new Event('animationend');
        Object.defineProperty(animationEnd, 'animationName', { value: 'attention-hint-fill' });
        button.dispatchEvent(animationEnd);
        expect(button.classList.contains('attention-hint')).toBe(false);
      } finally {
        innerWidth.mockRestore();
      }
    },
  );

  it('brings the button into view and blinks it without taking focus for the start hint', () => {
    document.body.innerHTML =
      '<button id="play-btn"></button><button id="btn-media-source">Media<i></i></button>';
    const button = document.getElementById('btn-media-source') as HTMLButtonElement;
    const scrollIntoView = vi.fn();
    button.scrollIntoView = scrollIntoView;
    initPlayerControls();
    document.getElementById('play-btn')!.focus();

    bus.emit('ui:reveal-media-source', { focus: false });

    expect(scrollIntoView).toHaveBeenCalledOnce();
    expect(button.classList.contains('attention-hint')).toBe(true);
    expect(document.activeElement).toBe(document.getElementById('play-btn'));
    // Another animation inside the button does not end the hint.
    button.querySelector('i')!.dispatchEvent(new Event('animationend', { bubbles: true }));
    expect(button.classList.contains('attention-hint')).toBe(true);
  });

  it.each([
    ['btn-prev', 'playlist:prev-track'],
    ['btn-next', 'playlist:next-track'],
  ] as const)('guides %s to Media while the playlist is empty', (id, step) => {
    document.body.innerHTML = `<button id="${id}"></button><button id="btn-media-source">Media</button>`;
    setActiveStandardHost();
    initPlayerControls();
    const stepped = vi.fn();
    bus.on(step, stepped);
    const button = document.getElementById(id) as HTMLButtonElement;
    const media = document.getElementById('btn-media-source')!;

    expect(button.getAttribute('aria-disabled')).toBe('true');
    button.click();
    expect(showToast).toHaveBeenCalledWith(t('toast.add_media_to_play'));
    expect(media.classList.contains('attention-hint')).toBe(true);
    expect(document.activeElement).toBe(media);
    expect(stepped).not.toHaveBeenCalled();

    // A playlist that played to its end still steps through its tracks.
    setState('playlist.items', [LISTED_TRACK]);
    expect(button.getAttribute('aria-disabled')).toBe('false');
    button.click();
    expect(stepped).toHaveBeenCalledOnce();
  });

  it('uses instant scrolling when reduced motion is requested', () => {
    const innerWidth = vi.spyOn(window, 'innerWidth', 'get').mockReturnValue(390);
    const originalMatchMedia = Object.getOwnPropertyDescriptor(window, 'matchMedia');
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      value: vi.fn(() => ({ matches: true }) as MediaQueryList),
    });
    try {
      document.body.innerHTML = '<button id="btn-media-source">Media</button>';
      const button = document.getElementById('btn-media-source') as HTMLButtonElement;
      const scrollIntoView = vi.fn();
      button.scrollIntoView = scrollIntoView;

      initPlayerControls();
      bus.emit('ui:reveal-media-source');

      expect(scrollIntoView).toHaveBeenCalledWith({
        behavior: 'auto',
        block: 'nearest',
        inline: 'nearest',
      });
      expect(document.activeElement).toBe(button);
    } finally {
      innerWidth.mockRestore();
      if (originalMatchMedia) Object.defineProperty(window, 'matchMedia', originalMatchMedia);
      else Reflect.deleteProperty(window, 'matchMedia');
    }
  });
});

describe('getStandardRolePreset', () => {
  it('returns center preset for mode 0', () => {
    const preset = getStandardRolePreset(0);
    expect(preset.labelKey).toBe('common.original');
    expect(preset.placementToastKey).toBe('role.center_placement');
  });

  it('returns left preset for mode -1', () => {
    const preset = getStandardRolePreset(-1);
    expect(preset.labelKey).toBe('common.left');
    expect(preset.placementToastKey).toBe('role.left_placement');
  });

  it('returns right preset for mode 1', () => {
    const preset = getStandardRolePreset(1);
    expect(preset.labelKey).toBe('common.right');
    expect(preset.placementToastKey).toBe('role.right_placement');
  });

  it('returns a dedicated subwoofer placement preset for mode 2', () => {
    const preset = getStandardRolePreset(2);
    expect(preset.labelKey).toBe('common.woofer');
    expect(preset.placementToastKey).toBe('role.subwoofer_placement');
  });

  it('falls back to Original preset for unknown mode', () => {
    const preset = getStandardRolePreset(99);
    expect(preset.labelKey).toBe('common.original');
    expect(preset.placementToastKey).toBe('role.center_placement');
  });
});

describe('getInviteCode', () => {
  it('returns sessionCode when valid 6-digit', () => {
    setState('network.sessionCode', '123456');
    expect(getInviteCode()).toBe('123456');
  });

  it('returns lastJoinCode when sessionCode is empty', () => {
    setState('network.sessionCode', '');
    setState('network.lastJoinCode', '654321');
    expect(getInviteCode()).toBe('654321');
  });

  it('returns ------ when both are empty', () => {
    setState('network.sessionCode', '');
    setState('network.lastJoinCode', '');
    expect(getInviteCode()).toBe('------');
  });

  it('returns ------ when sessionCode is invalid format', () => {
    setState('network.sessionCode', 'abc');
    setState('network.lastJoinCode', '');
    expect(getInviteCode()).toBe('------');
  });

  it('prefers sessionCode over lastJoinCode', () => {
    setState('network.sessionCode', '111111');
    setState('network.lastJoinCode', '222222');
    expect(getInviteCode()).toBe('111111');
  });
});

describe('updateRoleBadge', () => {
  function renderBadge(): HTMLElement {
    document.body.innerHTML = `
      <div class="role-badge" id="role-badge">
        <span id="role-text"></span>
      </div>
    `;
    return document.getElementById('role-badge') as HTMLElement;
  }

  it('shows LOGIN for an anonymous user regardless of the network route', () => {
    const badge = renderBadge();
    applyAccountSession({
      configured: true,
      authenticated: false,
      account: null,
      statsScope: null,
    });
    setState('network.hostConn', makeConnection('host-1'));
    setState('network.myDeviceLabel', 'GUEST 1');
    setState('network.connectionType', 'remote');
    setState('sync.lastLatencyMs', 42);

    updateRoleBadge();

    expect(badge.classList.contains('connected')).toBe(false);
    expect(badge.classList.contains('remote')).toBe(false);
    expect(document.getElementById('role-text')?.textContent).toBe('LOGIN');
    expect(document.querySelector('.badge-ping')).toBeNull();
  });

  it('does not project an unresolved account session as logged out', () => {
    const badge = renderBadge();
    setState('network.appRole', 'host');

    updateRoleBadge();

    expect(document.getElementById('role-text')?.textContent).toBe('Account');
    // The name is the visible text; the dialog the badge opens says why.
    expect(badge.getAttribute('aria-label')).toBe(t('account.account_title'));
    expect(badge.getAttribute('aria-label')).not.toBe(t('account.login_title'));
  });

  it('shows the authenticated nickname with the account style', () => {
    const badge = renderBadge();
    applyAccountSession({
      configured: true,
      authenticated: true,
      account: { nickname: 'Minsu', profileComplete: true },
      statsScope: 's'.repeat(43),
    });

    updateRoleBadge();

    expect(badge.classList.contains('account-authenticated')).toBe(true);
    expect(badge.classList.contains('remote')).toBe(false);
    expect(document.getElementById('role-text')?.textContent).toBe('Minsu');
  });

  it('keeps a nickname-deferred account visibly signed in as a standard-room host', () => {
    const badge = renderBadge();
    applyAccountSession({
      configured: true,
      authenticated: true,
      account: { nickname: '', profileComplete: false },
      statsScope: 's'.repeat(43),
    });
    setState('network.appRole', 'host');
    setState('network.hostConn', null);

    updateRoleBadge();

    expect(badge.classList.contains('account-authenticated')).toBe(true);
    expect(document.getElementById('role-text')?.textContent).toBe('HOST');
    expect(badge.getAttribute('aria-label')).not.toBe(t('account.login_title'));
  });

  it('uses the equal PEER role for a nickname-deferred PRO member', () => {
    const badge = renderBadge();
    applyAccountSession({
      configured: true,
      authenticated: true,
      account: { nickname: '', profileComplete: false },
      statsScope: 's'.repeat(43),
    });
    // PRO reuses the legacy host role for media-engine compatibility. The
    // account badge must still preserve the room's equal-peer presentation.
    setState('network.appRole', 'host');
    setState('room.context', {
      kind: 'pro',
      roomId: '000001',
      role: 'member',
      coordinatorId: null,
      epoch: 1,
      snapshotRevision: 1,
      capabilities: [],
    });

    updateRoleBadge();

    expect(badge.classList.contains('account-authenticated')).toBe(true);
    expect(document.getElementById('role-text')?.textContent).toBe('PEER');
    expect(badge.getAttribute('aria-label')).not.toBe(t('account.login_title'));
  });

  it('reacts to the account role-badge refresh event', () => {
    renderBadge();
    initPlayerControls();

    applyAccountSession({
      configured: true,
      authenticated: true,
      account: { nickname: 'Living Room', profileComplete: true },
      statsScope: 's'.repeat(43),
    });
    bus.emit('network:role-badge-update');

    expect(document.getElementById('role-text')?.textContent).toBe('Living Room');
  });

  it('does not re-render the badge for sync latency samples', () => {
    renderBadge();
    initPlayerControls();
    const text = document.getElementById('role-text');
    const before = text?.textContent;

    // The account change has its own refresh event; a latency sample alone
    // carries nothing the badge displays.
    applyAccountSession({
      configured: true,
      authenticated: true,
      account: { nickname: 'Living Room', profileComplete: true },
      statsScope: 's'.repeat(43),
    });
    bus.emit('sync:latency-update', 42);

    expect(text?.textContent).toBe(before);
    expect(text?.textContent).not.toBe('Living Room');
  });

  it('does not let PRO transport identity replace the account identity', () => {
    const badge = renderBadge();
    applyAccountSession({
      configured: true,
      authenticated: true,
      account: { nickname: 'Account Name', profileComplete: true },
      statsScope: 's'.repeat(43),
    });
    setState('network.appRole', 'host');
    setState('network.hostConn', null);
    setState('network.myDeviceLabel', 'Listening Room');
    setState('network.connectionType', 'remote');
    setState('sync.lastLatencyMs', 87);
    setState('room.context', {
      kind: 'pro',
      roomId: '000001',
      role: 'member',
      coordinatorId: null,
      epoch: 1,
      snapshotRevision: 1,
      capabilities: ['playback.control'],
    });

    updateRoleBadge();

    expect(badge.classList.contains('connected')).toBe(false);
    expect(badge.classList.contains('remote')).toBe(false);
    expect(badge.classList.contains('pro-equal')).toBe(false);
    expect(badge.classList.contains('account-authenticated')).toBe(true);
    expect(document.getElementById('role-text')?.textContent).toBe('Account Name');
    expect(document.querySelector('.badge-ping')).toBeNull();
    expect(badge.querySelector('.role-dot')).toBeNull();
  });
});

describe('local file picker hint', () => {
  it('lists every extension supported by the MIME fallback contract', () => {
    document.body.innerHTML = '<input id="file-input" type="file" />';

    initPlayerControls();

    expect((document.getElementById('file-input') as HTMLInputElement).accept).toBe(
      '.mp3,.wav,.flac,.m4a,.aac,.ogg,.oga,.opus,.webm,.aif,.aiff,.caf,audio/*',
    );
  });
});

describe('YouTube popup initial focus', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    __resetModalStackForTests();
  });

  afterEach(() => {
    clearAllManagedTimers();
    __resetModalStackForTests();
    vi.useRealTimers();
  });

  function setup() {
    document.body.innerHTML = `
      <button id="btn-media-source">Media</button>
      <div id="media-source-overlay" role="dialog" aria-modal="true" tabindex="-1">
        <button id="btn-local-file">Local file</button>
        <button id="btn-youtube-source">YouTube</button>
      </div>
      <div id="youtube-url-overlay" role="dialog" aria-modal="true" tabindex="-1">
        <div id="youtube-url-input" contenteditable="true" tabindex="0"></div>
        <button id="youtube-search-btn" disabled>Search</button>
        <button id="youtube-play-btn" disabled>Add</button>
        <button id="btn-yt-cancel">Cancel</button>
      </div>
    `;
    setState('network.appRole', 'host');
    setState('network.standardRoomCapabilities', ['media.add', 'asset.upload']);
    initPlayerControls();
    return {
      opener: document.getElementById('btn-media-source') as HTMLButtonElement,
      local: document.getElementById('btn-local-file') as HTMLButtonElement,
      youtube: document.getElementById('btn-youtube-source') as HTMLButtonElement,
      overlay: document.getElementById('youtube-url-overlay') as HTMLElement,
      input: document.getElementById('youtube-url-input') as HTMLElement,
      cancel: document.getElementById('btn-yt-cancel') as HTMLButtonElement,
    };
  }

  function pressTab(target: HTMLElement): void {
    target.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }),
    );
  }

  function openFromKeyboard(elements: ReturnType<typeof setup>): void {
    elements.opener.focus();
    elements.opener.click();
    vi.advanceTimersByTime(0);
    expect(document.activeElement).toBe(elements.local);
    pressTab(elements.local);
    expect(document.activeElement).toBe(elements.youtube);
    elements.youtube.click();
    // The real modal stack can focus the editable before the delayed fallback.
    expect(document.activeElement).toBe(elements.input);
  }

  it('fetches the YouTube player code once the YouTube window opens, not before', () => {
    const elements = setup();
    elements.opener.click();
    vi.advanceTimersByTime(0);
    expect(youtubePrimer.preload).not.toHaveBeenCalled();
    elements.youtube.click();
    vi.advanceTimersByTime(0);
    expect(elements.overlay.classList.contains('active')).toBe(true);
    expect(youtubePrimer.preload).toHaveBeenCalledOnce();
  });

  it('preserves Tab navigation when the delayed initial focus becomes due', () => {
    const elements = setup();
    openFromKeyboard(elements);
    vi.advanceTimersByTime(50);

    pressTab(elements.input);
    expect(document.activeElement).toBe(elements.cancel);
    vi.advanceTimersByTime(50);
    expect(document.activeElement).toBe(elements.cancel);

    pressTab(elements.cancel);
    expect(document.activeElement).toBe(elements.input);
  });

  it('gives focus back to the opener after a notice that an accepted add brought up', async () => {
    const elements = setup();
    document.body.insertAdjacentHTML(
      'beforeend',
      `<div id="dialog-overlay" aria-hidden="true">
        <h2 id="dialog-title"></h2>
        <p id="dialog-message"></p>
        <button id="btn-dialog-secondary"></button>
        <button id="btn-dialog-ok"></button>
      </div>`,
    );
    openFromKeyboard(elements);
    const add = document.getElementById('youtube-play-btn') as HTMLButtonElement;
    add.disabled = false;
    add.focus();

    // The add and the notice of the first YouTube track share one task.
    bus.emit('youtube:input-accepted');
    const notice = showDialog({ title: 'Keep the app open', buttonText: 'Got it' });
    // The browser refuses focus to a control of the closed sheet.
    vi.spyOn(add, 'focus').mockImplementation(() => {});
    await vi.advanceTimersByTimeAsync(100);
    expect(elements.overlay.classList.contains('active')).toBe(false);
    expect(document.activeElement).toBe(document.getElementById('btn-dialog-ok'));

    closeDialog('ok');
    await notice;
    await vi.advanceTimersByTimeAsync(0);
    expect(document.activeElement).toBe(elements.opener);
  });

  it.each(['body', 'overlay'] as const)(
    'still initializes the editable when focus remains on the %s',
    (target) => {
      const elements = setup();
      // A pointer activation need not focus the source button first.
      elements.youtube.click();
      if (target === 'overlay') elements.overlay.focus();
      expect(document.activeElement).toBe(target === 'body' ? document.body : elements.overlay);

      vi.advanceTimersByTime(100);

      expect(document.activeElement).toBe(elements.input);
    },
  );

  it('keeps the restored opener focused after closing before the delayed focus', async () => {
    const elements = setup();
    openFromKeyboard(elements);
    vi.advanceTimersByTime(50);

    elements.cancel.click();
    await Promise.resolve();
    expect(elements.overlay.classList.contains('active')).toBe(false);
    expect(document.activeElement).toBe(elements.opener);

    vi.advanceTimersByTime(100);
    expect(document.activeElement).toBe(elements.opener);
  });
});

describe('media picker initial focus', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    __resetModalStackForTests();
  });

  afterEach(() => {
    clearAllManagedTimers();
    __resetModalStackForTests();
    vi.useRealTimers();
  });

  function setup() {
    document.body.innerHTML = `
      <button id="btn-media-source">Media</button>
      <div id="media-source-overlay" role="dialog" aria-modal="true" tabindex="-1">
        <button id="btn-local-file">Local file</button>
        <button id="btn-youtube-source">YouTube</button>
        <button id="btn-close-media-popup">Close</button>
      </div>
    `;
    setState('network.appRole', 'host');
    setState('network.standardRoomCapabilities', ['media.add', 'asset.upload']);
    initPlayerControls();
    return {
      opener: document.getElementById('btn-media-source') as HTMLButtonElement,
      overlay: document.getElementById('media-source-overlay') as HTMLElement,
      local: document.getElementById('btn-local-file') as HTMLButtonElement,
      youtube: document.getElementById('btn-youtube-source') as HTMLButtonElement,
    };
  }

  function pressTab(target: HTMLElement): void {
    target.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }),
    );
  }

  // A keyboard open inerts the focused source button, so the modal stack
  // moves focus to the first action before the 0 ms media-source-focus timer
  // runs. In WebKit a fast Tab could land in that gap, and the timer then
  // took focus back to the first action (found with #518).
  it('keeps a Tab that lands before the delayed first-action focus', () => {
    const elements = setup();
    elements.opener.focus();
    elements.opener.click();
    expect(document.activeElement).toBe(elements.local);

    pressTab(elements.local);
    expect(document.activeElement).toBe(elements.youtube);
    vi.advanceTimersByTime(0);

    expect(document.activeElement).toBe(elements.youtube);
  });

  it.each(['body', 'overlay'] as const)(
    'still moves a keyboard open from the %s to the first action',
    (target) => {
      const elements = setup();
      // A keyboard activation need not focus the source button first.
      elements.opener.click();
      if (target === 'overlay') elements.overlay.focus();
      expect(document.activeElement).toBe(target === 'body' ? document.body : elements.overlay);

      vi.advanceTimersByTime(0);

      expect(document.activeElement).toBe(elements.local);
    },
  );

  it('still moves a pointer open to the picker surface after the modal stack focused an action', () => {
    const elements = setup();
    // Chromium focuses a clicked button, so the modal stack moves focus off
    // the inert source button onto the first action, as for a keyboard open.
    elements.opener.focus();
    elements.opener.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
    expect(document.activeElement).toBe(elements.local);

    vi.advanceTimersByTime(0);

    expect(document.activeElement).toBe(elements.overlay);
  });
});

describe('media windows of a person who loses the media permission', () => {
  const MEDIA = ['media.add', 'queue.mutate', 'asset.upload'] as const;
  let connection: DataConnection;

  beforeEach(() => {
    vi.useFakeTimers();
    __resetModalStackForTests();
    connection = makeConnection('host-1');
  });

  afterEach(() => {
    clearAllManagedTimers();
    __resetModalStackForTests();
    vi.useRealTimers();
  });

  function setProCapabilities(
    capabilities: RoomCapability[],
    status: 'confirmed' | 'pending' = 'confirmed',
  ): void {
    setRoomContext(
      {
        kind: 'pro',
        roomId: '000001',
        role: 'member',
        coordinatorId: null,
        epoch: 1,
        snapshotRevision: 1,
        capabilities,
      },
      status,
    );
  }

  function openWindow(room: 'standard' | 'pro', source: 'picker' | 'youtube'): HTMLElement {
    document.body.innerHTML = `
      <button id="btn-media-source">Media</button>
      <div id="media-source-overlay" role="dialog" aria-modal="true" tabindex="-1">
        <button id="btn-local-file">Local file</button>
        <button id="btn-youtube-source">YouTube</button>
      </div>
      <div id="youtube-url-overlay" role="dialog" aria-modal="true" tabindex="-1">
        <div id="youtube-url-input" contenteditable="true" tabindex="0"></div>
        <button id="youtube-search-btn" disabled>Search</button>
        <button id="youtube-play-btn" disabled>Add</button>
      </div>
    `;
    if (room === 'pro') setProCapabilities(['effects.control', ...MEDIA]);
    else {
      setState('network.appRole', 'guest');
      setState('setup.sessionStarted', true);
      setState('network.hostConn', connection);
      markStandardRoomAuthorityConfirmed(connection);
      setState('network.standardRoomCapabilities', ['effects.control', ...MEDIA]);
      setState('network.isOperator', true);
    }
    initPlayerControls();
    document.getElementById('btn-media-source')!.click();
    if (source === 'youtube') document.getElementById('btn-youtube-source')!.click();
    vi.advanceTimersByTime(0);
    const overlay = document.getElementById(
      source === 'picker' ? 'media-source-overlay' : 'youtube-url-overlay',
    )!;
    expect(overlay.classList.contains('active')).toBe(true);
    vi.mocked(showToast).mockClear();
    return overlay;
  }

  const WINDOWS = [
    ['standard', 'picker'],
    ['standard', 'youtube'],
    ['pro', 'picker'],
    ['pro', 'youtube'],
  ] as const;

  it.each(WINDOWS)('closes with the end of all rights in a %s room: %s', (room, source) => {
    const overlay = openWindow(room, source);

    if (room === 'pro') setProCapabilities([]);
    else {
      setState('network.standardRoomCapabilities', null);
      setState('network.isOperator', false);
    }
    bus.emit('network:administrator-rights-ended');

    expect(overlay.classList.contains('active')).toBe(false);
    // The owner of that event shows the notice.
    expect(showToast).not.toHaveBeenCalled();
  });

  it.each(WINDOWS)('closes with a reason after an edit in a %s room: %s', (room, source) => {
    const overlay = openWindow(room, source);

    const left: RoomCapability[] = ['effects.control', 'playback.control'];
    if (room === 'pro') setProCapabilities(left);
    else setState('network.standardRoomCapabilities', left);

    expect(overlay.classList.contains('active')).toBe(false);
    expect(vi.mocked(showToast).mock.calls).toEqual([[t('toast.media_management_required')]]);
  });

  it.each(['picker', 'youtube'] as const)('stays open while media can be added: %s', (source) => {
    const overlay = openWindow('standard', source);

    setState('network.standardRoomCapabilities', ['effects.control', ...MEDIA]);
    setState('network.standardRoomCapabilities', ['effects.control', 'asset.upload']);

    expect(overlay.classList.contains('active')).toBe(true);
    expect(showToast).not.toHaveBeenCalled();
  });

  it('stays open while the link to the host is away and comes back', () => {
    const overlay = openWindow('standard', 'youtube');

    setState('network.hostConn', null);
    const replacement = makeConnection('host-1');
    setState('network.hostConn', replacement);
    // WELCOME, then an answer without rights until the account is known again.
    setState('network.isOperator', false);
    markStandardRoomAuthorityConfirmed(replacement);
    setState('network.standardRoomCapabilities', null);
    bus.emit('network:role-badge-update');
    setState('network.standardRoomCapabilities', ['effects.control', ...MEDIA]);
    setState('network.isOperator', true);

    expect(overlay.classList.contains('active')).toBe(true);
    expect(showToast).not.toHaveBeenCalled();
  });

  it('stays open while a PRO room checks the account', () => {
    const overlay = openWindow('pro', 'youtube');

    setProCapabilities([], 'pending');
    bus.emit('network:role-badge-update');
    setProCapabilities(['effects.control', ...MEDIA]);

    expect(overlay.classList.contains('active')).toBe(true);
    expect(showToast).not.toHaveBeenCalled();
  });
});

describe('PRO room media-source capabilities', () => {
  it('restores the ordinary host affordance when setup changes idle to host', () => {
    document.body.innerHTML = `
      <button id="btn-media-source"><span data-i18n="player.play_media_compact">Media</span></button>
    `;

    initPlayerControls();
    expect(document.getElementById('btn-media-source')?.getAttribute('aria-disabled')).toBe('true');

    setState('network.appRole', 'host');

    expect(document.getElementById('btn-media-source')?.getAttribute('aria-disabled')).toBe(
      'false',
    );
  });

  it('updates the standard ADMIN media affordance immediately on grant and revoke', () => {
    document.body.innerHTML = `
      <button id="btn-media-source"><span data-i18n="player.play_media_compact">Media</span></button>
    `;
    setState('network.appRole', 'guest');
    setState('network.hostConn', makeConnection('host-1'));

    initPlayerControls();
    expect(document.getElementById('btn-media-source')?.getAttribute('aria-disabled')).toBe('true');

    // OPERATOR_GRANT stores its explicit capability list before the role flag.
    setState('network.standardRoomCapabilities', ['media.add', 'asset.upload']);
    setState('network.isOperator', true);
    expect(document.getElementById('btn-media-source')?.getAttribute('aria-disabled')).toBe(
      'false',
    );

    setState('network.standardRoomCapabilities', null);
    setState('network.isOperator', false);
    expect(document.getElementById('btn-media-source')?.getAttribute('aria-disabled')).toBe('true');
  });

  it('uses the explicit media.add capability instead of the legacy operator role', () => {
    document.body.innerHTML = `
      <button id="btn-media-source"><span data-i18n="player.play_media_compact">Media</span></button>
    `;
    setState('network.appRole', 'guest');
    setState('network.hostConn', makeConnection('host-1'));
    setState('network.isOperator', true);
    setState('network.standardRoomCapabilities', ['playback.control']);

    initPlayerControls();
    expect(document.getElementById('btn-media-source')?.getAttribute('aria-disabled')).toBe('true');

    setState('network.standardRoomCapabilities', ['media.add', 'asset.upload']);
    expect(document.getElementById('btn-media-source')?.getAttribute('aria-disabled')).toBe(
      'false',
    );
  });

  it('offers only Play to a listener who paused a received share on this device', () => {
    document.body.innerHTML = `
      <button id="btn-prev"></button>
      <button id="play-btn"><svg><path></path></svg></button>
      <button id="btn-next"></button>
    `;
    setState('network.appRole', 'guest');
    setState('network.hostConn', makeConnection('host-1'));
    setState('player.currentTrackMeta', createSystemAudioTrackMeta('receiving'));
    setSystemAudioReceiving(true);
    initPlayerControls();
    const button = (id: string) => document.getElementById(id) as HTMLButtonElement;
    const play = button('play-btn');
    expect(play.disabled).toBe(true);
    expect(play.dataset.i18nAriaLabel).toBe('common.pause');

    setSystemAudioLocallyPaused(true);
    expect(play.disabled).toBe(false);
    expect(play.getAttribute('aria-disabled')).toBe('false');
    expect(play.dataset.i18nAriaLabel).toBe('player.play_aria');
    expect([button('btn-prev').disabled, button('btn-next').disabled]).toEqual([true, true]);

    // A control from before the share that fails now leaves the icon alone.
    const control = { token: 40, kind: 'play', queueItemId: PLAY_QUEUE_ITEM_ID } as const;
    bus.emit('pro-playback:ui-control-pending', {
      ...control,
      targetSeconds: 0,
      wasPlaying: false,
    });
    bus.emit('pro-playback:ui-control-settled', { ...control, status: 'superseded' });
    expect(play.dataset.i18nAriaLabel).toBe('player.play_aria');

    play.click();
    expect(getState('systemAudio.isLocallyPaused')).toBe(false);
    expect(play.disabled).toBe(true);
    expect(play.dataset.i18nAriaLabel).toBe('common.pause');
  });

  it('keeps playlist media addition available while the host shares system audio', () => {
    document.body.innerHTML = `
      <button id="btn-add-media"></button>
      <button id="btn-media-source"></button>
      <div id="media-source-overlay"></div>
    `;
    setState('network.appRole', 'host');
    setState('network.hostConn', null);
    setPlaybackSystemAudioPlaying();

    initPlayerControls();
    const addMedia = document.getElementById('btn-add-media');
    expect(addMedia?.getAttribute('aria-disabled')).toBe('false');

    addMedia?.click();
    expect(document.getElementById('media-source-overlay')?.classList.contains('active')).toBe(
      true,
    );
  });

  it('lets a delegated media manager control repeat and shuffle independently', () => {
    document.body.innerHTML = `
      <button id="btn-repeat"></button>
      <button id="btn-shuffle"></button>
    `;
    setState('network.appRole', 'guest');
    setState('network.hostConn', makeConnection('host-1'));
    setState('network.isOperator', true);
    setState('network.standardRoomCapabilities', [
      'media.add',
      'queue.mutate',
      'asset.upload',
      'members.manage',
    ]);
    const repeat = vi.fn();
    const shuffle = vi.fn();
    bus.on('playlist:toggle-repeat', repeat);
    bus.on('playlist:toggle-shuffle', shuffle);

    initPlayerControls();
    document.getElementById('btn-repeat')?.click();
    document.getElementById('btn-shuffle')?.click();

    expect(document.getElementById('btn-repeat')?.getAttribute('aria-disabled')).toBe('false');
    expect(document.getElementById('btn-shuffle')?.getAttribute('aria-disabled')).toBe('false');
    expect(repeat).toHaveBeenCalledTimes(1);
    expect(shuffle).toHaveBeenCalledTimes(1);
  });

  it('keeps the reason on repeat and shuffle while the queue mode is locked', async () => {
    document.body.innerHTML = `
      <button id="btn-repeat" aria-label="Repeat"></button>
      <button id="btn-shuffle" aria-label="Shuffle"></button>
    `;
    setState('network.appRole', 'guest');
    const host = makeConnection('host-1');
    setState('network.hostConn', host);
    // The host's role projection has arrived; the lock is a final answer.
    markStandardRoomAuthorityConfirmed(host);
    setState('network.isOperator', true);
    setState('network.standardRoomCapabilities', ['playback.control']);
    initPlayerControls();

    const buttons = ['btn-repeat', 'btn-shuffle'].map((id) => document.getElementById(id)!);
    for (const button of buttons) {
      expect(button.getAttribute('aria-disabled')).toBe('true');
      // Written when the lock arrives, before any pointer, so it is also the
      // screen reader description; the name stays the control's name.
      expect(button.title).toBe(roomCapabilityFeedbackTip('queue.mutate'));
      expect(button.title).toBe('Media management permission required');
      expect(button.getAttribute('aria-label')).not.toBe(button.title);
    }

    const previousLanguage = getResolvedLanguage();
    try {
      setLanguageMode('ko');
      await vi.dynamicImportSettled();
      for (const button of buttons) {
        expect(button.title).toBe(roomCapabilityFeedbackTip('queue.mutate'));
        expect(button.title).toBe('미디어 관리 권한 필요');
      }
    } finally {
      await setLanguageMode(previousLanguage);
      bus.emit('i18n:changed', previousLanguage);
    }

    setState('network.standardRoomCapabilities', ['playback.control', 'queue.mutate']);
    for (const button of buttons) {
      expect(button.getAttribute('aria-disabled')).toBe('false');
      expect(button.hasAttribute('title')).toBe(false);
    }
  });

  it('lets a PRO administrator add files and YouTube entries but keeps live capture owner-only', () => {
    document.body.innerHTML = `
      <button id="btn-add-media"></button>
      <button id="btn-media-source"><span data-i18n="player.play_media_compact">Media</span></button>
      <div id="media-source-overlay">
        <button id="btn-local-file"></button>
        <input id="file-input" type="file" hidden />
      </div>
      <button id="btn-youtube-source"></button>
      <div id="youtube-url-overlay"></div>
      <div id="youtube-url-input"></div>
      <button id="btn-system-audio"></button>
    `;
    setState('network.appRole', 'host');
    setState('network.hostConn', null);
    setState('room.context', {
      kind: 'pro',
      roomId: '000001',
      role: 'member',
      coordinatorId: null,
      epoch: 1,
      snapshotRevision: 1,
      capabilities: ['media.add', 'asset.upload'],
    });
    const input = document.getElementById('file-input') as HTMLInputElement;
    const inputClick = vi.spyOn(input, 'click');
    const reveal = vi.fn();
    bus.on('ui:scrollbar-reveal', reveal);

    initPlayerControls();
    expect(document.getElementById('btn-media-source')?.getAttribute('aria-disabled')).toBe(
      'false',
    );
    expect(document.getElementById('btn-add-media')?.getAttribute('aria-disabled')).toBe('false');
    document.getElementById('btn-add-media')?.click();
    expect(document.getElementById('media-source-overlay')?.classList.contains('active')).toBe(
      true,
    );
    expect(reveal).toHaveBeenCalledWith(document.getElementById('media-source-overlay'));

    document.getElementById('btn-local-file')?.click();
    expect(inputClick).toHaveBeenCalledTimes(1);

    document.getElementById('btn-youtube-source')?.click();
    expect(document.getElementById('youtube-url-overlay')?.classList.contains('active')).toBe(true);
    expect(reveal).toHaveBeenCalledWith(document.getElementById('youtube-url-overlay'));
    expect(youtubePrimer.prime).toHaveBeenCalledTimes(1);

    expect(document.getElementById('btn-system-audio')?.hidden).toBe(true);
  });

  it('focuses, traps, escapes, and restores the media picker dialog', async () => {
    document.body.innerHTML = `
      <button id="btn-media-source"></button>
      <div id="media-source-overlay" role="dialog" aria-modal="true" tabindex="-1">
        <button id="btn-local-file"></button>
        <input id="file-input" type="file" hidden />
        <button id="btn-close-media-popup"></button>
      </div>
    `;
    setState('network.appRole', 'host');
    setState('network.standardRoomCapabilities', ['media.add', 'asset.upload']);

    initPlayerControls();
    const trigger = document.getElementById('btn-media-source') as HTMLButtonElement;
    const first = document.getElementById('btn-local-file') as HTMLButtonElement;
    const close = document.getElementById('btn-close-media-popup') as HTMLButtonElement;
    trigger.focus();
    trigger.click();

    await vi.waitFor(() => expect(document.activeElement).toBe(first));
    first.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true }),
    );
    expect(document.activeElement).toBe(close);

    close.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await vi.waitFor(() => expect(document.activeElement).toBe(trigger));
    expect(document.getElementById('media-source-overlay')?.classList).not.toContain('active');
  });

  it('focuses the media picker surface instead of visually selecting an action for pointer opens', async () => {
    document.body.innerHTML = `
      <button id="btn-media-source"></button>
      <div id="media-source-overlay" role="dialog" aria-modal="true" tabindex="-1">
        <button id="btn-local-file"></button>
        <input id="file-input" type="file" hidden />
        <button id="btn-close-media-popup"></button>
      </div>
    `;
    setState('network.appRole', 'host');
    setState('network.standardRoomCapabilities', ['media.add', 'asset.upload']);

    initPlayerControls();
    document
      .getElementById('btn-media-source')
      ?.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));

    const overlay = document.getElementById('media-source-overlay') as HTMLElement;
    await vi.waitFor(() => expect(document.activeElement).toBe(overlay));
    expect(overlay.classList.contains('active')).toBe(true);
  });

  it.each(['media-source-overlay', 'youtube-url-overlay'])(
    'closes %s when the tour starts, without giving focus back under it',
    async (id) => {
      document.body.innerHTML = `
        <button id="btn-media-source"></button>
        <div id="media-source-overlay" role="dialog" aria-modal="true" tabindex="-1">
          <button id="btn-youtube-source"></button>
        </div>
        <div id="youtube-url-overlay" role="dialog" aria-modal="true" tabindex="-1">
          <div id="youtube-url-input" contenteditable="true"></div>
        </div>
      `;
      setState('network.appRole', 'host');
      setState('network.standardRoomCapabilities', ['media.add', 'asset.upload']);
      initPlayerControls();
      const trigger = document.getElementById('btn-media-source') as HTMLButtonElement;
      trigger.focus();
      trigger.click();
      if (id === 'youtube-url-overlay') document.getElementById('btn-youtube-source')!.click();
      const overlay = document.getElementById(id)!;
      expect(overlay.classList.contains('active')).toBe(true);

      setState('demo.active', true);
      await vi.waitFor(() => expect(overlay.classList.contains('active')).toBe(false));
      await Promise.resolve();
      expect(document.activeElement).not.toBe(trigger);
      setState('demo.active', false);
    },
  );

  it('closes the media picker when files are dropped on it, and opens nothing when it is closed', async () => {
    document.body.innerHTML = `
      <button id="btn-media-source"></button>
      <div id="media-source-overlay" role="dialog" aria-modal="true" tabindex="-1">
        <button id="btn-local-file"></button>
      </div>
    `;
    setState('network.appRole', 'host');
    setState('network.standardRoomCapabilities', ['media.add', 'asset.upload']);
    initPlayerControls();
    const trigger = document.getElementById('btn-media-source') as HTMLButtonElement;
    const overlay = document.getElementById('media-source-overlay')!;
    trigger.focus();
    trigger.click();
    expect(overlay.classList.contains('active')).toBe(true);

    bus.emit('ui:close-media-source');
    await vi.waitFor(() => expect(document.activeElement).toBe(trigger));
    expect(overlay.classList.contains('active')).toBe(false);

    trigger.blur();
    bus.emit('ui:close-media-source');
    await Promise.resolve();
    expect(document.activeElement).not.toBe(trigger);
  });

  it('updates the Han order while typing a YouTube search query', () => {
    document.body.innerHTML = `<div id="youtube-url-input" contenteditable="true"></div>`;
    const input = document.getElementById('youtube-url-input') as HTMLDivElement;

    initPlayerControls();
    input.textContent = 'かなの曲';
    input.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText' }));

    expect(input.classList).toContain('user-text-font');
    expect(input.classList).toContain('user-text-font-ja');
  });

  /** The preview owns the magnifier (youtube/search.ts); these tests need only that part of it. */
  function setMagnifierFromPreview(): void {
    bus.on('youtube:preview', (text) => {
      (document.getElementById('youtube-search-btn') as HTMLButtonElement).disabled =
        getYouTubeInputIntent(text).kind !== 'search-query';
    });
  }

  it('uses the inline magnifier for queries while preserving direct URL submission on Enter', () => {
    document.body.innerHTML = `
      <div id="youtube-url-input" contenteditable="true"></div>
      <button id="youtube-search-btn" disabled></button>
      <button id="youtube-play-btn" disabled></button>
    `;
    const input = document.getElementById('youtube-url-input') as HTMLDivElement;
    const searchButton = document.getElementById('youtube-search-btn') as HTMLButtonElement;
    const playButton = document.getElementById('youtube-play-btn') as HTMLButtonElement;
    const search = vi.fn();
    const load = vi.fn();
    bus.on('youtube:search-from-input', search);
    bus.on('youtube:load-from-input', load);
    setMagnifierFromPreview();

    initPlayerControls();
    input.textContent = 'city pop live';
    input.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText' }));

    expect(searchButton.disabled).toBe(false);
    expect(playButton.disabled).toBe(true);
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    searchButton.click();
    expect(search).toHaveBeenCalledTimes(2);
    expect(load).not.toHaveBeenCalled();

    input.textContent = 'https://www.youtube.com/watch?v=AAAAAAAAAAA';
    input.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText' }));
    expect(searchButton.disabled).toBe(true);

    playButton.disabled = false;
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(load).toHaveBeenCalledOnce();
  });

  describe('text brought into the YouTube field', () => {
    let replaced: string[] = [];
    /** jsdom has no editing commands: insertText replaces the whole field. */
    function mountField(): { input: HTMLElement; search: ReturnType<typeof vi.fn> } {
      document.body.innerHTML = `
        <div id="youtube-url-input" contenteditable="true" tabindex="0"></div>
        <button id="youtube-search-btn" disabled></button>
        <button id="youtube-play-btn" disabled></button>
      `;
      const input = document.getElementById('youtube-url-input')!;
      replaced = [];
      document.execCommand = vi.fn((_command: string, _ui?: boolean, value?: string) => {
        replaced.push(window.getSelection()!.toString());
        input.textContent = value ?? '';
        input.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText' }));
        return true;
      });
      const search = vi.fn();
      bus.on('youtube:search-from-input', search);
      setMagnifierFromPreview();
      initPlayerControls();
      return { input, search };
    }
    function transfer(type: 'paste' | 'drop' | 'dragover', data: Record<string, string>): Event {
      const event = new Event(type, { bubbles: true, cancelable: true });
      Object.defineProperty(event, type === 'paste' ? 'clipboardData' : 'dataTransfer', {
        value: {
          getData: (format: string) => data[format] ?? '',
          types: Object.keys(data),
          dropEffect: 'none',
        },
      });
      return event;
    }
    const enter = () => new KeyboardEvent('keydown', { key: 'Enter', bubbles: true });

    afterEach(() => {
      delete (document as { execCommand?: unknown }).execCommand;
    });

    it.each([
      ['Dynamite\r\nBTS\n', 'Dynamite BTS'],
      [
        'https://youtu.be/AAAAAAAAAAA\nListen to this one',
        'https://youtu.be/AAAAAAAAAAA Listen to this one',
      ],
    ])('pastes lines apart (%j)', (pasted, expected) => {
      const { input } = mountField();
      input.dispatchEvent(transfer('paste', { 'text/plain': pasted }));
      expect(input.textContent).toBe(expected);
    });

    it('takes the address of a dropped link, in place of what the field held', () => {
      const { input } = mountField();
      input.textContent = 'old words';
      const link = 'https://www.youtube.com/watch?v=AAAAAAAAAAA';
      const data = {
        'text/uri-list': link,
        'text/plain': 'A video title',
        'text/html': '<a>A video title</a>',
        Files: '',
      };
      const over = transfer('dragover', data);
      input.dispatchEvent(over);
      expect(over.defaultPrevented).toBe(true);
      expect((over as DragEvent).dataTransfer!.dropEffect).toBe('copy');
      const drop = transfer('drop', data);
      input.dispatchEvent(drop);
      expect(drop.defaultPrevented).toBe(true);
      expect(input.textContent).toBe(link);
      expect(replaced).toEqual(['old words']);
    });

    it('leaves a drag of its own text to the browser', () => {
      const { input } = mountField();
      input.textContent = 'city pop live';
      input.dispatchEvent(new Event('dragstart', { bubbles: true }));
      const drop = transfer('drop', { 'text/plain': 'city' });
      input.dispatchEvent(drop);
      expect(drop.defaultPrevented).toBe(false);
      expect(input.textContent).toBe('city pop live');
    });

    it('takes Enter again after the clear button removed an open composition', () => {
      const { input, search } = mountField();
      input.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
      input.dispatchEvent(
        new InputEvent('input', {
          bubbles: true,
          inputType: 'insertCompositionText',
          isComposing: true,
        }),
      );
      input.textContent = 'city pop';
      input.dispatchEvent(enter());
      expect(search).not.toHaveBeenCalled();
      // Chromium sends no compositionend for text removed with focus kept.
      input.textContent = '';
      input.dispatchEvent(
        new InputEvent('input', { bubbles: true, inputType: 'deleteContentBackward' }),
      );
      input.dispatchEvent(transfer('paste', { 'text/plain': 'city pop' }));
      input.dispatchEvent(enter());
      expect(search).toHaveBeenCalledOnce();
    });
  });

  it('looks the same link up again while the big button reads Retry', () => {
    document.body.innerHTML = `
      <div id="youtube-url-input" contenteditable="true">https://youtu.be/AAAAAAAAAAA</div>
      <button id="youtube-search-btn" disabled></button>
      <button id="youtube-play-btn" data-mode="retry"></button>
    `;
    const preview = vi.fn();
    const load = vi.fn();
    bus.on('youtube:preview', preview);
    bus.on('youtube:load-from-input', load);
    initPlayerControls();
    document.getElementById('youtube-play-btn')!.click();
    document
      .getElementById('youtube-url-input')!
      .dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(preview.mock.calls).toEqual([
      ['https://youtu.be/AAAAAAAAAAA'],
      ['https://youtu.be/AAAAAAAAAAA'],
    ]);
    expect(load).not.toHaveBeenCalled();
  });

  it('does not let Enter bypass a disabled YouTube preview submit gate', () => {
    document.body.innerHTML = `
      <div id="youtube-url-input" contenteditable="true"></div>
      <button id="youtube-play-btn" disabled></button>
    `;
    const input = document.getElementById('youtube-url-input') as HTMLDivElement;
    const submit = vi.fn();
    bus.on('youtube:load-from-input', submit);

    initPlayerControls();
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));

    expect(submit).not.toHaveBeenCalled();
  });

  it.each(['composing', 'legacy'])('keeps the YouTube query during %s IME Escape', (mode) => {
    document.body.innerHTML =
      '<div id="youtube-url-overlay" class="active"><div id="youtube-url-input" contenteditable="true">한글</div><button id="btn-yt-cancel"></button></div>';
    initPlayerControls();
    const input = document.getElementById('youtube-url-input')!;
    input.focus();
    input.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'Escape',
        isComposing: mode === 'composing',
        keyCode: mode === 'legacy' ? 229 : 0,
        bubbles: true,
      }),
    );
    expect(document.getElementById('youtube-url-overlay')!.classList.contains('active')).toBe(true);
    expect(input.textContent).toBe('한글');
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(document.getElementById('youtube-url-overlay')!.classList.contains('active')).toBe(
      false,
    );
  });

  it('waits for a gesture-bound iOS prime proof before submitting the real video load', async () => {
    document.body.innerHTML = `
      <div id="youtube-url-overlay" class="active"></div>
      <div id="youtube-url-input" contenteditable="true">https://youtube.com/playlist?list=PL_READY</div>
      <button id="youtube-play-btn"></button>
    `;
    const submit = vi.fn();
    bus.on('youtube:load-from-input', submit);
    youtubePrimer.prime.mockReturnValueOnce(true);

    initPlayerControls();
    const playButton = document.getElementById('youtube-play-btn') as HTMLButtonElement;
    playButton.click();

    expect(submit).not.toHaveBeenCalled();
    expect(playButton.disabled).toBe(true);
    expect(playButton.getAttribute('aria-busy')).toBe('true');
    // The wait reads Please wait... (owner decision 2026-11-03).
    expect(playButton.dataset.mode).toBe('busy');
    expect(playButton.getAttribute('data-i18n')).toBe('common.wait');
    expect(playButton.textContent).toBe(t('common.wait'));
    expect(youtubePrimer.prime).toHaveBeenCalledWith({ retryPending: true });
    expect(youtubePrimer.wait).toHaveBeenCalledWith(1_500);

    await vi.waitFor(() => expect(submit).toHaveBeenCalledOnce());
    expect(playButton.disabled).toBe(false);
    expect(playButton.hasAttribute('aria-busy')).toBe(false);
    expect(playButton.dataset.mode).toBe('add');
    expect(playButton.getAttribute('data-i18n')).toBe('player.play_start');
    expect(playButton.textContent).toBe(t('player.play_start'));
  });

  it("logs '[YouTube Prime] Submit flow failed' when the gesture submit throws after the prime wait", async () => {
    document.body.innerHTML = `
      <div id="youtube-url-overlay" class="active"></div>
      <div id="youtube-url-input" contenteditable="true">https://youtube.com/playlist?list=PL_READY</div>
      <button id="youtube-play-btn"></button>
    `;
    const warn = vi.spyOn(log, 'warn').mockImplementation(() => undefined);
    // On a phone the submit blurs the input after the load; make that throw.
    platform.android = true;
    const failure = new Error('synthetic blur failure');
    const input = document.getElementById('youtube-url-input') as HTMLDivElement;
    input.blur = () => {
      throw failure;
    };
    const submit = vi.fn();
    bus.on('youtube:load-from-input', submit);
    youtubePrimer.prime.mockReturnValueOnce(true);

    try {
      initPlayerControls();
      const playButton = document.getElementById('youtube-play-btn') as HTMLButtonElement;
      playButton.click();
      // One macrotask: the prime wait, the load and the failed blur settle first.
      await new Promise((resolve) => setTimeout(resolve, 0));

      expect(submit).toHaveBeenCalledOnce();
      // The quoted line the device check reads (pinned 2026-10-31).
      expect(warn.mock.calls).toEqual([['[YouTube Prime] Submit flow failed', failure]]);
      // The finally step still releases the button.
      expect(playButton.disabled).toBe(false);
    } finally {
      warn.mockRestore();
    }
  });

  it.each(['standard-role', 'standard-capability', 'pro-capability'] as const)(
    'retires a pending iOS YouTube Add after %s authority is revoked and restored',
    async (authority) => {
      document.body.innerHTML = `
        <div id="youtube-url-overlay" class="active"></div>
        <div id="youtube-url-input" contenteditable="true">https://youtube.com/watch?v=AAAAAAAAAAA</div>
        <button id="youtube-play-btn"></button>
      `;
      setState('setup.sessionStarted', true);
      setState('network.appRole', 'guest');
      if (authority === 'pro-capability') {
        setState('room.context', {
          kind: 'pro',
          roomId: '000001',
          role: 'member',
          coordinatorId: null,
          epoch: 1,
          snapshotRevision: 1,
          capabilities: ['media.add'],
        });
      } else {
        setState('network.hostConn', makeConnection('host-1'));
        setState('network.isOperator', true);
        if (authority === 'standard-capability')
          setState('network.standardRoomCapabilities', ['media.add']);
      }
      let resolvePrime!: (value: boolean) => void;
      youtubePrimer.prime.mockReturnValueOnce(true);
      youtubePrimer.wait.mockReturnValueOnce(
        new Promise<boolean>((resolve) => {
          resolvePrime = resolve;
        }),
      );
      const submit = vi.fn();
      bus.on('youtube:load-from-input', submit);
      initPlayerControls();
      const playButton = document.getElementById('youtube-play-btn') as HTMLButtonElement;
      playButton.click();
      expect(submit).not.toHaveBeenCalled();
      expect(playButton.getAttribute('aria-busy')).toBe('true');

      // The iframe's PLAYING proof is a real asynchronous boundary. Revoking
      // media.add must retire the earlier gesture even if it is restored
      // before that proof arrives; a subsequent click owns a fresh intent.
      if (authority === 'pro-capability') {
        const context = getState('room.context');
        setState('room.context', { ...context, snapshotRevision: 2, capabilities: [] });
        setState('room.context', { ...context, snapshotRevision: 3 });
      } else if (authority === 'standard-capability') {
        setState('network.standardRoomCapabilities', []);
        setState('network.standardRoomCapabilities', ['media.add']);
      } else {
        setState('network.isOperator', false);
        setState('network.isOperator', true);
      }
      resolvePrime(true);
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();

      expect(submit).not.toHaveBeenCalled();
      expect(playButton.hasAttribute('aria-busy')).toBe(false);
      expect(playButton.disabled).toBe(false);
      playButton.click();
      expect(submit).toHaveBeenCalledOnce();
    },
  );

  it.each(['standard-connection', 'pro-room-epoch'] as const)(
    'retires a pending YouTube Add when its %s lifetime changes',
    async (lifetime) => {
      document.body.innerHTML = `
        <div id="youtube-url-overlay" class="active"></div>
        <div id="youtube-url-input" contenteditable="true">https://youtube.com/watch?v=AAAAAAAAAAA</div>
        <button id="youtube-play-btn"></button>
      `;
      setState('setup.sessionStarted', true);
      setState('network.appRole', 'guest');
      if (lifetime === 'pro-room-epoch') {
        setState('room.context', {
          kind: 'pro',
          roomId: '000001',
          role: 'member',
          coordinatorId: null,
          epoch: 1,
          snapshotRevision: 1,
          capabilities: ['media.add'],
        });
      } else {
        setState('network.hostConn', makeConnection('host-1'));
        setState('network.isOperator', true);
      }
      let resolvePrime!: (value: boolean) => void;
      youtubePrimer.prime.mockReturnValueOnce(true);
      youtubePrimer.wait.mockReturnValueOnce(
        new Promise<boolean>((resolve) => {
          resolvePrime = resolve;
        }),
      );
      const submit = vi.fn();
      bus.on('youtube:load-from-input', submit);
      initPlayerControls();
      const playButton = document.getElementById('youtube-play-btn') as HTMLButtonElement;
      playButton.click();
      expect(submit).not.toHaveBeenCalled();
      if (lifetime === 'pro-room-epoch') {
        setState('room.context', { ...getState('room.context'), epoch: 2, snapshotRevision: 2 });
      } else {
        // A replacement connection to the same coordinator still represents
        // a distinct transport lifetime, with its own admitted commands.
        setState('network.hostConn', makeConnection('host-1'));
      }
      resolvePrime(true);
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
      expect(submit).not.toHaveBeenCalled();
      expect(playButton.hasAttribute('aria-busy')).toBe(false);
      expect(playButton.disabled).toBe(false);
      playButton.click();
      expect(submit).toHaveBeenCalledOnce();
    },
  );

  it('keeps a pending YouTube Add through a same-room authority refresh that retains media.add', async () => {
    document.body.innerHTML = `
      <div id="youtube-url-overlay" class="active"></div>
      <div id="youtube-url-input" contenteditable="true">https://youtube.com/watch?v=AAAAAAAAAAA</div>
      <button id="youtube-play-btn"></button>
    `;
    setState('setup.sessionStarted', true);
    const context = {
      kind: 'pro' as const,
      roomId: '000001',
      role: 'member' as const,
      coordinatorId: null,
      epoch: 1,
      snapshotRevision: 1,
      capabilities: ['media.add' as const],
    };
    setState('room.context', context);
    let resolvePrime!: (value: boolean) => void;
    youtubePrimer.prime.mockReturnValueOnce(true);
    youtubePrimer.wait.mockReturnValueOnce(
      new Promise<boolean>((resolve) => {
        resolvePrime = resolve;
      }),
    );
    const submit = vi.fn();
    bus.on('youtube:load-from-input', submit);
    initPlayerControls();
    const playButton = document.getElementById('youtube-play-btn') as HTMLButtonElement;
    playButton.click();
    setState('room.context', {
      ...context,
      snapshotRevision: 2,
      capabilities: ['media.add', 'playback.control'],
    });
    expect(submit).not.toHaveBeenCalled();
    expect(playButton.disabled).toBe(true);
    resolvePrime(true);
    await vi.waitFor(() => expect(submit).toHaveBeenCalledOnce());
    expect(playButton.disabled).toBe(false);
    expect(playButton.hasAttribute('aria-busy')).toBe(false);
  });

  it('keeps an already-primed YouTube submit in the original click stack', () => {
    document.body.innerHTML = `
      <div id="youtube-url-input" contenteditable="true">https://youtube.com/watch?v=AAAAAAAAAAA</div>
      <button id="youtube-play-btn"></button>
    `;
    const submit = vi.fn();
    bus.on('youtube:load-from-input', submit);
    youtubePrimer.prime.mockReturnValueOnce(false);

    initPlayerControls();
    document.getElementById('youtube-play-btn')?.click();

    expect(submit).toHaveBeenCalledOnce();
    expect(youtubePrimer.prime).toHaveBeenCalledWith({ retryPending: true });
    expect(youtubePrimer.wait).not.toHaveBeenCalled();
  });

  it('does not let a closed submit resume into a reopened popup with the same URL', async () => {
    document.body.innerHTML = `
      <div id="youtube-url-overlay" class="active"></div>
      <div id="youtube-url-input" contenteditable="true">https://youtube.com/playlist?list=PL_STALE</div>
      <button id="youtube-play-btn"></button>
      <button id="btn-yt-cancel"></button>
    `;
    let resolvePrime!: (value: boolean) => void;
    youtubePrimer.prime.mockReturnValueOnce(true);
    youtubePrimer.wait.mockReturnValueOnce(
      new Promise<boolean>((resolve) => {
        resolvePrime = resolve;
      }),
    );
    const submit = vi.fn();
    bus.on('youtube:load-from-input', submit);

    initPlayerControls();
    const overlay = document.getElementById('youtube-url-overlay') as HTMLDivElement;
    const input = document.getElementById('youtube-url-input') as HTMLDivElement;
    const playButton = document.getElementById('youtube-play-btn') as HTMLButtonElement;
    playButton.click();
    expect(playButton.disabled).toBe(true);

    document.getElementById('btn-yt-cancel')?.click();
    overlay.classList.add('active');
    input.textContent = 'https://youtube.com/playlist?list=PL_STALE';
    playButton.disabled = true;

    resolvePrime(true);
    await vi.waitFor(() => expect(youtubePrimer.wait).toHaveBeenCalledOnce());
    await Promise.resolve();
    await Promise.resolve();

    expect(submit).not.toHaveBeenCalled();
    expect(playButton.disabled).toBe(true);
    expect(playButton.hasAttribute('aria-busy')).toBe(false);
  });

  it('shows the current owner and never starts a second PRO picker', () => {
    document.body.innerHTML = `
      <button id="btn-add-media"></button>
      <div id="media-source-overlay"></div>
      <button id="btn-system-audio"><span class="media-source-label-text"></span></button>
    `;
    setState('network.appRole', 'host');
    setState('network.hostConn', null);
    setState('room.context', {
      kind: 'pro',
      roomId: '000001',
      role: 'member',
      coordinatorId: null,
      epoch: 1,
      snapshotRevision: 1,
      capabilities: ['media.add', 'asset.upload', 'system-audio.publish'],
    });
    Object.assign(proSystemAudio.view, {
      initialized: true,
      phase: 'live',
      generation: 9,
      ownerParticipantId: 'participant-2',
      canStart: false,
    });
    proSystemAudio.ownerName = 'Peer 2';
    const startSpy = vi.fn();
    bus.on('system-audio:start', startSpy);

    initPlayerControls();
    document.getElementById('btn-add-media')?.click();
    document.getElementById('btn-system-audio')?.click();

    expect(startSpy).not.toHaveBeenCalled();
    expect(showToast).toHaveBeenCalledWith(t('system_audio.owner_active', { name: 'Peer 2' }));
  });

  it('reports an unavailable PRO publishing capability before opening the native picker', () => {
    document.body.innerHTML = `
      <button id="btn-add-media"></button>
      <div id="media-source-overlay"></div>
      <button id="btn-system-audio"><span class="media-source-label-text"></span></button>
    `;
    setState('network.appRole', 'host');
    setState('network.hostConn', null);
    setState('room.context', {
      kind: 'pro',
      roomId: '000001',
      role: 'member',
      coordinatorId: null,
      epoch: 1,
      snapshotRevision: 1,
      capabilities: ['media.add', 'asset.upload', 'system-audio.publish'],
    });
    proSystemAudio.coordinatorCompatible = false;
    const startSpy = vi.fn();
    bus.on('system-audio:start', startSpy);

    initPlayerControls();
    document.getElementById('btn-add-media')?.click();
    document.getElementById('btn-system-audio')?.click();

    expect(startSpy).not.toHaveBeenCalled();
    expect(showToast).toHaveBeenCalledWith(t('system_audio.pro_publish_failed'));
  });

  it('keeps standard-room live capture coordinator-only', () => {
    document.body.innerHTML = '<button id="btn-system-audio"></button>';
    setState('network.appRole', 'guest');
    setState('network.hostConn', makeConnection('host-1'));
    const startSpy = vi.fn();
    bus.on('system-audio:start', startSpy);

    initPlayerControls();
    document.getElementById('btn-system-audio')?.click();

    expect(startSpy).not.toHaveBeenCalled();
    expect(showToast).toHaveBeenCalledWith(t('toast.system_audio_owner_required'));
  });

  it('shows a Standard administrator beforehand that only the opening tab shares', () => {
    document.body.innerHTML = `
      <button id="btn-media-source">Media</button>
      <div id="media-source-overlay"><button id="btn-system-audio"></button></div>
    `;
    setState('network.appRole', 'guest');
    setState('network.hostConn', makeConnection('host-1'));
    // The other device of the host gets every right of a guest device.
    setState('network.standardRoomCapabilities', [...STANDARD_ROOM_OWNER_PRODUCT_CAPABILITIES]);
    setState('network.isOperator', true);
    initPlayerControls();

    document.getElementById('btn-media-source')!.click();

    const option = document.getElementById('btn-system-audio') as HTMLButtonElement;
    expect(option.hidden).toBe(false);
    expect(option.disabled).toBe(false);
    expect(option.getAttribute('aria-disabled')).toBe('true');
    expect(option.title).toBe(t('system_audio.host_tab_only_tip'));
    option.click();
    expect(showToast).toHaveBeenLastCalledWith(t('toast.system_audio_owner_required'));
  });
});

describe('tour buttons of the Help tab', () => {
  it('shows who can start the tour and follows a change of rights', () => {
    document.body.innerHTML =
      '<button id="btn-demo-media"></button><button id="btn-demo-media-mobile"></button>';
    const buttons = [...document.querySelectorAll<HTMLButtonElement>('button')];
    const states = () =>
      buttons.map((button) => [button.getAttribute('aria-disabled'), button.title]);
    const locked = ['true', t('demo.host_only_tip')];
    const ready = ['false', ''];
    initPlayerControls();

    setState('network.appRole', 'host');
    expect(states()).toEqual([ready, ready]);

    setState('network.appRole', 'guest');
    setState('network.hostConn', makeConnection('host-1'));
    expect(states()).toEqual([locked, locked]);
    // A press still asks the tour, which answers with the notice.
    const onEnter = vi.fn();
    bus.on('demo:enter', onEnter);
    buttons[0]!.click();
    bus.off('demo:enter', onEnter);
    expect(onEnter).toHaveBeenCalledOnce();

    setState('network.standardRoomCapabilities', ['effects.control', 'playback.control']);
    setState('network.isOperator', true);
    expect(states()).toEqual([locked, locked]);

    // The host's own tour, which a guest can go into again after a failed load.
    setState('demo.hostActive', true);
    expect(states()).toEqual([ready, ready]);
    setState('demo.hostActive', false);
    expect(states()).toEqual([locked, locked]);

    // The other device of the host.
    setState('network.standardRoomCapabilities', [...STANDARD_ROOM_OWNER_PRODUCT_CAPABILITIES]);
    expect(states()).toEqual([ready, ready]);
  });
});

// Owner proposal 2026-11-03: the picker stays open while the browser's share
// window is open, as it stays open until a chosen file arrives, and the option
// reads the same preparing label in both room kinds. Owner decision
// 2026-11-17: it closes once the capture holds live audio, while the start
// goes on. The picker follows the start attempt the capture owns
// (system-audio-policy.ts), the moment it captures and its one settlement.
describe('system audio option while a share prepares', () => {
  let pending = false;
  let captured: SystemAudioSurface | null = null;
  let disposeStartProbe: (() => void) | null = null;
  let disposeCapturedProbe: (() => void) | null = null;
  let disposeActivityProbe: (() => void) | null = null;
  let transitionDescriptor: PropertyDescriptor | undefined;
  let stubbedTransition = false;

  beforeEach(() => {
    vi.useFakeTimers();
    __resetModalStackForTests();
    platform.systemAudioCapture = true;
    pending = false;
    captured = null;
    disposeStartProbe = configureSystemAudioCaptureStartProbe(() => pending);
  });

  /** Stands in for the capture: the attempt now holds live audio. */
  function captureLiveAudio(surface: SystemAudioSurface = 'display'): void {
    captured = surface;
    disposeCapturedProbe ??= configureSystemAudioCapturedStartProbe(() => captured);
    bus.emit('system-audio:start-captured');
  }

  /** Stands in for the capture: it clears its slot, then settles the attempt. */
  function settleStart(started: boolean): void {
    pending = false;
    captured = null;
    bus.emit('system-audio:start-settled', { started });
  }

  afterEach(() => {
    disposeStartProbe?.();
    disposeCapturedProbe?.();
    disposeActivityProbe?.();
    disposeStartProbe = null;
    disposeCapturedProbe = null;
    disposeActivityProbe = null;
    if (stubbedTransition) {
      if (transitionDescriptor)
        Object.defineProperty(document, 'startViewTransition', transitionDescriptor);
      else Reflect.deleteProperty(document, 'startViewTransition');
      stubbedTransition = false;
    }
    clearAllManagedTimers();
    __resetModalStackForTests();
    vi.useRealTimers();
  });

  const PICKER_MARKUP = `
    <button id="btn-media-source">Media</button>
    <button id="btn-add-media">Add</button>
    <div id="media-source-overlay" role="dialog" aria-modal="true" tabindex="-1">
      <button id="btn-local-file">Local file</button>
      <button id="btn-system-audio">
        <div class="btn-icon-bg"><svg viewBox="0 0 24 24"></svg></div>
        <span class="media-source-label-row">
          <span class="media-source-label-text" data-i18n="system_audio.button">System Audio</span>
          <span class="feature-badge media-source-beta-badge">BETA</span>
        </span>
      </button>
      <button id="btn-close-media-popup">Close</button>
    </div>
  `;

  function setup(room: 'standard' | 'pro' = 'standard') {
    document.body.innerHTML = PICKER_MARKUP;
    if (room === 'pro') {
      setState('network.appRole', 'host');
      setState('network.hostConn', null);
      setState('room.context', {
        kind: 'pro',
        roomId: '000001',
        role: 'member',
        coordinatorId: null,
        epoch: 1,
        snapshotRevision: 1,
        capabilities: ['media.add', 'asset.upload', 'system-audio.publish'],
      });
    } else {
      setActiveStandardHost();
    }
    // Stands in for the capture: a start registers its attempt in the click.
    const startSpy = vi.fn(() => {
      pending = true;
    });
    bus.on('system-audio:start', startSpy);
    initPlayerControls();
    return {
      startSpy,
      opener: document.getElementById('btn-media-source') as HTMLButtonElement,
      addMedia: document.getElementById('btn-add-media') as HTMLButtonElement,
      overlay: document.getElementById('media-source-overlay') as HTMLElement,
      option: document.getElementById('btn-system-audio') as HTMLButtonElement,
      close: document.getElementById('btn-close-media-popup') as HTMLButtonElement,
    };
  }

  type Elements = ReturnType<typeof setup>;

  function openPicker(elements: Elements, opener: HTMLButtonElement = elements.opener): void {
    opener.focus();
    opener.click();
    vi.advanceTimersByTime(0);
    expect(elements.overlay.classList.contains('active')).toBe(true);
  }

  function pressOption(elements: Elements): void {
    elements.option.focus();
    elements.option.click();
  }

  function expectPreparing(option: HTMLButtonElement): void {
    const label = option.querySelector<HTMLElement>('.media-source-label-text')!;
    expect(label.getAttribute('data-i18n')).toBe('system_audio.button_preparing');
    expect(label.textContent).toBe(t('system_audio.button_preparing'));
    expect(option.getAttribute('aria-busy')).toBe('true');
    expect(option.getAttribute('aria-disabled')).toBe('true');
    // The label says it is preparing, so there is no reason to add.
    expect(option.hasAttribute('title')).toBe(false);
    // Never natively disabled: focus and the picker's Tab cycle stay on it.
    expect(option.disabled).toBe(false);
  }

  function expectReady(option: HTMLButtonElement): void {
    const label = option.querySelector<HTMLElement>('.media-source-label-text')!;
    expect(label.getAttribute('data-i18n')).toBe('system_audio.button');
    expect(label.textContent).toBe(t('system_audio.button'));
    expect(option.getAttribute('aria-busy')).toBe('false');
    expect(option.getAttribute('aria-disabled')).toBe('false');
    expect(option.hasAttribute('title')).toBe(false);
    expect(option.disabled).toBe(false);
  }

  it('keeps the picker open and shows the preparing label in a standard room', () => {
    const elements = setup();
    openPicker(elements);

    pressOption(elements);

    expect(elements.startSpy).toHaveBeenCalledTimes(1);
    expect(elements.overlay.classList.contains('active')).toBe(true);
    expectPreparing(elements.option);
    expect(document.activeElement).toBe(elements.option);
  });

  it('says that the option cannot be used, and why, where nothing can be captured', () => {
    platform.systemAudioCapture = false;
    const elements = setup();
    openPicker(elements);

    expect(elements.option.getAttribute('aria-disabled')).toBe('true');
    expect(elements.option.title).toBe(t('system_audio.desktop_only_tip'));
    expect(elements.option.disabled).toBe(false);

    pressOption(elements);
    expect(elements.startSpy).not.toHaveBeenCalled();
    expect(showToast).toHaveBeenCalledWith(t('system_audio.desktop_only'));
  });

  it('ignores further presses while the share prepares', () => {
    const elements = setup();
    openPicker(elements);
    pressOption(elements);
    vi.mocked(showToast).mockClear();

    // A pointer press, then the click a native button makes from Enter.
    elements.option.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
    elements.option.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 0 }));

    expect(elements.startSpy).toHaveBeenCalledTimes(1);
    expect(showToast).not.toHaveBeenCalled();
    expect(elements.overlay.classList.contains('active')).toBe(true);
    expectPreparing(elements.option);
  });

  it('returns the option to normal and keeps the picker open when the share does not start', () => {
    const elements = setup();
    openPicker(elements);
    pressOption(elements);
    expect(elements.overlay.classList.contains('active')).toBe(true);

    // The capture clears its slot, then settles: cancelled, refused, replaced.
    pending = false;
    bus.emit('system-audio:start-settled', { started: false });

    expect(elements.overlay.classList.contains('active')).toBe(true);
    expectReady(elements.option);
    expect(document.activeElement).toBe(elements.option);
  });

  // Adapted for owner decision 2026-11-17: the picker used to close when the
  // share was on (the settlement); it now closes when the capture holds live
  // audio, and the start goes on with the option still preparing.
  it('closes the picker and returns focus to the opener once the capture holds live audio, while the start goes on', async () => {
    const elements = setup();
    openPicker(elements);
    pressOption(elements);
    expect(elements.overlay.classList.contains('active')).toBe(true);

    captureLiveAudio();

    expect(elements.overlay.classList.contains('active')).toBe(false);
    await Promise.resolve();
    expect(document.activeElement).toBe(elements.opener);
    expectPreparing(elements.option);

    // The share comes on later; the closed picker stays closed.
    settleStart(true);

    expect(elements.overlay.classList.contains('active')).toBe(false);
    expect(document.activeElement).toBe(elements.opener);
    expectReady(elements.option);
  });

  // Adapted for owner decision 2026-11-17: the close now comes from the
  // capture, and the option keeps preparing after the fade until the start
  // settles.
  it('keeps the preparing label on the closing picker until its close update runs', async () => {
    const elements = setup();
    openPicker(elements);
    pressOption(elements);
    expect(elements.overlay.classList.contains('active')).toBe(true);
    const updates: Array<() => void> = [];
    transitionDescriptor = Object.getOwnPropertyDescriptor(document, 'startViewTransition');
    stubbedTransition = true;
    Object.defineProperty(document, 'startViewTransition', {
      configurable: true,
      // The browser captures the outgoing picker before it runs the update.
      value: vi.fn((update: () => void) => {
        updates.push(update);
        return {};
      }),
    });

    captureLiveAudio();
    await Promise.resolve();

    expect(document.startViewTransition).toHaveBeenCalledOnce();
    // The fading picker never shows the option back at System Audio.
    expect(elements.overlay.classList.contains('active')).toBe(true);
    expectPreparing(elements.option);

    updates.forEach((update) => update());

    expect(elements.overlay.classList.contains('active')).toBe(false);
    expectPreparing(elements.option);

    settleStart(true);

    expectReady(elements.option);
  });

  // A standard share is on a moment after its capture, often before the
  // browser has run the close's update: the fading picker still never shows
  // the option back at System Audio, as when the started share closed it.
  it('keeps the fading picker preparing when the share comes on before the close update runs', async () => {
    const elements = setup();
    openPicker(elements);
    pressOption(elements);
    const updates: Array<() => void> = [];
    transitionDescriptor = Object.getOwnPropertyDescriptor(document, 'startViewTransition');
    stubbedTransition = true;
    Object.defineProperty(document, 'startViewTransition', {
      configurable: true,
      value: vi.fn((update: () => void) => {
        updates.push(update);
        return {};
      }),
    });

    captureLiveAudio();
    settleStart(true);
    await Promise.resolve();

    expect(document.startViewTransition).toHaveBeenCalledOnce();
    expect(elements.overlay.classList.contains('active')).toBe(true);
    expectPreparing(elements.option);

    updates.forEach((update) => update());

    expect(elements.overlay.classList.contains('active')).toBe(false);
    expectReady(elements.option);
    await Promise.resolve();
    expect(document.activeElement).toBe(elements.opener);
  });

  // Owner decision 2026-11-17: the picker closes once per start, at the
  // capture. A picker the person opens again while the start goes on (from
  // the playlist's add button) is theirs: the share coming on leaves it open.
  it('leaves a picker opened again while the share gets ready open when the share comes on', () => {
    const elements = setup();
    openPicker(elements);
    pressOption(elements);
    captureLiveAudio();
    expect(elements.overlay.classList.contains('active')).toBe(false);

    openPicker(elements, elements.addMedia);
    expectPreparing(elements.option);
    elements.option.focus();

    settleStart(true);

    expect(elements.overlay.classList.contains('active')).toBe(true);
    expect(document.activeElement).toBe(elements.option);
    expectReady(elements.option);
  });

  it('shows the same preparing label in a PRO room, never for a lease request alone', () => {
    Object.assign(proSystemAudio.view, { localRequestPending: true });
    const elements = setup('pro');
    openPicker(elements, elements.addMedia);

    // A lease request alone (say a publisher recovery) is not this device's
    // start attempt, so the option does not change.
    expectReady(elements.option);

    Object.assign(proSystemAudio.view, { localRequestPending: false });
    pressOption(elements);

    expect(elements.startSpy).toHaveBeenCalledTimes(1);
    expect(elements.overlay.classList.contains('active')).toBe(true);
    expectPreparing(elements.option);

    // The controller's acquire request settling does not end the start.
    bus.emit('pro-system-audio:state-changed', { ...proSystemAudio.view }, null);
    expectPreparing(elements.option);
  });

  // The option marks itself preparing (aria-disabled) in its own click, before
  // the press reaches the touch sound's listener on the document.
  it.each(['standard', 'pro'] as const)(
    'keeps the touch sound of the press that starts a share in a %s room, not of an ignored press',
    (room) => {
      const elements = setup(room);
      openPicker(elements);

      pressOption(elements);

      expect(elements.startSpy).toHaveBeenCalledTimes(1);
      expect(keepUiTouchSoundForPress).toHaveBeenCalledTimes(1);
      expect(vi.mocked(keepUiTouchSoundForPress).mock.calls[0]![0]).toBeInstanceOf(MouseEvent);
      expectPreparing(elements.option);

      elements.option.click();

      expect(elements.startSpy).toHaveBeenCalledTimes(1);
      expect(keepUiTouchSoundForPress).toHaveBeenCalledTimes(1);
    },
  );

  // Adapted for owner decision 2026-11-17: the capture that now closes the
  // picker also finds it already closed here, and reopens nothing.
  it('closing the picker while the share prepares leaves the share running', async () => {
    const stopSpy = vi.fn();
    const forceStopSpy = vi.fn();
    bus.on('system-audio:stop', stopSpy);
    bus.on('system-audio:force-stop', forceStopSpy);
    const elements = setup();
    openPicker(elements);
    pressOption(elements);

    elements.close.click();
    await Promise.resolve();
    expect(elements.overlay.classList.contains('active')).toBe(false);

    openPicker(elements, elements.addMedia);
    expectPreparing(elements.option);

    // Escape (keyboard Back) closes only the picker, the top window.
    elements.option.focus();
    elements.option.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
    );
    await Promise.resolve();
    expect(elements.overlay.classList.contains('active')).toBe(false);
    const focusAfterClose = document.activeElement;
    expect(focusAfterClose).toBe(elements.addMedia);

    captureLiveAudio();
    await Promise.resolve();
    expect(elements.overlay.classList.contains('active')).toBe(false);
    expect(document.activeElement).toBe(focusAfterClose);

    settleStart(true);
    await Promise.resolve();

    // Nothing reopens and focus stays where the person left it.
    expect(elements.overlay.classList.contains('active')).toBe(false);
    expect(document.activeElement).toBe(focusAfterClose);
    expectReady(elements.option);
    expect(stopSpy).not.toHaveBeenCalled();
    expect(forceStopSpy).not.toHaveBeenCalled();
  });

  it.each(['standard', 'pro'] as const)(
    'closes the picker without restarting when this device already shares (%s)',
    (room) => {
      disposeActivityProbe = configureSystemAudioCaptureActivityProbe(() => true);
      const elements = setup(room);
      if (room === 'pro') {
        Object.assign(proSystemAudio.view, { phase: 'live', isLocalOwner: true, canStart: false });
        proSystemAudio.ownerName = 'Peer 1';
      }
      openPicker(elements, elements.addMedia);

      pressOption(elements);

      expect(elements.startSpy).not.toHaveBeenCalled();
      expect(showToast).not.toHaveBeenCalled();
      expect(elements.overlay.classList.contains('active')).toBe(false);
      expectReady(elements.option);
    },
  );

  it.each(['preparing', 'live'] as const)(
    "asks to wait while the room still holds this device's own ended %s share",
    (phase) => {
      const elements = setup('pro');
      Object.assign(proSystemAudio.view, { phase, isLocalOwner: true, canStart: false });
      proSystemAudio.ownerName = 'Peer 1';
      openPicker(elements);

      pressOption(elements);

      expect(elements.startSpy).not.toHaveBeenCalled();
      expect(showToast).toHaveBeenCalledExactlyOnceWith(t('system_audio.pro_releasing'));
    },
  );

  it('names the device limit before the share window opens in a PRO room too', () => {
    const elements = setup('pro');
    setState(
      'network.lastKnownDeviceList',
      Array.from({ length: 5 }, (_, index) => ({
        id: `participant-${index + 1}`,
        label: `Peer ${index + 1}`,
        status: 'connected',
        isHost: false,
        isOp: false,
      })),
    );
    openPicker(elements);

    pressOption(elements);

    expect(elements.startSpy).not.toHaveBeenCalled();
    expect(showToast).toHaveBeenCalledExactlyOnceWith(t('system_audio.device_limit', { count: 4 }));
  });
});

describe('initPlayerControls playback mode rendering', () => {
  function renderPlaybackControls(): void {
    document.body.innerHTML = `
      <button id="btn-prev"></button>
      <button id="play-btn"><svg><path d=""></path></svg></button>
      <button id="btn-next"></button>
      <div class="play-action-buttons">
        <button id="btn-sync"><span class="play-action-sync-content"><svg></svg><span class="play-action-label" data-i18n="player.sync_compact">Sync</span></span></button>
        <button id="btn-media-source" aria-label="Play media" data-i18n-aria-label="player.play_media">
          <span class="play-action-media-content" aria-hidden="true"><svg></svg><span class="play-action-label" data-i18n="player.play_media_compact">Media</span></span>
          <span class="play-action-stop-content" aria-hidden="true"><svg></svg><span class="play-action-label" data-i18n="system_audio.stop">Stop sharing</span></span>
        </button>
      </div>
      <div class="vinyl-wrapper" aria-busy="false"><canvas id="visualizerCanvas"></canvas></div>
      <div class="video-wrapper" aria-busy="false">
        <div id="youtube-player-container"></div>
        <div
          id="youtube-sync-loading-overlay"
          role="status"
          aria-live="polite"
          aria-atomic="true"
          aria-hidden="true"
          hidden
        ></div>
      </div>
    `;
  }

  function expectYouTubeSyncOverlay(showing: boolean): void {
    const wrapper = document.querySelector('.video-wrapper');
    const youtubeContainer = document.getElementById('youtube-player-container');
    const overlay = document.getElementById('youtube-sync-loading-overlay') as HTMLElement | null;
    expect(wrapper?.getAttribute('aria-busy')).toBe(String(showing));
    expect(youtubeContainer?.hasAttribute('inert')).toBe(showing);
    expect(overlay?.hidden).toBe(!showing);
    expect(overlay?.getAttribute('aria-hidden')).toBe(String(!showing));
  }

  it('renders the current playback mode immediately and stays reactive afterward', () => {
    renderPlaybackControls();
    setActiveStandardHost();
    setPlaybackSystemAudioPlaying();

    initPlayerControls();

    const icon = document.querySelector('#play-btn path');
    const mediaBtn = document.getElementById('btn-media-source');
    const actions = document.querySelector('.play-action-buttons');
    const mediaLabel = mediaBtn?.querySelector('.play-action-media-content .play-action-label');
    const stopLabel = mediaBtn?.querySelector('.play-action-stop-content .play-action-label');

    expect(icon?.getAttribute('d')).toBe('M6 19h4V5H6v14zm8-14v14h4V5h-4z');
    // Like its icon, the button names what a press does now, without
    // aria-pressed: Pause while playing, Play otherwise.
    const playButton = document.getElementById('play-btn');
    expect(playButton?.getAttribute('aria-label')).toBe(t('common.pause'));
    expect(playButton?.getAttribute('data-i18n-aria-label')).toBe('common.pause');
    expect(playButton?.hasAttribute('aria-pressed')).toBe(false);
    expect(actions?.getAttribute('data-sharing')).toBe('true');
    expect(mediaLabel?.getAttribute('data-i18n')).toBe('player.play_media_compact');
    expect(stopLabel?.textContent).toBe(t('system_audio.stop'));
    expect(mediaBtn?.getAttribute('data-i18n-aria-label')).toBe('system_audio.stop');
    expect(mediaBtn?.getAttribute('aria-label')).toBe(t('system_audio.stop'));

    setPlaybackIdle();

    expect(icon?.getAttribute('d')).toBe('M8 5v14l11-7z');
    expect(playButton?.getAttribute('aria-label')).toBe(t('player.play_aria'));
    expect(playButton?.getAttribute('data-i18n-aria-label')).toBe('player.play_aria');
    expect(playButton?.hasAttribute('aria-pressed')).toBe(false);
    expect(actions?.getAttribute('data-sharing')).toBe('false');
    expect(mediaLabel?.getAttribute('data-i18n')).toBe('player.play_media_compact');
    expect(mediaBtn?.getAttribute('data-i18n-aria-label')).toBe('player.play_media');
    expect(mediaBtn?.getAttribute('aria-label')).toBe(t('player.play_media'));
  });

  it('loads the YouTube track again when a guest without media presses Sync', () => {
    renderPlaybackControls();
    setState('network.appRole', 'guest');
    setState('network.hostConn', makeConnection('host'));
    initPlayerControls();
    const sync = document.getElementById('btn-sync')!;

    sync.click();
    expect(showToast).toHaveBeenCalledWith(t('toast.sync_not_ready'));

    vi.mocked(showToast).mockClear();
    retryGuestYouTubeLoad.mockReturnValueOnce(true);
    sync.click();
    expect(retryGuestYouTubeLoad).toHaveBeenCalledTimes(2);
    expect(showToast).not.toHaveBeenCalled();
  });

  it('removes the stop-sharing label when PRO system-audio ownership moves away', () => {
    renderPlaybackControls();
    setState('room.context', {
      kind: 'pro',
      roomId: '000001',
      role: 'member',
      coordinatorId: null,
      epoch: 1,
      snapshotRevision: 1,
      capabilities: ['media.add', 'system-audio.publish'],
    });
    setPlaybackSystemAudioPlaying();
    proSystemAudio.view.phase = 'live';
    proSystemAudio.view.isLocalOwner = true;

    initPlayerControls();
    const mediaBtn = document.getElementById('btn-media-source');
    const actions = document.querySelector('.play-action-buttons');
    const sync = document.getElementById('btn-sync') as HTMLButtonElement;
    const mediaLabel = mediaBtn?.querySelector('.play-action-media-content .play-action-label');
    expect(actions?.getAttribute('data-sharing')).toBe('true');
    expect(sync.disabled).toBe(true);
    expect(
      mediaBtn?.querySelector('.play-action-stop-content .play-action-label')?.textContent,
    ).toBe(t('system_audio.stop'));
    expect(mediaBtn?.getAttribute('data-i18n-aria-label')).toBe('system_audio.stop');
    expect(mediaBtn?.getAttribute('aria-label')).toBe(t('system_audio.stop'));

    proSystemAudio.view.isLocalOwner = false;
    bus.emit('pro-system-audio:state-changed', { ...proSystemAudio.view }, null);

    expect(actions?.getAttribute('data-sharing')).toBe('false');
    expect(sync.disabled).toBe(false);
    expect(sync.hasAttribute('inert')).toBe(false);
    expect(mediaLabel?.getAttribute('data-i18n')).toBe('player.play_media_compact');
    expect(mediaBtn?.getAttribute('data-i18n-aria-label')).toBe('player.play_media');
    expect(mediaBtn?.getAttribute('aria-label')).toBe(t('player.play_media'));
  });

  it('merges only for the Standard sender, keeps the existing stop action, and restores on room exit', () => {
    renderPlaybackControls();
    setActiveStandardHost();
    initPlayerControls();
    const actions = document.querySelector('.play-action-buttons');
    const sync = document.getElementById('btn-sync') as HTMLButtonElement;
    const media = document.getElementById('btn-media-source') as HTMLButtonElement;
    const stop = vi.fn();
    bus.on('system-audio:stop', stop);
    sync.focus();
    bus.emit('ui:reveal-media-source', { focus: false });
    expect(media.classList.contains('attention-hint')).toBe(true);

    setPlaybackSystemAudioPlaying();

    expect(actions?.getAttribute('data-sharing')).toBe('true');
    expect(document.activeElement).toBe(media);
    expect(sync.disabled).toBe(true);
    expect(sync.getAttribute('aria-hidden')).toBe('true');
    expect(sync.querySelector('svg')).not.toBeNull();
    expect(media.classList.contains('attention-hint')).toBe(false);
    media.click();
    expect(stop).toHaveBeenCalledTimes(1);

    setState('network.appRole', 'idle');

    expect(actions?.getAttribute('data-sharing')).toBe('false');
    expect(sync.disabled).toBe(false);
    expect(sync.hasAttribute('aria-hidden')).toBe(false);
    expect(media.getAttribute('aria-label')).toBe(t('player.play_media'));
  });

  it('does not merge for a receiver or turn a disconnected Standard guest into a sender', () => {
    renderPlaybackControls();
    setState('network.appRole', 'guest');
    setState('network.hostConn', makeConnection('host-1'));
    setPlaybackSystemAudioPlaying();
    initPlayerControls();
    const actions = document.querySelector('.play-action-buttons');
    const sync = document.getElementById('btn-sync') as HTMLButtonElement;
    const media = document.getElementById('btn-media-source') as HTMLButtonElement;
    const stop = vi.fn();
    bus.on('system-audio:stop', stop);

    for (const connection of [makeConnection('host-1'), null]) {
      setState('network.hostConn', connection);
      expect(actions?.getAttribute('data-sharing')).toBe('false');
      expect(sync.disabled).toBe(false);
      expect(sync.getAttribute('aria-disabled')).toBe('true');
      expect(media.getAttribute('aria-disabled')).toBe('true');
      sync.click();
      expect(showToast).toHaveBeenLastCalledWith(t('toast.sync_not_in_system_audio'));
      media.click();
    }
    expect(stop).not.toHaveBeenCalled();
  });

  it('tells a guest what blocks each media button while the host shares', () => {
    renderPlaybackControls();
    document.body.insertAdjacentHTML('beforeend', '<button id="btn-add-media"></button>');
    setState('network.appRole', 'guest');
    setState('network.hostConn', makeConnection('host-1'));
    setPlaybackSystemAudioPlaying();
    initPlayerControls();

    // The share blocks Media for everybody; Add media waits for a permission.
    expect(document.getElementById('btn-media-source')!.title).toBe(t('system_audio.sharing'));
    expect(document.getElementById('btn-add-media')!.title).toBe(
      roomCapabilityFeedbackTip('media.add'),
    );

    document.getElementById('btn-media-source')!.click();
    expect(showToast).toHaveBeenCalledExactlyOnceWith(t('system_audio.host_active'));
  });

  it('names the side of the share this device is on in the playlist note', () => {
    document.body.innerHTML = `
      <div id="system-audio-playlist-note"><span data-i18n="system_audio.sharing"></span></div>`;
    const label = document.querySelector('#system-audio-playlist-note span')!;
    const meta = (name: string): TrackMeta => ({
      type: 'file',
      name,
      title: name,
      videoId: null,
      playlistId: null,
    });
    initPlayerControls();

    for (const [name, key] of [
      ['system-audio-receiving', 'system_audio.receiving'],
      ['system-audio', 'system_audio.sharing'],
      ['system-audio-receiving', 'system_audio.receiving'],
    ] as const) {
      setState('player.currentTrackMeta', meta(name));
      expect(label.textContent).toBe(t(key));
      expect(label.getAttribute('data-i18n')).toBe(key);
    }
  });

  function setSharingSender(roomKind: 'standard' | 'pro'): void {
    if (roomKind === 'standard') {
      setActiveStandardHost();
      return;
    }
    setState('room.context', {
      kind: 'pro',
      roomId: '000001',
      role: 'member',
      coordinatorId: null,
      epoch: 1,
      snapshotRevision: 1,
      capabilities: ['media.add', 'system-audio.publish'],
    });
    Object.assign(proSystemAudio.view, {
      phase: 'live',
      isLocalOwner: true,
      canStop: true,
    });
  }

  function expectSharingActionState(sharing: boolean): void {
    const actions = document.querySelector('.play-action-buttons')!;
    const sync = document.getElementById('btn-sync') as HTMLButtonElement;
    const media = document.getElementById('btn-media-source') as HTMLButtonElement;
    expect(actions.getAttribute('data-sharing')).toBe(String(sharing));
    expect(sync.disabled).toBe(sharing);
    expect(sync.hasAttribute('inert')).toBe(sharing);
    expect(sync.getAttribute('aria-hidden')).toBe(sharing ? 'true' : null);
    expect(media.getAttribute('aria-label')).toBe(
      t(sharing ? 'system_audio.stop' : 'player.play_media'),
    );
    expect(media.getAttribute('data-i18n-aria-label')).toBe(
      sharing ? 'system_audio.stop' : 'player.play_media',
    );
    if (sharing) expect(media.getAttribute('aria-disabled')).toBe('false');
  }

  it.each(['standard', 'pro'] as const)(
    'keeps %s sender semantics, focus and stop clicks when the optional motion factory throws',
    (roomKind) => {
      renderPlaybackControls();
      setSharingSender(roomKind);
      const create = vi.fn<typeof createSharingActionMotion>(() => {
        throw new Error('Optional sharing motion could not initialize');
      });
      registerSharingActionMotion(create);
      expect(() => initPlayerControls()).not.toThrow();
      expect(create).toHaveBeenCalled();
      const sync = document.getElementById('btn-sync') as HTMLButtonElement;
      const media = document.getElementById('btn-media-source') as HTMLButtonElement;
      const stop = vi.fn();
      bus.on('system-audio:stop', stop);
      sync.focus();

      expect(() => setPlaybackSystemAudioPlaying()).not.toThrow();

      expectSharingActionState(true);
      expect(document.activeElement).toBe(media);
      sync.click();
      expect(showToast).not.toHaveBeenCalled();
      media.click();
      expect(stop).toHaveBeenCalledTimes(1);

      // Rebinding while still sharing must not capture the hidden/disabled
      // Sync state as its restoration baseline or duplicate the Stop handler.
      expect(() => initPlayerControls()).not.toThrow();
      expectSharingActionState(true);
      media.click();
      expect(stop).toHaveBeenCalledTimes(2);
      setPlaybackIdle();
      expectSharingActionState(false);
      sync.focus();
      expect(document.activeElement).toBe(sync);
    },
  );

  it.each(['standard', 'pro'] as const)(
    'keeps %s ownership and receiver controls correct when optional motion update throws',
    (roomKind) => {
      renderPlaybackControls();
      setSharingSender(roomKind);
      const update = vi.fn((sharing: boolean) => {
        if (sharing) throw new Error('Optional sharing motion failed during merge');
      });
      registerSharingActionMotion(() => ({ update }));
      initPlayerControls();
      expect(update).toHaveBeenCalledWith(false);
      const sync = document.getElementById('btn-sync') as HTMLButtonElement;
      const media = document.getElementById('btn-media-source') as HTMLButtonElement;
      const stop = vi.fn();
      bus.on('system-audio:stop', stop);
      sync.focus();

      expect(() => setPlaybackSystemAudioPlaying()).not.toThrow();

      expect(update).toHaveBeenCalledWith(true);
      expectSharingActionState(true);
      expect(document.activeElement).toBe(media);
      media.click();
      expect(stop).toHaveBeenCalledTimes(1);

      if (roomKind === 'standard') {
        setState('network.appRole', 'guest');
        setState('network.hostConn', makeConnection('host-1'));
      } else {
        proSystemAudio.view.isLocalOwner = false;
        proSystemAudio.view.canStop = false;
        bus.emit('pro-system-audio:state-changed', { ...proSystemAudio.view }, null);
      }

      expectSharingActionState(false);
      expect(media.getAttribute('aria-disabled')).toBe('true');
      expect(sync.getAttribute('aria-disabled')).toBe('true');
      sync.click();
      expect(showToast).toHaveBeenLastCalledWith(t('toast.sync_not_in_system_audio'));
      media.click();
      expect(stop).toHaveBeenCalledTimes(1);
      // Reinitialization must retain the receiver authority boundary too.
      initPlayerControls();
      expectSharingActionState(false);
      media.click();
      expect(stop).toHaveBeenCalledTimes(1);
    },
  );

  it('refreshes the full stop copy without destroying either content layer or restarting the morph', async () => {
    renderPlaybackControls();
    setActiveStandardHost();
    setPlaybackSystemAudioPlaying();
    initPlayerControls();
    const media = document.getElementById('btn-media-source')!;
    const stopLabel = media.querySelector('.play-action-stop-content .play-action-label')!;
    const mediaLabel = media.querySelector('.play-action-media-content .play-action-label')!;
    const previousLanguage = getResolvedLanguage();
    try {
      await setLanguageMode('ko');
      bus.emit('i18n:changed', 'ko');
      expect(stopLabel.textContent).toBe(t('system_audio.stop'));
      expect(mediaLabel.textContent).toBe(t('player.play_media_compact'));
      expect(media.getAttribute('aria-label')).toBe(t('system_audio.stop'));
      expect(media.querySelectorAll('svg')).toHaveLength(2);
      expect(document.querySelector('.play-action-buttons')?.hasAttribute('data-morphing')).toBe(
        false,
      );
    } finally {
      await setLanguageMode(previousLanguage);
    }
  });

  it('uses playback mode for YouTube play-state events', () => {
    renderPlaybackControls();
    setState('playback.mode', 'youtube');
    setState('playback.activity', 'playing');

    initPlayerControls();

    const icon = document.querySelector('#play-btn path');
    expect(icon?.getAttribute('d')).toBe('M8 5v14l11-7z');

    bus.emit('ui:update-play-state', true);
    expect(icon?.getAttribute('d')).toBe('M6 19h4V5H6v14zm8-14v14h4V5h-4z');
  });

  it('blocks only the YouTube frame for the complete sync-loading lifecycle', () => {
    renderPlaybackControls();
    setState('playback.mode', 'youtube');
    initPlayerControls();

    expectYouTubeSyncOverlay(false);
    bus.emit('youtube:sync-loading', true, 'rendezvous');
    expectYouTubeSyncOverlay(true);

    bus.emit('youtube:sync-loading', false);
    expectYouTubeSyncOverlay(false);
  });

  it('keeps the shield while any independently owned YouTube sync remains pending', () => {
    renderPlaybackControls();
    setState('playback.mode', 'youtube');
    initPlayerControls();

    bus.emit('youtube:sync-loading', true, 'rendezvous');
    bus.emit('youtube:sync-loading', true, 'clock-action');
    expectYouTubeSyncOverlay(true);

    bus.emit('youtube:sync-loading', false, 'rendezvous');
    expectYouTubeSyncOverlay(true);

    bus.emit('youtube:sync-loading', false, 'clock-action');
    expectYouTubeSyncOverlay(false);
  });

  it('shows the start that waits after a track as loading, not as stopped', () => {
    renderPlaybackControls();
    setState('playback.mode', 'file');
    setState('playback.activity', 'paused');
    initPlayerControls();
    const button = document.getElementById('play-btn');

    waitForEndedAdvance('ended-advance-next', () => {}, 500);
    bus.emit('player:ended-advance-changed');
    expect(button?.classList).toContain('is-loading');

    cancelEndedAdvance();
    expect(button?.classList).not.toContain('is-loading');

    // The playlist ends with an empty player.
    setState('playback.mode', null);
    waitForEndedAdvance('ended-advance-next', () => {}, 500);
    bus.emit('player:ended-advance-changed');
    expect(button?.classList).not.toContain('is-loading');
    cancelEndedAdvance();
  });

  it('never exposes the YouTube shield for non-YouTube loading', () => {
    renderPlaybackControls();
    setState('playback.mode', 'file');
    setState('playback.lifecycle', PLAYBACK_STATE.DECODING);
    initPlayerControls();

    expect(document.getElementById('play-btn')?.classList).toContain('is-loading');
    expectYouTubeSyncOverlay(false);

    bus.emit('youtube:sync-loading', true, 'rendezvous');
    expectYouTubeSyncOverlay(false);
  });

  it('removes the shield on mode exit even while a PRO transition remains pending', () => {
    renderPlaybackControls();
    setState('playback.mode', 'youtube');
    initPlayerControls();

    bus.emit('pro-playback:transition-loading', true);
    expectYouTubeSyncOverlay(true);

    setState('playback.mode', 'file');
    expect(document.getElementById('play-btn')?.classList).toContain('is-loading');
    expectYouTubeSyncOverlay(false);
  });

  it('clears a stale shield when player controls are re-initialized', () => {
    renderPlaybackControls();
    setState('playback.mode', 'youtube');
    initPlayerControls();
    bus.emit('youtube:sync-loading', true, 'rendezvous');
    expectYouTubeSyncOverlay(true);

    initPlayerControls();
    expect(document.getElementById('play-btn')?.classList).not.toContain('is-loading');
    expectYouTubeSyncOverlay(false);
  });

  it('replaces DOM listeners when re-initialized on the same controls', () => {
    renderPlaybackControls();
    const previousTrack = vi.fn();
    const togglePlay = vi.fn();
    const nextTrack = vi.fn();
    bus.on('playlist:prev-track', previousTrack);
    bus.on('player:toggle-play', togglePlay);
    bus.on('playlist:next-track', nextTrack);

    initPlayerControls();
    initPlayerControls();

    document.getElementById('btn-prev')?.click();
    document.getElementById('play-btn')?.click();
    document.getElementById('btn-next')?.click();

    expect(previousTrack).toHaveBeenCalledTimes(1);
    expect(togglePlay).toHaveBeenCalledTimes(1);
    expect(nextTrack).toHaveBeenCalledTimes(1);
  });

  it('acts on what the play button shows, not on the room state behind it', () => {
    renderPlaybackControls();
    setState('playback.mode', 'youtube');
    setState('playback.activity', 'playing');
    initPlayerControls();
    const toggle = vi.spyOn(fileTransport, 'togglePlay').mockImplementation(() => undefined);
    const icon = document.querySelector('#play-btn path');

    // The room plays but this iframe does not: the button shows Play.
    bus.emit('ui:update-play-state', false);
    expect(icon?.getAttribute('d')).toBe('M8 5v14l11-7z');
    document.getElementById('play-btn')?.click();
    expect(toggle).toHaveBeenLastCalledWith({ displayedPlaying: false });

    bus.emit('ui:update-play-state', true);
    expect(icon?.getAttribute('d')).toBe('M6 19h4V5H6v14zm8-14v14h4V5h-4z');
    document.getElementById('play-btn')?.click();
    expect(toggle).toHaveBeenLastCalledWith({ displayedPlaying: true });
  });

  it('reads any press as Pause while a shared YouTube start is prepared', () => {
    renderPlaybackControls();
    setActiveStandardHost();
    setState('playback.mode', 'youtube');
    setState('playback.activity', 'paused');
    initPlayerControls();
    const toggle = vi.spyOn(fileTransport, 'togglePlay').mockImplementation(() => undefined);

    zeroStartFacade.inFlight = true;
    bus.emit('player:toggle-play');
    expect(toggle).toHaveBeenLastCalledWith({ displayedPlaying: true });

    zeroStartFacade.inFlight = false;
    bus.emit('player:toggle-play');
    expect(toggle).toHaveBeenLastCalledWith({ displayedPlaying: false });
  });

  it('shows loading on the play button, not over the video, while this YouTube player loads', () => {
    renderPlaybackControls();
    setActiveStandardHost();
    setState('playback.mode', 'youtube');
    initPlayerControls();
    const button = document.getElementById('play-btn')!;
    try {
      setYtLoadInProgress(true);
      expect(button.classList).toContain('is-loading');
      expect(button.getAttribute('aria-busy')).toBe('true');
      expectYouTubeSyncOverlay(false);
    } finally {
      setYtLoadInProgress(false);
    }
    expect(button.classList).not.toContain('is-loading');
    expect(button.getAttribute('aria-busy')).toBe('false');
  });

  it.each(['btn-prev', 'play-btn', 'btn-next'])(
    'ignores the repeats of a held Enter on %s',
    (id) => {
      renderPlaybackControls();
      initPlayerControls();
      const button = document.getElementById(id)!;
      // A browser clicks a focused button for every Enter keydown left uncancelled.
      const press = (key: string, repeat: boolean) =>
        button.dispatchEvent(new KeyboardEvent('keydown', { key, repeat, cancelable: true }));
      expect(press('Enter', false)).toBe(true);
      expect(press('Enter', true)).toBe(false);
      expect(press('Tab', true)).toBe(true);
    },
  );

  it('keeps a keyboard toggle inert while a PRO endpoint shows its loading spinner', () => {
    renderPlaybackControls();
    setState('room.context', {
      kind: 'pro',
      roomId: '000001',
      role: 'member',
      coordinatorId: null,
      epoch: 1,
      snapshotRevision: 1,
      capabilities: ['playback.control'],
    });
    setState('playback.mode', 'youtube');
    initPlayerControls();
    const toggle = vi.spyOn(fileTransport, 'togglePlay').mockImplementation(() => undefined);

    bus.emit('pro-playback:transition-loading', true);
    expect(document.getElementById('play-btn')?.classList).toContain('is-loading');
    bus.emit('player:toggle-play');
    expect(toggle).not.toHaveBeenCalled();

    bus.emit('pro-playback:transition-loading', false);
    bus.emit('player:toggle-play');
    expect(toggle).toHaveBeenCalledTimes(1);

    // This device's own Play brings it back to a room that already plays.
    toggle.mockClear();
    bus.emit('pro-playback:ui-control-pending', {
      token: 1,
      kind: 'play',
      queueItemId: null,
      targetSeconds: 0,
      wasPlaying: false,
    });
    bus.emit('pro-playback:transition-loading', true, true);
    expect(document.getElementById('play-btn')?.hasAttribute('data-takes-press')).toBe(false);
    bus.emit('player:toggle-play');
    expect(toggle).not.toHaveBeenCalled();
  });

  it('keeps Pause while this device goes back to what its PRO room plays', async () => {
    renderPlaybackControls();
    setState('room.context', {
      kind: 'pro',
      roomId: '000001',
      role: 'member',
      coordinatorId: null,
      epoch: 1,
      snapshotRevision: 1,
      capabilities: ['playback.control'],
    });
    setState('playlist.items', [LISTED_TRACK]);
    setState('playlist.currentQueueItemId', PLAY_QUEUE_ITEM_ID);
    setState('playback.mode', 'file');
    setState('playback.activity', 'playing');
    initPlayerControls();
    const toggle = vi.spyOn(fileTransport, 'togglePlay').mockImplementation(() => undefined);
    const button = document.getElementById('play-btn')!;
    const showsPause = () => button.getAttribute('data-i18n-aria-label') === 'common.pause';

    bus.emit('pro-playback:transition-loading', true, true);
    // The file stops here while the room plays on.
    setState('playback.activity', 'pending');
    expect(button.classList).toContain('is-loading');
    expect(button.hasAttribute('data-takes-press')).toBe(true);
    expect(showsPause()).toBe(true);
    button.click();
    expect(toggle).toHaveBeenLastCalledWith({ displayedPlaying: true });
    bus.emit('pro-playback:transition-loading', false, false);
    expect(button.hasAttribute('data-takes-press')).toBe(false);

    // It could not go back: the button says that this device is silent.
    setState('playback.activity', 'playing');
    bus.emit('pro-playback:transition-loading', true, true);
    setState('playback.activity', 'paused');
    expect(showsPause()).toBe(true);
    bus.emit('pro-playback:transition-loading', false, false);
    expect(showsPause()).toBe(false);

    // A start that the whole room waits for takes over.
    toggle.mockClear();
    bus.emit('pro-playback:transition-loading', true, true);
    bus.emit('pro-playback:transition-loading', true, false);
    expect(button.hasAttribute('data-takes-press')).toBe(false);
    button.click();
    expect(toggle).not.toHaveBeenCalled();
  });

  it('keeps taking presses until a realigned PRO file reaches its scheduled start', () => {
    const pending = vi.spyOn(fileTransport, 'isLocalFileStartPending').mockReturnValue(false);
    renderPlaybackControls();
    setState('playback.mode', 'file');
    setState('playback.activity', 'playing');
    initPlayerControls();
    const button = document.getElementById('play-btn')!;
    const refreshStart = (value: boolean) => {
      pending.mockReturnValue(value);
      bus.emit('player:output-preparing');
    };

    bus.emit('pro-playback:transition-loading', true, true);
    refreshStart(true);
    bus.emit('pro-playback:transition-loading', false, false);
    expect(button.classList).toContain('is-loading');
    expect(button.hasAttribute('data-takes-press')).toBe(true);
    refreshStart(false);
    expect(button.classList).not.toContain('is-loading');
    expect(button.hasAttribute('data-takes-press')).toBe(false);

    // A start that the whole room made keeps its own spinner closed.
    bus.emit('pro-playback:transition-loading', true, false);
    refreshStart(true);
    bus.emit('pro-playback:transition-loading', false, false);
    expect(button.classList).toContain('is-loading');
    expect(button.hasAttribute('data-takes-press')).toBe(false);
    pending.mockRestore();
  });

  it.each([false, true])(
    'blocks transport activation during system audio (pending: %s)',
    (pending) => {
      renderPlaybackControls();
      setActiveStandardHost();
      if (pending) {
        setState('network.appRole', 'guest');
        setState('network.hostConn', makeConnection('host-1'));
        setState('network.standardRoomCapabilities', ['playback.control']);
        setState('network.isOperator', true);
      }
      initPlayerControls();
      const commands = [vi.fn(), vi.fn(), vi.fn()];
      bus.on('playlist:prev-track', commands[0]!);
      bus.on('player:toggle-play', commands[1]!);
      bus.on('playlist:next-track', commands[2]!);

      claimPlaybackOwner('system-audio', {
        pending,
        currentTrackMeta: createSystemAudioTrackMeta(pending ? 'receiving' : 'sharing'),
      });
      // Media readiness and room authority refreshes must not unlock sharing.
      bus.emit('ui:play-btn-state', true);
      setState('network.isOperator', true);
      for (const id of ['btn-prev', 'play-btn', 'btn-next']) {
        const button = document.getElementById(id) as HTMLButtonElement;
        expect(button.disabled).toBe(true);
        expect(button.getAttribute('aria-disabled')).toBe('true');
        button.click();
        button.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      }
      for (const command of commands) expect(command).not.toHaveBeenCalled();

      setState('player.currentTrackMeta', null);
      setState('playback.mode', 'file');
      for (const id of ['btn-prev', 'play-btn', 'btn-next']) {
        const button = document.getElementById(id) as HTMLButtonElement;
        expect(button.disabled).toBe(false);
        expect(button.getAttribute('aria-disabled')).toBe('false');
        button.click();
      }
      for (const command of commands) expect(command).toHaveBeenCalledTimes(1);
    },
  );

  it('keeps explicit Standard pause unavailable while the YouTube owner ignores toggles', () => {
    renderPlaybackControls();
    setState('network.appRole', 'host');
    setPlaybackYouTubePlaying();
    initPlayerControls();
    bus.emit('ui:play-btn-state', true);
    const requested = vi.fn();
    bus.on('youtube:toggle-play', requested);
    setYtLoadInProgress(true);
    try {
      expect(isPlaybackControlReady()).toBe(false);
      expect(requestControlledPlayback(false)).toBe('unavailable');
      expect(requested).not.toHaveBeenCalled();
    } finally {
      setYtLoadInProgress(false);
    }
    expect(isPlaybackControlReady()).toBe(true);
  });

  it('cancels a shared YouTube start that is under way with a pause command', () => {
    renderPlaybackControls();
    setState('network.appRole', 'host');
    setState('playlist.currentQueueItemId', PLAY_QUEUE_ITEM_ID);
    setPlaybackYouTubePaused();
    initPlayerControls();
    const requested = vi.fn();
    bus.on('youtube:toggle-play', requested);
    expect(requestControlledPlayback(false)).toBe('unchanged');
    expect(requested).not.toHaveBeenCalled();
    zeroStartFacade.inFlight = true;
    try {
      expect(requestControlledPlayback(false)).toBe('pending');
      expect(requested).toHaveBeenCalledExactlyOnceWith(false);
    } finally {
      zeroStartFacade.inFlight = false;
    }
  });

  it('holds the next track with a pause command after one ends, and says when it cannot', () => {
    renderPlaybackControls();
    setState('network.appRole', 'host');
    setState('playlist.items', [LISTED_TRACK]);
    setState('playlist.currentQueueItemId', PLAY_QUEUE_ITEM_ID);
    initPlayerControls();
    const toggle = vi.spyOn(fileTransport, 'togglePlay').mockImplementation(() => undefined);
    const start = vi.fn();
    waitForEndedAdvance('ended-advance-next', start, 60_000);
    expect(requestControlledPlayback(false)).toBe('pending');
    expect(isEndedAdvanceWaiting()).toBe(false);
    expect(requestControlledPlayback(false)).toBe('unchanged');
    expect(start).not.toHaveBeenCalled();

    // An administrator's host knows the next track, and here it answers nothing.
    const hold = vi.spyOn(fileTransport, 'holdUpcomingFileStart').mockReturnValue(false);
    expect(requestControlledPlayback(false)).toBe('unavailable');
    expect(toggle).not.toHaveBeenCalled();
    hold.mockRestore();
    toggle.mockRestore();
  });

  it('locks an existing system-audio receiver and preserves guest feedback after sharing', () => {
    renderPlaybackControls();
    setState('network.appRole', 'guest');
    setState('network.hostConn', makeConnection('host-1'));
    claimPlaybackOwner('system-audio', {
      pending: true,
      currentTrackMeta: createSystemAudioTrackMeta('receiving'),
    });
    initPlayerControls();
    bus.emit('ui:play-btn-state', true);
    for (const receiving of [false, true, false]) {
      setSystemAudioReceiving(receiving);
      for (const id of ['btn-prev', 'play-btn', 'btn-next']) {
        const button = document.getElementById(id) as HTMLButtonElement;
        expect(button.disabled).toBe(true);
        expect(button.getAttribute('aria-disabled')).toBe('true');
      }
    }

    setState('player.currentTrackMeta', null);
    setState('playback.mode', null);
    for (const id of ['btn-prev', 'play-btn', 'btn-next']) {
      const button = document.getElementById(id) as HTMLButtonElement;
      expect(button.disabled).toBe(false);
      // Keep permission feedback reachable instead of silencing its handler.
      expect(button.getAttribute('aria-disabled')).toBe('true');
    }
  });

  it('shows the shield for pending PRO YouTube play and playing-seek controls', () => {
    renderPlaybackControls();
    setState('playback.mode', 'youtube');
    initPlayerControls();

    bus.emit('pro-playback:ui-control-pending', {
      token: 30,
      kind: 'play',
      queueItemId: PLAY_QUEUE_ITEM_ID,
      targetSeconds: 12,
      wasPlaying: false,
    });
    expectYouTubeSyncOverlay(true);

    bus.emit('pro-playback:ui-control-settled', {
      token: 30,
      kind: 'play',
      queueItemId: PLAY_QUEUE_ITEM_ID,
      status: 'applied',
      positionSeconds: 12,
    });
    expectYouTubeSyncOverlay(false);

    bus.emit('pro-playback:ui-control-pending', {
      token: 31,
      kind: 'seek',
      queueItemId: PLAY_QUEUE_ITEM_ID,
      targetSeconds: 30,
      wasPlaying: true,
    });
    expectYouTubeSyncOverlay(true);

    bus.emit('pro-playback:ui-control-settled', {
      token: 31,
      kind: 'seek',
      queueItemId: PLAY_QUEUE_ITEM_ID,
      status: 'applied',
      positionSeconds: 30,
    });
    expectYouTubeSyncOverlay(false);
  });

  it('refreshes pending standard labels when the first plain-member projection changes no flags', () => {
    renderPlaybackControls();
    const host = makeConnection('host');
    setState('network.appRole', 'guest');
    setState('network.hostConn', host);
    initPlayerControls();
    const play = document.getElementById('play-btn')!;
    const media = document.getElementById('btn-media-source')!;
    // Hints are one phrase; the toast keeps its retry sentence for a tap.
    expect(play.title).toBe(t('player.playback_control_checking_tip'));
    expect(media.title).toBe(t('player.media_management_checking_tip'));

    markStandardRoomAuthorityConfirmed(host);
    setState('network.standardRoomCapabilities', null);
    setState('network.isOperator', false);
    bus.emit('network:role-badge-update');

    expect(play.title).toBe(t('player.playback_control_required_tip'));
    expect(media.title).toBe(t('player.media_management_required_tip'));
    expect(play.getAttribute('aria-disabled')).toBe('true');
  });

  it.each([
    { iphone: true, youtube: true, percent: 25, notice: 'common.youtube_device_volume' as const },
    { iphone: true, youtube: true, percent: 0, notice: 'common.volume_percent' as const },
    { iphone: true, youtube: false, percent: 25, notice: 'common.volume_percent' as const },
    { iphone: false, youtube: true, percent: 25, notice: 'common.volume_percent' as const },
  ])(
    'names what a volume of $percent % does (iPhone $iphone, YouTube $youtube)',
    ({ iphone, youtube, percent, notice }) => {
      platform.iphone = iphone;
      setActiveStandardHost();
      if (youtube) setPlaybackYouTubePlaying();
      else setState('playback.mode', 'file');
      const setVolume = vi.fn();
      bus.on('audio:set-volume', setVolume);

      commitControlVolume(percent);

      expect(setVolume).toHaveBeenCalledWith(percent / 100);
      expect(showToast).toHaveBeenCalledExactlyOnceWith(
        notice === 'common.volume_percent' ? t(notice, { val: percent }) : t(notice),
      );
    },
  );

  it('refreshes the repeat, shuffle and volume reasons when the pending answer arrives', () => {
    document.body.innerHTML = `
      <button id="btn-repeat" aria-label="Repeat"></button>
      <button id="btn-shuffle" aria-label="Shuffle"></button>
      <div id="volume-control-group" role="group">
        <span id="volume-control-group-reason" hidden></span>
        <button id="vol-icon-btn" aria-label="Mute"></button>
        <input type="range" id="volume-slider" min="0" max="100" value="100" />
      </div>
    `;
    const host = makeConnection('host');
    setState('setup.sessionStarted', true);
    setState('network.appRole', 'guest');
    setState('network.hostConn', host);
    setState('audio.settingsSyncEnabled', true);
    initPlayerControls();
    const queueButtons = ['btn-repeat', 'btn-shuffle'].map((id) => document.getElementById(id)!);
    const volume = document.getElementById('volume-control-group')!;
    const reason = document.getElementById('volume-control-group-reason')!;
    for (const button of queueButtons) {
      expect(button.title).toBe(t('player.media_management_checking_tip'));
    }
    expect(volume.title).toBe(t('player.admin_permission_checking_tip'));
    expect(reason.textContent).toBe(t('player.admin_permission_checking_tip'));

    // A plain-member answer changes no capability flag; only the role
    // projection tells the labels that the check is over.
    markStandardRoomAuthorityConfirmed(host);
    bus.emit('network:role-badge-update');

    for (const button of queueButtons) {
      expect(button.title).toBe(t('player.media_management_required_tip'));
      expect(button.getAttribute('aria-disabled')).toBe('true');
    }
    expect(volume.title).toBe(t('player.volume_locked_tip'));
    expect(reason.textContent).toBe(t('player.volume_locked_tip'));
  });

  it('keeps PRO actions blocked with checking labels until the account answer is accepted', () => {
    renderPlaybackControls();
    const context = {
      kind: 'pro' as const,
      roomId: '000001',
      role: 'member' as const,
      coordinatorId: null,
      epoch: 1,
      snapshotRevision: 1,
      capabilities: ['playback.control' as const, 'media.add' as const],
    };
    setRoomContext(context, 'pending');
    initPlayerControls();
    setState('playlist.items', [LISTED_TRACK]);
    const play = document.getElementById('play-btn')!;
    const media = document.getElementById('btn-media-source')!;
    expect(play.getAttribute('aria-disabled')).toBe('true');
    expect(play.title).toBe(t('player.playback_control_checking_tip'));
    expect(media.title).toBe(t('player.media_management_checking_tip'));
    media.click();
    expect(showToast).toHaveBeenCalledWith(t('toast.media_management_checking'));

    setRoomContext({ ...context, capabilities: [] });
    expect(play.title).toBe(t('player.playback_control_required_tip'));
    expect(media.title).toBe(t('player.media_management_required_tip'));
    expect(play.getAttribute('aria-disabled')).toBe('true');

    setRoomContext(context);
    expect(play.getAttribute('aria-disabled')).toBe('false');
    expect(play.hasAttribute('title')).toBe(false);
    expect(media.hasAttribute('title')).toBe(false);
  });

  it('dims Play by the playlist, not by the last load signal, for host and operator alike', () => {
    renderPlaybackControls();
    setState('network.appRole', 'guest');
    setState('network.hostConn', makeConnection('host-1'));
    setState('network.isOperator', true);
    setState('network.standardRoomCapabilities', ['playback.control']);
    initPlayerControls();
    const play = document.getElementById('play-btn')!;

    // An operator grant in an empty room gives nothing to play.
    bus.emit('ui:play-btn-state', true);
    expect(play.getAttribute('aria-disabled')).toBe('true');
    expect(isPlaybackControlReady()).toBe(false);

    // Tracks listed after a playlist change, a share or somebody else's add.
    setState('playlist.items', [LISTED_TRACK]);
    bus.emit('ui:play-btn-state', false);
    expect(play.getAttribute('aria-disabled')).toBe('false');
    expect(isPlaybackControlReady()).toBe(true);

    setState('playlist.items', []);
    expect(play.getAttribute('aria-disabled')).toBe('true');
  });

  it('updates a ready PRO play button immediately when playback authority is revoked or granted', () => {
    renderPlaybackControls();
    const context = {
      kind: 'pro' as const,
      roomId: '000001',
      role: 'member' as const,
      coordinatorId: null,
      epoch: 1,
      snapshotRevision: 1,
      capabilities: ['playback.control' as const],
    };
    setState('room.context', context);
    initPlayerControls();
    const playBtn = document.getElementById('play-btn');

    setState('playlist.items', [LISTED_TRACK]);
    expect(playBtn?.getAttribute('aria-disabled')).toBe('false');

    setState('room.context', { ...context, snapshotRevision: 2, capabilities: [] });
    expect(playBtn?.getAttribute('aria-disabled')).toBe('true');

    setState('room.context', { ...context, snapshotRevision: 3 });
    expect(playBtn?.getAttribute('aria-disabled')).toBe('false');
  });

  it('projects granular standard-room playback authority onto every transport control', () => {
    renderPlaybackControls();
    setState('network.appRole', 'guest');
    setState('network.hostConn', makeConnection('host-1'));
    setState('network.isOperator', true);
    setState('network.standardRoomCapabilities', ['media.add', 'queue.mutate']);
    initPlayerControls();
    setState('playlist.items', [LISTED_TRACK]);

    for (const id of ['btn-prev', 'play-btn', 'btn-next']) {
      expect(document.getElementById(id)?.getAttribute('aria-disabled')).toBe('true');
    }

    setState('network.standardRoomCapabilities', ['media.add', 'queue.mutate', 'playback.control']);
    for (const id of ['btn-prev', 'play-btn', 'btn-next']) {
      expect(document.getElementById(id)?.getAttribute('aria-disabled')).toBe('false');
    }
  });

  it('keeps the physical standard-room host transport enabled through sibling authority churn', () => {
    renderPlaybackControls();
    setActiveStandardHost();
    setState('network.hostConn', null);
    setState('playback.mode', 'youtube');
    setState('playback.activity', 'playing');
    initPlayerControls();
    bus.emit('ui:play-btn-state', true);

    const expectHostTransportEnabled = () => {
      expect(getState('network.appRole')).toBe('host');
      expect(getState('network.hostConn')).toBeNull();
      for (const id of ['btn-prev', 'play-btn', 'btn-next']) {
        const button = document.getElementById(id);
        expect(button?.getAttribute('aria-disabled')).toBe('false');
        expect(button?.hasAttribute('title')).toBe(false);
      }
    };

    expectHostTransportEnabled();

    // These are the guest-side projections used by another authenticated
    // device of the host account. They must never demote the physical host.
    setState('network.standardRoomCapabilities', [...STANDARD_ROOM_OWNER_PRODUCT_CAPABILITIES]);
    expectHostTransportEnabled();
    setState('network.isOperator', true);
    expectHostTransportEnabled();
    setState('network.standardRoomCapabilities', null);
    expectHostTransportEnabled();
    setState('network.isOperator', false);
    expectHostTransportEnabled();
  });

  it.each([PLAYBACK_STATE.DOWNLOADING, PLAYBACK_STATE.AWAITING_PRELOAD, PLAYBACK_STATE.DECODING])(
    'shows the loading play button while a local file is preparing (%s)',
    (lifecycle) => {
      renderPlaybackControls();
      setState('playback.lifecycle', lifecycle);

      initPlayerControls();

      const playBtn = document.getElementById('play-btn');
      expect(playBtn?.classList.contains('is-loading')).toBe(true);
      expect(playBtn?.getAttribute('aria-busy')).toBe('true');

      setState('playback.lifecycle', PLAYBACK_STATE.READY);

      expect(playBtn?.classList.contains('is-loading')).toBe(false);
      expect(playBtn?.getAttribute('aria-busy')).toBe('false');
    },
  );

  it('keeps the existing play and playlist loading projection through the scheduled source lead', () => {
    vi.useFakeTimers();
    const pending = vi.spyOn(fileTransport, 'isLocalFileStartPending').mockReturnValue(true);
    const deadline = vi
      .spyOn(fileTransport, 'getLocalFilePendingStartDeadlineMs')
      .mockReturnValue(performance.now() + 200);
    const context = vi
      .spyOn(audioContext, 'getExistingAudioContext')
      .mockReturnValue(
        Object.assign(new EventTarget(), { state: 'running', currentTime: 0 }) as AudioContext,
      );
    try {
      renderPlaybackControls();
      setState('playback.mode', 'file');
      setState('playback.activity', 'playing');
      setState('playback.lifecycle', PLAYBACK_STATE.PLAYING);
      const loadingStates: boolean[] = [];
      bus.on('ui:play-loading-state', (loading) => loadingStates.push(loading));
      initPlayerControls();
      const button = document.getElementById('play-btn')!;
      expect(button.classList).toContain('is-loading');
      expect(button.getAttribute('aria-busy')).toBe('true');
      expect(loadingStates.at(-1)).toBe(true);
      vi.advanceTimersByTime(199);
      expect(button.classList).toContain('is-loading');

      pending.mockReturnValue(false);
      vi.advanceTimersByTime(1);
      expect(button.classList).not.toContain('is-loading');
      expect(button.getAttribute('aria-busy')).toBe('false');
      expect(loadingStates.at(-1)).toBe(false);
    } finally {
      pending.mockRestore();
      deadline.mockRestore();
      context.mockRestore();
      vi.useRealTimers();
    }
  });

  it('shows system-audio receiver loading through initial connect and reconnect gaps', () => {
    renderPlaybackControls();
    claimPlaybackOwner('system-audio', {
      pending: true,
      currentTrackMeta: createSystemAudioTrackMeta('receiving'),
    });

    initPlayerControls();

    const playBtn = document.getElementById('play-btn');
    expect(playBtn?.classList.contains('is-loading')).toBe(true);
    expect(playBtn?.getAttribute('aria-busy')).toBe('true');

    setSystemAudioReceiving(true);
    expect(playBtn?.classList.contains('is-loading')).toBe(false);
    expect(playBtn?.getAttribute('aria-busy')).toBe('false');

    setSystemAudioReceiving(false);
    expect(playBtn?.classList.contains('is-loading')).toBe(true);
    expect(playBtn?.getAttribute('aria-busy')).toBe('true');
  });

  it('shows the loading play button while a PRO member awaits server selection', () => {
    renderPlaybackControls();
    setState('network.pendingTrackChangeQueueItemId', PLAY_QUEUE_ITEM_ID);

    initPlayerControls();

    const playBtn = document.getElementById('play-btn');
    expect(playBtn?.classList.contains('is-loading')).toBe(true);
    expect(playBtn?.getAttribute('aria-busy')).toBe('true');

    setState('network.pendingTrackChangeQueueItemId', null);

    expect(playBtn?.classList.contains('is-loading')).toBe(false);
    expect(playBtn?.getAttribute('aria-busy')).toBe('false');
  });

  it('shows the loading play button for every participant in a PRO rendezvous', () => {
    renderPlaybackControls();
    const loadingStates: boolean[] = [];
    bus.on('ui:play-loading-state', (loading) => loadingStates.push(loading));
    initPlayerControls();

    const playBtn = document.getElementById('play-btn');
    expect(loadingStates.at(-1)).toBe(false);
    bus.emit('pro-playback:transition-loading', true);

    expect(playBtn?.classList.contains('is-loading')).toBe(true);
    expect(playBtn?.getAttribute('aria-busy')).toBe('true');
    expect(loadingStates.at(-1)).toBe(true);

    bus.emit('pro-playback:transition-loading', false);

    expect(playBtn?.classList.contains('is-loading')).toBe(false);
    expect(playBtn?.getAttribute('aria-busy')).toBe('false');
    expect(loadingStates.at(-1)).toBe(false);
  });

  it('keeps the spinner after local selection intent yields to the shared PRO transition', () => {
    renderPlaybackControls();
    setState('network.pendingTrackChangeQueueItemId', PLAY_QUEUE_ITEM_ID);
    initPlayerControls();

    const playBtn = document.getElementById('play-btn');
    bus.emit('pro-playback:transition-loading', true);
    setState('network.pendingTrackChangeQueueItemId', null);

    expect(playBtn?.classList.contains('is-loading')).toBe(true);
    expect(playBtn?.getAttribute('aria-busy')).toBe('true');

    bus.emit('pro-playback:transition-loading', false);

    expect(playBtn?.classList.contains('is-loading')).toBe(false);
    expect(playBtn?.getAttribute('aria-busy')).toBe('false');
  });

  it('keeps the play spinner bound to the exact pending PRO play token', () => {
    renderPlaybackControls();
    initPlayerControls();
    const playBtn = document.getElementById('play-btn');

    bus.emit('pro-playback:ui-control-pending', {
      token: 10,
      kind: 'play',
      queueItemId: PLAY_QUEUE_ITEM_ID,
      targetSeconds: 12,
      wasPlaying: false,
    });
    expect(playBtn?.classList.contains('is-loading')).toBe(true);
    expect(playBtn?.getAttribute('aria-busy')).toBe('true');

    bus.emit('pro-playback:ui-control-settled', {
      token: 9,
      kind: 'play',
      queueItemId: PLAY_QUEUE_ITEM_ID,
      status: 'superseded',
    });
    expect(playBtn?.classList.contains('is-loading')).toBe(true);

    bus.emit('pro-playback:ui-control-settled', {
      token: 10,
      kind: 'play',
      queueItemId: PLAY_QUEUE_ITEM_ID,
      status: 'applied',
      positionSeconds: 12,
    });
    expect(playBtn?.classList.contains('is-loading')).toBe(false);
    expect(playBtn?.getAttribute('aria-busy')).toBe('false');
  });

  it('shows a spinner for a playing seek but makes a pending pause look immediate', () => {
    renderPlaybackControls();
    setState('playback.mode', 'file');
    setState('playback.activity', 'playing');
    initPlayerControls();
    const playBtn = document.getElementById('play-btn');
    const icon = playBtn?.querySelector('path');

    bus.emit('pro-playback:ui-control-pending', {
      token: 20,
      kind: 'seek',
      queueItemId: PLAY_QUEUE_ITEM_ID,
      targetSeconds: 30,
      wasPlaying: true,
    });
    expect(playBtn?.classList.contains('is-loading')).toBe(true);

    bus.emit('pro-playback:ui-control-settled', {
      token: 20,
      kind: 'seek',
      queueItemId: PLAY_QUEUE_ITEM_ID,
      status: 'applied',
      positionSeconds: 30,
    });
    bus.emit('pro-playback:ui-control-pending', {
      token: 21,
      kind: 'pause',
      queueItemId: PLAY_QUEUE_ITEM_ID,
      targetSeconds: 31,
      wasPlaying: true,
    });
    // A late engine state notification must not paint the pause icon back
    // over the participant-local pause projection.
    setState('playback.activity', 'paused');
    setState('playback.activity', 'playing');

    expect(playBtn?.classList.contains('is-loading')).toBe(false);
    expect(icon?.getAttribute('d')).toBe('M8 5v14l11-7z');

    bus.emit('pro-playback:ui-control-settled', {
      token: 21,
      kind: 'pause',
      queueItemId: PLAY_QUEUE_ITEM_ID,
      status: 'applied',
      positionSeconds: 31,
    });
  });
});

describe('initPlayerControls fullscreen fallback', () => {
  it('keeps the Full screen name and reports the state with aria-pressed', async () => {
    document.body.innerHTML = `
      <div class="video-wrapper">
        <button
          id="btn-fullscreen"
          aria-pressed="false"
          aria-label="Full screen"
          data-i18n-aria-label="player.fullscreen"
        ></button>
      </div>
    `;
    const wrapper = document.querySelector('.video-wrapper') as HTMLElement;
    const toggle = document.getElementById('btn-fullscreen') as HTMLButtonElement;
    let fullscreenElement: Element | null = null;
    Object.defineProperty(document, 'fullscreenElement', {
      configurable: true,
      get: () => fullscreenElement,
    });
    try {
      initPlayerControls();
      expect(toggle.getAttribute('aria-pressed')).toBe('false');

      fullscreenElement = wrapper;
      document.dispatchEvent(new Event('fullscreenchange'));
      expect(toggle.getAttribute('aria-pressed')).toBe('true');
      expect(toggle.getAttribute('aria-label')).toBe('Full screen');

      fullscreenElement = null;
      document.dispatchEvent(new Event('fullscreenchange'));
      expect(toggle.getAttribute('aria-pressed')).toBe('false');

      // The screensaver holds document fullscreen; the video does not fill
      // the screen, so the toggle is not pressed.
      fullscreenElement = document.documentElement;
      document.dispatchEvent(new Event('fullscreenchange'));
      expect(toggle.getAttribute('aria-pressed')).toBe('false');
      fullscreenElement = null;
      document.dispatchEvent(new Event('fullscreenchange'));

      // The iOS shell fills the screen without a fullscreen element.
      wrapper.classList.add('fake-fullscreen');
      await Promise.resolve();
      expect(toggle.getAttribute('aria-pressed')).toBe('true');
      wrapper.classList.remove('fake-fullscreen');
      await Promise.resolve();
      expect(toggle.getAttribute('aria-pressed')).toBe('false');
      expect(toggle.getAttribute('aria-label')).toBe('Full screen');
    } finally {
      Reflect.deleteProperty(document, 'fullscreenElement');
    }
  });

  it('does not enter fake fullscreen when a rejected native request settles after mode exit', async () => {
    document.body.innerHTML = `
      <div class="video-wrapper">
        <button id="btn-fullscreen"></button>
      </div>
    `;
    const wrapper = document.querySelector('.video-wrapper') as HTMLElement & {
      requestFullscreen: () => Promise<void>;
    };
    let rejectFullscreen!: (reason?: unknown) => void;
    wrapper.requestFullscreen = vi.fn(
      () =>
        new Promise<void>((_resolve, reject) => {
          rejectFullscreen = reject;
        }),
    );
    setState('playback.mode', 'youtube');
    initPlayerControls();

    document.getElementById('btn-fullscreen')?.click();
    setState('playback.mode', 'file');
    rejectFullscreen(new Error('request superseded'));
    await Promise.resolve();

    expect(wrapper.classList.contains('fake-fullscreen')).toBe(false);
    expect(document.body.classList.contains('has-fake-fullscreen')).toBe(false);
  });

  it('exits a native fullscreen request that resolves after YouTube mode has ended', async () => {
    document.body.innerHTML = `
      <div class="video-wrapper">
        <div id="youtube-player-container"></div>
        <button id="btn-fullscreen"></button>
      </div>
    `;
    const wrapper = document.querySelector('.video-wrapper') as HTMLElement & {
      requestFullscreen: () => Promise<void>;
    };
    let resolveFullscreen!: () => void;
    let activeFullscreenElement: Element | null = null;
    const exitFullscreen = vi.fn(() => Promise.resolve());
    wrapper.requestFullscreen = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveFullscreen = resolve;
        }),
    );
    Object.defineProperty(document, 'fullscreenElement', {
      configurable: true,
      get: () => activeFullscreenElement,
    });
    Object.defineProperty(document, 'exitFullscreen', {
      configurable: true,
      value: exitFullscreen,
    });
    setState('playback.mode', 'youtube');
    initPlayerControls();

    document.getElementById('btn-fullscreen')?.click();
    setState('playback.mode', 'file');
    activeFullscreenElement = wrapper;
    resolveFullscreen();
    await Promise.resolve();

    expect(exitFullscreen).toHaveBeenCalledOnce();
  });

  it('exits legacy WebKit fullscreen exposed only as webkitCurrentFullScreenElement [C8-I5]', () => {
    document.body.innerHTML = `
      <div class="video-wrapper">
        <div id="youtube-player-container"></div>
        <button id="btn-fullscreen"></button>
      </div>
    `;
    const wrapper = document.querySelector('.video-wrapper') as HTMLElement & {
      requestFullscreen: () => Promise<void>;
    };
    let legacyFullscreen: Element | null = wrapper;
    const request = vi.fn(() => Promise.resolve());
    wrapper.requestFullscreen = request;
    const cancel = vi.fn(() => {
      legacyFullscreen = null;
      document.dispatchEvent(new Event('webkitfullscreenchange'));
    });
    Object.defineProperty(document, 'webkitCurrentFullScreenElement', {
      configurable: true,
      get: () => legacyFullscreen,
    });
    Object.defineProperty(document, 'webkitCancelFullScreen', {
      configurable: true,
      value: cancel,
    });
    try {
      setState('playback.mode', 'youtube');
      initPlayerControls();

      document.getElementById('btn-fullscreen')?.click();

      // The toggle reads the same prefixed state as every other fullscreen
      // reader, so it leaves the legacy fullscreen instead of entering again.
      expect(cancel).toHaveBeenCalledOnce();
      expect(request).not.toHaveBeenCalled();
      expect(wrapper.classList.contains('fake-fullscreen')).toBe(false);
      expect(document.body.classList.contains('has-fake-fullscreen')).toBe(false);
    } finally {
      Reflect.deleteProperty(document, 'webkitCurrentFullScreenElement');
      Reflect.deleteProperty(document, 'webkitCancelFullScreen');
    }
  });
});

describe('initPlayerControls tab title marquee wiring', () => {
  it('hydrates metadata when a remote guest is already playing during UI initialization', () => {
    setState('network.hostConn', makeConnection('host-1'));
    setState('player.currentTrackMeta', {
      type: 'file',
      name: 'remote.flac',
      title: 'Remote orchestra',
    });
    setState('playback.mode', 'file');
    setState('playback.activity', 'playing');

    initPlayerControls();

    expect(document.title).toBe('Remote orchestra · MUSIXQUARE');
    expect(getManagedTimer('tab-title-marquee')).not.toBeNull();
  });

  it('starts the new title when remote metadata arrives after the playing state', () => {
    setState('network.hostConn', makeConnection('host-1'));
    setState('playback.mode', 'file');
    setState('playback.activity', 'playing');
    initPlayerControls();

    expect(document.title).toBe('MUSIXQUARE');
    expect(getManagedTimer('tab-title-marquee')).toBeNull();

    setState('player.currentTrackMeta', {
      type: 'file',
      name: 'late.wav',
      title: 'Late remote metadata',
    });

    expect(document.title).toBe('Late remote metadata · MUSIXQUARE');
    expect(getManagedTimer('tab-title-marquee')).not.toBeNull();
  });

  it('replaces the previous title when the next track arrives without an activity transition', () => {
    setState('playback.mode', 'file');
    setState('playback.activity', 'playing');
    setState('player.currentTrackMeta', {
      type: 'file',
      name: 'first.wav',
      title: 'First track',
    });
    initPlayerControls();

    setState('player.currentTrackMeta', {
      type: 'file',
      name: 'second.wav',
      title: 'Second track',
    });

    expect(document.title).toBe('Second track · MUSIXQUARE');
    expect(getManagedTimer('tab-title-marquee')).not.toBeNull();
  });

  it('updates a paused track title immediately instead of waiting for playback to change', () => {
    setState('playback.mode', 'file');
    setState('playback.activity', 'paused');
    setState('player.currentTrackMeta', {
      type: 'file',
      name: 'old.wav',
      title: 'Old title',
    });
    initPlayerControls();

    setState('player.currentTrackMeta', {
      type: 'file',
      name: 'new.wav',
      title: 'New paused title',
    });

    expect(document.title).toBe('New paused title · MUSIXQUARE');
    expect(getManagedTimer('tab-title-marquee')).toBeNull();
  });

  it('keeps confirmed YouTube marquee motion when the iframe state is unavailable on focus', () => {
    setState('playback.mode', 'youtube');
    setState('playback.activity', 'playing');
    setState('player.currentTrackMeta', {
      type: 'youtube',
      name: 'youtube-video',
      title: 'YouTube track',
      videoId: 'video-1',
      playlistId: null,
    });
    initPlayerControls();

    // The real iframe PLAYING event is authoritative even if getPlayerState()
    // is temporarily unavailable during the next page-lifecycle callback.
    bus.emit('ui:update-play-state', true);
    expect(getManagedTimer('tab-title-marquee')).not.toBeNull();

    window.dispatchEvent(new Event('focus'));

    expect(document.title).toBe('YouTube track · MUSIXQUARE');
    expect(getManagedTimer('tab-title-marquee')).not.toBeNull();
  });
});

describe('initPlayerControls track metadata subtitle', () => {
  function renderTrackMetadata(): HTMLElement {
    document.body.innerHTML = `
      <div id="track-title"></div>
      <div id="track-artist" data-i18n="player.select_file_hint">${t('player.select_file_hint')}</div>
    `;
    initPlayerControls();
    return document.getElementById('track-artist')!;
  }

  it('keeps the localized no-media hint across player panel refreshes', () => {
    const subtitle = renderTrackMetadata();
    const expectedHint = t('player.select_file_hint');

    expect(subtitle.textContent).toBe(expectedHint);

    bus.emit('ui:player-panel-visible');

    expect(subtitle.textContent).toBe(expectedHint);
    expect(subtitle.title).toBe(expectedHint);
  });

  it('asks to choose a file only from someone who may add media', () => {
    setState('network.appRole', 'guest');
    setState('network.hostConn', makeConnection('host-1'));
    const subtitle = renderTrackMetadata();
    expect(subtitle.textContent).toBe(t('player.wait_for_media_hint'));

    setState('network.isOperator', true);
    setState('network.standardRoomCapabilities', ['media.add']);
    expect(subtitle.textContent).toBe(t('player.select_file_hint'));

    setState('network.isOperator', false);
    setState('network.standardRoomCapabilities', null);
    expect(subtitle.textContent).toBe(t('player.wait_for_media_hint'));
  });

  it('shows estimated bitrate before the local extension and omits artist', () => {
    const subtitle = renderTrackMetadata();
    const file = new File([new Uint8Array(400_000)], 'night-drive.flac', {
      type: 'audio/flac',
    });
    setCurrentAudioBuffer({ duration: 10 } as AudioBuffer);
    setState('playlist.currentQueueItemId', PLAY_QUEUE_ITEM_ID);

    setState('player.currentTrackMeta', {
      queueItemId: PLAY_QUEUE_ITEM_ID,
      type: 'file',
      name: file.name,
      title: 'Night Drive',
      artist: 'Archive Signal',
      file,
    });

    expect(subtitle.textContent).toBe('FLAC');

    setState('files.current', {
      queueItemId: PLAY_QUEUE_ITEM_ID,
      indexHint: 0,
      sessionId: 1,
      name: file.name,
      blob: file,
      mime: file.type,
      size: file.size,
    });

    expect(subtitle.textContent).toBe('≈320 kbps · FLAC');
    expect(subtitle.title).toBe(subtitle.textContent);
  });

  it('shows only the YouTube channel when it is available', () => {
    const subtitle = renderTrackMetadata();

    setState('player.currentTrackMeta', {
      type: 'youtube',
      name: 'Live Session',
      title: 'Live Session',
      artist: 'MUSIXQUARE Live',
      videoId: 'video-1',
      playlistId: null,
    });

    expect(subtitle.textContent).toBe('MUSIXQUARE Live');
  });

  it.each([
    ['sharing', 'browser', '≤256 kbps · BROWSER'],
    ['sharing', 'window', '≤256 kbps · WINDOW'],
    ['sharing', 'display', '≤256 kbps · DISPLAY'],
    ['receiving', 'browser', '≤256 kbps · BROWSER'],
    ['receiving', 'window', '≤256 kbps · WINDOW'],
    ['receiving', 'display', '≤256 kbps · DISPLAY'],
  ] as const)('renders the %s system-audio %s profile', (mode, surface, expected) => {
    const subtitle = renderTrackMetadata();

    setState('player.currentTrackMeta', createSystemAudioTrackMeta(mode, undefined, surface));

    expect(subtitle.textContent).toBe(expected);
    expect(subtitle.title).toBe(expected);

    bus.emit('i18n:changed', 'en');
    expect(subtitle.textContent).toBe(expected);
  });

  it('leaves an extensionless unresolved local file blank instead of inventing a format', () => {
    const subtitle = renderTrackMetadata();

    setState('player.currentTrackMeta', {
      type: 'file',
      name: 'untagged-audio',
      title: 'Untagged audio',
    });

    expect(subtitle.textContent).toBe('');
    expect(subtitle.hasAttribute('title')).toBe(false);
  });
});

// Owner decision 2026-11-17: from the moment this device's share holds live
// audio until the share is on, the play tab's title reads the picker's
// preparing label. Owner decision 2026-11-18: the row under it already shows
// the share's profile label, the text it keeps once the share is on, so the
// row never empties (css/style.css hides an empty row and the column moves)
// and, when the share is on, only the title changes. The capture owns the
// start attempt; these rows stand in for it through its probes and events.
describe('initPlayerControls track title while a captured share gets ready', () => {
  let pending = false;
  let captured: SystemAudioSurface | null = null;
  let disposeStartProbe: (() => void) | null = null;
  let disposeCapturedProbe: (() => void) | null = null;

  const NIGHT_DRIVE: TrackMeta = { type: 'file', name: 'night-drive.flac', title: 'Night Drive' };
  const LIVE_SESSION: TrackMeta = {
    type: 'youtube',
    name: 'Live Session',
    title: 'Live Session',
    artist: 'MUSIXQUARE Live',
    videoId: 'video-1',
    playlistId: null,
  };

  beforeEach(() => {
    pending = false;
    captured = null;
    disposeStartProbe = configureSystemAudioCaptureStartProbe(() => pending);
  });

  afterEach(() => {
    disposeStartProbe?.();
    disposeCapturedProbe?.();
    disposeStartProbe = null;
    disposeCapturedProbe = null;
  });

  function renderTrackTitle(meta: TrackMeta) {
    document.body.innerHTML = `
      <div class="track-title-wrapper" dir="auto">
        <div class="track-title" id="track-title" data-i18n="player.no_media">${t('player.no_media')}</div>
      </div>
      <div class="track-artist" id="track-artist" data-i18n="player.select_file_hint">${t('player.select_file_hint')}</div>
    `;
    initPlayerControls();
    setState('player.currentTrackMeta', meta);
    // jsdom keeps what updateTitleWithMarquee writes to innerText as is.
    return {
      title: document.getElementById('track-title')!,
      subtitle: document.getElementById('track-artist')!,
    };
  }

  /** The press: the browser's share window is open, nothing is captured yet. */
  function pressShare(): void {
    pending = true;
  }

  /** The capture now holds live audio from that surface; the start goes on. */
  function captureLiveAudio(surface: SystemAudioSurface): void {
    captured = surface;
    disposeCapturedProbe ??= configureSystemAudioCapturedStartProbe(() => captured);
    bus.emit('system-audio:start-captured');
  }

  /** The capture clears its slot, then settles the attempt. */
  function settleStart(started: boolean): void {
    pending = false;
    captured = null;
    bus.emit('system-audio:start-settled', { started });
  }

  /**
   * A newer load supersedes the attempt before its own STOP: the capture no
   * longer reports the surface, while the attempt goes on until it settles.
   */
  function supersedeCapturedStart(): void {
    captured = null;
  }

  /** Every write that left the row empty, even for a moment. */
  function observeEmptiedRows(subtitle: HTMLElement): () => MutationRecord[] {
    const observer = new MutationObserver(() => {});
    observer.observe(subtitle, { childList: true, characterData: true, subtree: true });
    return () => {
      const records = observer.takeRecords();
      observer.disconnect();
      return records.filter(
        (record) =>
          record.type === 'childList' &&
          record.removedNodes.length > 0 &&
          record.addedNodes.length === 0,
      );
    };
  }

  it('changes nothing while the browser share window is open', () => {
    const { title, subtitle } = renderTrackTitle(NIGHT_DRIVE);

    pressShare();
    bus.emit('ui:player-panel-visible');

    expect(title.innerText).toBe('Night Drive');
    expect(subtitle.textContent).toBe('FLAC');
  });

  it('reads the preparing label over the share profile from the capture until the share is on, and then only the title changes', () => {
    const { title, subtitle } = renderTrackTitle(NIGHT_DRIVE);
    expect(title.innerText).toBe('Night Drive');
    expect(subtitle.textContent).toBe('FLAC');
    const emptiedRows = observeEmptiedRows(subtitle);
    pressShare();

    captureLiveAudio('window');

    expect(title.innerText).toBe(t('system_audio.button_preparing'));
    expect(subtitle.textContent).toBe('≤256 kbps · WINDOW');
    expect(subtitle.title).toBe('≤256 kbps · WINDOW');

    // A PRO share claims the player before it publishes; it is not on yet.
    claimPlaybackOwner('system-audio', {
      currentTrackMeta: createSystemAudioTrackMeta('sharing', undefined, 'window'),
    });
    bus.emit('ui:player-panel-visible');

    expect(title.innerText).toBe(t('system_audio.button_preparing'));
    expect(subtitle.textContent).toBe('≤256 kbps · WINDOW');

    settleStart(true);

    expect(title.innerText).toBe(t('system_audio.sharing'));
    expect(subtitle.textContent).toBe('≤256 kbps · WINDOW');
    expect(subtitle.title).toBe('≤256 kbps · WINDOW');
    expect(emptiedRows()).toEqual([]);
  });

  it('returns the title and the row to what they showed before the start when it ends after the capture', () => {
    const { title, subtitle } = renderTrackTitle(LIVE_SESSION);
    expect(title.innerText).toBe('Live Session');
    expect(subtitle.textContent).toBe('MUSIXQUARE Live');
    const emptiedRows = observeEmptiedRows(subtitle);
    pressShare();
    captureLiveAudio('browser');
    expect(title.innerText).toBe(t('system_audio.button_preparing'));
    expect(subtitle.textContent).toBe('≤256 kbps · BROWSER');

    // Refused, failed or replaced after the picker closed: the capture keeps
    // or restores the previous media, and the play tab shows it again.
    settleStart(false);

    expect(title.innerText).toBe('Live Session');
    expect(subtitle.textContent).toBe('MUSIXQUARE Live');
    expect(subtitle.title).toBe('MUSIXQUARE Live');
    expect(emptiedRows()).toEqual([]);
  });

  // A track choice, another controller's change or a natural advance while
  // the share waits (for the PRO lease, or for audio initialization).
  it('shows a newer track at once when a newer load supersedes the share before it is on', () => {
    const NEXT_TRACK: TrackMeta = { type: 'file', name: 'next-track.flac', title: 'Next Track' };
    const { title, subtitle } = renderTrackTitle(NIGHT_DRIVE);
    const emptiedRows = observeEmptiedRows(subtitle);
    pressShare();
    captureLiveAudio('display');
    expect(title.innerText).toBe(t('system_audio.button_preparing'));
    expect(subtitle.textContent).toBe('≤256 kbps · DISPLAY');

    supersedeCapturedStart();
    setState('player.currentTrackMeta', NEXT_TRACK);

    expect(title.innerText).toBe('Next Track');
    expect(subtitle.textContent).toBe('FLAC');
    expect(subtitle.title).toBe('FLAC');

    // The superseded attempt settles later (after the PRO lease answer and
    // its release): nothing on the play tab changes then.
    settleStart(false);

    expect(title.innerText).toBe('Next Track');
    expect(subtitle.textContent).toBe('FLAC');
    expect(emptiedRows()).toEqual([]);
  });

  it('follows a language change while the share gets ready', async () => {
    const { title, subtitle } = renderTrackTitle(NIGHT_DRIVE);
    // The i18n observer translates markup inserted after it started, as this
    // row's is (the page's own is translated at load). Let it run first, as
    // it would before any language change, then show the track again.
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    bus.emit('ui:player-panel-visible');
    expect(subtitle.textContent).toBe('FLAC');
    pressShare();
    captureLiveAudio('display');
    expect(title.innerText).toBe('Preparing to share...');

    setLanguageMode('ko');
    try {
      await vi.waitFor(() => {
        expect(getResolvedLanguage()).toBe('ko');
        expect(title.innerText).toBe('공유 준비 중...');
      });
      expect(subtitle.textContent).toBe('≤256 kbps · DISPLAY');
    } finally {
      setLanguageMode('en');
      await vi.waitFor(() => expect(getResolvedLanguage()).toBe('en'));
    }
  });

  // The preparing label is the picker's status moved onto the play tab. The
  // browser tab title (like the Media Session) keeps naming the media: the
  // previous media until the share claims the player, then the share.
  it('leaves the browser tab title on the media until the share claims the player', () => {
    setState('playback.mode', 'file');
    setState('playback.activity', 'paused');
    const { title } = renderTrackTitle(NIGHT_DRIVE);
    expect(document.title).toBe('Night Drive · MUSIXQUARE');
    pressShare();

    captureLiveAudio('display');

    expect(title.innerText).toBe(t('system_audio.button_preparing'));
    expect(document.title).toBe('Night Drive · MUSIXQUARE');

    claimPlaybackOwner('system-audio', {
      currentTrackMeta: createSystemAudioTrackMeta('sharing', undefined, 'display'),
    });
    expect(document.title).toBe(`${t('system_audio.sharing')} · MUSIXQUARE`);

    settleStart(true);
    expect(document.title).toBe(`${t('system_audio.sharing')} · MUSIXQUARE`);
  });
});

describe('initPlayerControls volume icon', () => {
  function renderVolumeControls(): HTMLElement {
    document.body.innerHTML = `
      <div id="volume-control-group" class="vol-group-playback" role="group">
      <span id="volume-control-group-reason" hidden></span>
      <button id="vol-icon-btn" aria-label="Mute">
        <svg class="volume-icon" viewBox="0 0 24 24" aria-hidden="true">
          <path class="volume-speaker" d="M3 9v6h4l5 5V4L7 9H3z"></path>
          <path class="volume-wave volume-wave-inner" d="M15.2 8.5a4.9 4.9 0 0 1 0 7"></path>
          <path class="volume-wave volume-wave-outer" d="M18 5.7a8.9 8.9 0 0 1 0 12.6"></path>
          <g class="volume-muted-backdrop">
            <circle class="volume-muted-ring" cx="17" cy="12" r="4.8"></circle>
            <path class="volume-muted-slash" d="M13.6 8.6l6.8 6.8"></path>
          </g>
          <g class="volume-muted-mark">
            <circle class="volume-muted-ring" cx="17" cy="12" r="4.8"></circle>
            <path class="volume-muted-slash" d="M13.6 8.6l6.8 6.8"></path>
          </g>
        </svg>
      </button>
      <input type="range" id="volume-slider" min="0" max="100" value="100" />
      </div>
    `;
    return document.getElementById('vol-icon-btn') as HTMLElement;
  }

  it('uses a class-driven muted mark instead of swapping icon paths', () => {
    const button = renderVolumeControls();
    setState('audio.masterVolume', 0);

    initPlayerControls();

    expect(button.classList.contains('is-muted')).toBe(true);
    expect(button.getAttribute('aria-pressed')).toBe('true');
    expect(
      document.getElementById('volume-slider')?.style.getPropertyValue('--range-progress'),
    ).toBe('0%');

    setState('audio.masterVolume', 0.65);
    bus.emit('audio:volume-changed', 0.65);

    expect(button.classList.contains('is-muted')).toBe(false);
    expect(button.getAttribute('aria-pressed')).toBe('false');
    expect((document.getElementById('volume-slider') as HTMLInputElement).value).toBe('65');
    expect(
      document.getElementById('volume-slider')?.style.getPropertyValue('--range-progress'),
    ).toBe('65%');
  });

  it('locks follower volume while sync is ON and restores local control when OFF', () => {
    const button = renderVolumeControls() as HTMLButtonElement;
    const slider = document.getElementById('volume-slider') as HTMLInputElement;
    setState('setup.sessionStarted', true);
    setState('network.appRole', 'guest');
    setState('network.hostConn', makeConnection('host'));
    setState('audio.settingsSyncEnabled', true);

    initPlayerControls();
    expect(button.disabled).toBe(true);
    expect(slider.disabled).toBe(true);

    setState('audio.settingsSyncEnabled', false);
    bus.emit('settings-sync:changed', false);
    expect(button.disabled).toBe(false);
    expect(slider.disabled).toBe(false);
  });

  it('hands the focus between the volume slider and its group as the lock comes and goes', () => {
    renderVolumeControls();
    const slider = document.getElementById('volume-slider') as HTMLInputElement;
    const group = document.getElementById('volume-control-group')!;
    setState('setup.sessionStarted', true);
    setState('network.appRole', 'guest');
    setState('network.hostConn', makeConnection('host'));
    setState('audio.settingsSyncEnabled', false);
    initPlayerControls();
    slider.focus();

    setState('audio.settingsSyncEnabled', true);
    bus.emit('settings-sync:changed', true);
    expect(slider.disabled).toBe(true);
    expect(document.activeElement).toBe(group);

    setState('audio.settingsSyncEnabled', false);
    bus.emit('settings-sync:changed', false);
    expect(document.activeElement).toBe(slider);
  });

  it.each(['standard guest', 'standard restricted admin', 'pro member'] as const)(
    'explains locked volume without changing or publishing settings for a %s',
    (role) => {
      renderVolumeControls();
      const hostConn = makeConnection('host');
      setState('setup.sessionStarted', true);
      setState('network.appRole', 'guest');
      setState('network.hostConn', hostConn);
      // The host's role projection has arrived; the lock is a final answer.
      markStandardRoomAuthorityConfirmed(hostConn);
      setState('audio.settingsSyncEnabled', true);
      setState('audio.masterVolume', 0.65);
      if (role === 'standard restricted admin') {
        setState('network.isOperator', true);
        setState('network.standardRoomCapabilities', ['playback.control']);
      } else if (role === 'pro member') {
        setState('network.appRole', 'host');
        setState('room.context', {
          kind: 'pro',
          roomId: '000001',
          role: 'member',
          coordinatorId: null,
          epoch: 1,
          snapshotRevision: 1,
          capabilities: [],
        });
      }
      const setVolume = vi.fn();
      const publish = vi.fn();
      bus.on('audio:set-volume', setVolume);
      bus.on('settings-sync:publish-local', publish);
      initPlayerControls();
      initPlayerControls(); // Re-init must not duplicate the explanation.

      const group = document.getElementById('volume-control-group')!;
      expect(group.tabIndex).toBe(0);
      // The group takes the attempts, so it carries the reason: as its hover
      // hint and its description. Its name stays the control's name.
      expect(group.getAttribute('aria-label')).toBe(t('player.volume'));
      expect(group.getAttribute('aria-disabled')).toBe('true');
      expect(group.title).toBe(roomCapabilityFeedbackTip('effects.control'));
      expect(group.title).toBe('Turn off settings sync to change only this device');
      // A hint is not read everywhere, so the reason is also the description.
      const reason = document.getElementById('volume-control-group-reason');
      expect(group.getAttribute('aria-describedby')).toBe('volume-control-group-reason');
      expect(reason?.hidden).toBe(true);
      expect(reason?.textContent).toBe(t('player.volume_locked_tip'));
      group.click();
      expect(showToast).toHaveBeenCalledExactlyOnceWith(t('toast.settings_sync_admin_required'));

      vi.mocked(showToast).mockClear();
      for (const key of ['Enter', ' ']) {
        const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
        group.dispatchEvent(event);
        expect(event.defaultPrevented).toBe(true);
      }
      const repeat = new KeyboardEvent('keydown', {
        key: ' ',
        repeat: true,
        bubbles: true,
        cancelable: true,
      });
      group.dispatchEvent(repeat);
      expect(repeat.defaultPrevented).toBe(true);
      expect(showToast).toHaveBeenCalledTimes(2);
      expect(setVolume).not.toHaveBeenCalled();
      expect(publish).not.toHaveBeenCalled();
      expect(getState('audio.masterVolume')).toBe(0.65);

      setState('audio.settingsSyncEnabled', false);
      bus.emit('settings-sync:changed', false);
      expect(group.hasAttribute('tabindex')).toBe(false);
      expect(group.getAttribute('aria-label')).toBe(t('player.volume'));
      expect(group.getAttribute('aria-disabled')).toBe('false');
      expect(group.hasAttribute('title')).toBe(false);
      vi.mocked(showToast).mockClear();
      (document.getElementById('vol-icon-btn') as HTMLButtonElement).click();
      expect(setVolume).toHaveBeenCalledExactlyOnceWith(0);
      expect(showToast).toHaveBeenCalledExactlyOnceWith(t('common.muted'));
      expect(publish).not.toHaveBeenCalled();
    },
  );

  it.each([
    { sync: true, sharing: true, notice: true },
    { sync: false, sharing: true, notice: false },
    { sync: true, sharing: false, notice: false },
  ])(
    'tells the sharing host who hears the volume (settings sync $sync, sharing $sharing)',
    ({ sync, sharing, notice }) => {
      const button = renderVolumeControls() as HTMLButtonElement;
      setActiveStandardHost();
      setState('audio.settingsSyncEnabled', sync);
      setState('playback.mode', 'system-audio');
      setState('playback.activity', 'playing');
      const restoreProbe = configureSystemAudioCaptureActivityProbe(() => sharing);
      bus.on('audio:set-volume', (volume) => setState('audio.masterVolume', volume));
      try {
        initPlayerControls();
        const guestOnly = t('system_audio.volume_guest_only');

        commitControlVolume(30);
        expect(showToast).toHaveBeenLastCalledWith(
          notice ? guestOnly : t('common.volume_percent', { val: 30 }),
        );
        button.click();
        expect(showToast).toHaveBeenLastCalledWith(notice ? guestOnly : t('common.muted'));
        button.click();
        expect(showToast).toHaveBeenLastCalledWith(
          notice ? guestOnly : t('common.volume_percent', { val: 30 }),
        );
        expect(showToast).toHaveBeenCalledTimes(3);
      } finally {
        restoreProbe();
      }
    },
  );

  it.each(['standard host', 'standard admin', 'pro controller'] as const)(
    'keeps synchronized volume available for a %s',
    (role) => {
      const button = renderVolumeControls() as HTMLButtonElement;
      setActiveStandardHost();
      setState('audio.settingsSyncEnabled', true);
      if (role === 'standard admin') {
        setState('network.appRole', 'guest');
        setState('network.hostConn', makeConnection('host'));
        setState('network.isOperator', true);
        setState('network.standardRoomCapabilities', ['effects.control']);
      } else if (role === 'pro controller') {
        setState('room.context', {
          kind: 'pro',
          roomId: '000001',
          role: 'member',
          coordinatorId: null,
          epoch: 1,
          snapshotRevision: 1,
          capabilities: ['effects.control'],
        });
      }
      const setVolume = vi.fn();
      const publish = vi.fn();
      bus.on('audio:set-volume', setVolume);
      bus.on('settings-sync:publish-local', publish);
      initPlayerControls();

      expect(button.disabled).toBe(false);
      expect((document.getElementById('volume-slider') as HTMLInputElement).disabled).toBe(false);
      expect(document.getElementById('volume-control-group')!.hasAttribute('tabindex')).toBe(false);
      button.click();
      expect(setVolume).toHaveBeenCalledExactlyOnceWith(0);
      expect(publish).toHaveBeenCalledTimes(1);
      expect(showToast).toHaveBeenCalledExactlyOnceWith(t('common.muted'));
    },
  );
});

describe('initPlayerControls sync button', () => {
  function renderSyncControls(): void {
    document.body.innerHTML = `
      <div class="demo-track-header">
        <div class="demo-controls-pill">
          <button id="btn-demo-settings" aria-controls="demo-inline-controls" aria-expanded="false">Settings</button>
          <div class="demo-inline-controls" id="demo-inline-controls" inert aria-hidden="true">
            <div class="demo-inline-transport">
              <button data-demo-play>Play</button>
              <button id="btn-demo-next-track">Next</button>
            </div>
            <div class="demo-inline-volume" id="demo-volume-control-group">
              <button id="demo-vol-icon-btn" aria-label="Mute"></button>
              <input id="demo-volume-slider" type="range" min="0" max="100" />
            </div>
            <button id="btn-demo-sync">Sync</button>
          </div>
        </div>
        <div class="demo-track-copy">Demo track</div>
      </div>
      <button id="btn-sync"><span data-i18n="player.sync_compact">Sync</span></button>
      <button id="play-btn"><svg><path d=""></path></svg></button>
      <button id="btn-media-source"><span data-i18n="player.play_media_compact">Media</span></button>
      <button id="vol-icon-btn" aria-label="Mute"></button>
      <input id="volume-slider" type="range" min="0" max="100" />
      <div id="manual-sync-overlay" aria-hidden="true">
        <div role="dialog" aria-modal="true" aria-label="Sync">
          <div class="chat-input-wrapper">
            <div
              id="manual-sync-value"
              contenteditable="true"
              role="textbox"
              tabindex="0"
              aria-describedby="manual-sync-range-hint"
              inputmode="text"
            >0</div>
            <span id="manual-sync-range-hint" class="sr-only">-9999 … +9999 ms</span>
          </div>
          <div class="sync-nudge-row">
            <button id="btn-nudge-minus10">-10</button>
            <button id="btn-nudge-minus1">-1</button>
            <button id="btn-nudge-plus1">+1</button>
            <button id="btn-nudge-plus10">+10</button>
          </div>
          <button id="btn-auto-sync">Reset</button>
          <button id="btn-sync-done">Done</button>
        </div>
      </div>
    `;
  }

  async function settleManualSyncOverlayOpen(): Promise<void> {
    await vi.dynamicImportSettled();
    await Promise.resolve();
  }

  it('gives the next demo track button its focus back once the track loaded', () => {
    renderSyncControls();
    setState('demo.active', true);
    initPlayerControls();
    document.getElementById('btn-demo-settings')!.click();
    const next = document.getElementById('btn-demo-next-track') as HTMLButtonElement;
    const load = (meanwhile: () => void) => {
      next.focus();
      setState('demo.loading', true);
      expect(next.disabled).toBe(true);
      // Browsers blur a button that is disabled; jsdom blurs only an enabled one.
      next.disabled = false;
      next.blur();
      next.disabled = true;
      expect(document.activeElement).toBe(document.body);
      meanwhile();
      setState('demo.loading', false);
      expect(next.disabled).toBe(false);
    };

    load(() => {});
    expect(document.activeElement).toBe(next);

    // Someone who moved on is not pulled back, even from an empty place.
    const sync = document.getElementById('btn-demo-sync')!;
    load(() => sync.focus());
    expect(document.activeElement).toBe(sync);
    load(() => {
      sync.focus();
      sync.blur();
    });
    expect(document.activeElement).toBe(document.body);
  });

  it('expands inline demo controls while loading and opens sync with the existing device offset', async () => {
    renderSyncControls();
    setState('demo.active', true);
    setState('demo.loading', true);
    setState('sync.localOffset', 0.237);
    setState('audio.masterVolume', 0.42);
    initPlayerControls();
    document.getElementById('btn-demo-settings')!.click();
    const header = document.querySelector('.demo-track-header')!;
    const inline = document.getElementById('demo-inline-controls')!;
    const overlay = document.getElementById('manual-sync-overlay')!;
    expect(header.classList.contains('demo-controls-expanded')).toBe(true);
    expect(document.getElementById('btn-demo-settings')!.getAttribute('aria-expanded')).toBe(
      'true',
    );
    expect(inline.getAttribute('aria-hidden')).toBe('false');
    expect(inline.hasAttribute('inert')).toBe(false);
    expect(header.querySelector('.demo-track-copy')!.getAttribute('aria-hidden')).toBe('true');
    expect(overlay.classList.contains('show')).toBe(false);
    expect((document.getElementById('demo-volume-slider') as HTMLInputElement).value).toBe('42');
    expect((document.getElementById('btn-demo-next-track') as HTMLButtonElement).disabled).toBe(
      true,
    );
    document.getElementById('btn-demo-sync')!.click();
    await settleManualSyncOverlayOpen();
    expect(overlay.classList.contains('demo-settings-open')).toBe(true);
    expect(overlay.classList.contains('show')).toBe(true);
    expect(document.getElementById('manual-sync-value')!.textContent).toBe('+237');
    expect(document.querySelector<HTMLElement>('.sync-nudge-row')!.hidden).toBe(false);
    expect(header.classList.contains('demo-controls-expanded')).toBe(true);
    const edit = vi.fn();
    bus.on('sync:set-manual-offset', edit);
    const editor = document.getElementById('manual-sync-value')!;
    editor.textContent = '-321';
    editor.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(edit).toHaveBeenCalledExactlyOnceWith(-321);
    setState('sync.localOffset', -0.321);
    setState('demo.active', false);
    expect(overlay.classList.contains('show')).toBe(false);
    expect(header.classList.contains('demo-controls-expanded')).toBe(false);
    expect(inline.hasAttribute('inert')).toBe(true);
    expect(inline.getAttribute('aria-hidden')).toBe('true');
    expect(header.querySelector('.demo-track-copy')!.getAttribute('aria-hidden')).toBe('false');
    expect(getState('sync.localOffset')).toBe(-0.321);
  });

  it('keeps nudge controls in both demo and ordinary sync keyboard cycles', async () => {
    renderSyncControls();
    setState('demo.active', true);
    setState('network.hostConn', makeConnection('host-1'));
    setState('playback.mode', 'file');
    setState('playback.activity', 'playing');
    setCurrentAudioBuffer({ duration: 120 } as AudioBuffer);
    initPlayerControls();
    document.getElementById('btn-demo-settings')!.click();
    document.getElementById('btn-demo-sync')!.click();
    await settleManualSyncOverlayOpen();
    const overlay = document.getElementById('manual-sync-overlay')!;
    const row = overlay.querySelector<HTMLElement>('.sync-nudge-row')!;
    const done = document.getElementById('btn-sync-done')!;
    const reset = document.getElementById('btn-auto-sync')!;
    expect(row.hidden).toBe(false);
    expect(overlay.querySelectorAll('.sync-nudge-row button')).toHaveLength(4);

    // Isolate nudge/Reset/Done: both entry points keep the same adjustment
    // controls reachable, while the inline volume controls stay outside.
    for (const element of overlay.querySelectorAll<HTMLElement>('button, input, [tabindex]')) {
      if (!row.contains(element) && element !== done && element !== reset) element.tabIndex = -1;
    }
    done.focus();
    done.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
    expect(document.activeElement).toBe(document.getElementById('btn-nudge-minus10'));

    setState('demo.active', false);
    document.getElementById('btn-sync')!.click();
    await settleManualSyncOverlayOpen();
    expect(row.hidden).toBe(false);
    expect(overlay.classList.contains('show')).toBe(true);
    done.focus();
    done.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
    expect(document.activeElement).toBe(document.getElementById('btn-nudge-minus10'));
  });

  it.each(['toggle', 'outside pointer', 'Escape'] as const)(
    'collapses inline demo controls with %s and cancels a pending sync open',
    async (action) => {
      renderSyncControls();
      setState('demo.active', true);
      initPlayerControls();
      const toggle = document.getElementById('btn-demo-settings')!;
      const inline = document.getElementById('demo-inline-controls')!;
      toggle.click();
      document.getElementById('btn-demo-sync')!.click();

      if (action === 'toggle') toggle.click();
      else if (action === 'outside pointer') {
        document
          .getElementById('play-btn')!
          .dispatchEvent(new Event('pointerdown', { bubbles: true }));
      } else {
        document
          .getElementById('demo-volume-slider')!
          .dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      }
      await settleManualSyncOverlayOpen();

      expect(
        document.querySelector('.demo-track-header')!.classList.contains('demo-controls-expanded'),
      ).toBe(false);
      expect(toggle.getAttribute('aria-expanded')).toBe('false');
      expect(inline.getAttribute('aria-hidden')).toBe('true');
      expect(inline.hasAttribute('inert')).toBe(true);
      expect(document.getElementById('manual-sync-overlay')!.classList.contains('show')).toBe(
        false,
      );
    },
  );

  it('keeps inline demo controls expanded during sync interaction and returns focus to Sync', async () => {
    renderSyncControls();
    setState('demo.active', true);
    initPlayerControls();
    document.getElementById('btn-demo-settings')!.click();
    const trigger = document.getElementById('btn-demo-sync')!;
    trigger.focus();
    trigger.click();
    await settleManualSyncOverlayOpen();
    const done = document.getElementById('btn-sync-done')!;
    done.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    expect(
      document.querySelector('.demo-track-header')!.classList.contains('demo-controls-expanded'),
    ).toBe(true);

    done.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));

    expect(document.getElementById('manual-sync-overlay')!.classList.contains('show')).toBe(false);
    expect(
      document.querySelector('.demo-track-header')!.classList.contains('demo-controls-expanded'),
    ).toBe(true);
    expect(document.activeElement).toBe(trigger);
  });

  it('keeps demo next host-owned through loading and shares the volume action', async () => {
    renderSyncControls();
    setState('demo.active', true);
    initPlayerControls();
    const next = vi.fn();
    const volume = vi.fn();
    bus.on('demo:next-track', next);
    bus.on('audio:set-volume', volume);
    document.getElementById('btn-demo-settings')!.click();
    await settleManualSyncOverlayOpen();
    const nextButton = document.getElementById('btn-demo-next-track') as HTMLButtonElement;
    expect(nextButton.disabled).toBe(false);
    expect(nextButton.getAttribute('aria-disabled')).toBe('false');
    expect(next).not.toHaveBeenCalled();
    nextButton.click();
    expect(next).toHaveBeenCalledTimes(1);
    const slider = document.getElementById('demo-volume-slider') as HTMLInputElement;
    slider.value = '63';
    slider.dispatchEvent(new Event('input', { bubbles: true }));
    expect(volume).toHaveBeenCalledExactlyOnceWith(0.63);
    setState('network.hostConn', makeConnection('host-1'));
    // Unavailable to a guest, but the press reaches the demo, which says why.
    expect(nextButton.disabled).toBe(false);
    expect(nextButton.getAttribute('aria-disabled')).toBe('true');
    nextButton.click();
    expect(next).toHaveBeenCalledTimes(2);
    setState('demo.loading', true);
    expect(nextButton.disabled).toBe(true);
    setState('demo.loading', false);

    setState('network.hostConn', null);
    expect(nextButton.disabled).toBe(false);
    setState('demo.loading', true);
    expect(nextButton.disabled).toBe(true);
    expect(nextButton.getAttribute('aria-disabled')).toBe('true');
    nextButton.click();
    expect(next).toHaveBeenCalledTimes(2);
    setState('demo.loading', false);
    expect(nextButton.disabled).toBe(false);
    expect(nextButton.getAttribute('aria-disabled')).toBe('false');
    nextButton.click();
    expect(next).toHaveBeenCalledTimes(3);

    setState('demo.active', false);
    expect(nextButton.disabled).toBe(true);
    nextButton.click();
    expect(next).toHaveBeenCalledTimes(3);
  });

  it('mutes and restores the same prior volume from either synchronized volume icon', async () => {
    renderSyncControls();
    setState('demo.active', true);
    setState('audio.masterVolume', 0.42);
    const setVolume = vi.fn((volume: number) => {
      setState('audio.masterVolume', volume);
      bus.emit('audio:volume-changed', volume);
    });
    bus.on('audio:set-volume', setVolume);
    initPlayerControls();
    document.getElementById('btn-demo-settings')!.click();
    await settleManualSyncOverlayOpen();
    const mainMute = document.getElementById('vol-icon-btn')!;
    const demoMute = document.getElementById('demo-vol-icon-btn')!;
    const sliders = ['volume-slider', 'demo-volume-slider'].map(
      (id) => document.getElementById(id) as HTMLInputElement,
    );

    demoMute.click();
    expect(setVolume).toHaveBeenLastCalledWith(0);
    expect(getState('audio.masterVolume')).toBe(0);
    for (const button of [mainMute, demoMute]) {
      expect(button.classList).toContain('is-muted');
      expect(button.getAttribute('aria-pressed')).toBe('true');
    }
    for (const slider of sliders) expect(slider.value).toBe('0');

    demoMute.click();
    expect(setVolume).toHaveBeenLastCalledWith(0.42);
    expect(getState('audio.masterVolume')).toBe(0.42);
    for (const button of [mainMute, demoMute]) {
      expect(button.classList).not.toContain('is-muted');
      expect(button.getAttribute('aria-pressed')).toBe('false');
    }
    for (const slider of sliders) expect(slider.value).toBe('42');

    mainMute.click();
    expect(demoMute.getAttribute('aria-pressed')).toBe('true');
    demoMute.click();
    expect(getState('audio.masterVolume')).toBe(0.42);
    sliders[1]!.value = '63';
    sliders[1]!.dispatchEvent(new Event('input', { bubbles: true }));
    expect(getState('audio.masterVolume')).toBe(0.63);
    expect(sliders[0]!.value).toBe('63');
    demoMute.click();
    demoMute.click();
    expect(getState('audio.masterVolume')).toBe(0.63);
  });

  it('unmutes to the volume from before a drag or a held key took it to 0', () => {
    renderSyncControls();
    setState('audio.masterVolume', 0.22);
    bus.on('audio:set-volume', (volume: number) => {
      setState('audio.masterVolume', volume);
      bus.emit('audio:volume-changed', volume);
    });
    initPlayerControls();
    const slider = document.getElementById('volume-slider') as HTMLInputElement;
    const mute = document.getElementById('vol-icon-btn')!;
    const slide = (value: number, ...events: string[]) => {
      slider.value = String(value);
      for (const type of events) slider.dispatchEvent(new Event(type, { bubbles: true }));
    };

    slider.classList.add('is-dragging');
    slide(10, 'input');
    slide(1, 'input');
    slide(0, 'input');
    slider.classList.remove('is-dragging');
    slide(0, 'change');
    mute.click();
    expect(getState('audio.masterVolume')).toBe(0.22);

    slider.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    slide(1, 'input', 'change');
    slide(0, 'input', 'change');
    slider.dispatchEvent(new KeyboardEvent('keyup', { key: 'ArrowDown', bubbles: true }));
    mute.click();
    expect(getState('audio.masterVolume')).toBe(0.22);

    // An older mute must not outlive a louder volume chosen since.
    slider.classList.add('is-dragging');
    slide(80, 'input');
    slider.classList.remove('is-dragging');
    slide(80, 'change');
    // Another device mutes through settings sync.
    bus.emit('audio:set-volume', 0);
    mute.click();
    expect(getState('audio.masterVolume')).toBe(0.8);
  });

  it('keeps the demo mute icon locked for guests following synchronized volume', () => {
    renderSyncControls();
    setState('demo.active', true);
    setState('setup.sessionStarted', true);
    setState('network.appRole', 'guest');
    setState('network.hostConn', makeConnection('host'));
    setState('audio.settingsSyncEnabled', true);
    setState('audio.masterVolume', 0.65);
    const setVolume = vi.fn();
    const publish = vi.fn();
    bus.on('audio:set-volume', setVolume);
    bus.on('settings-sync:publish-local', publish);
    initPlayerControls();
    document.getElementById('btn-demo-settings')!.click();
    const button = document.getElementById('demo-vol-icon-btn') as HTMLButtonElement;
    const slider = document.getElementById('demo-volume-slider') as HTMLInputElement;
    expect(button.disabled).toBe(true);
    expect(button.getAttribute('aria-disabled')).toBe('true');
    expect(slider.disabled).toBe(true);
    const group = document.getElementById('demo-volume-control-group')!;
    expect(group.getAttribute('aria-label')).toBe(t('player.volume'));
    expect(group.title).toBe(roomCapabilityFeedbackTip('effects.control'));
    button.click();
    button.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    slider.value = '20';
    slider.dispatchEvent(new Event('input', { bubbles: true }));
    slider.dispatchEvent(new Event('change', { bubbles: true }));
    expect(setVolume).not.toHaveBeenCalled();
    expect(publish).not.toHaveBeenCalled();
    expect(getState('audio.masterVolume')).toBe(0.65);
    expect(button.classList).not.toContain('is-muted');
    expect(button.getAttribute('aria-pressed')).toBe('false');
    expect(slider.value).toBe('65');
  });

  it('keeps demo playback and inline volume outside the shared sync dialog', () => {
    const markup = readFileSync('index.html', 'utf8');
    const parsed = new DOMParser().parseFromString(markup, 'text/html');
    const mainIcon = parsed.querySelector('#vol-icon-btn .volume-icon');
    const demoIcon = parsed.querySelector('#demo-vol-icon-btn .volume-icon');
    expect(mainIcon).not.toBeNull();
    expect(demoIcon).not.toBeNull();
    expect(demoIcon!.outerHTML.replace(/>\s+</g, '><')).toBe(
      mainIcon!.outerHTML.replace(/>\s+</g, '><'),
    );
    const group = parsed.getElementById('demo-volume-control-group')!;
    expect(Array.from(group.children).map((child) => child.id)).toEqual([
      'demo-volume-control-group-reason',
      'demo-vol-icon-btn',
      'demo-volume-slider',
    ]);
    expect(parsed.getElementById('demo-volume-control-group-reason')?.hidden).toBe(true);
    expect(parsed.getElementById('btn-demo-previous')).toBeNull();
    const header = parsed.querySelector('.demo-track-header')!;
    expect(header.querySelector('[data-demo-play]')).not.toBeNull();
    expect(header.contains(parsed.getElementById('btn-demo-next-track'))).toBe(true);
    const controls = parsed.getElementById('demo-inline-controls')!;
    expect(header.contains(controls)).toBe(true);
    expect(controls.contains(header.querySelector('[data-demo-play]'))).toBe(true);
    expect(controls.contains(parsed.getElementById('btn-demo-next-track'))).toBe(true);
    expect(controls.contains(group)).toBe(true);
    expect(controls.contains(parsed.getElementById('btn-demo-sync'))).toBe(true);
    expect(controls.getAttribute('aria-hidden')).toBe('true');
    expect(controls.hasAttribute('inert')).toBe(true);
    expect(parsed.getElementById('btn-demo-settings')!.getAttribute('aria-controls')).toBe(
      controls.id,
    );
    const panel = parsed.querySelector('#manual-sync-overlay .sync-glass-panel')!;
    const scrollBody = panel.querySelector(
      '.sync-scroll-frame > .sync-scroll-body[data-custom-scroll][data-custom-scroll-contained][data-custom-scroll-gutter]',
    )!;
    expect(scrollBody).not.toBeNull();
    expect(panel.hasAttribute('data-custom-scroll')).toBe(false);
    expect(panel.contains(controls)).toBe(false);
    expect(panel.querySelector('[data-demo-play], #demo-volume-control-group')).toBeNull();
    expect(scrollBody.querySelector('.sync-nudge-row')).not.toBeNull();
    const footer = panel.querySelector('.sync-bottom-row')!;
    expect(footer.parentElement).toBe(panel);
    expect(scrollBody.contains(footer)).toBe(false);
    expect(parsed.getElementById('manual-sync-value')!.getAttribute('aria-label')).toBe(
      'Manual sync (ms)',
    );
    expect(parsed.querySelector('#btn-demo-settings > svg > path')!.getAttribute('d')).toBe(
      parsed.querySelector('[data-rvb-type="advanced"] svg > path')!.getAttribute('d'),
    );
  });

  it('does not open a deferred demo sync dialog after leaving the demo', async () => {
    renderSyncControls();
    setState('demo.active', true);
    initPlayerControls();
    document.getElementById('btn-demo-settings')!.click();
    document.getElementById('btn-demo-sync')!.click();
    setState('demo.active', false);
    await settleManualSyncOverlayOpen();
    expect(document.getElementById('manual-sync-overlay')!.classList.contains('show')).toBe(false);
  });

  it.each(['standard', 'pro'] as const)(
    'closes an existing sync panel on %s system audio and prevents reopening',
    async (kind) => {
      renderSyncControls();
      setActiveStandardHost();
      if (kind === 'pro') {
        setState('room.context', {
          kind: 'pro',
          roomId: '000001',
          role: 'member',
          coordinatorId: null,
          epoch: 1,
          snapshotRevision: 1,
          capabilities: ['playback.control'],
        });
        proPlaybackRuntime.reconcile.mockResolvedValue(true);
      }
      setState('playback.mode', 'file');
      setState('playback.activity', 'playing');
      setState('playlist.currentQueueItemId', PLAY_QUEUE_ITEM_ID);
      setCurrentAudioBuffer({ duration: 120 } as AudioBuffer);
      initPlayerControls();
      document.getElementById('btn-sync')!.click();
      await settleManualSyncOverlayOpen();
      expect(document.getElementById('manual-sync-overlay')!.classList.contains('show')).toBe(true);
      setPlaybackSystemAudioPlaying();
      expect(document.getElementById('manual-sync-overlay')!.classList.contains('show')).toBe(
        false,
      );
      document.getElementById('btn-sync')!.click();
      setState('demo.active', true);
      document.getElementById('btn-demo-settings')!.click();
      document.getElementById('btn-demo-sync')!.click();
      await settleManualSyncOverlayOpen();
      expect(document.getElementById('manual-sync-overlay')!.classList.contains('show')).toBe(
        false,
      );
    },
  );

  async function openEditableFileSyncControls(): Promise<HTMLElement> {
    renderSyncControls();
    setState('network.hostConn', makeConnection('host-1'));
    setState('playback.mode', 'file');
    setState('playback.activity', 'playing');
    setCurrentAudioBuffer({ duration: 120 } as AudioBuffer);
    initPlayerControls();
    document.getElementById('btn-sync')?.click();
    await settleManualSyncOverlayOpen();
    return document.getElementById('manual-sync-value') as HTMLElement;
  }

  it('tells a fresh host to select media instead of suggesting a passive retry', () => {
    renderSyncControls();

    initPlayerControls();
    expect(document.getElementById('btn-sync')?.getAttribute('aria-disabled')).toBe('true');
    // The hint names the state in one phrase, as on the seek bar; the tap
    // below keeps the toast's sentences.
    expect(document.getElementById('btn-sync')?.title).toBe('No media playing');
    document.getElementById('btn-sync')?.click();

    expect(showToast).toHaveBeenCalledWith(
      "There's no media to sync\nSelect something to play first",
    );
  });

  it('updates sync readiness before activation when playable media appears', () => {
    renderSyncControls();
    setActiveStandardHost();

    initPlayerControls();
    const button = document.getElementById('btn-sync') as HTMLButtonElement;
    expect(button.getAttribute('aria-disabled')).toBe('true');

    setState('playback.mode', 'youtube');
    setState('playback.activity', 'playing');

    expect(button.getAttribute('aria-disabled')).toBe('false');
    expect(button.hasAttribute('title')).toBe(false);
  });

  it('repaints restored host sync readiness when room activation settles after YouTube', async () => {
    renderSyncControls();
    setState('network.appRole', 'host');
    setState('playback.mode', 'youtube');
    setState('playback.activity', 'playing');

    initPlayerControls();
    const button = document.getElementById('btn-sync') as HTMLButtonElement;
    expect(button.getAttribute('aria-disabled')).toBe('true');
    expect(button.title).toContain('Not ready yet');

    setState('network.sessionCode', '123456');
    expect(button.getAttribute('aria-disabled')).toBe('true');
    setState('setup.sessionStarted', true);

    expect(button.getAttribute('aria-disabled')).toBe('false');
    expect(button.hasAttribute('title')).toBe(false);
    button.click();
    await settleManualSyncOverlayOpen();
    expect(broadcastYouTubeSync).toHaveBeenCalledWith(true);
    expect(document.getElementById('manual-sync-overlay')?.classList.contains('show')).toBe(true);
  });

  it('keeps the transient not-ready message for a guest waiting on the host', () => {
    renderSyncControls();
    setState('network.hostConn', makeConnection('host-1'));

    initPlayerControls();
    document.getElementById('btn-sync')?.click();

    expect(showToast).toHaveBeenCalledWith('Not ready yet\nTry again in a moment');
  });

  it('tells a guest that nothing is playing once the room state says so', () => {
    renderSyncControls();
    const host = makeConnection('host-1');
    setState('network.appRole', 'guest');
    setState('network.hostConn', host);
    initPlayerControls();
    const sync = document.getElementById('btn-sync')!;
    expect(sync.title).toBe(t('player.not_ready_tip'));

    // The host's first playlist, then its answer about this guest's role.
    markQueueAuthorityReady(host);
    bus.emit('network:role-badge-update');
    expect(sync.title).toBe(t('player.no_media'));
    sync.click();
    expect(showToast).toHaveBeenLastCalledWith(t('player.no_media'));

    // Someone who may add media keeps the sentence that asks to choose some.
    setState('network.isOperator', true);
    setState('network.standardRoomCapabilities', ['media.add']);
    sync.click();
    expect(showToast).toHaveBeenLastCalledWith(t('toast.sync_no_media'));

    // A chosen track that is still on its way is worth waiting for.
    setState('playlist.items', [LISTED_TRACK]);
    setState('playlist.currentQueueItemId', PLAY_QUEUE_ITEM_ID);
    expect(sync.title).toBe(t('player.not_ready_tip'));
    sync.click();
    expect(showToast).toHaveBeenLastCalledWith(t('toast.sync_not_ready'));
  });

  it.each(['guest', 'pro'] as const)(
    'says how to try a track again that this device gave up, instead of asking to wait (%s)',
    (place) => {
      renderSyncControls();
      if (place === 'guest') {
        const host = makeConnection('host-1');
        setState('network.appRole', 'guest');
        setState('network.hostConn', host);
        markQueueAuthorityReady(host);
      } else {
        setState('room.context', {
          kind: 'pro',
          roomId: '000001',
          role: 'member',
          coordinatorId: null,
          epoch: 1,
          snapshotRevision: 1,
          capabilities: [],
        });
      }
      setState('playlist.items', [LISTED_TRACK]);
      setState('playlist.currentQueueItemId', PLAY_QUEUE_ITEM_ID);
      initPlayerControls();
      const sync = document.getElementById('btn-sync')!;
      expect(sync.title).not.toBe(t('player.track_unplayable_tip'));

      setState('playback.failedTrackKeys', new Set([`queue:${PLAY_QUEUE_ITEM_ID}`]));
      expect(sync.title).toBe(t('player.track_unplayable_tip'));
      sync.click();
      expect(showToast).toHaveBeenLastCalledWith(t('toast.track_unplayable_here'));

      // Joining the room again does not help a format that this device refuses.
      setState('playback.refusedFormatKeys', new Set([`queue:${PLAY_QUEUE_ITEM_ID}`]));
      sync.click();
      expect(showToast).toHaveBeenLastCalledWith(t('error.long_file_format'));

      // The later try brings the file.
      setState('playback.failedTrackKeys', new Set());
      expect(sync.title).not.toBe(t('player.track_unplayable_tip'));
    },
  );

  it('runs guest YouTube rendezvous before opening the manual sync panel', async () => {
    renderSyncControls();
    setState('network.hostConn', makeConnection('host-1'));
    setState('playback.mode', 'youtube');
    setState('playback.activity', 'playing');
    setState('sync.youtubeLocalOffset', 0.25);

    initPlayerControls();
    document.getElementById('btn-sync')?.click();
    await settleManualSyncOverlayOpen();

    const guestSync = vi.mocked(guestRendezvousSync);
    expect(guestSync).toHaveBeenCalledTimes(1);
    const opts = guestSync.mock.calls[0][0];
    expect(opts?.suppressProgressToast).toBe(true);
    expect(document.getElementById('manual-sync-overlay')?.classList.contains('show')).toBe(false);

    opts?.onComplete?.();
    await settleManualSyncOverlayOpen();

    expect(document.getElementById('manual-sync-overlay')?.classList.contains('show')).toBe(true);
    expect((document.getElementById('manual-sync-value') as HTMLElement | null)?.textContent).toBe(
      '+250',
    );
    expect(showToast).toHaveBeenCalledWith(
      'Automatic sync was just attempted\nIf it still feels delayed, adjust the value now',
      { clearOf: document.querySelector('#manual-sync-overlay [role="dialog"]') },
    );
  });

  /** A guest in a YouTube room with the Sync button ready to press. */
  function prepareGuestYouTubeSync(): HTMLElement {
    renderSyncControls();
    setState('network.hostConn', makeConnection('host-1'));
    setState('playback.mode', 'youtube');
    setState('playback.activity', 'playing');
    initPlayerControls();
    return document.getElementById('btn-sync')!;
  }

  it('shows a guest YouTube sync in progress and opens its panel after impatient presses', async () => {
    const button = prepareGuestYouTubeSync();
    vi.mocked(guestRendezvousSync).mockReturnValueOnce({ status: 'started' });
    button.click();
    await settleManualSyncOverlayOpen();
    expect(button.getAttribute('aria-busy')).toBe('true');

    button.click();
    await settleManualSyncOverlayOpen();
    expect(guestRendezvousSync).toHaveBeenCalledOnce();
    expect(showToast).not.toHaveBeenCalled();

    bus.emit('youtube:sync-loading', false, 'clock-action');
    expect(button.getAttribute('aria-busy')).toBe('true');
    bus.emit('youtube:sync-loading', false, 'rendezvous');
    vi.mocked(guestRendezvousSync).mock.calls[0]?.[0]?.onComplete?.();
    expect(button.getAttribute('aria-busy')).toBe('false');
    expect(document.getElementById('manual-sync-overlay')?.classList.contains('show')).toBe(true);
  });

  it('opens the guest YouTube panel at once right after an alignment', async () => {
    const button = prepareGuestYouTubeSync();
    vi.mocked(guestRendezvousSync).mockReturnValueOnce({ status: 'busy', alignment: 'recent' });
    button.click();
    await settleManualSyncOverlayOpen();
    expect(button.getAttribute('aria-busy')).toBe('false');
    expect(document.getElementById('manual-sync-overlay')?.classList.contains('show')).toBe(true);
  });

  it('answers a guest YouTube press that has to wait for the host', async () => {
    const button = prepareGuestYouTubeSync();
    vi.mocked(guestRendezvousSync).mockReturnValueOnce({ status: 'busy' });
    button.click();
    await settleManualSyncOverlayOpen();
    expect(showToast).toHaveBeenCalledExactlyOnceWith('Not ready yet\nTry again in a moment');
    expect(document.getElementById('manual-sync-overlay')?.classList.contains('show')).toBe(false);
  });

  it('does not reopen a cancelled guest YouTube synchronization panel', async () => {
    renderSyncControls();
    setState('network.hostConn', makeConnection('host-1'));
    setState('playback.mode', 'youtube');
    setState('playback.activity', 'playing');
    initPlayerControls();
    document.getElementById('btn-sync')?.click();
    await settleManualSyncOverlayOpen();
    const completion = vi.mocked(guestRendezvousSync).mock.calls[0]?.[0]?.onComplete;
    expect(completion).toBeTypeOf('function');

    bus.emit('sync:close-manual');
    completion?.();

    expect(document.getElementById('manual-sync-overlay')?.classList.contains('show')).toBe(false);
    expect(showToast).not.toHaveBeenCalled();
  });

  it('tells a file guest that an automatic sync ran when its panel opens', async () => {
    const resync = vi.fn();
    bus.on('sync:force-resync', resync);
    await openEditableFileSyncControls();

    expect(resync).toHaveBeenCalledOnce();
    expect(document.getElementById('manual-sync-overlay')?.classList.contains('show')).toBe(true);
    expect(showToast).toHaveBeenCalledExactlyOnceWith(t('toast.yt_manual_sync_prompt'), {
      clearOf: document.querySelector('#manual-sync-overlay [role="dialog"]'),
    });
  });

  it('discards an unfinished manual offset when its guest connection is retired', async () => {
    const editor = await openEditableFileSyncControls();
    const commits = vi.fn();
    bus.on('sync:set-manual-offset', commits);
    editor.focus();
    editor.textContent = '250';
    editor.dispatchEvent(new Event('input', { bubbles: true }));

    setState('network.hostConn', null);

    expect(document.getElementById('manual-sync-overlay')?.classList.contains('show')).toBe(false);
    expect(commits).not.toHaveBeenCalled();
  });

  it('commits a signed manual value on Enter and clamps it to -9999ms', async () => {
    const editor = await openEditableFileSyncControls();
    const commits = vi.fn();
    bus.on('sync:set-manual-offset', commits);

    editor.focus();
    editor.textContent = '−１２３４５';
    editor.dispatchEvent(new Event('input', { bubbles: true }));
    editor.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));

    expect(commits).toHaveBeenCalledTimes(1);
    expect(commits).toHaveBeenCalledWith(-9999);
    expect(editor.textContent).toBe('-9999');
    expect(editor.getAttribute('aria-invalid')).toBe('false');
  });

  it('discards a file-sync draft when the host switches playback to YouTube', async () => {
    const editor = await openEditableFileSyncControls();
    const commits = vi.fn();
    bus.on('sync:set-manual-offset', commits);
    setState('sync.youtubeLocalOffset', 0.75);
    editor.focus();
    editor.textContent = '250';
    editor.dispatchEvent(new Event('input', { bubbles: true }));

    setState('playback.mode', 'youtube');
    expect(window.getSelection()?.toString()).toBe('+750');
    editor.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));

    expect(commits).not.toHaveBeenCalled();
    expect(editor.textContent).toBe('+750');
  });

  it('discards a YouTube-sync draft when playback returns to a local file', async () => {
    const editor = await openEditableFileSyncControls();
    const commits = vi.fn();
    bus.on('sync:set-manual-offset', commits);
    setState('playback.mode', 'youtube');
    setState('sync.localOffset', -0.125);
    editor.focus();
    editor.textContent = '250';
    editor.dispatchEvent(new Event('input', { bubbles: true }));

    setState('playback.mode', 'file');
    editor.blur();

    expect(commits).not.toHaveBeenCalled();
    expect(editor.textContent).toBe('-125');
  });

  it('preserves an unfinished offset across track changes in the same playback mode', async () => {
    const editor = await openEditableFileSyncControls();
    const commits = vi.fn();
    bus.on('sync:set-manual-offset', commits);
    editor.focus();
    editor.textContent = '250';
    editor.dispatchEvent(new Event('input', { bubbles: true }));

    setState('playlist.currentQueueItemId', 'next-file');
    setCurrentAudioBuffer({ duration: 90 } as AudioBuffer);
    setState('playback.activity', 'paused');
    expect(editor.textContent).toBe('250');
    editor.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));

    expect(commits).toHaveBeenCalledExactlyOnceWith(250);
  });

  it('refreshes the displayed manual offset when playback switches to YouTube', async () => {
    const editor = await openEditableFileSyncControls();
    setState('sync.youtubeLocalOffset', 0.75);
    editor.blur();

    setState('playback.mode', 'youtube');

    expect(editor.textContent).toBe('+750');
  });

  it('commits a sanitized positive value on blur', async () => {
    const editor = await openEditableFileSyncControls();
    const commits = vi.fn();
    bus.on('sync:set-manual-offset', commits);

    editor.focus();
    editor.textContent = '+42ms';
    editor.dispatchEvent(new Event('input', { bubbles: true }));
    expect(editor.textContent).toBe('+42');
    editor.blur();

    expect(commits).toHaveBeenCalledTimes(1);
    expect(commits).toHaveBeenCalledWith(42);
    expect(editor.textContent).toBe('+42');
  });

  it('commits and dismisses the mobile editor from beforeinput Done', async () => {
    const editor = await openEditableFileSyncControls();
    const commits = vi.fn();
    bus.on('sync:set-manual-offset', commits);

    editor.focus();
    editor.textContent = '-321';
    editor.dispatchEvent(new Event('input', { bubbles: true }));
    const done = new InputEvent('beforeinput', {
      bubbles: true,
      cancelable: true,
      inputType: 'insertParagraph',
    });
    editor.dispatchEvent(done);

    expect(done.defaultPrevented).toBe(true);
    expect(commits).toHaveBeenCalledTimes(1);
    expect(commits).toHaveBeenCalledWith(-321);
    expect(document.activeElement).not.toBe(editor);
  });

  it('keeps an incomplete sign editable without committing an invalid value', async () => {
    const editor = await openEditableFileSyncControls();
    const commits = vi.fn();
    bus.on('sync:set-manual-offset', commits);

    editor.focus();
    editor.textContent = '+';
    editor.dispatchEvent(new Event('input', { bubbles: true }));
    editor.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));

    expect(commits).not.toHaveBeenCalled();
    expect(editor.getAttribute('aria-invalid')).toBe('true');
    expect(document.activeElement).toBe(editor);
  });

  it('waits for IME composition before normalizing and committing', async () => {
    const editor = await openEditableFileSyncControls();
    const commits = vi.fn();
    bus.on('sync:set-manual-offset', commits);

    editor.focus();
    editor.dispatchEvent(new Event('compositionstart', { bubbles: true }));
    editor.textContent = '＋１２３';
    editor.dispatchEvent(new Event('input', { bubbles: true }));
    const composingDone = new InputEvent('beforeinput', {
      bubbles: true,
      cancelable: true,
      inputType: 'insertLineBreak',
      isComposing: true,
    });
    editor.dispatchEvent(composingDone);
    expect(composingDone.defaultPrevented).toBe(true);
    expect(commits).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(editor);

    editor.dispatchEvent(new Event('compositionend', { bubbles: true }));
    expect(editor.textContent).toBe('+123');
    editor.dispatchEvent(
      new InputEvent('beforeinput', {
        bubbles: true,
        cancelable: true,
        inputType: 'insertLineBreak',
      }),
    );

    expect(commits).toHaveBeenCalledTimes(1);
    expect(commits).toHaveBeenCalledWith(123);
  });

  it('blocks guest YouTube sync while zero-start owns the iframe', () => {
    renderSyncControls();
    setState('network.hostConn', makeConnection('host-1'));
    setState('playback.mode', 'youtube');
    setState('playback.activity', 'playing');
    zeroStartFacade.active = true;
    zeroStartFacade.inFlight = true;

    initPlayerControls();
    vi.mocked(isYouTubeZeroStartProtocolActive).mockClear();
    document.getElementById('btn-sync')?.click();

    // The Sync gate reaches the zero-start protocol export.
    expect(isYouTubeZeroStartProtocolActive).toHaveBeenCalled();
    expect(guestRendezvousSync).not.toHaveBeenCalled();
    expect(document.getElementById('manual-sync-overlay')?.classList.contains('show')).toBe(false);
    expect(showToast).toHaveBeenCalledWith('Not ready yet\nTry again in a moment');
  });

  it('blocks external recovery through acknowledgement and enables Sync when it retires', async () => {
    renderSyncControls();
    setState('network.hostConn', makeConnection('host-1'));
    setState('playback.mode', 'youtube');
    setState('playback.activity', 'playing');
    zeroStartFacade.fallback = true;
    const fallbackPending = recoveryPending;
    vi.mocked(isYouTubeZeroStartProtocolActive).mockClear();
    fallbackPending.mockClear();
    initPlayerControls();
    // The first Sync button paint reaches both claims of the owner query.
    expect(isYouTubeZeroStartProtocolActive).toHaveBeenCalled();
    expect(fallbackPending).toHaveBeenCalled();
    const button = document.getElementById('btn-sync') as HTMLButtonElement;
    expect(button.getAttribute('aria-disabled')).toBe('true');
    fallbackPending.mockClear();
    button.click();
    await settleManualSyncOverlayOpen();
    // The click's gate reaches the external-fallback export.
    expect(fallbackPending).toHaveBeenCalled();
    expect(guestRendezvousSync).not.toHaveBeenCalled();

    zeroStartFacade.fallback = false;
    fallbackPending.mockClear();
    bus.emit('youtube:zero-start-readiness-changed');
    // The readiness repaint reads it again.
    expect(fallbackPending).toHaveBeenCalled();
    expect(button.getAttribute('aria-disabled')).toBe('false');
    button.click();
    await settleManualSyncOverlayOpen();
    expect(guestRendezvousSync).toHaveBeenCalledOnce();
  });

  it.each(['active', 'fallback'] as const)(
    'preserves an open editor across the %s zero-start owner while guarding new Sync requests',
    async (owner) => {
      renderSyncControls();
      setState('network.hostConn', makeConnection('host-1'));
      setState('playback.mode', 'youtube');
      setState('playback.activity', 'playing');
      initPlayerControls();
      document.getElementById('btn-sync')?.click();
      await settleManualSyncOverlayOpen();
      vi.mocked(guestRendezvousSync).mock.calls[0]?.[0]?.onComplete?.();
      const overlay = document.getElementById('manual-sync-overlay')!;
      expect(overlay.classList.contains('show')).toBe(true);
      const ownerQuery =
        owner === 'active' ? vi.mocked(isYouTubeZeroStartProtocolActive) : recoveryPending;

      zeroStartFacade[owner] = true;
      ownerQuery.mockClear();
      bus.emit('youtube:zero-start-readiness-changed');
      expect(ownerQuery).toHaveBeenCalled();
      expect(overlay.classList.contains('show')).toBe(true);
      expect(document.getElementById('btn-sync')?.getAttribute('aria-disabled')).toBe('true');

      zeroStartFacade[owner] = false;
      ownerQuery.mockClear();
      bus.emit('youtube:zero-start-readiness-changed');
      expect(ownerQuery).toHaveBeenCalled();
      expect(overlay.classList.contains('show')).toBe(true);
      expect(document.getElementById('btn-sync')?.getAttribute('aria-disabled')).toBe('false');
      expect(guestRendezvousSync).toHaveBeenCalledOnce();
    },
  );

  /** A participant's YouTube editor, opened after its Sync rendezvous completed. */
  async function openGuestYouTubeEditor(): Promise<HTMLElement> {
    renderSyncControls();
    setState('network.hostConn', makeConnection('host-1'));
    setState('playback.mode', 'youtube');
    setState('playback.activity', 'playing');
    initPlayerControls();
    document.getElementById('btn-sync')?.click();
    await settleManualSyncOverlayOpen();
    vi.mocked(guestRendezvousSync).mock.calls[0]?.[0]?.onComplete?.();
    const overlay = document.getElementById('manual-sync-overlay')!;
    expect(overlay.classList.contains('show')).toBe(true);
    return overlay;
  }

  // The readiness repaint above leaves an open editor alone. A playback change
  // also re-runs the loaded overlay runtime's availability check
  // (canUseManualSyncPanelRuntime), and only that check closes the editor. Two
  // readers satisfy the call assertions below: that check and the Sync button
  // repaint (getMainSyncUnavailableReason). The editor expects pin the first.
  it.each(['active', 'fallback'] as const)(
    'closes an open YouTube editor when a playback change finds the %s zero-start owner',
    async (owner) => {
      const overlay = await openGuestYouTubeEditor();
      const ownerQuery =
        owner === 'active' ? vi.mocked(isYouTubeZeroStartProtocolActive) : recoveryPending;
      zeroStartFacade[owner] = true;
      ownerQuery.mockClear();

      setState('playback.activity', 'pending');

      expect(ownerQuery).toHaveBeenCalled();
      expect(overlay.classList.contains('show')).toBe(false);
      expect(overlay.getAttribute('aria-hidden')).toBe('true');
    },
  );

  it('keeps an open YouTube editor through a playback change with no zero-start owner', async () => {
    const overlay = await openGuestYouTubeEditor();
    vi.mocked(isYouTubeZeroStartProtocolActive).mockClear();
    recoveryPending.mockClear();

    setState('playback.activity', 'pending');

    // With no owner, the check reads both claims of isYouTubeStartSyncOwned.
    expect(isYouTubeZeroStartProtocolActive).toHaveBeenCalled();
    expect(recoveryPending).toHaveBeenCalled();
    expect(overlay.classList.contains('show')).toBe(true);
    expect(overlay.getAttribute('aria-hidden')).toBe('false');
  });

  it('preserves the standard-host canonical rendezvous before opening local controls', async () => {
    renderSyncControls();
    setActiveStandardHost();
    setState('playback.mode', 'youtube');
    setState('playback.activity', 'playing');

    initPlayerControls();
    document.getElementById('btn-sync')?.click();
    await settleManualSyncOverlayOpen();

    expect(broadcastYouTubeSync).toHaveBeenCalledWith(true);
    expect(guestRendezvousSync).not.toHaveBeenCalled();
    expect(document.getElementById('manual-sync-overlay')?.classList.contains('show')).toBe(true);
    expect(showToast).not.toHaveBeenCalled();
  });

  it('does not expose host nudge controls while a stale setup host has no active room', () => {
    renderSyncControls();
    setState('network.appRole', 'host');
    setState('network.sessionCode', '123456');
    setState('playback.mode', 'youtube');
    setState('playback.activity', 'playing');

    initPlayerControls();
    const button = document.getElementById('btn-sync') as HTMLButtonElement;

    expect(button.getAttribute('aria-disabled')).toBe('true');
    button.click();

    expect(broadcastYouTubeSync).not.toHaveBeenCalled();
    expect(document.getElementById('manual-sync-overlay')?.classList.contains('show')).toBe(false);
    expect(showToast).toHaveBeenCalledWith('Not ready yet\nTry again in a moment');
  });

  it('does not report a host sync success while zero-start is active', () => {
    renderSyncControls();
    setState('playback.mode', 'youtube');
    setState('playback.activity', 'playing');
    zeroStartFacade.active = true;
    zeroStartFacade.inFlight = true;

    initPlayerControls();
    vi.mocked(isYouTubeZeroStartProtocolActive).mockClear();
    document.getElementById('btn-sync')?.click();

    expect(isYouTubeZeroStartProtocolActive).toHaveBeenCalled();
    expect(broadcastYouTubeSync).not.toHaveBeenCalled();
    expect(showToast).toHaveBeenCalledWith('Not ready yet\nTry again in a moment');
  });

  it('keeps host Sync fenced through calibration, then repaints at protocol idle', async () => {
    renderSyncControls();
    document.body.insertAdjacentHTML(
      'beforeend',
      '<input id="seek-slider" type="range" value="0" max="120" />',
    );
    setActiveStandardHost();
    setState('playback.mode', 'youtube');
    setState('playback.activity', 'playing');
    zeroStartFacade.active = true;
    zeroStartFacade.inFlight = true;

    vi.mocked(isYouTubeZeroStartProtocolActive).mockClear();
    initPlayerControls();
    // The first Sync button paint reads the protocol export.
    expect(isYouTubeZeroStartProtocolActive).toHaveBeenCalled();
    const button = document.getElementById('btn-sync') as HTMLButtonElement;
    const playButton = document.getElementById('play-btn') as HTMLButtonElement;
    const seekSlider = document.getElementById('seek-slider') as HTMLInputElement;
    vi.mocked(isYouTubeZeroStartInFlight).mockClear();
    vi.mocked(isYouTubeZeroStartProtocolActive).mockClear();
    bus.emit('youtube:sync-loading', true, 'zero-start');
    // The slider reads the in-flight export; the Sync button the protocol one.
    expect(isYouTubeZeroStartInFlight).toHaveBeenCalled();
    expect(isYouTubeZeroStartProtocolActive).toHaveBeenCalled();

    expect(button.getAttribute('aria-disabled')).toBe('true');
    expect(playButton.classList.contains('is-loading')).toBe(true);
    expect(playButton.getAttribute('aria-busy')).toBe('true');
    expect(seekSlider.getAttribute('aria-disabled')).toBe('true');

    zeroStartFacade.inFlight = false;
    vi.mocked(isYouTubeZeroStartInFlight).mockClear();
    vi.mocked(isYouTubeZeroStartProtocolActive).mockClear();
    bus.emit('youtube:sync-loading', false, 'zero-start');
    // The slider reads the in-flight export; the Sync button the protocol one.
    expect(isYouTubeZeroStartInFlight).toHaveBeenCalled();
    expect(isYouTubeZeroStartProtocolActive).toHaveBeenCalled();

    expect(zeroStartFacade.active).toBe(true);
    expect(playButton.classList.contains('is-loading')).toBe(false);
    expect(playButton.getAttribute('aria-busy')).toBe('false');
    expect(seekSlider.getAttribute('aria-disabled')).toBe('false');
    expect(button.getAttribute('aria-disabled')).toBe('true');
    button.click();
    await settleManualSyncOverlayOpen();
    expect(broadcastYouTubeSync).not.toHaveBeenCalled();

    zeroStartFacade.active = false;
    zeroStartFacade.fallback = false;
    bus.emit('youtube:zero-start-readiness-changed');

    expect(button.getAttribute('aria-disabled')).toBe('false');
    button.click();
    await settleManualSyncOverlayOpen();
    expect(broadcastYouTubeSync).toHaveBeenCalledWith(true);
    expect(document.getElementById('manual-sync-overlay')?.classList.contains('show')).toBe(true);
  });

  it('reconciles an equal PRO participant before opening the local YouTube nudge panel', async () => {
    renderSyncControls();
    setState('network.appRole', 'host');
    setState('room.context', {
      kind: 'pro',
      roomId: '000001',
      role: 'member',
      coordinatorId: null,
      epoch: 1,
      snapshotRevision: 1,
      capabilities: ['playback.control'],
    });
    setState('playback.mode', 'youtube');
    setState('playback.activity', 'playing');

    initPlayerControls();
    document.getElementById('btn-sync')?.click();

    expect(document.getElementById('manual-sync-overlay')?.classList.contains('show')).toBe(false);
    await vi.waitFor(() => {
      expect(proPlaybackRuntime.reconcile).toHaveBeenCalledTimes(1);
      expect(document.getElementById('manual-sync-overlay')?.classList.contains('show')).toBe(true);
    });
    expect(broadcastYouTubeSync).not.toHaveBeenCalled();
    expect(guestRendezvousSync).not.toHaveBeenCalled();
  });

  it('lets a Pause replace a running PRO synchronization without a word about it', async () => {
    renderSyncControls();
    setState('room.context', {
      kind: 'pro',
      roomId: '000001',
      role: 'member',
      coordinatorId: null,
      epoch: 1,
      snapshotRevision: 1,
      capabilities: ['playback.control'],
    });
    setState('playback.mode', 'youtube');
    setState('playback.activity', 'playing');
    let resolveReconciliation!: (value: boolean) => void;
    proPlaybackRuntime.reconcile.mockReturnValueOnce(
      new Promise<boolean>((resolve) => {
        resolveReconciliation = resolve;
      }),
    );
    initPlayerControls();
    const toggle = vi.spyOn(fileTransport, 'togglePlay').mockImplementation(() => undefined);
    bus.emit('ui:update-play-state', true);
    const button = document.getElementById('btn-sync')!;
    button.click();
    await vi.waitFor(() => expect(proPlaybackRuntime.reconcile).toHaveBeenCalledOnce());
    bus.emit('pro-playback:transition-loading', true, true);
    bus.emit('ui:update-play-state', false);

    bus.emit('player:toggle-play');
    expect(toggle).toHaveBeenCalledExactlyOnceWith({ displayedPlaying: true });
    bus.emit('pro-playback:transition-loading', false, false);
    resolveReconciliation(false);
    await vi.waitFor(() => expect(button.getAttribute('aria-busy')).toBe('false'));
    expect(showToast).not.toHaveBeenCalled();
    expect(document.getElementById('manual-sync-overlay')?.classList.contains('show')).toBe(false);
  });

  it('shows one PRO synchronization request as pending until reconciliation settles', async () => {
    renderSyncControls();
    setState('room.context', {
      kind: 'pro',
      roomId: '000001',
      role: 'member',
      coordinatorId: null,
      epoch: 1,
      snapshotRevision: 1,
      capabilities: [],
    });
    setState('playback.mode', 'youtube');
    setState('playback.activity', 'playing');
    let resolveReconciliation!: (value: boolean) => void;
    proPlaybackRuntime.reconcile.mockReturnValueOnce(
      new Promise<boolean>((resolve) => {
        resolveReconciliation = resolve;
      }),
    );

    initPlayerControls();
    const button = document.getElementById('btn-sync') as HTMLButtonElement;
    button.click();
    await vi.waitFor(() => expect(proPlaybackRuntime.reconcile).toHaveBeenCalledTimes(1));

    expect(button.getAttribute('aria-busy')).toBe('true');
    expect(button.getAttribute('aria-disabled')).toBe('true');
    expect(button.textContent).toBe('Syncing…');
    expect(button.querySelector('span')?.getAttribute('data-i18n')).toBe('player.syncing_compact');
    // The full name of the shortened visible label, without the ellipsis.
    expect(button.getAttribute('aria-label')).toBe('Syncing');
    expect(button.getAttribute('data-i18n-aria-label')).toBe('player.syncing_aria');

    resolveReconciliation(true);
    await vi.waitFor(() => expect(button.getAttribute('aria-busy')).toBe('false'));

    expect(button.getAttribute('aria-disabled')).toBe('false');
    expect(button.textContent).toBe('Sync');
    expect(button.querySelector('span')?.getAttribute('data-i18n')).toBe('player.sync_compact');
    expect(button.getAttribute('aria-label')).toBe('Sync');
    expect(button.getAttribute('data-i18n-aria-label')).toBe('player.sync_aria');
  });

  it('keeps the PRO nudge panel closed when server reconciliation cannot realign media', async () => {
    renderSyncControls();
    setState('room.context', {
      kind: 'pro',
      roomId: '000001',
      role: 'member',
      coordinatorId: null,
      epoch: 1,
      snapshotRevision: 1,
      capabilities: ['playback.control'],
    });
    setState('playback.mode', 'youtube');
    setState('playback.activity', 'playing');
    proPlaybackRuntime.reconcile.mockResolvedValueOnce(false);

    initPlayerControls();
    document.getElementById('btn-sync')?.click();

    await vi.waitFor(() => {
      expect(showToast).toHaveBeenCalledWith('Not ready yet\nTry again in a moment');
    });
    expect(document.getElementById('manual-sync-overlay')?.classList.contains('show')).toBe(false);
  });

  it('does not surface a stale PRO reconciliation failure after switching rooms', async () => {
    renderSyncControls();
    setState('room.context', {
      kind: 'pro',
      roomId: '000001',
      role: 'member',
      coordinatorId: null,
      epoch: 1,
      snapshotRevision: 1,
      capabilities: ['playback.control'],
    });
    setState('playback.mode', 'youtube');
    setState('playback.activity', 'playing');

    let rejectReconciliation!: (error: Error) => void;
    proPlaybackRuntime.reconcile.mockReturnValueOnce(
      new Promise<boolean>((_resolve, reject) => {
        rejectReconciliation = reject;
      }),
    );

    initPlayerControls();
    document.getElementById('btn-sync')?.click();
    await vi.waitFor(() => expect(proPlaybackRuntime.reconcile).toHaveBeenCalledTimes(1));

    setState('room.context', {
      kind: 'pro',
      roomId: '000002',
      role: 'member',
      coordinatorId: null,
      epoch: 2,
      snapshotRevision: 1,
      capabilities: ['playback.control'],
    });
    rejectReconciliation(new Error('old room request failed'));
    await Promise.resolve();
    await Promise.resolve();

    expect(showToast).not.toHaveBeenCalled();
    expect(document.getElementById('manual-sync-overlay')?.classList.contains('show')).toBe(false);
  });

  it.each(['resolve', 'reject'] as const)(
    'ignores a stale PRO synchronization %s after rejoining the same room',
    async (completion) => {
      renderSyncControls();
      const room = {
        kind: 'pro' as const,
        roomId: '000001',
        role: 'member' as const,
        coordinatorId: null,
        epoch: 1,
        snapshotRevision: 1,
        capabilities: [],
      };
      setState('room.context', room);
      setState('playback.mode', 'youtube');
      setState('playback.activity', 'playing');
      let resolveReconciliation!: (value: boolean) => void;
      let rejectReconciliation!: (error: Error) => void;
      proPlaybackRuntime.reconcile.mockReturnValueOnce(
        new Promise<boolean>((resolve, reject) => {
          resolveReconciliation = resolve;
          rejectReconciliation = reject;
        }),
      );
      initPlayerControls();
      document.getElementById('btn-sync')?.click();
      await vi.waitFor(() => expect(proPlaybackRuntime.reconcile).toHaveBeenCalledTimes(1));

      setState('room.context', { ...room, epoch: 2 });
      if (completion === 'resolve') resolveReconciliation(true);
      else rejectReconciliation(new Error('prior room incarnation failed'));
      await vi.waitFor(() =>
        expect(document.getElementById('btn-sync')?.getAttribute('aria-busy')).toBe('false'),
      );

      expect(showToast).not.toHaveBeenCalled();
      expect(document.getElementById('manual-sync-overlay')?.classList.contains('show')).toBe(
        false,
      );
    },
  );

  it('does not reopen manual synchronization after a pending PRO request was closed', async () => {
    renderSyncControls();
    setState('room.context', {
      kind: 'pro',
      roomId: '000001',
      role: 'member',
      coordinatorId: null,
      epoch: 1,
      snapshotRevision: 1,
      capabilities: [],
    });
    setState('playback.mode', 'youtube');
    setState('playback.activity', 'playing');
    let resolveReconciliation!: (value: boolean) => void;
    proPlaybackRuntime.reconcile.mockReturnValueOnce(
      new Promise<boolean>((resolve) => {
        resolveReconciliation = resolve;
      }),
    );
    initPlayerControls();
    document.getElementById('btn-sync')?.click();
    await vi.waitFor(() => expect(proPlaybackRuntime.reconcile).toHaveBeenCalledTimes(1));

    bus.emit('sync:close-manual');
    resolveReconciliation(true);
    await vi.waitFor(() =>
      expect(document.getElementById('btn-sync')?.getAttribute('aria-busy')).toBe('false'),
    );

    expect(document.getElementById('manual-sync-overlay')?.classList.contains('show')).toBe(false);
  });

  it('keeps the PRO participant nudge panel closed during zero-start', () => {
    renderSyncControls();
    setState('network.appRole', 'host');
    setState('room.context', {
      kind: 'pro',
      roomId: '000001',
      role: 'member',
      coordinatorId: null,
      epoch: 1,
      snapshotRevision: 1,
      capabilities: ['playback.control'],
    });
    setState('playback.mode', 'youtube');
    setState('playback.activity', 'playing');
    zeroStartFacade.active = true;
    zeroStartFacade.inFlight = true;

    initPlayerControls();
    vi.mocked(isYouTubeZeroStartProtocolActive).mockClear();
    document.getElementById('btn-sync')?.click();

    expect(isYouTubeZeroStartProtocolActive).toHaveBeenCalled();
    expect(document.getElementById('manual-sync-overlay')?.classList.contains('show')).toBe(false);
    expect(showToast).toHaveBeenCalledWith('Not ready yet\nTry again in a moment');
  });

  it('does not treat a closed YouTube host connection as either host or guest sync', () => {
    renderSyncControls();
    setState('network.hostConn', { peer: 'host-1', open: false } as DataConnection);
    setState('playback.mode', 'youtube');
    setState('playback.activity', 'playing');

    initPlayerControls();
    document.getElementById('btn-sync')?.click();

    expect(broadcastYouTubeSync).not.toHaveBeenCalled();
    expect(guestRendezvousSync).not.toHaveBeenCalled();
    expect(showToast).toHaveBeenCalledWith('Not ready yet\nTry again in a moment');
  });

  it('opens a local-file nudge panel without broadcasting when the playing host presses sync', async () => {
    renderSyncControls();
    setActiveStandardHost();
    setState('playback.mode', 'file');
    setState('playback.activity', 'playing');
    setState('playlist.currentQueueItemId', PLAY_QUEUE_ITEM_ID);
    setState('player.pausedAt', 42);
    setCurrentAudioBuffer({ duration: 120 } as AudioBuffer);
    const broadcastSpy = vi.fn();
    bus.on('network:broadcast', broadcastSpy);

    initPlayerControls();
    document.getElementById('btn-sync')?.click();
    await settleManualSyncOverlayOpen();

    expect(broadcastSpy).not.toHaveBeenCalled();
    expect(document.getElementById('manual-sync-overlay')?.classList.contains('show')).toBe(true);
    expect(showToast).not.toHaveBeenCalled();
  });

  it('keeps an active standard-host file sync disabled until its buffer is resident', () => {
    renderSyncControls();
    setActiveStandardHost();
    setState('playback.mode', 'file');
    setState('playback.activity', 'playing');
    setState('playlist.currentQueueItemId', PLAY_QUEUE_ITEM_ID);

    initPlayerControls();
    const button = document.getElementById('btn-sync') as HTMLButtonElement;
    expect(button.getAttribute('aria-disabled')).toBe('true');

    button.click();

    expect(document.getElementById('manual-sync-overlay')?.classList.contains('show')).toBe(false);
    expect(showToast).toHaveBeenCalledWith('Not ready yet\nTry again in a moment');
  });

  it('reconciles a PRO file endpoint before opening its local nudge panel', async () => {
    renderSyncControls();
    setState('network.appRole', 'host');
    setState('room.context', {
      kind: 'pro',
      roomId: '000001',
      role: 'member',
      coordinatorId: null,
      epoch: 1,
      snapshotRevision: 1,
      capabilities: ['playback.control'],
    });
    setState('playback.mode', 'file');
    setState('playback.activity', 'playing');
    setState('playlist.currentQueueItemId', PLAY_QUEUE_ITEM_ID);
    setCurrentAudioBuffer({ duration: 120 } as AudioBuffer);
    const broadcastSpy = vi.fn();
    bus.on('network:broadcast', broadcastSpy);

    initPlayerControls();
    document.getElementById('btn-sync')?.click();

    expect(document.getElementById('manual-sync-overlay')?.classList.contains('show')).toBe(false);
    await vi.waitFor(() => {
      expect(proPlaybackRuntime.reconcile).toHaveBeenCalledTimes(1);
      expect(document.getElementById('manual-sync-overlay')?.classList.contains('show')).toBe(true);
    });
    expect(broadcastSpy).not.toHaveBeenCalled();
    expect(showToast).toHaveBeenCalledExactlyOnceWith(t('toast.yt_manual_sync_prompt'), {
      clearOf: document.querySelector('#manual-sync-overlay [role="dialog"]'),
    });
  });

  it('opens PRO file sync after reconciliation temporarily replaces the decoded resource', async () => {
    renderSyncControls();
    setState('room.context', {
      kind: 'pro',
      roomId: '000001',
      role: 'member',
      coordinatorId: null,
      epoch: 1,
      snapshotRevision: 1,
      capabilities: [],
    });
    setState('playback.mode', 'file');
    setState('playback.activity', 'playing');
    setState('playlist.currentQueueItemId', PLAY_QUEUE_ITEM_ID);
    setCurrentAudioBuffer({ duration: 120 } as AudioBuffer);
    proPlaybackRuntime.reconcile.mockImplementationOnce(async () => {
      // The real PRO endpoint prepares its current file again before releasing
      // rendezvous playback. Temporary resource unavailability is not dismissal.
      setCurrentAudioBuffer(null);
      setState('playback.activity', 'paused');
      await Promise.resolve();
      setCurrentAudioBuffer({ duration: 120 } as AudioBuffer);
      setState('playback.activity', 'playing');
      return true;
    });

    initPlayerControls();
    document.getElementById('btn-sync')?.click();
    await settleManualSyncOverlayOpen();

    expect(proPlaybackRuntime.reconcile).toHaveBeenCalledTimes(1);
    expect(document.getElementById('manual-sync-overlay')?.classList.contains('show')).toBe(true);
  });

  it('keeps a paused host nudge local instead of rebasing the room position', async () => {
    renderSyncControls();
    setActiveStandardHost();
    setState('playback.mode', 'file');
    setState('playback.activity', 'paused');
    setState('playlist.currentQueueItemId', PAUSE_QUEUE_ITEM_ID);
    setState('player.pausedAt', 33);
    setCurrentAudioBuffer({ duration: 120 } as AudioBuffer);
    const broadcastSpy = vi.fn();
    bus.on('network:broadcast', broadcastSpy);

    initPlayerControls();
    document.getElementById('btn-sync')?.click();
    await settleManualSyncOverlayOpen();

    expect(broadcastSpy).not.toHaveBeenCalled();
    expect(document.getElementById('manual-sync-overlay')?.classList.contains('show')).toBe(true);
  });

  it('runs one local-file resync before opening the guest manual sync panel', async () => {
    renderSyncControls();
    setState('network.hostConn', makeConnection('host-1'));
    setState('playback.mode', 'file');
    setState('playback.activity', 'playing');
    setState('sync.localOffset', 0.12);
    setCurrentAudioBuffer({ duration: 120 } as AudioBuffer);
    const forceResyncSpy = vi.fn();
    bus.on('sync:force-resync', forceResyncSpy);

    initPlayerControls();
    document.getElementById('btn-sync')?.click();
    await settleManualSyncOverlayOpen();

    expect(forceResyncSpy).toHaveBeenCalledTimes(1);
    expect(getState('sync.localOffset')).toBe(0.12);
    expect(document.getElementById('manual-sync-overlay')?.classList.contains('show')).toBe(true);
  });

  it('ends a pause made on this device alone before the resync of a pressed Sync', async () => {
    renderSyncControls();
    setState('network.hostConn', makeConnection('host-1'));
    setState('playback.mode', 'file');
    setState('playback.activity', 'paused');
    setCurrentAudioBuffer({ duration: 120 } as AudioBuffer);
    setLocalFilePaused(true);
    const pausedAtResync: boolean[] = [];
    bus.on('sync:force-resync', () => pausedAtResync.push(isLocalFilePaused()));

    initPlayerControls();
    document.getElementById('btn-sync')?.click();
    await settleManualSyncOverlayOpen();

    expect(pausedAtResync).toEqual([false]);
    expect(document.getElementById('manual-sync-overlay')?.classList.contains('show')).toBe(true);
  });

  it('does not open the local-file manual panel before the guest has a decoded buffer', () => {
    renderSyncControls();
    setState('network.hostConn', makeConnection('host-1'));
    setState('playback.mode', 'file');
    setState('playback.activity', 'playing');
    const forceResyncSpy = vi.fn();
    bus.on('sync:force-resync', forceResyncSpy);

    initPlayerControls();
    document.getElementById('btn-sync')?.click();

    expect(forceResyncSpy).not.toHaveBeenCalled();
    expect(document.getElementById('manual-sync-overlay')?.classList.contains('show')).toBe(false);
    expect(showToast).toHaveBeenCalledWith('Not ready yet\nTry again in a moment');
  });

  it('closes the local-file manual panel if the decoded buffer is cleared', async () => {
    renderSyncControls();
    setState('network.hostConn', makeConnection('host-1'));
    setState('playback.mode', 'file');
    setState('playback.activity', 'playing');
    setCurrentAudioBuffer({ duration: 120 } as AudioBuffer);

    initPlayerControls();
    document.getElementById('btn-sync')?.click();
    await settleManualSyncOverlayOpen();
    expect(document.getElementById('manual-sync-overlay')?.classList.contains('show')).toBe(true);

    setCurrentAudioBuffer(null);

    expect(document.getElementById('manual-sync-overlay')?.classList.contains('show')).toBe(false);
  });

  it.each(['composing', 'legacy', 'editor-state'])(
    'keeps the manual draft during %s IME Escape',
    async (mode) => {
      renderSyncControls();
      setState('network.hostConn', makeConnection('host-1'));
      setState('playback.mode', 'file');
      setState('playback.activity', 'playing');
      setCurrentAudioBuffer({ duration: 120 } as AudioBuffer);
      initPlayerControls();
      document.getElementById('btn-sync')!.focus();
      document.getElementById('btn-sync')!.click();
      await settleManualSyncOverlayOpen();
      const input = document.getElementById('manual-sync-value')!;
      input.focus();
      input.textContent = '１';
      if (mode === 'editor-state') input.dispatchEvent(new Event('compositionstart'));
      input.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'Escape',
          isComposing: mode === 'composing',
          keyCode: mode === 'legacy' ? 229 : 0,
          bubbles: true,
        }),
      );
      expect(document.getElementById('manual-sync-overlay')!.classList.contains('show')).toBe(true);
      expect(input.textContent).toBe('１');
      if (mode === 'editor-state') input.dispatchEvent(new Event('compositionend'));
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      expect(document.getElementById('manual-sync-overlay')!.classList.contains('show')).toBe(
        false,
      );
      expect(document.activeElement).toBe(document.getElementById('btn-sync'));
    },
  );

  it('keeps the guest demo sync Tab cycle within the editor, nudges, and footer', async () => {
    renderSyncControls();
    setState('demo.active', true);
    setState('network.hostConn', makeConnection('host-1'));
    setState('playback.mode', 'file');
    setCurrentAudioBuffer({ duration: 120 } as AudioBuffer);
    // Demo mode owns this button's disabled state; guests cannot control the host.
    document.querySelector<HTMLButtonElement>('[data-demo-play]')!.disabled = true;
    initPlayerControls();
    document.getElementById('btn-demo-settings')!.click();
    document.getElementById('btn-demo-sync')!.click();
    await settleManualSyncOverlayOpen();
    const overlay = document.getElementById('manual-sync-overlay')!;
    const done = document.getElementById('btn-sync-done')!;
    const mute = document.getElementById('demo-vol-icon-btn') as HTMLButtonElement;
    const slider = document.getElementById('demo-volume-slider') as HTMLInputElement;
    const editor = document.getElementById('manual-sync-value')!;
    expect(slider.disabled).toBe(false);
    expect(overlay.contains(mute)).toBe(false);
    expect(overlay.contains(slider)).toBe(false);
    expect(Array.from(overlay.querySelectorAll<HTMLElement>('button, input, [tabindex]'))).toEqual([
      editor,
      document.getElementById('btn-nudge-minus10'),
      document.getElementById('btn-nudge-minus1'),
      document.getElementById('btn-nudge-plus1'),
      document.getElementById('btn-nudge-plus10'),
      document.getElementById('btn-auto-sync'),
      done,
    ]);
    done.focus();

    done.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
    expect(document.activeElement).toBe(editor);
    editor.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'Tab',
        shiftKey: true,
        bubbles: true,
      }),
    );
    expect(document.activeElement).toBe(done);
  });

  it.each(['hidden', 'disabled'] as const)(
    'restores a visible fallback when the demo sync opener becomes %s',
    async (unavailable) => {
      renderSyncControls();
      setState('demo.active', true);
      setState('network.hostConn', makeConnection('host-1'));
      setState('playback.mode', 'file');
      setCurrentAudioBuffer({ duration: 120 } as AudioBuffer);
      initPlayerControls();
      document.getElementById('btn-demo-settings')!.click();
      const trigger = document.getElementById('btn-demo-sync') as HTMLButtonElement;
      trigger.focus();
      trigger.click();
      await settleManualSyncOverlayOpen();
      document.getElementById('btn-sync-done')!.focus();
      trigger[unavailable] = true;

      bus.emit('sync:close-manual');

      expect(document.activeElement).toBe(document.getElementById('btn-demo-settings'));
      expect(document.getElementById('manual-sync-overlay')!.getAttribute('aria-hidden')).toBe(
        'true',
      );
    },
  );

  it('makes the manual panel modal, traps Tab, closes on Escape, and restores focus', async () => {
    renderSyncControls();
    setState('network.hostConn', makeConnection('host-1'));
    setState('playback.mode', 'file');
    setState('playback.activity', 'playing');
    setCurrentAudioBuffer({ duration: 120 } as AudioBuffer);

    const trigger = document.getElementById('btn-sync') as HTMLButtonElement;
    const overlay = document.getElementById('manual-sync-overlay')!;
    const first = document.getElementById('manual-sync-value') as HTMLElement;
    const done = document.getElementById('btn-sync-done') as HTMLButtonElement;
    trigger.focus();

    initPlayerControls();
    trigger.click();
    await settleManualSyncOverlayOpen();
    await new Promise<void>((resolve) => setTimeout(resolve, 0));

    expect(overlay.classList.contains('show')).toBe(true);
    expect(overlay.getAttribute('aria-hidden')).toBe('false');
    expect(trigger.hasAttribute('inert')).toBe(true);
    expect(document.activeElement).toBe(first);

    // Done, the panel's finishing action on the right, is the last stop
    // (owner decision 2026-10-29).
    done.focus();
    done.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
    expect(document.activeElement).toBe(first);

    first.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true }),
    );
    expect(document.activeElement).toBe(done);

    done.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(overlay.classList.contains('show')).toBe(false);
    expect(overlay.getAttribute('aria-hidden')).toBe('true');
    expect(trigger.hasAttribute('inert')).toBe(false);
    expect(document.activeElement).toBe(trigger);
  });

  it('routes the Done event through the shared manual-overlay close path', async () => {
    renderSyncControls();
    setState('network.hostConn', makeConnection('host-1'));
    setState('playback.mode', 'file');
    setState('playback.activity', 'playing');
    setCurrentAudioBuffer({ duration: 120 } as AudioBuffer);

    const trigger = document.getElementById('btn-sync') as HTMLButtonElement;
    const overlay = document.getElementById('manual-sync-overlay')!;
    trigger.focus();
    initPlayerControls();
    trigger.click();
    await settleManualSyncOverlayOpen();

    bus.emit('sync:close-manual');

    expect(overlay.classList.contains('show')).toBe(false);
    expect(overlay.getAttribute('aria-hidden')).toBe('true');
    expect(document.activeElement).toBe(trigger);
  });
});

describe('demo button', () => {
  // The demo itself answers a guest: the host-only toast, a request to the
  // host, or the host's demo again (demo/mode.ts).
  it.each(['host', 'guest'] as const)('hands a press of a %s to the demo', (role) => {
    const buttons = ['btn-demo-media', 'btn-demo-media-mobile'].map((id) => {
      const button = document.createElement('button');
      button.id = id;
      document.body.appendChild(button);
      return button;
    });
    if (role === 'host') setActiveStandardHost();
    else {
      setState('network.appRole', 'guest');
      setState('network.hostConn', makeConnection('host-peer'));
      setState('network.sessionCode', '123456');
      setState('setup.sessionStarted', true);
    }
    const enterListener = vi.fn();
    bus.on('demo:enter', enterListener);
    initPlayerControls();

    for (const button of buttons) button.click();

    expect(enterListener).toHaveBeenCalledTimes(2);
    expect(showToast).not.toHaveBeenCalled();
  });
});
