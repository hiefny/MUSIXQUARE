/**
 * MUSIXQUARE — Debug Console (/debug subsystem)
 *
 * Developer diagnostics reached through the `/debug` command: UA/OS parsing,
 * the text/screen debug overlays, and the live memory profiler with canvas
 * graphing. It is the ONLY part of the chat domain that imports audio / storage
 * / player internals, so it is isolated here; commands.ts re-exposes it through
 * the COMMANDS_DEF registry via the single exported cmdDebug entry point.
 */

import { getState } from '../core/state.ts';
import { getDisplayedLanguage, t } from '../i18n/index.ts';
import { addSystemChatMessage } from '../ui/chat-render.ts';
import { syncAppThemeChrome } from '../ui/theme-chrome.ts';
import { showToast } from '../ui/toast.ts';
import { setManagedTimer, clearManagedTimer } from '../core/timers.ts';
import { isAudioReady, getAudioContext } from '../audio/engine.ts';
import { getPreloadMemoryStats } from '../storage/preload.ts';
import { getTransferMemoryStats } from '../storage/transfer-receive.ts';
import { ramStats } from '../storage/ramstore.ts';
import { getCurrentAudioBuffer, liveAudioBufferCount } from '../player/_state.ts';
import { isLargeAudioTrack } from '../player/file-playback-resource.ts';
import { getLargeAudioDiagnostics } from '../player/large-audio/diagnostics.ts';
import { getCurrentQueueItemId, getCurrentQueueItemIndex } from '../player/queue-model.ts';
import { getCapturedLogs } from '../core/log-capture.ts';
import { log } from '../core/log.ts';
import { IS_IOS } from '../core/platform.ts';
import { getPlaybackOwnership } from '../player/ownership.ts';
import { collectSystemAudioDebugText } from '../network/system-audio-debug.ts';
import {
  collectSyncFlightRecorderText,
  markSyncFlightRecorderIncident,
  readChromeOutputUnderruns,
} from '../diagnostics/sync-flight-recorder.ts';
import type { ConnectedPeer } from '../types/index.ts';
import { parseDebugBrowser } from './debug-user-agent.ts';
import {
  appendDebugMemoryGraphSample,
  createDebugMemoryGraphHistory,
  type DebugMemoryGraphHistory,
} from './debug-memory-history.ts';
import {
  getContrastStatus,
  setContrastPreference,
  type ContrastPreference,
  type ContrastStatus,
} from '../core/contrast.ts';

type NavigatorDebugInfo = Navigator & {
  standalone?: boolean;
  connection?: {
    effectiveType?: unknown;
    downlink?: unknown;
    rtt?: unknown;
  };
};

type PerformanceWithMemory = Performance & {
  memory?: {
    usedJSHeapSize: number;
    totalJSHeapSize: number;
    jsHeapSizeLimit: number;
  };
};

const debugNavigator = navigator as NavigatorDebugInfo;
const debugPerformance = performance as PerformanceWithMemory;

function formatContrastStatus(status: ContrastStatus): string {
  const authored = status.authoredContrastActive ? 'more' : 'normal';
  const system = status.systemPrefersMore ? 'more' : 'normal';
  const forcedColors = status.forcedColorsActive ? 'active' : 'inactive';
  return `Contrast: ${status.preference} | authored:${authored} | OS:${system} | forced-colors:${forcedColors}`;
}

function cmdDebugContrast(args: string[]): void {
  if (args.length === 1) {
    addSystemChatMessage(formatContrastStatus(getContrastStatus()), { dir: 'ltr' });
    return;
  }

  const requested = (args[1] || '').toLowerCase();
  if (args.length !== 2 || !['on', 'off', 'auto'].includes(requested)) {
    addSystemChatMessage('Usage: /debug contrast [on | off | auto]', { dir: 'ltr' });
    return;
  }

  const status = setContrastPreference(requested as ContrastPreference);
  syncAppThemeChrome();
  addSystemChatMessage(formatContrastStatus(status), { dir: 'ltr' });
}

function appVersionLine(): string {
  return `[App] ${typeof __MXQR_APP_VERSION__ === 'undefined' ? 'unknown' : __MXQR_APP_VERSION__}`;
}

function _parseOS(ua: string): string {
  // An iPad asks for desktop sites as a Mac; its touch screen gives it away.
  if (IS_IOS && /Macintosh/.test(ua)) return 'iPadOS (version hidden)';
  if (/iPhone OS ([\d_]+)/.test(ua)) return `iOS ${RegExp.$1.replace(/_/g, '.')}`;
  if (/iPad.*OS ([\d_]+)/.test(ua)) return `iPadOS ${RegExp.$1.replace(/_/g, '.')}`;
  if (/Mac OS X ([\d_.]+)/.test(ua)) return `macOS ${RegExp.$1.replace(/_/g, '.')}`;
  if (/Android ([\d.]+)/.test(ua)) return `Android ${RegExp.$1}`;
  if (/Windows NT ([\d.]+)/.test(ua)) {
    const ver: Record<string, string> = { '10.0': '10/11', '6.3': '8.1', '6.2': '8', '6.1': '7' };
    return `Windows ${ver[RegExp.$1] || RegExp.$1}`;
  }
  if (/CrOS/.test(ua)) return 'Chrome OS';
  if (/Linux/.test(ua)) return 'Linux';
  return 'Unknown';
}

let debugCommandGeneration = 0;

export function cmdDebug(args: string[]): void {
  const generation = ++debugCommandGeneration;
  // Hidden subcommands. Not surfaced in /help / autocomplete (the chat
  // command framework doesn't expose subcommand discovery, so passing
  // any string after `/debug ` works only for users who already know).
  const sub = (args[0] || '').toLowerCase();
  if (sub === 'memory' || sub === 'mem') {
    cmdDebugMemory(generation).catch((error) => {
      log.warn('[Debug] Memory snapshot failed', error);
    });
    return;
  }
  if (sub === 'screen' || sub === 'viewport' || sub === 'vp') {
    cmdDebugScreen();
    return;
  }
  if (sub === 'systemaudio' || sub === 'sysaudio' || sub === 'sa') {
    cmdDebugSystemAudio();
    return;
  }
  if (sub === 'console' || sub === 'log' || sub === 'logs') {
    cmdDebugConsole();
    return;
  }
  if (sub === 'sync' || sub === 'clock' || sub === 'drift') {
    cmdDebugSync();
    return;
  }
  if (sub === 'contrast') {
    cmdDebugContrast(args);
    return;
  }

  const lines: string[] = ['SYSTEM DEBUG INFO', appVersionLine()];

  // Device & Browser
  const ua = navigator.userAgent;
  const browser = parseDebugBrowser(ua);
  const os = _parseOS(ua);
  const screen = `${window.screen.width}×${window.screen.height}`;
  const viewport = `${window.innerWidth}×${window.innerHeight}`;
  const dpr = window.devicePixelRatio?.toFixed(1) || '?';
  const touch = 'ontouchstart' in window ? 'yes' : 'no';
  const standalone =
    window.matchMedia('(display-mode: standalone)').matches || debugNavigator.standalone
      ? 'yes'
      : 'no';
  lines.push(`[Browser] ${browser}`);
  lines.push(`[OS] ${os}`);
  lines.push(`[Screen] ${screen} (${viewport}) @${dpr}x | touch:${touch} | PWA:${standalone}`);
  lines.push(`[Lang] ${getDisplayedLanguage()} (browser:${navigator.language})`);

  // Network
  const connType = getState('network.connectionType') || 'unknown';
  const sessionCode = getState('network.sessionCode') || '-';
  const myId = getState('network.myId') || '-';
  // The number the connection tab and /users show, before the join order.
  const myOrder = getState('network.myMemberDisplayNumber') ?? getState('network.myJoinOrder') ?? 0;
  const myLabel = getState('network.myDeviceLabel') || '-';
  const peers = getState('network.connectedPeers') as ConnectedPeer[];
  const isOp = getState('network.isOperator') ? 'yes' : 'no';
  lines.push(
    `[Network] #${myOrder} ${myLabel} | code:${sessionCode} | conn:${connType} | OP:${isOp}`,
  );
  lines.push(`[PeerID] ${myId}`);
  lines.push(`[Peers] ${peers.length} connected`);
  for (const p of peers) {
    const flags = [p.isOp ? 'OP' : '', p.connectionType || ''].filter(Boolean).join(',');
    lines.push(`  #${p.memberDisplayNumber ?? p.joinOrder} ${p.label} [${flags}]`);
  }

  // Chat moderation
  const frozen = getState('network.chatFrozen') ? 'ON' : 'off';
  const slowmode = getState('network.slowmodeSeconds');
  const filter = getState('network.filterEnabled') ? 'ON' : 'off';
  const mutedCount = getState('network.mutedPeers').size;
  lines.push(
    `[Chat] freeze:${frozen} | slowmode:${slowmode}s | filter:${filter} | muted:${mutedCount}`,
  );

  // Audio
  const playback = getPlaybackOwnership();
  const channelMode = getState('audio.channelMode') ?? 0;
  const channelNames: Record<number, string> = {
    0: 'Center',
    '-1': 'Left',
    1: 'Right',
    2: 'Subwoofer',
  };
  const chName = channelNames[channelMode] || String(channelMode);
  const reverbMix = getState('audio.reverbMix') ?? 0;
  const eqValues = getState('audio.eqValues') || [];
  const eqActive = Array.isArray(eqValues) && eqValues.some((v: number) => v !== 0);
  const vbass = getState('audio.virtualBass') ?? 0;
  const volume = getState('audio.masterVolume') ?? 1;
  lines.push(
    `[Audio] mode:${playback.mode ?? 'none'}/${playback.activity} | ch:${chName} | vol:${Math.round(volume * 100)}%`,
  );
  lines.push(
    `[FX] EQ:${eqActive ? 'ON' : 'off'} | reverb:${reverbMix > 0 ? `${Math.round(reverbMix * 100)}%` : 'off'} | vbass:${vbass > 0 ? 'ON' : 'off'}`,
  );

  // AudioContext does not exist before the engine initializes.
  if (isAudioReady()) {
    try {
      const ctx = getAudioContext();
      lines.push(
        `[AudioCtx] sr:${ctx.sampleRate}Hz | state:${ctx.state} | time:${ctx.currentTime.toFixed(1)}s`,
      );
    } catch {
      /* ignore */
    }
  }

  // Playlist
  const currentQueueItemId = getCurrentQueueItemId();
  const trackIdx = getCurrentQueueItemIndex();
  const playlist = getState('playlist.items') || [];
  const currentTitle =
    trackIdx >= 0 && playlist[trackIdx] ? playlist[trackIdx].title || playlist[trackIdx].name : '-';
  lines.push(
    `[Playlist] ${playlist.length} tracks | current:#${trackIdx >= 0 ? trackIdx : '-'} qid:${currentQueueItemId || '-'} ${currentTitle}`,
  );

  // Session timing
  const sessionStarted = getState('setup.sessionStarted');
  lines.push(`[Session] started:${sessionStarted ? 'yes' : 'no'}`);

  // Memory (if available)
  try {
    const mem = debugPerformance.memory;
    if (mem) {
      const used = (mem.usedJSHeapSize / 1048576).toFixed(1);
      const limit = (mem.jsHeapSizeLimit / 1048576).toFixed(0);
      lines.push(`[Memory] ${used}MB / ${limit}MB`);
    }
  } catch {
    /* ignore */
  }

  // Network info (if available)
  try {
    const conn = debugNavigator.connection;
    if (conn) {
      lines.push(
        `[NetInfo] type:${conn.effectiveType || '?'} | downlink:${conn.downlink || '?'}Mbps | rtt:${conn.rtt || '?'}ms`,
      );
    }
  } catch {
    /* ignore */
  }

  const debugText = lines.join('\n');
  addSystemChatMessage(debugText, { heading: true, dir: 'ltr' });

  // Auto-copy to clipboard
  try {
    navigator.clipboard
      .writeText(debugText)
      .then(() => {
        showToast(t('chat.debug_copied'));
      })
      .catch(() => {
        /* clipboard not available */
      });
  } catch {
    /* ignore */
  }
}

// ─── /debug memory ──────────────────────────────────────────────
//
// Hidden subcommand for diagnosing memory pressure. Not surfaced in
// /help, autocomplete, or i18n — by design. Operators who know the
// command type `/debug memory` to dump a per-domain snapshot.
//
// Captures everything that could plausibly accumulate per-track, so
// repeated calls during a 100-track playback session expose which
// domain grows monotonically. Domains:
//   - Heap (performance.memory if Chromium)
//   - Audio buffer (current decoded PCM in RAM)
//   - Files (current blob, preload blob, playlist file refs sum)
//   - Transfer (main reorder buffer)
//   - Preload (reorder buffer + sessionState + ackSent)
//   - Network (peer connections)
//   - Lifecycle (state machine + recovery target)

// ─── Shared live debug overlay (text) ────────────────────────────
// One fullscreen text overlay at a time. /debug screen, systemaudio, sync and
// console all render through this helper; /debug memory keeps its own (graph
// canvases) but shares the single-open invariant via closeActiveTextDebugOverlay()
// + stopDebugMemorySession(). A window and not a chat line, because the text
// is too dense to scan in chat and most of it changes from second to second.
interface TextDebugOverlayOptions {
  id: string;
  ariaLabel: string;
  hint: string;
  collect: () => string | Promise<string>;
  /** What COPY and the copy on open take where `collect` shows only a part. */
  collectWhole?: () => string;
  /** screen: re-render on viewport resize/scroll. */
  watchViewport?: boolean;
  /** console: long buffer — scroll the content + close on backdrop tap only. */
  scrollable?: boolean;
  /** sync: opens at its summary, and follows the end once the reader scrolled there. */
  opensAtTop?: boolean;
}

let _activeTextDebugOverlay: { cleanup: () => void } | null = null;
const DEBUG_TEXT_OVERLAY_TIMER = 'debug-text-overlay-poll';
const DEBUG_TEXT_OVERLAY_POLL_MS = 1000;

function closeActiveTextDebugOverlay(): void {
  const active = _activeTextDebugOverlay;
  _activeTextDebugOverlay = null;
  if (active) {
    try {
      active.cleanup();
    } catch {
      /* ignore */
    }
  }
}

/**
 * Copies with execCommand('copy') from a selected, read-only textarea, as
 * src/ui/dom.ts does (chat modules may not import it). 16px keeps iOS from
 * zooming into the field; focus and the selection come back afterwards.
 */
function copyWithHiddenTextarea(text: string): boolean {
  if (!document.body || typeof document.execCommand !== 'function') return false;
  const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const selection = window.getSelection();
  const range = selection?.rangeCount ? selection.getRangeAt(0) : null;
  const textarea = document.createElement('textarea');
  try {
    textarea.value = text;
    textarea.readOnly = true;
    textarea.setAttribute('aria-hidden', 'true');
    textarea.style.cssText =
      'position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;font-size:16px';
    document.body.appendChild(textarea);
    textarea.focus({ preventScroll: true });
    textarea.select();
    textarea.setSelectionRange(0, text.length);
    return document.execCommand('copy');
  } catch {
    return false;
  } finally {
    textarea.remove();
    if (active?.isConnected) active.focus({ preventScroll: true });
    // A range put back into an editor that did not have focus would take it.
    const node = range?.startContainer;
    const editor = (node instanceof Element ? node : node?.parentElement)?.closest(
      '[contenteditable]:not([contenteditable="false"])',
    );
    if (range && selection && (!editor || editor === active)) {
      selection.removeAllRanges();
      selection.addRange(range);
    }
  }
}

/**
 * Copies `text` inside the tap whose click handler calls it, then reports
 * whether it did. iOS WebKit allows a clipboard write only while it handles
 * the tap, so the Clipboard API write starts before any await. Where the API
 * is missing or throws, the hidden textarea copies at once; where the write is
 * rejected, it copies in the rejection handler, which still has the tap's
 * activation. WebKit rejects a refused write at once, so that handler runs in
 * the microtasks right after the click handler, inside the event; Chromium
 * rejects in a later task but keeps the activation for about 5 s. The note on
 * copyTextToClipboardWithoutFocus in src/ui/dom.ts says the same.
 */
function copyInsideTap(text: string, report: (copied: boolean) => void): void {
  const clipboard = navigator.clipboard;
  if (!clipboard?.writeText) {
    report(copyWithHiddenTextarea(text));
    return;
  }
  let write: Promise<void>;
  try {
    write = clipboard.writeText(text);
  } catch {
    report(copyWithHiddenTextarea(text));
    return;
  }
  write.then(
    () => report(true),
    () => report(copyWithHiddenTextarea(text)),
  );
}

/** Whether the reader has text of `element` selected, which a rewrite would drop. */
function hasSelectionInside(element: HTMLElement): boolean {
  const selection = window.getSelection();
  const range = selection?.rangeCount ? selection.getRangeAt(0) : null;
  return !!range && !range.collapsed && range.intersectsNode(element);
}

/**
 * COPY copies `readText()` inside its own tap. iPhone Safari refuses the copy
 * on open, which starts after the lazy import and an await. The result shows
 * on the button, because a toast sits under these windows. An empty text is
 * not copied: it would wipe the clipboard.
 */
function appendCopyButton(overlay: HTMLElement, readText: () => string): HTMLButtonElement {
  const actions = document.createElement('div');
  actions.className = 'onboarding-diagnostics-actions';
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'onboarding-diagnostics-action';
  button.textContent = 'COPY';
  button.addEventListener('click', () => {
    const text = readText();
    if (!text) return;
    copyInsideTap(text, (copied) => {
      if (overlay.isConnected) button.textContent = copied ? 'COPIED' : 'COPY FAILED';
    });
  });
  actions.appendChild(button);
  overlay.appendChild(actions);
  return button;
}

function appendHint(overlay: HTMLElement, text: string): HTMLElement {
  const hint = document.createElement('div');
  hint.className = 'debug-memory-hint';
  hint.textContent = text;
  overlay.appendChild(hint);
  return hint;
}

/** The one-shot copy when a window opens; its hint says whether it copied. */
function copyOnOpen(text: string, hint: HTMLElement, isCurrent: () => boolean): void {
  const report = (copied: boolean): void => {
    if (!isCurrent()) return;
    hint.textContent += copied ? ' | copied on open' : ' | tap COPY';
    if (copied) showToast(t('chat.debug_copied'));
  };
  try {
    navigator.clipboard.writeText(text).then(
      () => report(true),
      () => report(false),
    );
  } catch {
    report(false);
  }
}

/**
 * Escape closes this window alone. The capture phase takes the key before the
 * chat sheet below, whose own document listener is older; an Escape that ends
 * a composition stays with the input method. Returns the listener's removal.
 */
function closeOnEscape(close: () => void): () => void {
  const onKey = (event: KeyboardEvent): void => {
    if (event.key !== 'Escape' || event.isComposing || event.keyCode === 229) return;
    event.preventDefault();
    event.stopPropagation();
    close();
  };
  document.addEventListener('keydown', onKey, true);
  return () => document.removeEventListener('keydown', onKey, true);
}

/**
 * Usually the chat field that sent the command. A click focuses COPY in
 * Chromium and Firefox on Windows; removeDebugOverlay gives focus back.
 */
function focusBeforeOverlay(): HTMLElement | null {
  const active = document.activeElement;
  return active instanceof HTMLElement && active !== document.body ? active : null;
}

function removeDebugOverlay(overlay: HTMLElement, returnFocus: HTMLElement | null): void {
  const focusInside = overlay.contains(document.activeElement);
  overlay.remove();
  // Otherwise focus falls to the page, where Space toggles playback.
  if (focusInside && returnFocus?.isConnected) returnFocus.focus({ preventScroll: true });
}

/**
 * Any tap closes, except one on COPY and the click that ends a selection of
 * the text. The COPY click still reaches the page, where the app plays its
 * button sound.
 */
function closeOnAnyTap(
  overlay: HTMLElement,
  text: HTMLElement,
  copyButton: HTMLElement,
  close: () => void,
): void {
  overlay.addEventListener('click', (event) => {
    if (copyButton.contains(event.target as Node | null) || hasSelectionInside(text)) return;
    close();
  });
}

function openTextDebugOverlay(opts: TextDebugOverlayOptions): void {
  const generation = debugCommandGeneration;
  // Single-overlay invariant across ALL /debug overlays (including memory).
  closeActiveTextDebugOverlay();
  stopDebugMemorySession();

  document.getElementById(opts.id)?.remove();

  const returnFocus = focusBeforeOverlay();
  const overlay = document.createElement('div');
  overlay.id = opts.id;
  overlay.className = 'debug-memory-overlay';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-label', opts.ariaLabel);

  const pre = document.createElement('pre');
  pre.className = 'debug-memory-content';
  if (opts.scrollable) {
    pre.style.overflowY = 'auto';
    pre.style.maxHeight = '85vh';
    pre.style.pointerEvents = 'auto';
    pre.style.userSelect = 'text';
    pre.style.touchAction = 'pan-y';
  }
  overlay.appendChild(pre);

  let disposed = false;
  // Set by a COPY tap, so the copy on open below does not replace its text.
  let copiedByTap = false;
  const copyButton = appendCopyButton(overlay, () => {
    // Nothing is on screen before the first sample (systemaudio awaits RTCStats).
    const shown = pre.textContent ?? '';
    if (!shown) return '';
    copiedByTap = true;
    return opts.collectWhole?.() ?? shown;
  });
  const hint = appendHint(overlay, opts.hint);
  // Re-entrancy + stale-write guard: an async collect (systemaudio awaits
  // RTCStats) can outlast the 1s tick — skip overlapping ticks and drop a
  // resolved write if the overlay was torn down meanwhile.
  let inFlight = false;
  const refresh = (): void => {
    if (inFlight || hasSelectionInside(pre)) return;
    inFlight = true;
    const stick =
      !!opts.scrollable &&
      (!opts.opensAtTop || pre.scrollTop > 0) &&
      pre.scrollHeight - pre.scrollTop - pre.clientHeight < 40;
    (async () => {
      let text: string;
      try {
        text = await opts.collect();
      } catch (e) {
        text = `[debug collect error] ${e instanceof Error ? e.message : String(e)}`;
      }
      inFlight = false;
      if (disposed || hasSelectionInside(pre)) return;
      pre.textContent = text;
      if (stick) pre.scrollTop = pre.scrollHeight;
    })().catch((error) => {
      inFlight = false;
      log.warn('[Debug] Text overlay refresh failed', error);
    });
  };

  const close = (): void => {
    debugCommandGeneration++;
    closeActiveTextDebugOverlay();
  };
  const stopEscape = closeOnEscape(close);
  const cleanup = (): void => {
    disposed = true;
    clearManagedTimer(DEBUG_TEXT_OVERLAY_TIMER);
    stopEscape();
    if (opts.watchViewport) {
      window.removeEventListener('resize', refresh);
      window.visualViewport?.removeEventListener('resize', refresh);
      window.visualViewport?.removeEventListener('scroll', refresh);
    }
    removeDebugOverlay(overlay, returnFocus);
  };

  if (opts.scrollable) {
    // Backdrop tap only — let the user scroll the content without closing. A
    // selection drag that ends beside the text also clicks the backdrop.
    overlay.addEventListener('click', (e) => {
      if (e.target === overlay && !hasSelectionInside(pre)) close();
    });
  } else {
    closeOnAnyTap(overlay, pre, copyButton, close);
  }
  if (opts.watchViewport) {
    window.addEventListener('resize', refresh, { passive: true });
    window.visualViewport?.addEventListener('resize', refresh, { passive: true });
    window.visualViewport?.addEventListener('scroll', refresh, { passive: true });
  }

  _activeTextDebugOverlay = { cleanup };
  document.body.appendChild(overlay);
  refresh();
  setManagedTimer(DEBUG_TEXT_OVERLAY_TIMER, refresh, DEBUG_TEXT_OVERLAY_POLL_MS, {
    interval: true,
  });

  // One-shot clipboard copy of the first sample, unless a COPY tap came first.
  (async () => {
    let text: string;
    try {
      text = await (opts.collectWhole ?? opts.collect)();
    } catch {
      return;
    }
    const isCurrent = () => !disposed && generation === debugCommandGeneration;
    if (copiedByTap || !isCurrent()) return;
    copyOnOpen(text, hint, isCurrent);
  })().catch((error) => log.warn('[Debug] Clipboard snapshot failed', error));
}

function cmdDebugSystemAudio(): void {
  openTextDebugOverlay({
    id: 'debug-system-audio-overlay',
    ariaLabel: 'Debug system audio live overlay',
    hint: 'tap to close | live 1s',
    collect: collectSystemAudioDebugText,
  });
}

function cmdDebugScreen(): void {
  openTextDebugOverlay({
    id: 'debug-screen-overlay',
    ariaLabel: 'Debug screen live overlay',
    hint: 'tap to close | live 1s',
    collect: collectScreenDebugText,
    watchViewport: true,
  });
}

// ─── /debug console ──────────────────────────────────────────────
// On-device console viewer. iOS has no DevTools without a tethered Mac, so
// this surfaces the captured console ring buffer (core/log-capture.ts) as a
// scrollable overlay. Same look as /debug screen; tap the edge / ESC to close.
function cmdDebugConsole(): void {
  openTextDebugOverlay({
    id: 'debug-console-overlay',
    ariaLabel: 'Debug console live overlay',
    hint: 'tap edge / ESC to close | live 1s | newest last',
    collect: getCapturedLogs,
    scrollable: true,
  });
}

/** The newest rows of each list the window shows; a full recording stalls a phone every second. */
const DEBUG_SYNC_SCREEN_ROWS = 20;

function cmdDebugSync(): void {
  markSyncFlightRecorderIncident();
  // Read once, when the window opens; every refresh and the copy show it.
  const outputUnderruns = readChromeOutputUnderruns();
  openTextDebugOverlay({
    id: 'debug-sync-flight-overlay',
    ariaLabel: 'Sync flight recorder',
    // The previous page's audio recovery counts come from this tab's storage (Q4).
    hint: 'tap edge / ESC to close | RAM + tab storage',
    collect: () => collectSyncFlightRecorderText(outputUnderruns, DEBUG_SYNC_SCREEN_ROWS),
    collectWhole: () => collectSyncFlightRecorderText(outputUnderruns),
    scrollable: true,
    opensAtTop: true,
  });
}

function collectScreenDebugText(): string {
  const root = document.documentElement;
  const body = document.body;
  const vv = window.visualViewport;
  const ua = navigator.userAgent;
  const safe = readSafeAreaProbe();
  const rootRect = root.getBoundingClientRect();
  const bodyRect = body?.getBoundingClientRect() ?? null;
  const activeTab = document.querySelector('.tab-content.active');
  const activeTabRect = activeTab?.getBoundingClientRect() ?? null;
  const rootStyle = getComputedStyle(root);
  const bodyStyle = body ? getComputedStyle(body) : null;
  const activeElement = document.activeElement as HTMLElement | null;
  const lines: string[] = ['SCREEN / PWA DEBUG', appVersionLine()];

  lines.push(`[Time] ${new Date().toISOString()}`);
  lines.push(`[Browser] ${parseDebugBrowser(ua)} | ${_parseOS(ua)}`);
  lines.push(`[UA] ${ua}`);
  lines.push(
    `[Mode] display:${getDisplayMode()} | standalone:${fmtBool(isStandaloneLike())} | touch:${fmtBool('ontouchstart' in window)} | dpr:${fmtNum(window.devicePixelRatio, 2)}`,
  );
  lines.push(
    `[Orientation] media:${getOrientationMedia()} | screen:${screen.orientation?.type ?? '-'} @${screen.orientation?.angle ?? '-'}`,
  );
  lines.push(
    `[Window] inner:${fmtSize(window.innerWidth, window.innerHeight)} | outer:${fmtSize(window.outerWidth, window.outerHeight)}`,
  );
  lines.push(
    `[Screen] size:${fmtSize(screen.width, screen.height)} | avail:${fmtSize(screen.availWidth, screen.availHeight)} | colorDepth:${screen.colorDepth}`,
  );
  if (vv) {
    lines.push(
      `[VisualViewport] size:${fmtSize(vv.width, vv.height)} | offset:${fmtPoint(vv.offsetLeft, vv.offsetTop)} | page:${fmtPoint(vv.pageLeft, vv.pageTop)} | scale:${fmtNum(vv.scale, 3)}`,
    );
  } else {
    lines.push('[VisualViewport] unavailable');
  }
  lines.push(
    `[Document] client:${fmtSize(root.clientWidth, root.clientHeight)} | scroll:${fmtSize(root.scrollWidth, root.scrollHeight)} | bodyClient:${body ? fmtSize(body.clientWidth, body.clientHeight) : '-'}`,
  );
  lines.push(
    `[Scroll] page:${fmtPoint(window.scrollX, window.scrollY)} | root:${fmtPoint(root.scrollLeft, root.scrollTop)} | body:${body ? fmtPoint(body.scrollLeft, body.scrollTop) : '-'}`,
  );
  lines.push(
    `[SafeArea env] top:${safe.top} right:${safe.right} bottom:${safe.bottom} left:${safe.left}`,
  );
  lines.push(
    `[CSS vars] app:${readCssVar('--app-height')} safeTop:${readCssVar('--safe-top')} safeBottom:${readCssVar('--safe-bottom')} navSafe:${readCssVar('--safe-nav-bottom')} kb:${readCssVar('--keyboard-overlap')}`,
  );
  lines.push(
    `[CSS vars] header:${readCssVar('--header-height')} nav:${readCssVar('--nav-height')} right:${readCssVar('--safe-right')} left:${readCssVar('--safe-left')}`,
  );
  lines.push(`[Classes] html:${root.className || '-'} | body:${body?.className || '-'}`);
  lines.push(
    `[Root style] height:${rootStyle.height} min:${rootStyle.minHeight} max:${rootStyle.maxHeight} overflow:${rootStyle.overflow}`,
  );
  if (bodyStyle) {
    lines.push(
      `[Body style] height:${bodyStyle.height} min:${bodyStyle.minHeight} max:${bodyStyle.maxHeight} overflow:${bodyStyle.overflow} pos:${bodyStyle.position}`,
    );
  }
  lines.push(
    `[Bottom gaps] html->inner:${fmtPx(window.innerHeight - rootRect.bottom)} body->inner:${bodyRect ? fmtPx(window.innerHeight - bodyRect.bottom) : '-'} tab->inner:${activeTabRect ? fmtPx(window.innerHeight - activeTabRect.bottom) : '-'}`,
  );
  if (vv) {
    lines.push(
      `[Bottom gaps@vv] html:${fmtPx(vv.height - rootRect.bottom)} body:${bodyRect ? fmtPx(vv.height - bodyRect.bottom) : '-'} tab:${activeTabRect ? fmtPx(vv.height - activeTabRect.bottom) : '-'}`,
    );
  }
  lines.push('[Rects]');
  lines.push(`  html ${fmtElement(root)}`);
  lines.push(`  body ${fmtElement(body)}`);
  lines.push(`  header ${fmtElement(document.querySelector('header'))}`);
  lines.push(`  bottomNav ${fmtElement(document.querySelector('.bottom-nav'))}`);
  lines.push(`  activeTab ${fmtElement(activeTab)}`);
  lines.push(`  tabBody ${fmtElement(document.querySelector('.tab-content.active .tab-body'))}`);
  lines.push(`  chatInput ${fmtElement(document.querySelector('#chat-input'))}`);
  lines.push(`  setup ${fmtElement(document.querySelector('#setup-overlay'))}`);
  lines.push(`  dialog ${fmtElement(document.querySelector('#dialog-overlay'))}`);
  lines.push(
    `[ActiveElement] ${activeElement ? `${activeElement.tagName.toLowerCase()}#${activeElement.id || '-'} .${activeElement.className || '-'}` : '-'}`,
  );

  return lines.join('\n');
}

function readSafeAreaProbe(): { top: string; right: string; bottom: string; left: string } {
  const parent = document.body || document.documentElement;
  const probe = document.createElement('div');
  probe.style.cssText =
    'position:fixed;top:0;left:0;width:0;height:0;padding:env(safe-area-inset-top,0px) env(safe-area-inset-right,0px) env(safe-area-inset-bottom,0px) env(safe-area-inset-left,0px);visibility:hidden;pointer-events:none;';
  parent.appendChild(probe);
  const style = getComputedStyle(probe);
  const safe = {
    top: style.paddingTop || '0px',
    right: style.paddingRight || '0px',
    bottom: style.paddingBottom || '0px',
    left: style.paddingLeft || '0px',
  };
  probe.remove();
  return safe;
}

function readCssVar(name: string): string {
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return value || '-';
}

function getDisplayMode(): string {
  const modes = ['fullscreen', 'standalone', 'minimal-ui', 'browser'];
  return modes.find((mode) => window.matchMedia?.(`(display-mode: ${mode})`).matches) || 'unknown';
}

function isStandaloneLike(): boolean {
  return (
    window.matchMedia?.('(display-mode: standalone)').matches || Boolean(debugNavigator.standalone)
  );
}

function getOrientationMedia(): string {
  if (window.matchMedia?.('(orientation: portrait)').matches) return 'portrait';
  if (window.matchMedia?.('(orientation: landscape)').matches) return 'landscape';
  return 'unknown';
}

function fmtNum(value: unknown, digits = 1): string {
  return typeof value === 'number' && Number.isFinite(value) ? value.toFixed(digits) : '-';
}

function fmtPx(value: unknown): string {
  return typeof value === 'number' && Number.isFinite(value) ? `${value.toFixed(1)}px` : '-';
}

function fmtBool(value: unknown): string {
  return value ? 'yes' : 'no';
}

function fmtSize(width: unknown, height: unknown): string {
  return `${fmtNum(width)}x${fmtNum(height)}`;
}

function fmtPoint(x: unknown, y: unknown): string {
  return `${fmtNum(x)},${fmtNum(y)}`;
}

function fmtElement(el: Element | null | undefined): string {
  if (!el) return '-';
  const rect = el.getBoundingClientRect();
  const style = getComputedStyle(el);
  const id = el.id ? `#${el.id}` : '';
  const cls = typeof el.className === 'string' && el.className ? `.${el.className}` : '';
  return `${el.tagName.toLowerCase()}${id}${cls} rect:${fmtRect(rect)} disp:${style.display} pos:${style.position} overflow:${style.overflow} h:${style.height} max:${style.maxHeight} padT/B:${style.paddingTop}/${style.paddingBottom}`;
}

function fmtRect(rect: DOMRect): string {
  return `x:${fmtPx(rect.x)} y:${fmtPx(rect.y)} w:${fmtPx(rect.width)} h:${fmtPx(rect.height)} b:${fmtPx(rect.bottom)}`;
}

interface MemSnapshot {
  lines: string[];
  /** usedJSHeapSize in MB; null where the browser does not report it (Chromium does). */
  heapMB: number | null;
  /** navigator.storage.estimate().usage in MB; null where the browser does not report it. */
  storageMB: number | null;
}

async function cmdDebugMemory(generation: number): Promise<void> {
  // Build the first sample synchronously so the overlay opens with data,
  // then hand off to the live session for continuous updates + graphs.
  const snapshot = await collectMemorySnapshot();
  if (generation !== debugCommandGeneration) return;

  // Replaces any in-flight session — single-overlay invariant preserved.
  const hint = startDebugMemorySession(snapshot);

  // Clipboard copy and its toast are intentionally one-shot; repeating them
  // on every sampling tick would spam the user.
  copyOnOpen(snapshot.lines.join('\n'), hint, () => generation === debugCommandGeneration);
}

async function collectMemorySnapshot(): Promise<MemSnapshot> {
  const lines: string[] = ['MEMORY SNAPSHOT', appVersionLine()];
  let heapMB: number | null = null;
  let storageMB: number | null = null;

  // Sum of the logical byte counters below, not a heap lower bound (see
  // [Tracked]). Only Chromium exposes performance.memory, so elsewhere this is
  // the main monotonic-leak signal: compare snapshots taken at different
  // points in the session and watch which line grew.
  let trackedBytes = 0;

  // ── Heap (Chromium only) ──
  try {
    const mem = debugPerformance.memory;
    if (mem) {
      const used = mem.usedJSHeapSize / 1048576;
      const total = mem.totalJSHeapSize / 1048576;
      const limit = mem.jsHeapSizeLimit / 1048576;
      const pct = ((used / limit) * 100).toFixed(1);
      heapMB = used;
      lines.push(
        `[Heap] ${used.toFixed(1)}MB used / ${total.toFixed(0)}MB total / ${limit.toFixed(0)}MB limit (${pct}%)`,
      );
    } else {
      lines.push('[Heap] not reported by this browser. See [Tracked]');
    }
  } catch {
    /* ignore */
  }

  // ── Storage (IndexedDB + Cache + SW on disk) ──
  // Safari supports navigator.storage.estimate(). Chromium additionally
  // exposes `usageDetails` with a per-backend breakdown (indexedDB / caches /
  // serviceWorkerRegistrations) so we can tell whether a "storage growing
  // forever" symptom is SW Cache API, IndexedDB, or something else without
  // a long bisect.
  try {
    const est = (await navigator.storage?.estimate?.()) as
      (StorageEstimate & { usageDetails?: Record<string, number> }) | undefined;
    if (typeof est?.usage !== 'number') {
      lines.push('[Storage] not reported by this browser');
    } else {
      const used = est.usage / 1048576;
      const quota = (est.quota || 0) / 1048576;
      const pct = quota > 0 ? ((used / quota) * 100).toFixed(1) : '?';
      storageMB = used;
      lines.push(`[Storage] disk:${used.toFixed(1)}MB / quota:${quota.toFixed(0)}MB (${pct}%)`);

      // Sort the breakdown so the largest backend bubbles to the top —
      // that's where any growth signal will show first.
      if (est.usageDetails && typeof est.usageDetails === 'object') {
        const entries = Object.entries(est.usageDetails)
          .filter(([, v]) => typeof v === 'number')
          .sort((a, b) => (b[1] as number) - (a[1] as number));
        if (entries.length > 0) {
          const parts = entries.map(([k, v]) => `${k}:${((v as number) / 1048576).toFixed(1)}MB`);
          lines.push(`          breakdown: ${parts.join(' | ')}`);
        }
      } else {
        lines.push('          breakdown: not reported by this browser');
      }
    }
  } catch {
    lines.push('[Storage] could not be read');
  }

  // ── Cache API (Service Worker caches) ──
  // iOS doesn't ship `usageDetails` so we can't see the cache split from
  // `navigator.storage.estimate()`. Iterate the Cache API directly
  // instead — `caches.keys()` + `cache.keys()` are cheap (just metadata),
  // entry count alone is a strong leak signal. On Windows we already saw
  // `caches: 2.4GB` was the dominant backend; this block makes the same
  // bisection possible from iOS.
  try {
    if (typeof caches !== 'undefined' && caches.keys) {
      const cacheNames = await caches.keys();
      let totalEntries = 0;
      const stats: Array<{ name: string; entries: number }> = [];
      for (const name of cacheNames) {
        try {
          const cache = await caches.open(name);
          const reqs = await cache.keys();
          stats.push({ name, entries: reqs.length });
          totalEntries += reqs.length;
        } catch {
          /* skip cache that errored — partial info is still useful */
        }
      }
      if (stats.length > 0) {
        lines.push(`[Caches] ${stats.length} caches, ${totalEntries} entries`);
        // Stable sort by entry count desc — biggest cache lands on top.
        stats.sort((a, b) => b.entries - a.entries);
        for (const s of stats) {
          const noun = s.entries === 1 ? 'entry' : 'entries';
          lines.push(`         ${s.name}: ${s.entries} ${noun}`);
        }
      }
    }
  } catch {
    /* ignore — Cache API not critical */
  }

  // ── Audio ──
  try {
    const audioBuf = getCurrentAudioBuffer();
    if (audioBuf) {
      // Bounded decoding retains a window, not the full-duration PCM equivalent.
      const bounded = isLargeAudioTrack(audioBuf);
      const pcmBytes = bounded
        ? audioBuf.bufferedPcmBytes
        : audioBuf.numberOfChannels * audioBuf.length * 4;
      trackedBytes += pcmBytes;
      lines.push(
        `[Audio] ${bounded ? 'bounded PCM' : 'buffer'}:${(pcmBytes / 1048576).toFixed(1)}MB (${audioBuf.duration.toFixed(1)}s × ${audioBuf.numberOfChannels}ch @ ${audioBuf.sampleRate}Hz)`,
      );
    } else {
      lines.push('[Audio] buffer:none');
    }
    // WeakRef-based count of every AudioBuffer ever decoded vs how many
    // are still alive in the JS heap. `live` should hover at 1 (the
    // current buffer); a value that climbs across track switches means
    // iOS hasn't reclaimed retired AudioBufferSourceNodes / their buffers
    // yet — the smoking gun for the "track-switch leak" pattern. `everSeen`
    // is the cumulative decode count for the session and should match the
    // number of distinct tracks loaded.
    const bufStats = liveAudioBufferCount();
    lines.push(`        live AudioBuffers:${bufStats.live} (everSeen:${bufStats.everSeen})`);
    const largeAudio = getLargeAudioDiagnostics();
    if (largeAudio.resources.tracks.opened > 0) {
      lines.push('[LargeAudio] page-lifetime resources: live / peak / opened / closed');
      for (const [kind, counters] of Object.entries(largeAudio.resources)) {
        lines.push(
          `        ${kind}: ${counters.live} / ${counters.peak} / ${counters.opened} / ${counters.closed}`,
        );
      }
      const output = largeAudio.output;
      lines.push(
        `        supply gaps:${output.supplyGaps} max:${output.longestSupplyGapMs.toFixed(0)}ms | reader restarts:${output.readerRestarts} | max read:${output.longestReadMs.toFixed(0)}ms`,
        `        peak single-playback PCM:${(output.peakPlaybackPcmBytes / 1048576).toFixed(1)}MiB (excludes encoded bytes, parser, decoder lookahead and WASM memory)`,
      );
    }
  } catch {
    /* ignore */
  }

  // ── Files ──
  try {
    const currentBlob = getState('files.current')?.blob ?? null;
    const preloadBlob = getState('preload.ready')?.blob ?? null;
    if (currentBlob) trackedBytes += currentBlob.size;
    if (preloadBlob) trackedBytes += preloadBlob.size;
    const currentMB = currentBlob ? (currentBlob.size / 1048576).toFixed(1) : '0.0';
    const preloadMB = preloadBlob ? (preloadBlob.size / 1048576).toFixed(1) : '0.0';
    lines.push(`[Files] currentBlob:${currentMB}MB preloadBlob:${preloadMB}MB`);

    const playlist = getState('playlist.items') || [];
    let plBytes = 0;
    let plFileCount = 0;
    for (const item of playlist) {
      if (item.file && typeof item.file.size === 'number') {
        plBytes += item.file.size;
        plFileCount++;
      }
    }
    // This is a logical retained-media byte inventory, not a heap measurement.
    // Browsers may externally back File/Blob data, and one object can appear in
    // multiple slots below, so the estimate can double-count references.
    trackedBytes += plBytes;
    lines.push(
      `[Playlist] ${playlist.length} items, ${plFileCount} with file ref, ~${(plBytes / 1048576).toFixed(0)}MB total`,
    );
  } catch {
    /* ignore */
  }

  // ── Transfer (main) ──
  try {
    const ts = getTransferMemoryStats();
    trackedBytes += ts.reorderBytes;
    const meta = getState('transfer.meta');
    const total = (meta?.total as number) || 0;
    const received = (getState('transfer.receivedCount') as number) || 0;
    lines.push(
      `[Transfer] owner:${ts.ownerSessions}sess reorderBuf:${ts.reorderSessions}sess/${ts.reorderChunks}ch/${(ts.reorderBytes / 1048576).toFixed(2)}MB`,
    );
    lines.push(`           progress:${received}/${total}`);
  } catch {
    /* ignore */
  }

  // ── Preload ──
  try {
    const ps = getPreloadMemoryStats();
    trackedBytes += ps.reorderBytes;
    const sessionState = (getState('preload.sessionState') as Map<number, unknown>) || new Map();
    const ackSent = getState('preload.ackSent') || new Map();
    let finalized = 0;
    let skipped = 0;
    let inProgress = 0;
    for (const s of sessionState.values()) {
      const e = s as { finalized?: boolean; skipped?: boolean };
      if (e.finalized) finalized++;
      else if (e.skipped) skipped++;
      else inProgress++;
    }
    lines.push(
      `[Preload] reorderBuf:${ps.reorderSessions}sess/${ps.reorderChunks}ch/${(ps.reorderBytes / 1048576).toFixed(2)}MB`,
    );
    lines.push(
      `          sessionState:${sessionState.size} (final:${finalized}/skip:${skipped}/active:${inProgress}) | ackSent:${ackSent.size} | latestSid:${ps.latestSessionId}`,
    );
  } catch {
    /* ignore */
  }

  // ── RAM Store ──
  try {
    const rs = ramStats();
    const totalRamBytes = rs.mainBytes + rs.preloadBytes;
    const mainSlots = rs.mainBytes > 0 ? 1 : 0;
    trackedBytes += totalRamBytes;
    lines.push(
      `[RamStore] main:${(rs.mainBytes / 1048576).toFixed(2)}MB preload:${(rs.preloadBytes / 1048576).toFixed(2)}MB`,
    );
    lines.push(
      `           slots:${mainSlots + rs.preloadCount} (preload:${rs.preloadCount}, final:${rs.finalizedCount}, active:${rs.inFlightCount})`,
    );
  } catch {
    /* ignore */
  }

  // ── Network ──
  try {
    const peers = (getState('network.connectedPeers') || []) as ConnectedPeer[];
    const openPeers = peers.filter((p) => (p.conn as { open?: boolean } | undefined)?.open).length;
    const hostConn = getState('network.hostConn') as { open?: boolean } | null;
    lines.push(
      `[Network] hostConn:${hostConn?.open ? 'open' : hostConn ? 'closed' : 'none'} | peers:${peers.length}(${openPeers} open)`,
    );
  } catch {
    /* ignore */
  }

  // ── Lifecycle ──
  try {
    const lifecycle = getState('playback.lifecycle') || '?';
    const loadSource = getState('playback.loadSource') || 'none';
    const target = getState('playback.pendingRecoveryTarget');
    const failed = (getState('playback.failedTrackKeys') as Set<string>) || new Set();
    lines.push(`[Lifecycle] ${lifecycle} (loadSource:${loadSource}) | failedTracks:${failed.size}`);
    if (target) {
      lines.push(
        `            recoveryTarget: qid:${target.queueItemId} idxHint:${target.indexHint} name:${target.name || '-'}`,
      );
    }
  } catch {
    /* ignore */
  }

  // ── Tracked Total (sum of the logical byte counters above) ──
  // This is diagnostic inventory, not a heap lower bound: backing storage may
  // be external, references may be counted twice, and engine/DOM costs are not
  // included. Compare component lines and post-cleanup baselines together.
  lines.push(`[Tracked] sum of above: ${(trackedBytes / 1048576).toFixed(1)}MB`);

  return { lines, heapMB, storageMB };
}

// ─── Live Debug Session ──────────────────────────────────────────
// One overlay at a time; reopening replaces the prior session. The
// session owns the polling timer and the time-series history so the
// graph survives across sample updates without sliding off the left.

interface DebugSession {
  overlay: HTMLElement;
  pre: HTMLPreElement;
  heapCanvas: HTMLCanvasElement;
  storageCanvas: HTMLCanvasElement;
  /** Bounded cumulative histories retain the complete session time span. */
  heapHistory: DebugMemoryGraphHistory;
  storageHistory: DebugMemoryGraphHistory;
  pollInFlight: boolean;
  cleanup: () => void;
}

let _activeDebugSession: DebugSession | null = null;
const DEBUG_POLL_TIMER = 'debug-memory-poll';
const DEBUG_POLL_INTERVAL_MS = 1000;

function stopDebugMemorySession(): void {
  if (!_activeDebugSession) return;
  try {
    _activeDebugSession.cleanup();
  } catch {
    /* ignore */
  }
  _activeDebugSession = null;
}

// Render the memory snapshot as a fullscreen translucent overlay with
// live-updating text + heap/storage graphs. Self-contained (no static
// markup in index.html keeps this stealth-feature isolated). Polling
// stops when the overlay is dismissed (tap / ESC).
// Returns the hint line, which says how the copy on open ended.
function startDebugMemorySession(initial: MemSnapshot): HTMLElement {
  stopDebugMemorySession();
  closeActiveTextDebugOverlay();

  // Drop any zombie overlay from a prior crash where cleanup didn't run.
  const existing = document.getElementById('debug-memory-overlay');
  if (existing) existing.remove();

  const returnFocus = focusBeforeOverlay();
  const overlay = document.createElement('div');
  overlay.id = 'debug-memory-overlay';
  overlay.className = 'debug-memory-overlay';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-label', 'Debug memory live overlay');

  const pre = document.createElement('pre');
  pre.className = 'debug-memory-content';
  pre.textContent = initial.lines.join('\n');
  overlay.appendChild(pre);

  // Graph block sits between the text and the dismiss hint. Two stacked
  // canvases so each has independent Y-scaling — heap can swing 50–500MB
  // while storage hovers at 6GB without one squashing the other.
  const graphs = document.createElement('div');
  graphs.className = 'debug-memory-graphs';

  const heapCanvas = appendGraphRow(graphs, 'Heap MB', '#ffb454');
  const storageCanvas = appendGraphRow(graphs, 'Storage MB', '#5fc8ff');

  overlay.appendChild(graphs);

  const copyButton = appendCopyButton(overlay, () => pre.textContent ?? '');
  const hint = appendHint(overlay, 'tap to close | live 1s');

  const session: DebugSession = {
    overlay,
    pre,
    heapCanvas,
    storageCanvas,
    heapHistory: createDebugMemoryGraphHistory(initial.heapMB),
    storageHistory: createDebugMemoryGraphHistory(initial.storageMB),
    pollInFlight: false,
    cleanup: () => {
      /* replaced below */
    },
  };

  // Polling loop — managed timer so standard teardown channels can stop it
  // if the page navigates away with the overlay still mounted.
  setManagedTimer(
    DEBUG_POLL_TIMER,
    () => {
      // A callback already queued before replacement must not tear down or
      // sample the newer session that now owns the shared timer name.
      if (_activeDebugSession !== session) return;
      if (!document.body.contains(overlay)) {
        stopDebugMemorySession();
        return;
      }
      if (session.pollInFlight) return;
      session.pollInFlight = true;
      tickDebugMemorySession(session)
        .catch((error) => {
          log.warn('[Debug] Memory polling failed', error);
        })
        .finally(() => {
          session.pollInFlight = false;
        });
    },
    DEBUG_POLL_INTERVAL_MS,
    { interval: true },
  );

  // Resize handler — keep canvas backing-store in sync with CSS width on
  // device rotation. Without this the graphs render blurry after rotate.
  const onResize = (): void => {
    syncCanvasSize(heapCanvas);
    syncCanvasSize(storageCanvas);
    drawAccumulatingGraph(heapCanvas, session.heapHistory, '#ffb454');
    drawAccumulatingGraph(storageCanvas, session.storageHistory, '#5fc8ff');
  };
  window.addEventListener('resize', onResize);

  const close = (): void => {
    debugCommandGeneration++;
    stopDebugMemorySession();
  };
  closeOnAnyTap(overlay, pre, copyButton, close);
  const stopEscape = closeOnEscape(close);

  session.cleanup = () => {
    clearManagedTimer(DEBUG_POLL_TIMER);
    stopEscape();
    window.removeEventListener('resize', onResize);
    removeDebugOverlay(overlay, returnFocus);
  };

  document.body.appendChild(overlay);
  // After mount: size the canvases from their actual layout width.
  syncCanvasSize(heapCanvas);
  syncCanvasSize(storageCanvas);
  drawAccumulatingGraph(heapCanvas, session.heapHistory, '#ffb454');
  drawAccumulatingGraph(storageCanvas, session.storageHistory, '#5fc8ff');

  _activeDebugSession = session;
  return hint;
}

async function tickDebugMemorySession(session: DebugSession): Promise<void> {
  const next = await collectMemorySnapshot();
  // Bail if the user dismissed during the await — overlay is gone.
  if (_activeDebugSession !== session) return;

  if (!hasSelectionInside(session.pre)) session.pre.textContent = next.lines.join('\n');
  appendDebugMemoryGraphSample(session.heapHistory, next.heapMB);
  appendDebugMemoryGraphSample(session.storageHistory, next.storageMB);

  drawAccumulatingGraph(session.heapCanvas, session.heapHistory, '#ffb454');
  drawAccumulatingGraph(session.storageCanvas, session.storageHistory, '#5fc8ff');
}

function appendGraphRow(parent: HTMLElement, label: string, color: string): HTMLCanvasElement {
  const row = document.createElement('div');
  row.className = 'debug-memory-graph-row';

  const labelEl = document.createElement('div');
  labelEl.className = 'debug-memory-graph-label';
  labelEl.textContent = label;
  labelEl.style.color = color;
  row.appendChild(labelEl);

  const canvas = document.createElement('canvas');
  canvas.className = 'debug-memory-graph';
  // Backing-store size is set at mount time once layout is known; CSS
  // controls displayed size.
  canvas.width = 1;
  canvas.height = 1;
  row.appendChild(canvas);

  parent.appendChild(row);
  return canvas;
}

function syncCanvasSize(canvas: HTMLCanvasElement): void {
  const rect = canvas.getBoundingClientRect();
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  // Guard against zero-rect (overlay not yet laid out). The resize listener
  // corrects on first real layout pass.
  const cssW = Math.max(1, Math.round(rect.width));
  const cssH = Math.max(1, Math.round(rect.height));
  const w = cssW * dpr;
  const h = cssH * dpr;
  if (canvas.width !== w) canvas.width = w;
  if (canvas.height !== h) canvas.height = h;
}

// Cumulative-since-start renderer. Bounded min/max downsampling keeps the
// complete session time span, and original sample indexes keep the X axis
// truthful after compaction. Y autoscales against the exact running max.
function drawAccumulatingGraph(
  canvas: HTMLCanvasElement,
  history: DebugMemoryGraphHistory,
  color: string,
): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const w = canvas.width;
  const h = canvas.height;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  ctx.clearRect(0, 0, w, h);

  // Faint baseline so an empty graph still has structure.
  ctx.strokeStyle = 'rgba(255,255,255,0.08)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, h - 0.5);
  ctx.lineTo(w, h - 0.5);
  ctx.stroke();

  // A value the browser does not report never became a sample.
  if (history.sampleCount === 0) {
    ctx.fillStyle = 'rgba(255,255,255,0.35)';
    ctx.font = `${10 * dpr}px ui-monospace, monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('N/A (not reported by this browser)', w / 2, h / 2);
    return;
  }
  const points = history.points;
  if (points.length === 0 || history.currentValue === null) return;

  // Y headroom + minimum scale so a flat-zero series doesn't divide by zero.
  const max = Math.max((history.maxValue ?? 0) * 1.1, 1);
  const sampleSpan = Math.max(1, history.sampleCount - 1);
  const xOf = (point: DebugMemoryGraphHistory['points'][number]): number =>
    history.sampleCount === 1 ? w / 2 : (point.sampleIndex / sampleSpan) * w;

  // Filled area beneath the line for visual weight.
  ctx.fillStyle = color + '33';
  ctx.beginPath();
  ctx.moveTo(0, h);
  for (const point of points) {
    const y = h - (point.value / max) * h;
    ctx.lineTo(xOf(point), y);
  }
  const latest = points[points.length - 1];
  if (!latest) return;
  ctx.lineTo(xOf(latest), h);
  ctx.closePath();
  ctx.fill();

  // Line on top of the fill.
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(1, 1.2 * dpr);
  ctx.beginPath();
  for (let i = 0; i < points.length; i++) {
    const point = points[i];
    if (!point) continue;
    const x = xOf(point);
    const y = h - (point.value / max) * h;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();

  // Current value + sample count, top-right corner.
  ctx.fillStyle = color;
  ctx.font = `${10 * dpr}px ui-monospace, monospace`;
  ctx.textAlign = 'right';
  ctx.textBaseline = 'top';
  ctx.fillText(
    `${history.currentValue.toFixed(1)} (n=${history.sampleCount})`,
    w - 4 * dpr,
    2 * dpr,
  );
}
