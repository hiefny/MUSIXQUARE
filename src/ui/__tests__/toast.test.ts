/**
 * @vitest-environment jsdom
 */
import { readFile } from 'node:fs/promises';
import { parse as parseCss, type AtRule, type Rule } from 'postcss';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { bus } from '../../core/events.ts';
import { COMPACT_LAYOUT_QUERY } from '../../core/layout-breakpoints.ts';
import { resetState, setState } from '../../core/state.ts';
import type { DataConnection, StandardOperatorFileUplinkProgress } from '../../types/index.ts';
import { initToast, showToast, showLoader, updateLoader } from '../toast.ts';
import { __resetModalStackForTests, syncOverlayState } from '../dom.ts';

let uplinkSequence = 0;

function headerLoaderText(): string {
  return document.querySelector<HTMLElement>('.header-loading-text-content')?.textContent ?? '';
}

function headerProgressPercent(): number {
  const transform = document.getElementById('header-progress-bg')?.style.transform ?? '';
  const scale = Number.parseFloat(transform.match(/^scaleX\(([^)]+)\)$/)?.[1] ?? '0');
  return scale * 100;
}

function expectHeaderProgress(percent: number): void {
  expect(headerProgressPercent()).toBeCloseTo(percent, 4);
}

// The status's accessible name excludes its visible percent. While a loader shows,
// the header has a progress bar screen readers hear, named by the status box.
// The bar is its own empty element (#header-progress) over the fill's full
// extent, never the fill: the fill is scaled with the value, and a box that
// grows and moves with the value makes NVDA speak every whole percent, while
// an empty one at 0 is offscreen to it. These are the attributes the bar
// carries while a loader shows.
const PROGRESS_ARIA = [
  'role',
  'aria-labelledby',
  'aria-valuemin',
  'aria-valuemax',
  'aria-valuenow',
];

interface HeaderProgressBar {
  role: string | null;
  labelledBy: string | null;
  min: string | null;
  max: string | null;
  now: string | null;
  /** The role and aria attributes on the fill, which only paints: always none. */
  onFill: string[];
}

/** An idle header exposes no progress bar. */
const HEADER_PROGRESS_IDLE: HeaderProgressBar = {
  role: null,
  labelledBy: null,
  min: null,
  max: null,
  now: null,
  onFill: [],
};

function roleAndAria(element: Element): string[] {
  return element.getAttributeNames().filter((name) => name === 'role' || name.startsWith('aria-'));
}

function headerProgressBar(): HeaderProgressBar {
  const bar = document.getElementById('header-progress')!;
  return {
    role: bar.getAttribute('role'),
    labelledBy: bar.getAttribute('aria-labelledby'),
    min: bar.getAttribute('aria-valuemin'),
    max: bar.getAttribute('aria-valuemax'),
    now: bar.getAttribute('aria-valuenow'),
    onFill: roleAndAria(document.getElementById('header-progress-bg')!),
  };
}

/** The bar while a loader shows; `now` is null while its progress is unknown. */
function progressBarAt(now: string | null): HeaderProgressBar {
  return {
    role: 'progressbar',
    labelledBy: 'header-loading-text',
    min: '0',
    max: '100',
    now,
    onFill: [],
  };
}

/**
 * Watches the progress bar's attributes: `writes` lists each one written
 * since the last call, a write of the same value included.
 */
function watchHeaderProgressBar(): { writes: () => (string | null)[]; stop: () => void } {
  const delivered: MutationRecord[] = [];
  const observer = new MutationObserver((records) => {
    delivered.push(...records);
  });
  observer.observe(document.getElementById('header-progress')!, {
    attributes: true,
    attributeFilter: PROGRESS_ARIA,
  });
  return {
    writes: () =>
      [...delivered.splice(0), ...observer.takeRecords()].map((record) => record.attributeName),
    stop: () => observer.disconnect(),
  };
}

function installAnimationFrameHarness(): {
  request: ReturnType<typeof vi.fn>;
  cancel: ReturnType<typeof vi.fn>;
  pending: () => number;
  step: (timestamp: number) => void;
} {
  let nextId = 1;
  const callbacks = new Map<number, FrameRequestCallback>();
  const request = vi.fn((callback: FrameRequestCallback) => {
    const id = nextId++;
    callbacks.set(id, callback);
    return id;
  });
  const cancel = vi.fn((id: number) => {
    callbacks.delete(id);
  });
  vi.stubGlobal('requestAnimationFrame', request);
  vi.stubGlobal('cancelAnimationFrame', cancel);
  vi.stubGlobal('matchMedia', vi.fn().mockReturnValue({ matches: false }));

  return {
    request,
    cancel,
    pending: () => callbacks.size,
    step: (timestamp: number) => {
      const pending = [...callbacks.values()];
      callbacks.clear();
      pending.forEach((callback) => callback(timestamp));
    },
  };
}

/**
 * jsdom lays nothing out. This stands for the header status's clamp: its text
 * takes one 18px line per `perLine()` characters, and the clamp shows two of
 * them, so a status of more than two lines would be cut. In the count layout
 * the words, as text or from data-words, end their second line before room
 * for the count, so that line takes as many characters fewer as the count
 * has, and the layout is two lines tall. A range over the words as text
 * reaches down to the line of its last character.
 */
function stubStatusClamp(perLine: () => number): () => void {
  const isStatus = (element: Element) => element.classList.contains('header-loading-text-content');
  const countOf = (status: Element | null | undefined) =>
    status?.querySelector<HTMLElement>(':scope > .header-loading-text-count')?.dataset.count;
  const linesOf = (characters: number, room: number) => {
    const line = perLine();
    if (characters <= line) return 1;
    if (characters <= 2 * line - room) return 2;
    return 2 + Math.ceil((characters - (2 * line - room)) / line);
  };
  const lines = (element: Element) => {
    const count = countOf(element);
    if (count === undefined) {
      return Math.max(1, Math.ceil((element.textContent ?? '').length / perLine()));
    }
    const words = element.querySelector<HTMLElement>(':scope > .header-loading-text-words')!;
    return linesOf((words.textContent || words.dataset.words || '').length, count.length);
  };
  const scroll = vi.spyOn(Element.prototype, 'scrollHeight', 'get').mockImplementation(function (
    this: Element,
  ) {
    return isStatus(this) ? lines(this) * 18 : 0;
  });
  const client = vi.spyOn(Element.prototype, 'clientHeight', 'get').mockImplementation(function (
    this: Element,
  ) {
    if (!isStatus(this)) return 0;
    return countOf(this) === undefined ? Math.min(2, lines(this)) * 18 : 36;
  });
  Object.defineProperty(Range.prototype, 'getBoundingClientRect', {
    configurable: true,
    value(this: Range) {
      const status = this.endContainer.parentElement?.parentElement;
      const room = countOf(status)?.length ?? 0;
      return new DOMRect(0, 0, 0, linesOf(this.endOffset, room) * 18);
    },
  });
  return () => {
    scroll.mockRestore();
    client.mockRestore();
    Reflect.deleteProperty(Range.prototype, 'getBoundingClientRect');
  };
}

/** A ResizeObserver whose size changes a test delivers. */
class TestResizeObserver {
  static live: TestResizeObserver[] = [];
  readonly targets = new Set<Element>();

  constructor(private readonly callback: ResizeObserverCallback) {
    TestResizeObserver.live.push(this);
  }

  observe(target: Element): void {
    this.targets.add(target);
  }

  unobserve(target: Element): void {
    this.targets.delete(target);
  }

  disconnect(): void {
    this.targets.clear();
  }

  /** Every element some observer watches now. */
  static watched(): Element[] {
    return TestResizeObserver.live.flatMap((observer) => [...observer.targets]);
  }

  /** Tells every observer that each element it watches changed size. */
  static resize(): void {
    for (const observer of TestResizeObserver.live) {
      if (observer.targets.size === 0) continue;
      const entries = [...observer.targets].map((target) => ({ target }) as ResizeObserverEntry);
      observer.callback(entries, observer as unknown as ResizeObserver);
    }
  }
}

/** The text a reader gets from an element: its text outside aria-hidden parts. */
function readerText(element: Element): string {
  let text = '';
  for (const node of element.childNodes) {
    if (node.nodeType === Node.TEXT_NODE) text += (node as Text).data;
    else if (node instanceof Element && node.getAttribute('aria-hidden') !== 'true') {
      text += readerText(node);
    }
  }
  return text;
}

/**
 * The count layout of a status text element (css/style.css): a visually
 * hidden copy of the whole status, its only text, then two aria-hidden parts
 * drawn from their data, the count and the words, which hold room for the
 * count. The count comes before the words: WebKit's clamp takes a part after
 * them for more lines. Null for plain text.
 */
function countLayout(content: Element): {
  reader: string | null;
  count: string | undefined;
  room: string | undefined;
  words: string | undefined;
} | null {
  if (!content.hasAttribute('data-status-count')) return null;
  const [reader, drawn, words, ...rest] = [...content.childNodes] as HTMLElement[];
  expect(rest).toEqual([]);
  expect(reader!.className).toBe('sr-only');
  expect(reader!.getAttribute('aria-hidden')).toBeNull();
  expect(drawn!.className).toBe('header-loading-text-count');
  expect(words!.className).toBe('header-loading-text-words');
  for (const part of [drawn!, words!]) expect(part.getAttribute('aria-hidden')).toBe('true');
  expect(drawn!.childNodes).toHaveLength(0);
  const [room, ...more] = [...words!.childNodes] as HTMLElement[];
  expect(more).toEqual([]);
  expect(room!.className).toBe('header-loading-text-room');
  expect(room!.childNodes).toHaveLength(0);
  return {
    reader: reader!.textContent,
    count: drawn!.dataset.count,
    room: room!.dataset.count,
    words: words!.dataset.words,
  };
}

function uplinkProgress(
  overrides: Partial<StandardOperatorFileUplinkProgress> = {},
): StandardOperatorFileUplinkProgress {
  return {
    direction: 'send',
    phase: 'waiting',
    requestId: `request-${uplinkSequence}`,
    sessionId: `session-${++uplinkSequence}`,
    fileName: 'song.flac',
    loaded: 0,
    total: 100,
    ...overrides,
  };
}

beforeEach(() => {
  vi.useFakeTimers();
  // Keep legacy behavior assertions synchronous; focused animation tests
  // install a real frame queue and opt back into motion explicitly.
  vi.stubGlobal('matchMedia', vi.fn().mockReturnValue({ matches: true }));
  resetState();

  document.body.innerHTML = `
    <div id="toast"><span id="toast-msg"></span></div>
    <header id="main-header">
      <div id="header-progress-bg" style="transform: scaleX(0)"></div>
      <div id="header-progress"></div>
      <div class="header-safe-content">
        <span id="header-loading-text">
          <span class="header-loading-text-content"></span>
        </span>
      </div>
    </header>
  `;
  initToast();
});

afterEach(() => {
  for (const id of ['loader-a', 'loader-b', 'loader-p', 'remote-upload', 'removed-loader']) {
    showLoader(false, undefined, id);
  }
  showLoader(false);
  vi.runOnlyPendingTimers();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  document.body.innerHTML = '';
});

describe('standard operator file uplink feedback', () => {
  it('shows determinate sender progress, caps assembly at 99%, and closes at 100%', () => {
    const progress = uplinkProgress();

    bus.emit('standard-room:operator-file-uplink-progress', progress);
    expect(document.getElementById('main-header')!.classList.contains('loading')).toBe(true);
    expect(headerLoaderText()).toBe('Sending file\u2026');
    expectHeaderProgress(0);

    bus.emit('standard-room:operator-file-uplink-progress', {
      ...progress,
      phase: 'uploading',
      loaded: 50,
    });
    expectHeaderProgress(50);

    bus.emit('standard-room:operator-file-uplink-progress', {
      ...progress,
      phase: 'assembling',
      loaded: 100,
    });
    expectHeaderProgress(99);

    bus.emit('standard-room:operator-file-uplink-progress', {
      ...progress,
      phase: 'complete',
      loaded: 100,
    });
    expect(document.getElementById('main-header')!.classList.contains('loading')).toBe(false);
    expectHeaderProgress(100);

    vi.advanceTimersByTime(400);
    expectHeaderProgress(0);
  });

  it("exposes the operator uplink's progress until it completes or fails", () => {
    const progress = uplinkProgress();

    bus.emit('standard-room:operator-file-uplink-progress', progress);
    expect(headerProgressBar()).toEqual(progressBarAt('0'));

    bus.emit('standard-room:operator-file-uplink-progress', {
      ...progress,
      phase: 'uploading',
      loaded: 50,
    });
    expect(headerProgressBar()).toEqual(progressBarAt('50'));

    // Assembly holds at 99: 100 is kept for completion.
    bus.emit('standard-room:operator-file-uplink-progress', {
      ...progress,
      phase: 'assembling',
      loaded: 100,
    });
    expect(headerProgressBar()).toEqual(progressBarAt('99'));

    bus.emit('standard-room:operator-file-uplink-progress', {
      ...progress,
      phase: 'complete',
      loaded: 100,
    });
    // The bar ends with the upload; the fill fades out full until the reset.
    expect(headerProgressBar()).toEqual(HEADER_PROGRESS_IDLE);
    expectHeaderProgress(100);

    const failing = uplinkProgress();
    bus.emit('standard-room:operator-file-uplink-progress', failing);
    expect(headerProgressBar()).toEqual(progressBarAt('0'));

    bus.emit('standard-room:operator-file-uplink-progress', {
      ...failing,
      phase: 'error',
      code: 'upload-failed',
    });
    expect(headerProgressBar()).toEqual(HEADER_PROGRESS_IDLE);
  });

  it('shows the current batch position and a truncated file name', () => {
    const progress = uplinkProgress({
      fileIndex: 1,
      fileCount: 3,
      fileName: 'a-very-long-orchestra-master-recording.flac',
    });

    bus.emit('standard-room:operator-file-uplink-progress', progress);

    expect(headerLoaderText()).toBe('Sending file… 2/3 · a-very-long-orch….flac');
  });

  it('ignores host receive progress', () => {
    bus.emit('standard-room:operator-file-uplink-progress', {
      ...uplinkProgress(),
      direction: 'receive',
      phase: 'uploading',
      loaded: 50,
    });

    expect(document.getElementById('main-header')!.classList.contains('loading')).toBe(false);
    expect(document.getElementById('toast')!.classList.contains('show')).toBe(false);
  });

  it('keeps a newer file loader when an older session terminates late', () => {
    const older = uplinkProgress({ fileName: 'older.flac' });
    const newer = uplinkProgress({ fileName: 'newer.wav' });

    bus.emit('standard-room:operator-file-uplink-progress', older);
    bus.emit('standard-room:operator-file-uplink-progress', newer);
    bus.emit('standard-room:operator-file-uplink-progress', {
      ...older,
      phase: 'error',
      code: 'upload-failed',
    });

    expect(document.getElementById('main-header')!.classList.contains('loading')).toBe(true);
    expect(headerLoaderText()).toBe('Sending file\u2026');
    expectHeaderProgress(0);

    bus.emit('standard-room:operator-file-uplink-progress', {
      ...newer,
      phase: 'complete',
      loaded: newer.total,
    });
  });

  it('maps terminal errors and does not replay a duplicate terminal toast', () => {
    setState('network.appRole', 'guest');
    const hostConnection: DataConnection = {
      peer: 'host',
      open: true,
      send: vi.fn(),
      close: vi.fn(),
      on: () => undefined,
    };
    setState('network.hostConn', hostConnection);
    setState('network.isOperator', true);
    setState('network.standardRoomCapabilities', ['asset.upload']);
    const revoked = uplinkProgress();
    bus.emit('standard-room:operator-file-uplink-progress', {
      ...revoked,
      phase: 'error',
      code: 'operator-revoked',
    });
    expect(document.getElementById('toast-msg')!.innerText).toBe(
      'Media management permission required',
    );

    const invalid = uplinkProgress();
    bus.emit('standard-room:operator-file-uplink-progress', {
      ...invalid,
      phase: 'error',
      code: 'invalid-file',
    });
    expect(document.getElementById('toast-msg')!.innerText).toBe('No supported audio files to add');

    const tooLarge = uplinkProgress();
    bus.emit('standard-room:operator-file-uplink-progress', {
      ...tooLarge,
      phase: 'error',
      code: 'file-too-large',
    });
    expect(document.getElementById('toast-msg')!.innerText).toBe('File too large (200 MB max)');

    const busy = uplinkProgress();
    bus.emit('standard-room:operator-file-uplink-progress', {
      ...busy,
      phase: 'error',
      code: 'host-busy',
    });
    expect(document.getElementById('toast-msg')!.innerText).toBe(
      'Host is processing another file\nTry again soon',
    );

    const full = uplinkProgress();
    bus.emit('standard-room:operator-file-uplink-progress', {
      ...full,
      phase: 'error',
      code: 'queue-full',
    });
    expect(document.getElementById('toast-msg')!.innerText).toBe('The playlist is full');

    const network = uplinkProgress();
    const terminal: StandardOperatorFileUplinkProgress = {
      ...network,
      phase: 'error',
      code: 'upload-failed',
    };
    bus.emit('standard-room:operator-file-uplink-progress', terminal);
    expect(document.getElementById('toast-msg')!.innerText).toBe('A network error occurred');

    vi.advanceTimersByTime(1500);
    bus.emit('standard-room:operator-file-uplink-progress', terminal);
    vi.advanceTimersByTime(500);
    expect(document.getElementById('toast')!.classList.contains('show')).toBe(false);
  });

  it('says why an upload ended when only its permission was taken', () => {
    setState('network.isOperator', true);
    setState('network.standardRoomCapabilities', ['effects.control']);
    const progress = uplinkProgress();
    bus.emit('standard-room:operator-file-uplink-progress', progress);
    bus.emit('standard-room:operator-file-uplink-progress', {
      ...progress,
      phase: 'aborted',
      code: 'operator-revoked',
    });

    expect(document.getElementById('toast-msg')!.innerText).toBe(
      'Media management permission required',
    );
  });

  it('does not duplicate the normal operator-revoked toast for an active uplink', () => {
    setState('network.isOperator', true);
    const progress = uplinkProgress();
    bus.emit('standard-room:operator-file-uplink-progress', progress);
    setState('network.isOperator', false);
    bus.emit('standard-room:operator-file-uplink-progress', {
      ...progress,
      phase: 'aborted',
      code: 'operator-revoked',
    });

    expect(document.getElementById('toast')!.classList.contains('show')).toBe(false);
  });

  it('names a lost network only when the link was not given up on purpose', () => {
    const lose = (): void => {
      const progress = uplinkProgress();
      bus.emit('standard-room:operator-file-uplink-progress', progress);
      bus.emit('standard-room:operator-file-uplink-progress', {
        ...progress,
        phase: 'aborted',
        code: 'connection-lost',
      });
    };
    setState('network.isIntentionalDisconnect', true);
    lose();
    expect(document.getElementById('toast')!.classList.contains('show')).toBe(false);

    setState('network.isIntentionalDisconnect', false);
    lose();
    expect(document.getElementById('toast-msg')!.innerText).toBe('A network error occurred');
  });

  it('closes quietly when the user cancels', () => {
    const progress = uplinkProgress();
    bus.emit('standard-room:operator-file-uplink-progress', progress);
    bus.emit('standard-room:operator-file-uplink-progress', {
      ...progress,
      phase: 'aborted',
      code: 'cancelled',
    });

    expect(document.getElementById('main-header')!.classList.contains('loading')).toBe(false);
    expect(document.getElementById('toast')!.classList.contains('show')).toBe(false);
  });

  it('does not duplicate the uplink listener when initialized again', () => {
    initToast();
    initToast();

    expect(bus.debug()['standard-room:operator-file-uplink-progress']).toBe(1);
  });
});

describe('standard queue mutation feedback', () => {
  it('distinguishes a late host, queue conflicts, and capacity', () => {
    bus.emit('standard-room:queue-mutation-failed', 'accept-timeout', null);
    expect(document.getElementById('toast-msg')!.innerText).toBe(
      'Waiting for the host device to respond\nYour request may take effect later',
    );

    bus.emit('standard-room:queue-mutation-failed', 'rejected', 'invalid-target');
    expect(document.getElementById('toast-msg')!.innerText).toBe(
      'The playlist changed\nPlease try again',
    );

    bus.emit('standard-room:queue-mutation-failed', 'rejected', 'queue-full');
    expect(document.getElementById('toast-msg')!.innerText).toBe('The playlist is full');

    bus.emit('standard-room:queue-mutation-failed', 'rejected', 'unauthorized');
    expect(document.getElementById('toast-msg')!.innerText).toBe(
      'Media management permission required',
    );

    bus.emit('standard-room:queue-mutation-failed', 'rejected', 'demo-active');
    expect(document.getElementById('toast-msg')!.innerText).toBe(
      'The host is running the tour\nPlease try again after it ends',
    );

    bus.emit('standard-room:queue-mutation-failed', 'rejected', 'system-audio');
    expect(document.getElementById('toast-msg')!.innerText).toBe('Sharing system audio');
  });

  it('tells a list YouTube refuses from one that is too long', () => {
    bus.emit('standard-room:queue-mutation-failed', 'rejected', 'playlist-refused');
    expect(document.getElementById('toast-msg')!.innerText).toContain("This link can't be added");

    bus.emit('standard-room:queue-mutation-failed', 'rejected', 'playlist-too-long');
    expect(document.getElementById('toast-msg')!.innerText).toContain('This playlist is too long');
  });
});

describe('showToast', () => {
  it('shows toast with message text', () => {
    showToast('Hello!');
    const toast = document.getElementById('toast')!;
    const msg = document.getElementById('toast-msg')!;
    expect(toast.classList.contains('show')).toBe(true);
    expect(msg.innerText).toBe('Hello!');
  });

  it('shows a silent toast without reading it aloud, and reads the next one', () => {
    showToast('Read elsewhere', { silent: true });
    const msg = document.getElementById('toast-msg')!;
    expect(document.getElementById('toast')!.classList.contains('show')).toBe(true);
    expect(msg.innerText).toBe('Read elsewhere');
    expect(msg.getAttribute('aria-hidden')).toBe('true');

    showToast('Hello!');
    expect(msg.hasAttribute('aria-hidden')).toBe(false);
  });

  it('keeps a notice on screen when a yielding one follows it', () => {
    const msg = document.getElementById('toast-msg')!;
    showToast('Deleted');
    vi.advanceTimersByTime(1500);
    expect(showToast('Preparing', { yields: true })).toBe(0);
    expect(msg.innerText).toBe('Deleted');

    vi.advanceTimersByTime(500);
    expect(document.getElementById('toast')!.classList.contains('show')).toBe(false);
    showToast('Preparing', { yields: true });
    expect(msg.innerText).toBe('Preparing');
  });

  it('keeps a kept notice on screen when routine progress follows it', () => {
    const msg = document.getElementById('toast-msg')!;
    showToast('Read this', { keepReadable: true });
    showToast('Uploading', { givesWay: true });
    expect(msg.innerText).toBe('Read this');
    showToast('Failed');
    expect(msg.innerText).toBe('Failed');

    showToast('Uploading', { givesWay: true });
    expect(msg.innerText).toBe('Uploading');
    showToast('Uploaded', { givesWay: true });
    expect(msg.innerText).toBe('Uploaded');

    showToast('Read this', { keepReadable: true });
    vi.advanceTimersByTime(2000);
    showToast('Uploading', { givesWay: true });
    expect(msg.innerText).toBe('Uploading');
  });

  it('auto-hides toast after 2000ms', () => {
    showToast('Temp');
    const toast = document.getElementById('toast')!;
    expect(toast.classList.contains('show')).toBe(true);

    vi.advanceTimersByTime(2000);
    expect(toast.classList.contains('show')).toBe(false);
  });

  it('resets timer on rapid successive calls', () => {
    showToast('First');
    vi.advanceTimersByTime(1500);

    showToast('Second');
    const msg = document.getElementById('toast-msg')!;
    expect(msg.innerText).toBe('Second');

    // Crossing the first toast's original deadline must not hide the successor.
    vi.advanceTimersByTime(500);
    const toast = document.getElementById('toast')!;
    expect(toast.classList.contains('show')).toBe(true);

    vi.advanceTimersByTime(1500);
    expect(toast.classList.contains('show')).toBe(false);
  });

  it('handles null message gracefully', () => {
    showToast(null);
    const msg = document.getElementById('toast-msg')!;
    expect(msg.innerText).toBe('');
  });

  it('handles undefined message gracefully', () => {
    showToast(undefined);
    const msg = document.getElementById('toast-msg')!;
    expect(msg.innerText).toBe('');
  });

  it('converts number to string', () => {
    showToast(42);
    const msg = document.getElementById('toast-msg')!;
    expect(msg.innerText).toBe('42');
  });

  it('truncates a long value after a colon and preserves its file extension', () => {
    const filename = `${'A very long recording of the rehearsal '.repeat(3)}take 7.m4a`;
    showToast(`File read error: ${filename}`);
    const msg = document.getElementById('toast-msg')!;

    const [prefix, value] = msg.innerText.split(': ');
    expect(prefix).toBe('File read error');
    expect(Array.from(value ?? '')).toHaveLength(64);
    expect(value).toContain('…');
    expect(value?.endsWith('.m4a')).toBe(true);
    expect(msg.title).toBe(`File read error: ${filename}`);
  });

  it('truncates a long value after a full-width colon as well', () => {
    // Chinese and Japanese templates such as "文件读取错误：{{name}}".
    const filename = `${'一段很长的排练录音文件名称'.repeat(8)}.m4a`;
    showToast(`文件读取错误：${filename}`);
    const msg = document.getElementById('toast-msg')!;

    const [prefix, value] = msg.innerText.split('：');
    expect(prefix).toBe('文件读取错误');
    expect(Array.from(value ?? '')).toHaveLength(64);
    expect(value?.endsWith('….m4a')).toBe(true);
  });

  it('truncates long quoted values per line', () => {
    showToast('Decoding "This is a very very very long song filename.mp3" took too long');
    const msg = document.getElementById('toast-msg')!;

    const quoted = msg.innerText.match(/"([^"]+)"/)?.[1] ?? '';
    expect(Array.from(quoted)).toHaveLength(28);
    expect(quoted).toContain('…');
    expect(quoted.endsWith('.mp3')).toBe(true);
    expect(msg.innerText).toMatch(/^Decoding ".+" took too long$/);
    expect(msg.title).toContain('This is a very very very long song filename.mp3');
  });

  it('shows long authored copy in full instead of cutting it', () => {
    // Owner decision 2026-10-15: a long sentence wraps in the toast.
    const copy =
      'Tu cuenta se está eliminando\n' +
      'Los permisos PRO se están retirando de forma segura y la eliminación finalizará automáticamente';
    showToast(copy);
    const msg = document.getElementById('toast-msg')!;

    expect(msg.innerText).toBe(copy);
    expect(msg.innerText).not.toContain('…');
    expect(msg.title).toBe('');
  });

  it('keeps manual line breaks and cuts only a runaway line', () => {
    const runaway = 'x'.repeat(200);
    showToast(`Remote file share failed\n${runaway}`);
    const msg = document.getElementById('toast-msg')!;

    const lines = msg.innerText.split('\n');
    expect(lines).toHaveLength(2);
    expect(lines[0]).toBe('Remote file share failed');
    expect(Array.from(lines[1] ?? '')).toHaveLength(120);
    expect(lines[1]?.endsWith('…')).toBe(true);
  });

  it('keeps a long toast up long enough to read, up to 7 seconds', () => {
    const toast = document.getElementById('toast')!;
    // 95 characters at 50 ms each.
    showToast('y'.repeat(95));
    vi.advanceTimersByTime(4700);
    expect(toast.classList.contains('show')).toBe(true);
    vi.advanceTimersByTime(50);
    expect(toast.classList.contains('show')).toBe(false);

    // 200 characters would take 10 seconds; the cap keeps it at 7.
    showToast(`${'z'.repeat(100)}\n${'z'.repeat(100)}`);
    vi.advanceTimersByTime(6999);
    expect(toast.classList.contains('show')).toBe(true);
    vi.advanceTimersByTime(1);
    expect(toast.classList.contains('show')).toBe(false);
  });

  it('never shortens a requested display time', () => {
    const toast = document.getElementById('toast')!;
    showToast('Camera preview did not start', { durationMs: 6000 });
    vi.advanceTimersByTime(5999);
    expect(toast.classList.contains('show')).toBe(true);
    vi.advanceTimersByTime(1);
    expect(toast.classList.contains('show')).toBe(false);
  });

  it('says when a toast has faded out, by the time the sheet fades it', async () => {
    const fade = parseCss(await readFile('css/style.css', 'utf8'));
    const seconds: number[] = [];
    fade.walkRules('.toast', (rule) => {
      rule.walkDecls('transition', ({ value }) => {
        seconds.push(Number(value.match(/opacity ([\d.]+)s/u)?.[1]));
      });
    });
    expect(seconds).toHaveLength(1);
    const fadeMs = seconds[0]! * 1000;

    expect(showToast('Track added')).toBe(2000 + fadeMs);
    // 95 characters at 50 ms each.
    expect(showToast('y'.repeat(95))).toBe(4750 + fadeMs);
    expect(showToast('Camera preview did not start', { durationMs: 6000 })).toBe(6000 + fadeMs);
  });

  // A hidden toast stays in the page, where a screen reader could still find it.
  it('empties the text once the toast has faded out', () => {
    const msgEl = document.getElementById('toast-msg')!;
    showToast('Copied');
    vi.advanceTimersByTime(2000);
    expect(msgEl.innerText).toBe('Copied');
    vi.advanceTimersByTime(200);
    expect(msgEl.innerText).toBe('');

    showToast('First');
    vi.advanceTimersByTime(2100);
    showToast('Second');
    vi.advanceTimersByTime(1000);
    expect(msgEl.innerText).toBe('Second');
  });

  it('stands above what its message asks for where it would lie over it', () => {
    const toast = document.getElementById('toast')!;
    const field = document.createElement('div');
    document.body.append(field);
    const place = (top: number, bottom: number): void => {
      field.getBoundingClientRect = () => ({ top, bottom }) as DOMRect;
    };
    Object.defineProperty(toast, 'offsetTop', { value: 380, configurable: true });
    Object.defineProperty(toast, 'offsetHeight', { value: 78, configurable: true });

    // Its usual place ends at 458px: 8px above a field at 360px is 106px up.
    place(360, 430);
    showToast('No camera permission', { above: field });
    expect(toast.style.marginBottom).toBe('106px');
    // The next toast is back at the usual place.
    showToast('Copied');
    expect(toast.style.marginBottom).toBe('');
    // Nothing moves where the two do not meet.
    for (const [top, bottom] of [
      [280, 380],
      [458, 530],
    ] as const) {
      place(top, bottom);
      showToast('No camera permission', { above: field });
      expect(toast.style.marginBottom).toBe('');
    }
    // It never leaves the screen.
    place(20, 460);
    showToast('No camera permission', { above: field });
    expect(toast.style.marginBottom).toBe('380px');
  });

  it('falls back to console.info when DOM elements missing', () => {
    document.body.innerHTML = '';
    const spy = vi.spyOn(console, 'info').mockImplementation(() => {});
    showToast('No DOM');
    expect(spy).toHaveBeenCalledWith('[Toast]', 'No DOM');
  });
});

// A window on top makes the rest of the page inert (src/ui/dom.ts), the toast
// included, so a screen reader no longer hears it. A window whose own actions
// answer through toasts, such as the media picker that stays open while a
// system audio share gets ready, carries a hidden status for them.
describe('toast under a window that holds the page inert', () => {
  function mountPicker(): { picker: HTMLElement; status: HTMLElement } {
    document.body.insertAdjacentHTML(
      'beforeend',
      `<div id="media-source-overlay" role="dialog" aria-modal="true" tabindex="-1">
        <button id="btn-system-audio">System Audio</button>
        <p id="media-source-status" class="sr-only" role="status" aria-live="polite"
          aria-atomic="true" data-toast-echo></p>
      </div>`,
    );
    return {
      picker: document.getElementById('media-source-overlay')!,
      status: document.getElementById('media-source-status')!,
    };
  }

  function openPicker(picker: HTMLElement): void {
    picker.classList.add('active');
    syncOverlayState('media-source-overlay');
  }

  afterEach(() => {
    __resetModalStackForTests();
  });

  it('leaves a toast that would lie over its panel to the screen reader', () => {
    const { picker, status } = mountPicker();
    openPicker(picker);
    const toast = document.getElementById('toast')!;
    const panel = picker.querySelector('button')!;
    const place = (element: HTMLElement, top: number, height: number): void => {
      Object.defineProperty(element, 'offsetTop', { value: top, configurable: true });
      Object.defineProperty(element, 'offsetHeight', { value: height, configurable: true });
    };
    place(panel, 100, 200);

    place(toast, 304, 69);
    showToast('Automatic sync was just attempted', { clearOf: panel });
    expect(toast.classList.contains('show')).toBe(false);
    vi.advanceTimersByTime(100);
    expect(status.textContent).toBe('Automatic sync was just attempted');
    vi.advanceTimersByTime(3000);
    expect(status.textContent).toBe('');

    place(toast, 312, 69);
    showToast('Automatic sync was just attempted', { clearOf: panel });
    expect(toast.classList.contains('show')).toBe(true);
    vi.advanceTimersByTime(100);
    expect(status.textContent).toBe('Automatic sync was just attempted');
  });

  it('repeats the toast in the top window until the toast hides', () => {
    const { picker, status } = mountPicker();
    openPicker(picker);
    const toast = document.getElementById('toast')!;
    expect(toast.closest('[inert]')).not.toBeNull();
    expect(toast.getAttribute('aria-hidden')).toBe('true');

    showToast('"Share audio" was not enabled\nPlease try again');

    // A window can open together with its toast. A status that appears with
    // its text already in it is often not read, so the text follows.
    expect(status.textContent).toBe('');
    vi.advanceTimersByTime(100);
    expect(status.textContent).toBe('"Share audio" was not enabled\nPlease try again');
    // 45 characters at 50 ms each.
    vi.advanceTimersByTime(2149);
    expect(toast.classList.contains('show')).toBe(true);
    expect(status.textContent).toBe('"Share audio" was not enabled\nPlease try again');
    vi.advanceTimersByTime(1);
    expect(toast.classList.contains('show')).toBe(false);
    expect(status.textContent).toBe('');
  });

  it('keeps only the latest toast and stays quiet once the toast can be heard itself', () => {
    const { picker, status } = mountPicker();
    openPicker(picker);
    showToast('Audio sharing was cancelled');
    showToast('Could not start system audio sharing');
    vi.advanceTimersByTime(100);
    expect(status.textContent).toBe('Could not start system audio sharing');

    picker.classList.remove('active');
    syncOverlayState();
    expect(document.getElementById('toast')!.closest('[inert]')).toBeNull();
    showToast('Track added');
    vi.advanceTimersByTime(100);

    expect(document.getElementById('toast-msg')!.innerText).toBe('Track added');
    expect(status.textContent).toBe('');
  });

  it('does not speak through a window that another window covers', () => {
    const { picker, status } = mountPicker();
    openPicker(picker);
    document.body.insertAdjacentHTML(
      'beforeend',
      '<div id="dialog-overlay" class="show" role="dialog"><button>OK</button></div>',
    );
    syncOverlayState('dialog-overlay');
    expect(picker.closest('[inert]')).not.toBeNull();

    showToast('Saved');
    vi.advanceTimersByTime(100);

    expect(status.textContent).toBe('');
  });
});

describe('toast that waits for a window', () => {
  const text = () => document.getElementById('toast-msg')!.innerText;
  const shown = () => document.getElementById('toast')!.classList.contains('show');

  function setDialogOpen(open: boolean): void {
    if (!document.getElementById('dialog-overlay')) {
      document.body.insertAdjacentHTML(
        'beforeend',
        '<div id="dialog-overlay" role="dialog"><button>OK</button></div>',
      );
    }
    document.getElementById('dialog-overlay')!.classList.toggle('show', open);
    syncOverlayState(open ? 'dialog-overlay' : undefined);
  }

  afterEach(() => {
    __resetModalStackForTests();
  });

  it('shows at once while no window is open', () => {
    showToast('Effects are off', { afterWindow: () => true });
    expect(shown()).toBe(true);
    expect(text()).toBe('Effects are off');
  });

  it('waits for an open window and shows once it closes', () => {
    setDialogOpen(true);
    showToast('Effects are off', { afterWindow: () => true });
    vi.advanceTimersByTime(10_000);
    expect(shown()).toBe(false);

    setDialogOpen(false);
    expect(shown()).toBe(true);
    expect(text()).toBe('Effects are off');

    // Once only: the next window has nothing left to wait for.
    vi.advanceTimersByTime(2000);
    expect(shown()).toBe(false);
    setDialogOpen(true);
    setDialogOpen(false);
    expect(shown()).toBe(false);
  });

  it('makes room for a window that opens over it', () => {
    showToast('Effects are off', { afterWindow: () => true });
    setDialogOpen(true);
    expect(shown()).toBe(false);
    setDialogOpen(false);
    expect(shown()).toBe(true);
    expect(text()).toBe('Effects are off');
  });

  it('runs out as usual when a window opens a second later', () => {
    showToast('Track added', { afterWindow: () => true });
    vi.advanceTimersByTime(1000);
    setDialogOpen(true);
    expect(shown()).toBe(true);
    vi.advanceTimersByTime(1000);
    expect(shown()).toBe(false);

    // The window was not opened by the same action, so nothing comes back.
    vi.advanceTimersByTime(60_000);
    setDialogOpen(false);
    expect(shown()).toBe(false);
  });

  it('is dropped when it no longer holds after the window', () => {
    let youtube = true;
    setDialogOpen(true);
    showToast('Effects are off', { afterWindow: () => youtube });
    youtube = false;
    setDialogOpen(false);
    expect(shown()).toBe(false);
  });

  it('lets another toast finish first', () => {
    setDialogOpen(true);
    showToast('Effects are off', { afterWindow: () => true });
    showToast('A device left');
    setDialogOpen(false);
    expect(text()).toBe('A device left');
    vi.advanceTimersByTime(2000);
    expect(shown()).toBe(true);
    expect(text()).toBe('Effects are off');
  });
});

describe('toast withdrawn by its signal', () => {
  it('goes when the signal aborts', () => {
    const done = new AbortController();
    showToast('Preparing audio', { signal: done.signal });
    done.abort();
    expect(document.getElementById('toast')!.classList.contains('show')).toBe(false);
  });

  it('never takes down a newer toast', () => {
    const done = new AbortController();
    showToast('Preparing audio', { signal: done.signal });
    showToast('A device left');
    done.abort();
    expect(document.getElementById('toast')!.classList.contains('show')).toBe(true);
    expect(document.getElementById('toast-msg')!.innerText).toBe('A device left');
  });
});

describe('toast that says why a track was passed over', () => {
  it('is not replaced by the notice of what comes next, only by other news', () => {
    const message = () => document.getElementById('toast-msg')!.innerText;
    showToast('Video unavailable', { keepReadable: true });
    showToast('The playlist ended', { givesWay: true });
    expect(message()).toBe('Video unavailable');
    showToast('A device left');
    expect(message()).toBe('A device left');
    showToast('The playlist ended', { givesWay: true });
    expect(message()).toBe('The playlist ended');
  });

  it('holds nothing back once it is gone', () => {
    showToast('Video unavailable', { keepReadable: true });
    vi.advanceTimersByTime(60_000);
    showToast('The playlist ended', { givesWay: true });
    expect(document.getElementById('toast-msg')!.innerText).toBe('The playlist ended');
  });
});

describe('toast of normal work over the screensaver', () => {
  it('is left out, while a problem still shows', () => {
    const screensaver = document.createElement('div');
    screensaver.id = 'screensaver-overlay';
    screensaver.className = 'active';
    document.body.appendChild(screensaver);
    const toast = document.getElementById('toast')!;
    try {
      showToast('Preparing audio', { skipOverScreensaver: true });
      expect(toast.classList.contains('show')).toBe(false);
      showToast('Connection lost');
      expect(toast.classList.contains('show')).toBe(true);
    } finally {
      screensaver.remove();
    }
    showToast('Preparing audio', { skipOverScreensaver: true });
    expect(document.getElementById('toast-msg')!.innerText).toBe('Preparing audio');
  });
});

describe('toast stylesheet', () => {
  const declarationsOf = async (selector: string): Promise<Record<string, string>> => {
    const found: Record<string, string> = {};
    parseCss(await readFile('css/style.css', 'utf8')).walkRules((rule) => {
      if (rule.selector !== selector) return;
      rule.walkDecls(({ prop, value }) => {
        found[prop] = value.replace(/\s+/g, ' ');
      });
    });
    return found;
  };

  it('keeps one corner for a long message instead of an egg shape', async () => {
    const pill = await declarationsOf('.toast > span');
    const px = (value: string | undefined) => Number.parseFloat(value ?? '');
    const twoLines = 2 * px(pill['font-size']) * Number(pill['line-height']) + 2 * px(pill.padding);
    // Up to two lines the ends stay round; from three on the corner is fixed.
    expect(px(pill['border-radius'])).toBeGreaterThanOrEqual(twoLines / 2);
    expect(px(pill['border-radius'])).toBeLessThan(twoLines / 2 + 1);
  });

  it("empties the text no sooner than the toast's leaving fade ends", async () => {
    const source = await readFile('src/ui/toast.ts', 'utf8');
    const leaveMs = Number(/const TOAST_FADE_OUT_MS = (\d+);/u.exec(source)?.[1]);
    const fade = /\bopacity ([\d.]+)s/u.exec((await declarationsOf('.toast')).transition ?? '');
    expect(leaveMs).toBe(Number(fade?.[1]) * 1000);
  });

  it('paints the toast text in the main text colour in every theme', async () => {
    const stylesheet = await readFile('css/style.css', 'utf8');
    const colors: { selector: string; value: string }[] = [];
    parseCss(stylesheet).walkRules((rule) => {
      if (!/\.toast\s*>\s*span\b/u.test(rule.selector)) return;
      rule.walkDecls('color', ({ value }) => {
        colors.push({ selector: rule.selector, value });
      });
    });

    // A theme rule of its own must not bring back a fixed colour such as #fff.
    expect(colors.length).toBeGreaterThan(0);
    for (const { selector, value } of colors) expect(value, selector).toBe('var(--text-main)');
  });

  it('keeps Korean words whole and leaves every other language as it breaks', async () => {
    const breaks: string[] = [];
    parseCss(await readFile('css/style.css', 'utf8')).walkRules((rule) => {
      if (!/\.toast\s*>\s*span\b/u.test(rule.selector)) return;
      rule.walkDecls(/^(?:word-break|overflow-wrap)$/u, ({ prop, value }) => {
        breaks.push(`${rule.selector} ${prop}: ${value}`);
      });
    });
    expect(breaks).toEqual([
      'html:lang(ko) .toast > span word-break: keep-all',
      'html:lang(ko) .toast > span overflow-wrap: anywhere',
    ]);
  });
});

describe('showLoader', () => {
  it('rewrites a waiting status when the language changes', () => {
    let word = 'Downloading';
    showLoader(true, () => word);
    expect(headerLoaderText()).toBe('Downloading');

    word = 'ダウンロード中';
    bus.emit('i18n:changed', 'ja');

    expect(headerLoaderText()).toBe('ダウンロード中');
  });

  it('adds loading class when show=true', () => {
    showLoader(true, 'Loading...');
    const header = document.getElementById('main-header')!;
    expect(header.classList.contains('loading')).toBe(true);
  });

  it('sets loading text', () => {
    showLoader(true, 'Downloading...');
    expect(headerLoaderText()).toBe('Downloading...');
  });

  it('removes loading class when show=false', () => {
    showLoader(true, 'Loading...');
    showLoader(false);
    const header = document.getElementById('main-header')!;
    expect(header.classList.contains('loading')).toBe(false);
  });

  it('resets progress bar transform after 400ms delay on hide', () => {
    showLoader(true);
    updateLoader(75);
    showLoader(false);

    expectHeaderProgress(75);

    vi.advanceTimersByTime(400);
    expectHeaderProgress(0);
  });

  it('clears reset timer when showing again quickly', () => {
    showLoader(true);
    updateLoader(50);
    showLoader(false);
    vi.advanceTimersByTime(200);

    showLoader(true);
    vi.advanceTimersByTime(400);

    expect(headerProgressPercent()).not.toBe(0);
  });

  it('preserves background holder state and restores it after the foreground hides', () => {
    showLoader(true, 'Uploading...', 'loader-a');
    updateLoader(20, 'loader-a');
    showLoader(true, 'Downloading...', 'loader-b');
    updateLoader(70, 'loader-b');

    // Background progress is retained without repainting the foreground.
    updateLoader(45, 'loader-a');
    expect(headerLoaderText()).toBe('Downloading...');
    expectHeaderProgress(70);

    showLoader(false, undefined, 'loader-b');
    expect(document.getElementById('main-header')!.classList.contains('loading')).toBe(true);
    expect(headerLoaderText()).toBe('Uploading...');
    expectHeaderProgress(45);
  });

  it('does not let a background holder hide the foreground holder', () => {
    showLoader(true, 'Uploading...', 'loader-a');
    showLoader(true, 'Downloading...', 'loader-b');

    showLoader(false, undefined, 'loader-a');

    expect(document.getElementById('main-header')!.classList.contains('loading')).toBe(true);
    expect(headerLoaderText()).toBe('Downloading...');
  });

  // RO-47: the `_default` holder belongs to the foreground media load, whose
  // writers share it without a token; overlapping flows use named holders.
  it("lets a newer no-ID show take over the foreground load's text", () => {
    showLoader(true, 'Preparing a.mp3');
    updateLoader(40);
    showLoader(true, 'Receiving b.mp3');

    expect(headerLoaderText()).toBe('Receiving b.mp3');
    expectHeaderProgress(40);
    showLoader(false);
    expect(document.getElementById('main-header')!.classList.contains('loading')).toBe(false);
  });

  it('lets a no-ID hide end only the default holder, never a named one', () => {
    showLoader(true, 'Uploading...', 'remote-upload');
    updateLoader(30, 'remote-upload');
    showLoader(true, 'Preparing a.mp3');

    showLoader(false);

    expect(document.getElementById('main-header')!.classList.contains('loading')).toBe(true);
    expect(headerLoaderText()).toBe('Uploading...');
    expectHeaderProgress(30);
  });

  it('does not promote a background holder when it reports new text or progress', () => {
    showLoader(true, 'Upload A', 'loader-a');
    updateLoader(25, 'loader-a');
    showLoader(true, 'Download B', 'loader-b');
    updateLoader(10, 'loader-b');

    showLoader(true, 'Upload A 50%', 'loader-a');
    updateLoader(50, 'loader-a');

    expect(headerLoaderText()).toBe('Download B');
    expectHeaderProgress(10);

    showLoader(false, undefined, 'loader-b');
    expect(headerLoaderText()).toBe('Upload A 50%');
    expectHeaderProgress(50);
  });

  it('reserves the account pill width so long loader text ends before it', () => {
    const header = document.getElementById('main-header')!;
    const actions = document.createElement('div');
    actions.className = 'header-right';
    Object.defineProperty(actions, 'offsetWidth', { configurable: true, value: 88 });
    header.appendChild(actions);

    showLoader(true, 'A long transfer label that would otherwise run under the pill');

    expect(header.style.getPropertyValue('--header-actions-inset')).toBe('100px');
  });
});

describe('header swap that turns back', () => {
  // The compact sidebar's entering status or wordmark waits for the leaving
  // one (css/style.css). A swap that turns back while the side it brings back
  // still shows, at least 10% opaque, drops the wait: a reversed transition
  // holds its whole delay where it stands, so a partly shown side would stop
  // half-faded. So does a swap whose leaving side is under 10% as well: that
  // side only falls from there, so nothing is left to wait for. Otherwise a
  // side under 10% cannot be seen, so it waits as a settled side does and
  // lets the side still leaving, which shows, go first.
  const TURNED = 'loader-swap-turned';

  function header(): HTMLElement {
    return document.getElementById('main-header')!;
  }

  function status(): HTMLElement {
    return document.getElementById('header-loading-text')!;
  }

  function wordmark(): HTMLElement {
    return document.getElementById('app-logo')!;
  }

  beforeEach(() => {
    const logo = document.createElement('button');
    logo.id = 'app-logo';
    logo.className = 'app-logo header-default-content';
    document.querySelector('#main-header .header-safe-content')!.prepend(logo);
  });

  it('lets the entering side wait when the last swap left it hidden', () => {
    // The wordmark shows and the status has gone.
    status().style.opacity = '0';
    wordmark().style.opacity = '1';
    showLoader(true, 'Receiving...');
    expect(header().classList.contains('loading')).toBe(true);
    expect(header().classList.contains(TURNED)).toBe(false);

    // The status shows and the wordmark has gone.
    status().style.opacity = '1';
    wordmark().style.opacity = '0';
    showLoader(false);
    expect(header().classList.contains('loading')).toBe(false);
    expect(header().classList.contains(TURNED)).toBe(false);
  });

  it('brings a side back at once while it still shows', () => {
    // A loader that closes while the wordmark still fades out brings the
    // wordmark back at once.
    status().style.opacity = '0';
    showLoader(true, 'Receiving...');
    wordmark().style.opacity = '0.4';
    showLoader(false);
    expect(header().classList.contains(TURNED)).toBe(true);

    // One that opens again while the status still fades out brings the
    // status back at once.
    status().style.opacity = '0.7';
    showLoader(true, 'Receiving...');
    expect(header().classList.contains('loading')).toBe(true);
    expect(header().classList.contains(TURNED)).toBe(true);

    // Once the wordmark has gone, the next swap waits again.
    wordmark().style.opacity = '0';
    showLoader(false);
    expect(header().classList.contains(TURNED)).toBe(false);
  });

  // A side in the last part of its fade cannot be seen. Brought back at once,
  // it would cross the side still leaving, which shows; so the swap keeps
  // its wait, and the side waits under 10%.
  it('lets a status under 10% opacity wait when a loader opens again', () => {
    for (const shown of ['0.05', '0.01']) {
      status().style.opacity = '0';
      wordmark().style.opacity = '1';
      showLoader(true, 'Receiving...');
      status().style.opacity = '1';
      wordmark().style.opacity = '0';
      showLoader(false);
      // The status, nearly gone, still fades out, and the wordmark has come
      // most of the way back.
      status().style.opacity = shown;
      wordmark().style.opacity = '0.7';
      showLoader(true, 'Receiving...');
      expect(header().classList.contains('loading')).toBe(true);
      expect(header().classList.contains(TURNED), `status at ${shown}`).toBe(false);
      status().style.opacity = '1';
      wordmark().style.opacity = '0';
      showLoader(false);
    }
  });

  it('lets a wordmark under 10% opacity wait when a loader closes', () => {
    for (const shown of ['0.05', '0.01']) {
      status().style.opacity = '0';
      wordmark().style.opacity = '1';
      showLoader(true, 'Receiving...');
      // The wordmark, nearly gone, still fades out, and the status has
      // started to come in.
      wordmark().style.opacity = shown;
      status().style.opacity = '0.3';
      showLoader(false);
      expect(header().classList.contains('loading')).toBe(false);
      expect(header().classList.contains(TURNED), `wordmark at ${shown}`).toBe(false);
    }
  });

  it('brings a side back at once from 10% opacity', () => {
    // A loader that closes while the wordmark fades out at 10%, and the
    // status has started to come in.
    status().style.opacity = '0';
    wordmark().style.opacity = '1';
    showLoader(true, 'Receiving...');
    wordmark().style.opacity = '0.1';
    status().style.opacity = '0.2';
    showLoader(false);
    expect(header().classList.contains('loading')).toBe(false);
    expect(header().classList.contains(TURNED)).toBe(true);

    // One that opens again while the status fades out at 10%, and the
    // wordmark has come most of the way back.
    status().style.opacity = '0.1';
    wordmark().style.opacity = '0.7';
    showLoader(true, 'Receiving...');
    expect(header().classList.contains('loading')).toBe(true);
    expect(header().classList.contains(TURNED)).toBe(true);
  });

  // Two short loaders in a row: a swap that comes while the side it sends
  // away is under 10% as well has nothing to wait for. That side only falls
  // from there, so the side coming back cannot cross it, and a wait would
  // leave the rail empty for all of its length.
  it('brings the status in at once when a loader opens again while the wordmark waits under 10%', () => {
    status().style.opacity = '0';
    wordmark().style.opacity = '1';
    showLoader(true, 'Receiving...');
    // The loader ends while the wordmark fades out under 10% and the status,
    // coming in, shows: the wordmark waits.
    wordmark().style.opacity = '0.09';
    status().style.opacity = '0.13';
    showLoader(false);
    expect(header().classList.contains(TURNED)).toBe(false);
    // The next opens while the wordmark still waits under 10% and the status
    // has gone again.
    status().style.opacity = '0.02';
    showLoader(true, 'Receiving...');
    expect(header().classList.contains('loading')).toBe(true);
    expect(header().classList.contains(TURNED)).toBe(true);
  });

  it('brings the wordmark back at once when a loader ends while the status waits under 10%', () => {
    status().style.opacity = '0';
    wordmark().style.opacity = '1';
    showLoader(true, 'Receiving...');
    status().style.opacity = '1';
    wordmark().style.opacity = '0';
    showLoader(false);
    // A loader opens again while the status fades out under 10% and the
    // wordmark, coming back, shows: the status waits.
    status().style.opacity = '0.08';
    wordmark().style.opacity = '0.68';
    showLoader(true, 'Receiving...');
    expect(header().classList.contains(TURNED)).toBe(false);
    // It ends while the status still waits under 10% and the wordmark has
    // gone again.
    wordmark().style.opacity = '0.05';
    showLoader(false);
    expect(header().classList.contains('loading')).toBe(false);
    expect(header().classList.contains(TURNED)).toBe(true);
  });

  it('keeps the wait while the side it sends away shows at 10%', () => {
    // A status under 10% waits for a wordmark that leaves from 10%.
    status().style.opacity = '0.05';
    wordmark().style.opacity = '0.1';
    showLoader(true, 'Receiving...');
    expect(header().classList.contains('loading')).toBe(true);
    expect(header().classList.contains(TURNED)).toBe(false);

    // A wordmark under 10% waits for a status that leaves from 10%.
    wordmark().style.opacity = '0.05';
    status().style.opacity = '0.1';
    showLoader(false);
    expect(header().classList.contains('loading')).toBe(false);
    expect(header().classList.contains(TURNED)).toBe(false);
  });

  it('decides only when the header swaps', () => {
    status().style.opacity = '0';
    showLoader(true, 'Receiving...');
    // A new status or a second loader while the header loads swaps nothing.
    status().style.opacity = '0.5';
    showLoader(true, 'Receiving 2...');
    showLoader(true, 'Upload A', 'loader-a');
    showLoader(false, undefined, 'loader-a');
    expect(header().classList.contains('loading')).toBe(true);
    expect(header().classList.contains(TURNED)).toBe(false);
  });
});

describe('header loader layout contract', () => {
  it('forbids loading spinners throughout the app header', async () => {
    const stylesheet = await readFile('css/style.css', 'utf8');
    const markup = new DOMParser().parseFromString(
      await readFile('index.html', 'utf8'),
      'text/html',
    );

    expect(markup.querySelector('#main-header [class*="spinner"]')).toBeNull();
    expect(stylesheet).not.toContain('header-loading-spinner');
  });

  it('keeps the portrait loading text on the logo rail below the iOS safe area', async () => {
    const stylesheet = await readFile('css/style.css', 'utf8');
    const compactStart = stylesheet.indexOf(`@media ${COMPACT_LAYOUT_QUERY} {`);
    expect(compactStart).toBeGreaterThanOrEqual(0);

    const baseStyles = stylesheet.slice(0, compactStart);
    const headerRules = baseStyles.match(/\n\s*header\s*\{([^}]*)\}/)?.[1] ?? '';
    const safeContentRules = baseStyles.match(/\.header-safe-content\s*\{([^}]*)\}/)?.[1] ?? '';
    const baseLoaderRules = baseStyles.match(/\.header-loading-text\s*\{([^}]*)\}/)?.[1] ?? '';

    // The progress fill includes the status-bar area. Logo and loader share a
    // clipped content boundary below it, including while their transforms run.
    expect(headerRules).toMatch(/height:\s*var\(--header-height\);/);
    expect(headerRules).toMatch(/padding:\s*0;/);
    expect(safeContentRules).toMatch(/position:\s*absolute;/);
    expect(safeContentRules).toMatch(
      /inset:\s*var\(--safe-top\) var\(--safe-physical-right\) 0 var\(--safe-physical-left\);/,
    );
    expect(safeContentRules).toMatch(/padding:\s*0 24px;/);
    expect(safeContentRules).toMatch(/overflow:\s*hidden;/);
    expect(baseLoaderRules).toMatch(/top:\s*0;/);
    expect(baseLoaderRules).toMatch(/height:\s*100%;/);
  });

  it('shares the safe content boundary and keeps the compact sidebar status in its 54px rail', async () => {
    const stylesheet = await readFile('css/style.css', 'utf8');
    const markup = await readFile('index.html', 'utf8');
    const parsed = new DOMParser().parseFromString(markup, 'text/html');
    const header = parsed.getElementById('main-header');
    const safeContent = header?.querySelector(':scope > .header-safe-content');
    expect(safeContent).not.toBeNull();
    expect(parsed.getElementById('header-progress-bg')?.parentElement).toBe(header);
    expect(parsed.getElementById('header-loading-text')?.parentElement).toBe(safeContent);
    expect(parsed.getElementById('app-logo')?.parentElement?.parentElement).toBe(safeContent);
    expect(parsed.getElementById('role-badge')?.parentElement?.parentElement).toBe(safeContent);
    expect(
      parsed.querySelector('#header-loading-text > .header-loading-text-content')?.textContent,
    ).toBe('Loading...');
    // The fill only paints. The progress bar is its own element in the same
    // header, named while a loader shows by the status box; the markup gives
    // neither a role, so an idle header exposes no nameless progress bar.
    expect(roleAndAria(parsed.getElementById('header-progress-bg')!)).toEqual([]);
    expect(parsed.getElementById('header-progress')?.parentElement).toBe(header);
    expect(roleAndAria(parsed.getElementById('header-progress')!)).toEqual([]);
    expect(parsed.getElementById('header-loading-text')?.closest('#main-header')).toBe(header);

    const compactRules: string[] = [];
    parseCss(stylesheet).walkAtRules('media', (rule) => {
      if (rule.params === COMPACT_LAYOUT_QUERY) {
        compactRules.push(rule.toString());
      }
    });
    expect(compactRules.length).toBeGreaterThan(0);

    const baseLoaderRules = stylesheet.match(/\.header-loading-text\s*\{([^}]*)\}/)?.[1] ?? '';
    const compactStyles = compactRules.join('\n');
    const compactLoaderRules =
      compactStyles.match(/\.header-loading-text\s*\{([^}]*)\}/)?.[1] ?? '';
    const compactSafeContentRules =
      compactStyles.match(/\.header-safe-content\s*\{([^}]*)\}/)?.[1] ?? '';

    expect(baseLoaderRules).toMatch(/left:\s*24px;/);
    expect(baseLoaderRules).toMatch(/right:\s*calc\(24px \+ var\(--header-actions-inset, 0px\)\);/);
    expect(baseLoaderRules).toMatch(/width:\s*auto;/);
    expect(compactSafeContentRules).toMatch(
      /inset:\s*var\(--safe-top\) var\(--safe-physical-right\) var\(--safe-bottom\) 0;/,
    );
    expect(compactSafeContentRules).toMatch(/padding:\s*29px 16px 0;/);
    // The role row's gap from the screen's bottom edge matches the wordmark's
    // from the top (29px plus the top inset), and stays at least 8px above a
    // bottom safe area (owner decision 2026-12-06); the navigation centres on
    // the same edge in every compact branch (four tops), and the header
    // fill's contrast bar reads the labelled and icon row centres (two more)
    // to keep clear of the first tab (header-progress-contrast.test.ts).
    expect(compactStyles).toMatch(
      /:root\s*\{\s*--sidebar-bottom-gap:\s*max\(calc\(var\(--safe-bottom\) \+ 8px\), calc\(var\(--safe-top\) \+ 29px\)\);/,
    );
    expect(compactStyles).toMatch(
      /\.header-right\.header-default-content\s*\{[^}]*padding-bottom:\s*calc\(var\(--sidebar-bottom-gap\) - var\(--safe-bottom\)\);/,
    );
    expect(compactStyles).not.toMatch(/var\(--safe-bottom\) - 54px/);
    expect(compactStyles.match(/- var\(--sidebar-bottom-gap\) - 25px/g)).toHaveLength(6);
    expect(compactLoaderRules).toMatch(/top:\s*10px\s*;/);
    expect(compactLoaderRules).toMatch(/left:\s*29px\s*;/);
    expect(compactLoaderRules).toMatch(/right:\s*16px\s*;/);
    expect(compactLoaderRules).toMatch(/width:\s*auto\s*;/);
    expect(compactLoaderRules).toMatch(/height:\s*54px\s*;/);
    // Unlike the portrait header, the compact header is the full-height
    // sidebar. A downward exit would therefore stay visible across its nav;
    // moving through the safe content's clipped top edge keeps the swap on the
    // logo rail without passing through the status-bar area.
    expect(compactStyles.match(/\n\s*header\s*\{([^}]*)\}/)?.[1] ?? '').toMatch(
      /overflow:\s*hidden\s*;/,
    );
    expect(compactLoaderRules).toMatch(/transform:\s*translateY\(-100%\);/);
    expect(compactLoaderRules).not.toMatch(/transform:\s*translateY\(100%\);/);
  });

  /** Every rule for `selector`, with the media queries it sits in, outermost first. */
  function statusRules(
    stylesheet: string,
    selector: string,
  ): { media: string[]; rule: Rule; decls: Record<string, string> }[] {
    const rules: { media: string[]; rule: Rule; decls: Record<string, string> }[] = [];
    parseCss(stylesheet).walkRules(selector, (rule) => {
      const media: string[] = [];
      for (let parent = rule.parent; parent && parent.type !== 'root'; parent = parent.parent) {
        if (parent.type === 'atrule' && (parent as AtRule).name === 'media') {
          media.unshift((parent as AtRule).params);
        }
      }
      const decls: Record<string, string> = {};
      rule.walkDecls((decl) => {
        decls[decl.prop] = decl.value;
      });
      rules.push({ media, rule, decls });
    });
    return rules;
  }

  it('wraps the header status to two 18px lines in every layout, then ends it with an ellipsis', async () => {
    const stylesheet = await readFile('css/style.css', 'utf8');

    // One rule for every layout: the phone header, the compact sidebar and the
    // wide header wrap a status that does not fit to a second line, and a
    // longer one ends with an ellipsis there (owner request 2026-12-08; the
    // compact sidebar since owner decision 2026-12-06).
    const content = statusRules(stylesheet, '.header-loading-text-content');
    expect(content.map(({ media }) => media)).toEqual([[]]);
    expect(content[0]!.decls).toEqual({
      display: '-webkit-box',
      flex: '1 1 auto',
      'min-width': '0',
      'max-width': '100%',
      overflow: 'hidden',
      'white-space': 'normal',
      'text-overflow': 'ellipsis',
      '-webkit-line-clamp': '2',
      'line-clamp': '2',
      '-webkit-box-orient': 'vertical',
    });
    // Words never break inside: a word wider than the status ends in the
    // ellipsis.
    expect(content[0]!.decls).not.toHaveProperty('word-break');

    // The lines are 18px wherever the status shows, so two of them fit the
    // compact sidebar's 54px rail and the 60px header row alike, and the line
    // motion (setStatusText) reads one line's height.
    const box = statusRules(stylesheet, '.header-loading-text');
    const base = box.filter(({ media }) => media.length === 0);
    expect(base).toHaveLength(1);
    expect(base[0]!.decls).toMatchObject({
      'line-height': '18px',
      'overflow-wrap': 'normal',
      overflow: 'hidden',
    });
    expect(base[0]!.decls).not.toHaveProperty('white-space');
    for (const { media, decls } of box) {
      if (media.length === 0) continue;
      for (const prop of ['line-height', 'white-space', 'overflow-wrap', 'word-break']) {
        expect(decls, `${media.join(' / ')} ${prop}`).not.toHaveProperty(prop);
      }
    }

    // Korean may break between any two syllables. Its words stay whole in
    // every layout, as the setup titles do (owner decision 2026-10-29).
    expect(
      statusRules(stylesheet, 'html:lang(ko) .header-loading-text-content').map(
        ({ media, decls }) => ({ media, decls }),
      ),
    ).toEqual([{ media: [], decls: { 'word-break': 'keep-all' } }]);
  });

  it('keeps the compact sidebar status in its 54px rail wherever the sidebar keeps its wordmark', async () => {
    const stylesheet = await readFile('css/style.css', 'utf8');
    const compactBox = statusRules(stylesheet, '.header-loading-text').filter(
      ({ media }) => media.length === 1 && media[0] === COMPACT_LAYOUT_QUERY,
    );
    expect(compactBox).toHaveLength(1);
    // Two 18px lines fit the 54px status rail.
    expect(compactBox[0]!.decls).toMatchObject({ height: '54px' });
    const compact = compactBox[0]!.rule.parent as AtRule;

    // Owner decisions (2026-12-06): the status takes the wordmark's place, so
    // the sidebar keeps the wordmark down to the 180px sliver, and where the
    // wordmark yields there, the status yields with it under the same guard.
    const hidden: Record<string, string[]> = {};
    compact.walkRules((rule) => {
      const media = rule.parent as AtRule;
      if (media.type !== 'atrule' || media.name !== 'media') return;
      if (!/display:\s*none/.test(rule.toString())) return;
      (hidden[media.params] ??= []).push(rule.selector);
    });
    expect(hidden['(max-height: 180px)']).toEqual(
      expect.arrayContaining([
        'html:not(.keyboard-open) #app-logo',
        'html:not(.keyboard-open) .header-loading-text',
      ]),
    );
    for (const [media, selectors] of Object.entries(hidden)) {
      if (media === '(max-height: 180px)') continue;
      expect(selectors, media).not.toContain('html:not(.keyboard-open) #app-logo');
      expect(selectors, media).not.toContain('html:not(.keyboard-open) .header-loading-text');
    }
    // No other layout hides the status: phones and wide headers show it
    // wherever they show the header.
    const elsewhere = statusRules(stylesheet, 'html:not(.keyboard-open) .header-loading-text')
      .concat(statusRules(stylesheet, '.header-loading-text'))
      .filter(({ decls }) => decls.display === 'none');
    expect(elsewhere.map(({ media }) => media)).toEqual([
      [COMPACT_LAYOUT_QUERY, '(max-height: 180px)'],
    ]);
  });

  it('keeps the account pill in place while only the logo yields to the loader', async () => {
    const stylesheet = await readFile('css/style.css', 'utf8');

    expect(stylesheet).toMatch(
      /header\.loading \.app-logo\.header-default-content\s*\{[^}]*transform:\s*translateY\(-150%\);[^}]*opacity:\s*0;/su,
    );
    expect(stylesheet).not.toMatch(/header\.loading \.header-default-content\s*\{/);
  });

  it('uses a full-width compositor fill without a width transition', async () => {
    const stylesheet = await readFile('css/style.css', 'utf8');
    const progressRules = stylesheet.match(/\.header-progress-bg\s*\{([^}]*)\}/)?.[1] ?? '';
    const logoRules = stylesheet.match(/\.header-default-content\s*\{([^}]*)\}/)?.[1] ?? '';
    const loadingTextRules = stylesheet.match(/\.header-loading-text\s*\{([^}]*)\}/)?.[1] ?? '';

    expect(progressRules).toMatch(/width:\s*100%;/);
    expect(progressRules).toMatch(/transform:\s*scaleX\(0\);/);
    expect(progressRules).toMatch(/transform-origin:\s*left center;/);
    expect(progressRules).toMatch(/will-change:\s*transform;/);
    expect(progressRules).toMatch(/transition:\s*opacity 0\.4s ease;/);
    expect(progressRules).not.toMatch(/transition:[^;]*width/);
    expect(logoRules).toMatch(/transform 1s cubic-bezier\(0\.08, 0\.82, 0\.17, 1\)/);
    expect(loadingTextRules).toMatch(/transform 1s cubic-bezier\(0\.08, 0\.82, 0\.17, 1\)/);
  });

  it('lets the compact sidebar swap bring its side in once the leaving side has mostly gone', async () => {
    const stylesheet = await readFile('css/style.css', 'utf8');
    const root = parseCss(stylesheet);
    const swapDelays: { selectors: string[]; media: string[]; delay: string }[] = [];
    root.walkDecls('transition-delay', (decl) => {
      const rule = decl.parent as Rule;
      if (!/header-loading-text|app-logo|header-default-content/.test(rule.selector)) return;
      const media: string[] = [];
      for (let parent = rule.parent; parent && parent.type !== 'root'; parent = parent.parent) {
        if (parent.type === 'atrule' && (parent as AtRule).name === 'media') {
          media.unshift((parent as AtRule).params);
        }
      }
      swapDelays.push({ selectors: rule.selectors, media, delay: decl.value });
    });

    // In the compact sidebar the status and the wordmark take the same rail
    // and cross on it, so the side coming in waits until the leaving one has
    // mostly gone: no frame shows them overlapping while both are at least
    // 10% opaque (owner request 2026-12-08), but for a swap that turns back
    // (below). At a loader's start the status waits 260 ms for the wordmark,
    // which only rises 24px and so clears by fading; at its end the wordmark
    // waits 110 ms for the status, which rises its whole 54px. The side
    // leaving goes at once, as before. Under reduced motion nothing waits.
    // Phones and wide headers wait for nothing: there both rise or both
    // fall, and they never overlap.
    const sidebar = [COMPACT_LAYOUT_QUERY, '(prefers-reduced-motion: no-preference)'];
    expect(swapDelays).toEqual([
      { selectors: ['header.loading .header-loading-text'], media: sidebar, delay: '260ms' },
      { selectors: ['#app-logo'], media: sidebar, delay: '110ms' },
      { selectors: ['header.loading #app-logo'], media: sidebar, delay: '0s' },
      // A swap that turns back while the side it brings back still shows, at
      // least 10% opaque, starts at once (src/ui/toast.ts): only that short
      // turn can overlap, for up to about 0.17 s (10 frames). So does one
      // whose side leaving is under 10% as well, which leaves nothing to wait
      // for.
      {
        selectors: [
          'header.loader-swap-turned .header-loading-text',
          'header.loader-swap-turned #app-logo',
        ],
        media: sidebar,
        delay: '0s',
      },
    ]);

    // The motion itself is unchanged: the leaving side moves and fades as it
    // did, and the side coming in moves the same way once it starts.
    const shorthand = (selector: string) => {
      const values: string[] = [];
      root.walkRules(selector, (rule) => {
        rule.walkDecls('transition', (decl) => {
          values.push(decl.value.replace(/\s+/g, ' ').trim());
        });
      });
      return values;
    };
    const motion = 'transform 1s cubic-bezier(0.08, 0.82, 0.17, 1), opacity 0.5s ease';
    // Visibility only follows the fade, so the hidden side leaves the Tab
    // order and the accessibility tree once it cannot be seen.
    const hiding = `${motion}, visibility 0.5s ease`;
    expect(shorthand('.header-loading-text')).toEqual([hiding]);
    expect(shorthand('.header-default-content')).toEqual([motion]);
    expect(shorthand('header.loading .app-logo.header-default-content:not(:focus)')).toEqual([
      hiding,
    ]);
  });

  // Moved away and transparent, either side was still read by a screen
  // reader, and the logo still took Tab and Enter.
  it('hides the status while nothing loads and the logo while something does', async () => {
    const visibility = new Map<string, string>();
    parseCss(await readFile('css/style.css', 'utf8')).walkDecls('visibility', (decl) => {
      visibility.set((decl.parent as Rule).selector, decl.value);
    });
    expect(visibility.get('.header-loading-text')).toBe('hidden');
    expect(visibility.get('header.loading .header-loading-text')).toBe('inherit');
    // Hiding a focused logo would drop the focus to the top of the page.
    expect(visibility.get('header.loading .app-logo.header-default-content:not(:focus)')).toBe(
      'hidden',
    );
  });

  // The progress bar for assistive technology is an empty element next to
  // the fill whose box CSS alone sets: the fill's full extent in every
  // layout, never transformed, so the bar's box keeps its size and place
  // whatever the value. It paints nothing, takes no pointer and stays below
  // the fill and below the logo button, account pill and help button, so a
  // tap or a touch exploration over them still lands on them.
  it("gives the progress bar a still box on the fill's full extent that paints nothing", async () => {
    const markup = await readFile('index.html', 'utf8');
    const parsed = new DOMParser().parseFromString(markup, 'text/html');
    const header = parsed.getElementById('main-header');
    const fill = parsed.getElementById('header-progress-bg');
    const bar = parsed.getElementById('header-progress');
    expect(bar?.parentElement).toBe(header);
    // Next to the fill and before the header's content: the controls come
    // later in the tree, so they win where boxes overlap.
    expect(fill?.nextElementSibling).toBe(bar);
    expect(bar?.className).toBe('header-progress');
    expect(bar?.childNodes).toHaveLength(0);
    // No role, value, inline style or focus stop in the markup.
    expect(bar?.getAttributeNames().sort()).toEqual(['class', 'id']);

    // Every rule of the app's stylesheets, one entry per selector, with the
    // at-rules around it other than cascade layers.
    const rules: { selector: string; atRules: string[]; decls: Record<string, string> }[] = [];
    for (const name of ['style', 'desktop', 'rtl', 'playback-actions']) {
      parseCss(await readFile(`css/${name}.css`, 'utf8')).walkRules((rule) => {
        const atRules: string[] = [];
        for (let parent = rule.parent; parent && parent.type !== 'root'; parent = parent.parent) {
          const atRule = parent as AtRule;
          if (parent.type === 'atrule' && atRule.name !== 'layer') {
            atRules.unshift(`@${atRule.name} ${atRule.params}`);
          }
        }
        const decls: Record<string, string> = {};
        rule.walkDecls((decl) => {
          decls[decl.prop] = decl.value;
        });
        for (const selector of rule.selectors) rules.push({ selector, atRules, decls });
      });
    }
    // One rule styles the bar in every layout, palette and direction: no
    // breakpoint, contrast, forced colors or right-to-left rule touches it,
    // and no rule styles anything by the progress bar role or its values.
    const barRules = rules.filter(({ selector }) =>
      /(?:\.header-progress|#header-progress)(?![\w-])/.test(selector),
    );
    expect(barRules.map(({ selector, atRules }) => ({ selector, atRules }))).toEqual([
      { selector: '.header-progress', atRules: [] },
    ]);
    expect(
      rules
        .filter(({ selector }) => /progressbar|aria-value/.test(selector))
        .map((r) => r.selector),
    ).toEqual([]);
    const barDecls = barRules[0]!.decls;
    expect(barDecls).toEqual({
      position: 'absolute',
      top: '0',
      left: '0',
      bottom: '0',
      width: '100%',
      'z-index': '0',
      'pointer-events': 'none',
    });

    // The fill's own box, which it covers at 100 percent.
    const baseRule = (selector: string): Record<string, string> => {
      const found = rules.filter((rule) => rule.selector === selector && rule.atRules.length === 0);
      expect(found, selector).toHaveLength(1);
      return found[0]!.decls;
    };
    const fillDecls = baseRule('.header-progress-bg');
    for (const prop of ['position', 'top', 'left', 'bottom', 'width']) {
      expect(barDecls[prop], prop).toBe(fillDecls[prop]);
    }
    // Painted before the fill, not over it. The fill is its own compositing
    // layer, and an empty box painted over it still moved the controls
    // painted after it into another layer, which shifted the account pill's
    // anti-aliasing (e2e/safe-area-layout.test.ts compares the pixels). Only
    // the fill's base rule sets its z-index, so no layout can lift the bar
    // to the fill's level.
    expect(
      rules
        .filter(
          ({ selector, decls }) =>
            /(?:\.header-progress-bg|#header-progress-bg)(?![\w-])/.test(selector) &&
            'z-index' in decls,
        )
        .map(({ selector, atRules }) => ({ selector, atRules })),
    ).toEqual([{ selector: '.header-progress-bg', atRules: [] }]);
    expect(Number(barDecls['z-index'])).toBeLessThan(Number(fillDecls['z-index']));
    // Below the logo button's row and the account pill and help button's row.
    for (const controls of ['.header-content-wrapper', '.header-right']) {
      expect(Number(barDecls['z-index']), controls).toBeLessThan(
        Number(baseRule(controls)['z-index']),
      );
    }
  });

  it('keeps the count of a cut status whole at the end of its second line, on its end side', async () => {
    const stylesheet = await readFile('css/style.css', 'utf8');
    const rtl = await readFile('css/rtl.css', 'utf8');
    const rules = (sheet: string, selector: string) =>
      statusRules(sheet, selector).map(({ media, decls }) => ({ media, decls }));

    // Owner decision 2026-12-08: only when a status with a count would be
    // cut does src/ui/toast.ts write the count layout, in every layout alike;
    // a status that fits keeps its plain text and this rule set never applies.
    // The layout is two lines tall, so the count ends the second line even
    // when the words take one.
    const lineHeight = statusRules(stylesheet, '.header-loading-text').find(
      ({ media }) => media.length === 0,
    )!.decls['line-height']!;
    // Languages with a taller line set it here too (line-ink.test.ts).
    const line = `var(--status-line-height, ${lineHeight})`;
    expect(rules(stylesheet, '.header-loading-text-content[data-status-count]')).toEqual([
      {
        media: [],
        decls: { position: 'relative', 'min-height': `calc(2 * ${line})` },
      },
    ]);
    // The words show from data-words, cut with their own ellipsis where the
    // second line ends (src/ui/toast.ts). An empty float one line tall holds
    // the first line clear, so the room for the count, which clears it,
    // takes the end of the second line: the first line keeps its full width,
    // and a word that does not fit beside the room breaks there instead of
    // leaving the second line empty.
    expect(rules(stylesheet, '.header-loading-text-words')).toEqual([
      { media: [], decls: { display: 'block', 'overflow-wrap': 'break-word' } },
    ]);
    expect(rules(stylesheet, '.header-loading-text-words::before')).toEqual([
      { media: [], decls: { content: "''", float: 'right', width: '0', height: line } },
    ]);
    expect(rules(stylesheet, '.header-loading-text-words::after')).toEqual([
      { media: [], decls: { content: 'attr(data-words)' } },
    ]);
    expect(rules(stylesheet, '.header-loading-text-room')).toEqual([
      {
        media: [],
        decls: { float: 'right', clear: 'right', visibility: 'hidden', 'white-space': 'pre' },
      },
    ]);
    // The count shows over its room, the space before it included.
    expect(rules(stylesheet, '.header-loading-text-count')).toEqual([
      {
        media: [],
        decls: { position: 'absolute', right: '0', bottom: '0', 'white-space': 'pre' },
      },
    ]);
    for (const part of ['room', 'count']) {
      expect(rules(stylesheet, `.header-loading-text-${part}::before`)).toEqual([
        { media: [], decls: { content: 'attr(data-count)' } },
      ]);
    }
    // Right-to-left text ends its lines on the left. Explicit sides, as the
    // status box's own insets, for the legacy CSS compiler.
    expect(rules(rtl, "html[dir='rtl'] .header-loading-text-words::before")).toEqual([
      { media: [], decls: { float: 'left' } },
    ]);
    expect(rules(rtl, "html[dir='rtl'] .header-loading-text-room")).toEqual([
      { media: [], decls: { float: 'left', clear: 'left' } },
    ]);
    expect(rules(rtl, "html[dir='rtl'] .header-loading-text-count")).toEqual([
      { media: [], decls: { right: 'auto', left: '0' } },
    ]);
  });
});

describe('header status line motion', () => {
  interface AnimateCall {
    target: HTMLElement;
    keyframes: Keyframe[];
    options: KeyframeAnimationOptions;
    cancel: ReturnType<typeof vi.fn>;
    finish: () => void;
    /** Whether the motion has yet to start, i.e. to reach the screen. */
    pending: boolean;
  }
  const PRO = 'pro-room-upload-1';
  const MOVE = { duration: 1000, easing: 'cubic-bezier(0.08, 0.82, 0.17, 1)' };
  let calls: AnimateCall[] = [];
  let restoreVisibility: () => void = () => undefined;
  let rectSpy: { mockRestore: () => void } | null = null;
  // The status's width in the rail; a test widens it.
  let statusWidth = 155;

  function content(): HTMLElement {
    return document.querySelector<HTMLElement>(
      '#header-loading-text .header-loading-text-content',
    )!;
  }

  function ghostBox(): HTMLElement | null {
    return document.querySelector<HTMLElement>('.header-loading-text-ghost');
  }

  async function finishAll(): Promise<void> {
    for (const call of calls) call.finish();
    for (let tick = 0; tick < 4; tick += 1) await Promise.resolve();
  }

  // document.timeline's time, which stays the same within a frame.
  function setFrameTime(time: number): void {
    Object.defineProperty(document, 'timeline', {
      configurable: true,
      value: { currentTime: time },
    });
  }

  beforeEach(() => {
    calls = [];
    vi.stubGlobal('matchMedia', vi.fn().mockReturnValue({ matches: false }));
    // Animation.finished is what lets the motion clean up after itself.
    vi.stubGlobal(
      'Animation',
      class {
        get finished(): Promise<void> {
          return Promise.resolve();
        }
      },
    );
    const visibility = Object.getOwnPropertyDescriptor(document, 'visibilityState');
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
    restoreVisibility = () => {
      if (visibility) Object.defineProperty(document, 'visibilityState', visibility);
      else Reflect.deleteProperty(document, 'visibilityState');
    };
    Object.defineProperty(HTMLElement.prototype, 'animate', {
      configurable: true,
      value(this: HTMLElement, keyframes: Keyframe[], options: KeyframeAnimationOptions) {
        let resolveFinished: () => void = () => undefined;
        let rejectFinished: (reason: unknown) => void = () => undefined;
        const finished = new Promise<void>((resolve, reject) => {
          resolveFinished = resolve;
          rejectFinished = reject;
        });
        // As in browsers, a cancelled animation's finished promise rejects
        // marked as handled (Web Animations: cancel an animation).
        finished.catch(() => undefined);
        const cancel = vi.fn(() => {
          // A cancelled motion no longer moves where its target is seen.
          delete this.dataset.seenOffset;
          rejectFinished(new DOMException('cancelled', 'AbortError'));
        });
        // Started by default, as a motion seen mid-way; a test holds one
        // back to stand for a change no frame has painted yet.
        const call: AnimateCall = {
          target: this,
          keyframes,
          options,
          cancel,
          finish: () => resolveFinished(),
          pending: false,
        };
        calls.push(call);
        return {
          finished,
          cancel,
          get pending() {
            return call.pending;
          },
        } as unknown as Animation;
      },
    });
    // The compact rail: 54px tall from 10px, lines of 18px centred in it. A
    // status longer than 21 characters takes two lines here. data-seen-offset
    // stands for what a running motion adds to where a line is seen.
    rectSpy = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: HTMLElement,
    ) {
      if (!this.classList.contains('header-loading-text-content')) return new DOMRect();
      const height = (this.textContent ?? '').length > 21 ? 36 : 18;
      const seenOffset = Number(this.dataset.seenOffset ?? 0);
      return new DOMRect(626, 10 + (54 - height) / 2 + seenOffset, statusWidth, height);
    });
    statusWidth = 155;
    // The app's status box carries its class; the copy keeps it.
    document.getElementById('header-loading-text')!.classList.add('header-loading-text');
    content().style.lineHeight = '18px';
  });

  afterEach(() => {
    // Without a frame time the hides below leave no frame for the next test.
    Reflect.deleteProperty(document, 'timeline');
    for (const id of ['large-file-output-1', 'pro-room-upload-2', PRO]) {
      showLoader(false, undefined, id);
    }
    for (const call of calls) call.finish();
    rectSpy?.mockRestore();
    rectSpy = null;
    Reflect.deleteProperty(HTMLElement.prototype, 'animate');
    restoreVisibility();
  });

  it('raises the first line and fades a new second line in from the start', async () => {
    showLoader(true, 'Uploading tracks 9/12', PRO);
    expect(calls).toHaveLength(0);

    showLoader(true, 'Uploading tracks 10/12', PRO);

    expect(headerLoaderText()).toBe('Uploading tracks 10/12');
    const [rise, restRise, restFade] = calls;
    expect(rise?.target).toBe(content());
    expect(rise?.keyframes).toEqual([
      { transform: 'translateY(9px)' },
      { transform: 'translateY(0)' },
    ]);
    expect(rise?.options).toEqual(MOVE);
    // The copy of the status box shows the second line only, the status its
    // first line only, whatever height the layout gives it meanwhile.
    const box = ghostBox()!;
    expect(box.previousElementSibling?.id).toBe('header-loading-text');
    expect(box.id).toBe('');
    expect(box.getAttribute('aria-hidden')).toBe('true');
    expect([...box.classList]).toEqual(['header-loading-text', 'header-loading-text-ghost']);
    expect(restRise?.target.textContent).toBe('Uploading tracks 10/12');
    expect(restRise?.target.style.clipPath).toBe('inset(18px 0 0 0)');
    expect(content().style.clipPath).toBe('inset(0 0 calc(100% - 18px) 0)');
    expect(restRise?.keyframes).toEqual(rise?.keyframes);
    expect(restRise?.options).toEqual(MOVE);
    // No wait: a count that moved to the second line shows at once.
    expect(restFade?.keyframes).toEqual([{ opacity: 0 }, { opacity: 1 }]);
    expect(restFade?.options).toEqual({ duration: 350, easing: 'ease-out', fill: 'forwards' });
    expect(calls).toHaveLength(3);

    // The copy and the clip stay until every part of the motion has ended.
    rise!.finish();
    for (let tick = 0; tick < 4; tick += 1) await Promise.resolve();
    expect(ghostBox()).not.toBeNull();
    await finishAll();
    expect(ghostBox()).toBeNull();
    expect(content().style.clipPath).toBe('');
  });

  it('names the progress bar by the status box alone while a second line fades in', () => {
    showLoader(true, 'Uploading tracks 9/12', PRO);
    updateLoader(40, PRO);
    showLoader(true, 'Uploading tracks 10/12', PRO);

    // The aria-hidden copy of the status box shows the new second line.
    expect(ghostBox()?.getAttribute('aria-hidden')).toBe('true');
    const bar = document.getElementById('header-progress')!;
    expect(bar.getAttribute('aria-labelledby')).toBe('header-loading-text');
    // The copy takes neither the box's id nor the bar's role or value.
    expect(document.querySelectorAll('#header-loading-text')).toHaveLength(1);
    expect(ghostBox()!.hasAttribute('role')).toBe(false);
    expect(ghostBox()!.hasAttribute('aria-valuenow')).toBe(false);
    expect(headerProgressBar()).toEqual(progressBarAt('40'));
  });

  it('lets a leaving second line go with its text while the line settles', async () => {
    showLoader(true, 'Uploading tracks 10/12', PRO);
    showLoader(true, 'Finishing upload 9/12', PRO);

    // Only the new text shows: no copy keeps the old second line (its count
    // would show beside the new one).
    expect(calls).toHaveLength(1);
    const [settle] = calls;
    expect(settle?.target).toBe(content());
    expect(settle?.keyframes).toEqual([
      { transform: 'translateY(-9px)' },
      { transform: 'translateY(0)' },
    ]);
    expect(settle?.options).toEqual(MOVE);
    expect(ghostBox()).toBeNull();
    expect(content().style.clipPath).toBe('');
    expect(headerLoaderText()).toBe('Finishing upload 9/12');

    await finishAll();
    expect(ghostBox()).toBeNull();
    expect(content().style.clipPath).toBe('');
  });

  it("matches the status box's entrance and the loader fade length", async () => {
    const sheet = await readFile('css/style.css', 'utf8');
    const markup = await readFile('index.html', 'utf8');
    // The status box's own entrance: the transform transition of its rule,
    // the only one that sets its transition (owner decision 2026-12-06).
    const entrance = sheet.match(
      /\.header-loading-text \{[^}]*transition:\s*transform ([\d.]+)s (cubic-bezier\([^)]*\))/,
    );
    // The loader's fade, whatever wait the splash gives it.
    const fade = markup.match(
      /\.boot-splash\[data-phase='loader'\] \.boot-splash-spinner \{[^}]*boot-splash-spinner-in ([\d.]+)s ease-out(?: [\d.]+s)? forwards/,
    );
    expect(entrance).not.toBeNull();
    expect(fade).not.toBeNull();

    showLoader(true, 'Uploading tracks 9/12', PRO);
    showLoader(true, 'Uploading tracks 10/12', PRO);
    const [move, , fadeIn] = calls;
    expect(move?.options.duration).toBe(Number(entrance![1]) * 1000);
    expect(move?.options.easing).toBe(entrance![2]);
    expect(fadeIn?.options.duration).toBe(Number(fade![1]) * 1000);
    expect(fadeIn?.options.easing).toBe('ease-out');
    // The loader's wait is not copied (owner decision 2026-12-06): the new
    // second line starts with the rise.
    expect(fadeIn?.options.delay ?? 0).toBe(0);
  });

  it('carries a rise and its fading second line on from where a change interrupts them', () => {
    showLoader(true, 'Uploading tracks 9/12', PRO);
    showLoader(true, 'Uploading tracks 10/12', PRO);
    const first = [...calls];
    calls = [];
    // Mid-rise: the first line is seen 4px below its two-line place and the
    // new second line shows at 0.4.
    content().dataset.seenOffset = '4';
    first[1]!.target.style.opacity = '0.4';

    showLoader(true, 'Uploading tracks 11/12', PRO);

    for (const call of first) expect(call.cancel).toHaveBeenCalled();
    expect(document.querySelectorAll('.header-loading-text-ghost')).toHaveLength(1);
    const [rise, restRise, restFade] = calls;
    // From 23px (19 + 4) to the two-line place at 19px.
    expect(rise?.keyframes).toEqual([
      { transform: 'translateY(4px)' },
      { transform: 'translateY(0)' },
    ]);
    expect(restRise?.target.textContent).toBe('Uploading tracks 11/12');
    expect(restRise?.keyframes).toEqual(rise?.keyframes);
    // The second line fades on from its 0.4, over what is left of the fade.
    expect(restFade?.keyframes).toEqual([{ opacity: 0.4 }, { opacity: 1 }]);
    expect(restFade?.options).toEqual({ duration: 210, easing: 'ease-out', fill: 'forwards' });
  });

  it('lets a second line that was fading in go at once when a change takes the status to one line', () => {
    showLoader(true, 'Uploading tracks 9/12', PRO);
    showLoader(true, 'Uploading tracks 10/12', PRO);
    const first = [...calls];
    calls = [];
    content().dataset.seenOffset = '4';
    first[1]!.target.style.opacity = '0.4';

    showLoader(true, 'Finishing upload 9/12', PRO);

    for (const call of first) expect(call.cancel).toHaveBeenCalled();
    expect(ghostBox()).toBeNull();
    expect(content().style.clipPath).toBe('');
    // From 23px (19 + 4) to the one-line place at 28px, the line alone.
    expect(calls).toHaveLength(1);
    expect(calls[0]?.target).toBe(content());
    expect(calls[0]?.keyframes).toEqual([
      { transform: 'translateY(-5px)' },
      { transform: 'translateY(0)' },
    ]);
  });

  it('brings a second line in from nothing when a change interrupts a settle', () => {
    showLoader(true, 'Uploading tracks 10/12', PRO);
    showLoader(true, 'Finishing upload 9/12', PRO);
    calls = [];
    // Mid-settle: the line is seen 4px above its one-line place (28px).
    content().dataset.seenOffset = '-4';

    showLoader(true, 'Uploading tracks 11/12', PRO);

    const [rise, restRise, restFade] = calls;
    // From 24px to the two-line place at 19px.
    expect(rise?.keyframes).toEqual([
      { transform: 'translateY(5px)' },
      { transform: 'translateY(0)' },
    ]);
    expect(restRise?.keyframes).toEqual(rise?.keyframes);
    expect(restFade?.keyframes).toEqual([{ opacity: 0 }, { opacity: 1 }]);
    expect(restFade?.options).toEqual({ duration: 350, easing: 'ease-out', fill: 'forwards' });
  });

  it('fades a second line in where it stands when nothing moves', () => {
    showLoader(true, 'Uploading tracks 9/12', PRO);
    showLoader(true, 'Uploading tracks 10/12', PRO);
    calls[1]!.target.style.opacity = '0';
    calls = [];

    showLoader(true, 'Uploading tracks 11/12', PRO);

    expect(calls).toHaveLength(1);
    expect(calls[0]?.target.textContent).toBe('Uploading tracks 11/12');
    expect(calls[0]?.keyframes).toEqual([{ opacity: 0 }, { opacity: 1 }]);
    expect(calls[0]?.options).toEqual({ duration: 350, easing: 'ease-out', fill: 'forwards' });
  });

  it('keeps a second line that goes and comes back before a frame shows it', () => {
    showLoader(true, 'Uploading tracks 10/12', PRO);
    // A large track that is ready at once opens and closes its loader in one
    // task: the settle to one line never starts, so the first line is still
    // seen in its two-line place and the count under it.
    showLoader(true, 'Loading file...', 'large-file-output-1');
    const [settle] = calls;
    expect(settle?.keyframes).toEqual([
      { transform: 'translateY(-9px)' },
      { transform: 'translateY(0)' },
    ]);
    settle!.pending = true;
    content().dataset.seenOffset = '-9';

    showLoader(false, undefined, 'large-file-output-1');

    // The count stays as it was seen: no copy, no fade, nothing moves.
    expect(settle?.cancel).toHaveBeenCalled();
    expect(calls).toHaveLength(1);
    expect(ghostBox()).toBeNull();
    expect(content().style.clipPath).toBe('');
    expect(headerLoaderText()).toBe('Uploading tracks 10/12');
  });

  it('shows a count at once when it comes back to the second line before a frame', () => {
    showLoader(true, 'Uploading tracks 10/12', PRO);
    showLoader(true, 'Finishing upload 9/12', PRO);
    calls[0]!.pending = true;
    content().dataset.seenOffset = '-9';

    showLoader(true, 'Uploading tracks 11/12', PRO);

    // The screen still shows "10/12" on the second line: "11/12" takes it
    // in place, as a direct change from 10/12 would.
    expect(calls).toHaveLength(1);
    expect(ghostBox()).toBeNull();
    expect(content().style.clipPath).toBe('');
    expect(headerLoaderText()).toBe('Uploading tracks 11/12');
  });

  it('changes the text in place while the status box itself still enters', () => {
    showLoader(true, 'Uploading tracks 9/12', PRO);
    Object.defineProperty(document.getElementById('header-loading-text')!, 'getAnimations', {
      configurable: true,
      value: () => [{ playState: 'running' }],
    });

    showLoader(true, 'Uploading tracks 10/12', PRO);

    expect(calls).toHaveLength(0);
    expect(ghostBox()).toBeNull();
    expect(headerLoaderText()).toBe('Uploading tracks 10/12');
  });

  it('changes the text in place when nothing should move', () => {
    showLoader(true, 'Uploading tracks 9/12', PRO);
    showLoader(true, 'Finishing upload 9/12', PRO);
    expect(calls).toHaveLength(0);

    vi.stubGlobal('matchMedia', vi.fn().mockReturnValue({ matches: true }));
    showLoader(true, 'Uploading tracks 10/12', PRO);
    showLoader(true, 'Finishing upload 10/12', PRO);
    expect(calls).toHaveLength(0);
    expect(ghostBox()).toBeNull();
    expect(headerLoaderText()).toBe('Finishing upload 10/12');

    vi.stubGlobal('matchMedia', vi.fn().mockReturnValue({ matches: false }));
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });
    showLoader(true, 'Uploading tracks 11/12', PRO);
    expect(calls).toHaveLength(0);
    expect(headerLoaderText()).toBe('Uploading tracks 11/12');
  });

  it('changes the text in place in an engine without Animation.finished', () => {
    vi.stubGlobal('Animation', class {});
    showLoader(true, 'Uploading tracks 9/12', PRO);

    expect(() => showLoader(true, 'Uploading tracks 10/12', PRO)).not.toThrow();

    expect(calls).toHaveLength(0);
    expect(ghostBox()).toBeNull();
    expect(headerLoaderText()).toBe('Uploading tracks 10/12');
  });

  it('lets a status that arrives with the header take its place directly', () => {
    showLoader(true, 'Uploading tracks 10/12', PRO);
    showLoader(false, undefined, PRO);
    vi.runOnlyPendingTimers();

    showLoader(true, 'Uploading tracks 9/12', PRO);

    expect(calls).toHaveLength(0);
    expect(headerLoaderText()).toBe('Uploading tracks 9/12');
  });

  it('moves the text of a status whose header closes and opens again within a frame', () => {
    setFrameTime(1000);
    showLoader(true, 'Uploading tracks 10/12', PRO);
    // One PRO upload batch closes its loader and the next opens one in the
    // same task: the header never leaves the screen.
    showLoader(false, undefined, PRO);
    showLoader(true, 'Uploading tracks 9/12', 'pro-room-upload-2');

    expect(document.getElementById('main-header')!.classList.contains('loading')).toBe(true);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.target).toBe(content());
    expect(calls[0]?.keyframes).toEqual([
      { transform: 'translateY(-9px)' },
      { transform: 'translateY(0)' },
    ]);
    expect(calls[0]?.options).toEqual(MOVE);
  });

  it('lets a status take its place directly once its header left in an earlier frame', () => {
    setFrameTime(2000);
    showLoader(true, 'Uploading tracks 10/12', PRO);
    showLoader(false, undefined, PRO);
    setFrameTime(2016);

    showLoader(true, 'Uploading tracks 9/12', PRO);

    expect(calls).toHaveLength(0);
    expect(headerLoaderText()).toBe('Uploading tracks 9/12');
  });

  // A status cut at more than two lines of 21 characters (stubStatusClamp).
  const CUT = 'Uploading tracks for the encore and the long night set 10/12';

  it("fades a cut status's second line in through a copy in its count layout", async () => {
    const restoreClamp = stubStatusClamp(() => 21);
    try {
      showLoader(true, 'Uploading tracks 9/12', PRO);
      showLoader(true, CUT, PRO);

      // The status turns cut as it takes a second line: it keeps the count
      // whole at the end of that line, its words cut where that line ends,
      // and so does the copy that shows it.
      expect(headerLoaderText()).toBe(CUT);
      const layout = countLayout(content());
      expect(layout).toEqual({
        reader: CUT,
        count: ' 10/12',
        room: ' 10/12',
        words: 'Uploading tracks for the encore and…',
      });
      const [rise, restRise, restFade] = calls;
      expect(rise?.target).toBe(content());
      const copy = restRise!.target;
      expect(copy.parentElement).toBe(ghostBox());
      expect(countLayout(copy)).toEqual(layout);
      expect(readerText(copy)).toBe(CUT);
      expect(restFade?.target).toBe(copy);
      // The count shows once: the status shows its first line only and the
      // copy the second, where the count is.
      expect(content().style.clipPath).toBe('inset(0 0 calc(100% - 18px) 0)');
      expect(copy.style.clipPath).toBe('inset(18px 0 0 0)');
      expect(calls).toHaveLength(3);

      await finishAll();
      expect(ghostBox()).toBeNull();
      expect(content().style.clipPath).toBe('');
      expect(countLayout(content())).toEqual(layout);
    } finally {
      restoreClamp();
    }
  });

  it('turns a status between fitting and cut in place while its line count stays', () => {
    const restoreClamp = stubStatusClamp(() => 21);
    try {
      // Two lines that fit, then a longer status on two lines that are cut.
      showLoader(true, 'Uploading many tracks now 9/10', PRO);
      expect(countLayout(content())).toBeNull();
      showLoader(true, 'Uploading many tracks for you right now 10/10', PRO);

      // Nothing moves and no copy comes: the second line changes in place,
      // its words before the count it ends with.
      expect(calls).toHaveLength(0);
      expect(ghostBox()).toBeNull();
      expect(countLayout(content())).toEqual({
        reader: 'Uploading many tracks for you right now 10/10',
        count: ' 10/10',
        room: ' 10/10',
        words: 'Uploading many tracks for you right…',
      });

      showLoader(true, 'Finishing upload now 10/10', PRO);
      expect(calls).toHaveLength(0);
      expect(ghostBox()).toBeNull();
      expect(countLayout(content())).toBeNull();
      expect(content().childNodes).toHaveLength(1);
      expect(headerLoaderText()).toBe('Finishing upload now 10/10');
    } finally {
      restoreClamp();
    }
  });

  it('settles a motion at once and decides again when the status box changes width', () => {
    let perLine = 21;
    const restoreClamp = stubStatusClamp(() => perLine);
    vi.stubGlobal('ResizeObserver', TestResizeObserver);
    TestResizeObserver.live = [];
    try {
      showLoader(true, 'Uploading tracks 9/12', PRO);
      showLoader(true, CUT, PRO);
      const motion = [...calls];
      expect(motion).toHaveLength(3);
      expect(ghostBox()).not.toBeNull();

      // A size report with the same width changes nothing.
      TestResizeObserver.resize();
      for (const call of motion) expect(call.cancel).not.toHaveBeenCalled();

      // The phone turns mid-way: in the wider box the status fits its two
      // lines, so it takes its plain text, and the motion ends where it
      // would have.
      perLine = 40;
      statusWidth = 280;
      TestResizeObserver.resize();
      for (const call of motion) expect(call.cancel).toHaveBeenCalled();
      expect(ghostBox()).toBeNull();
      expect(content().style.clipPath).toBe('');
      expect(countLayout(content())).toBeNull();
      expect(headerLoaderText()).toBe(CUT);
    } finally {
      restoreClamp();
    }
  });
});

describe('header status count', () => {
  const PRO = 'pro-room-upload-1';
  // Characters per line of the status box; the box's width follows it.
  let perLine = 40;
  let restoreClamp: () => void = () => undefined;
  let rectSpy: { mockRestore: () => void } | null = null;

  function content(): HTMLElement {
    return document.querySelector<HTMLElement>(
      '#header-loading-text .header-loading-text-content',
    )!;
  }

  beforeEach(() => {
    perLine = 40;
    TestResizeObserver.live = [];
    vi.stubGlobal('ResizeObserver', TestResizeObserver);
    restoreClamp = stubStatusClamp(() => perLine);
    // The status box's line height (css/style.css), which the cut reads.
    content().style.lineHeight = '18px';
    rectSpy = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: Element,
    ) {
      if (
        this.id === 'header-loading-text' ||
        this.classList.contains('header-loading-text-content')
      ) {
        return new DOMRect(29, 10, perLine * 7, 54);
      }
      return new DOMRect();
    });
  });

  afterEach(() => {
    showLoader(false, undefined, 'pro-room-upload-2');
    showLoader(false, undefined, PRO);
    rectSpy?.mockRestore();
    rectSpy = null;
    restoreClamp();
  });

  it('keeps the transfer percent visible through a two-line cut, resize and foreground change', () => {
    const label = 'Finishing the download of this next track...';
    perLine = 12;
    showLoader(true, label, PRO, { transferPercent: 99.9 });
    expect(countLayout(content())).toMatchObject({ count: ' 99%', room: ' 99%' });
    expect(countLayout(content())?.words).toMatch(/…$/);
    expect(readerText(content())).toBe(label);
    expect(headerProgressBar()).toEqual(progressBarAt('99'));

    showLoader(true, 'Uploading tracks 1/2', 'pro-room-upload-2');
    updateLoader(100, PRO);
    expect(headerLoaderText()).toBe('Uploading tracks 1/2');
    showLoader(false, undefined, 'pro-room-upload-2');
    expect(countLayout(content())).toMatchObject({ count: ' 100%', room: ' 100%' });
    expect(readerText(content())).toBe(label);
    expect(headerProgressBar()).toEqual(progressBarAt('100'));

    perLine = 60;
    TestResizeObserver.resize();
    expect(countLayout(content())).toBeNull();
    expect(headerLoaderText()).toBe(`${label} 100%`);
    expect(readerText(content())).toBe(label);
    showLoader(true, 'Receiving...', PRO, { transferPercent: 0 });
    expect(headerLoaderText()).toBe('Receiving... 0%');
    expect(headerProgressBar()).toEqual(progressBarAt('0'));
    showLoader(true, 'Preparing: song 100%', PRO);
    expect(readerText(content())).toBe('Preparing: song 100%');
    expect(TestResizeObserver.watched()).toEqual([]);
  });

  it('keeps a status with a count that fits as its plain text', () => {
    showLoader(true, 'Uploading tracks 12/120', PRO);
    expect(countLayout(content())).toBeNull();
    expect([...content().childNodes].map((node) => node.nodeType)).toEqual([Node.TEXT_NODE]);
    expect(headerLoaderText()).toBe('Uploading tracks 12/120');

    // Two lines still fit.
    perLine = 12;
    showLoader(true, 'Finishing upload 12/120', PRO);
    expect(countLayout(content())).toBeNull();
    expect([...content().childNodes].map((node) => node.nodeType)).toEqual([Node.TEXT_NODE]);
    expect(headerLoaderText()).toBe('Finishing upload 12/120');
  });

  it('keeps the whole count at the end of a status that would be cut, and the status whole as its text', () => {
    perLine = 12;
    const status = 'Titel werden hochgeladen: 12/120';
    showLoader(true, status, PRO);

    // Owner decision 2026-12-08: the words take the ellipsis and the count,
    // with the space the status puts before it, ends the second line. The
    // status writes the ellipsis itself where its second line ends, before
    // the room for the count (12 characters, then 5), and gives up a
    // character for it: WebKit draws the clamp's own ellipsis under a
    // right-to-left count.
    expect(countLayout(content())).toEqual({
      reader: status,
      count: ' 12/120',
      room: ' 12/120',
      words: 'Titel werden hoc…',
    });
    // The text and what a reader gets stay the whole status, the count once;
    // the progress bar is still named by the status box.
    expect(headerLoaderText()).toBe(status);
    expect(readerText(content())).toBe(status);
    expect(document.getElementById('header-progress')!.getAttribute('aria-labelledby')).toBe(
      'header-loading-text',
    );
  });

  it('ends the words at the end of their second line and drops the spaces before the ellipsis', () => {
    perLine = 21;
    // The second line ends after "and " (21 characters, then 15 before the
    // room for " 10/12"): the ellipsis follows "and" there.
    const status = 'Uploading tracks for the encore and the long night set 10/12';
    showLoader(true, status, PRO);
    expect(countLayout(content())?.words).toBe('Uploading tracks for the encore and…');
  });

  it('cuts the words between whole characters', () => {
    perLine = 10;
    // "café" with its accent as a mark of its own ends the second line (10
    // characters, then 5 before the room for " 1/10"); the ellipsis does not
    // fit after it, so the whole letter goes, its accent with it.
    const status = 'Uploading cafe\u0301 tracks 1/10';
    showLoader(true, status, PRO);
    expect(countLayout(content())?.words).toBe('Uploading caf…');
    expect(headerLoaderText()).toBe(status);
  });

  it('keeps a count that a language writes without a space before it as it is', () => {
    perLine = 6;
    const status = 'トラックをアップロード中：12/120';
    showLoader(true, status, PRO);
    expect(countLayout(content())).toEqual({
      reader: status,
      count: '12/120',
      room: '12/120',
      words: 'トラックを…',
    });
    expect(readerText(content())).toBe(status);
  });

  it('leaves a cut status as its plain text unless it ends in a count', () => {
    perLine = 10;
    for (const status of [
      'Preparing: Artist Name - Song 1.mp3',
      'Sending file… 1/3 · song-with-a-long-name.flac',
      '12/120 tracks are on their way up now',
      'Waiting for the host to send the next track',
      // A count with no words before it has nothing to cut.
      '1200000000/1200000000',
    ]) {
      showLoader(true, status, PRO);
      expect(countLayout(content()), status).toBeNull();
      expect([...content().childNodes].map((node) => node.nodeType)).toEqual([Node.TEXT_NODE]);
      expect(headerLoaderText()).toBe(status);
    }
  });

  it('keeps every digit of the count before the space', () => {
    perLine = 12;
    const status = 'Titel werden hochgeladen: 112/120';
    showLoader(true, status, PRO);
    expect(countLayout(content())?.count).toBe(' 112/120');
    const joined = 'Titel werden hochgeladen:112/120';
    showLoader(true, joined, PRO);
    expect(countLayout(content())?.count).toBe('112/120');
  });

  it('decides again when the status box changes width while the status shows, and only then', () => {
    perLine = 12;
    const status = 'Titel werden hochgeladen: 12/120';
    showLoader(true, status, PRO);
    // The status text, a level below the status box: a size report for the
    // box at the account pill's depth would wait a frame (src/ui/toast.ts).
    expect(TestResizeObserver.watched()).toEqual([content()]);
    expect(countLayout(content())?.count).toBe(' 12/120');

    // A size report with the same width writes nothing.
    const writes = new MutationObserver(() => undefined);
    writes.observe(content(), {
      attributes: true,
      characterData: true,
      childList: true,
      subtree: true,
    });
    TestResizeObserver.resize();
    expect(writes.takeRecords()).toEqual([]);
    writes.disconnect();

    // Wider: the status fits again and takes its plain text.
    perLine = 40;
    TestResizeObserver.resize();
    expect(countLayout(content())).toBeNull();
    expect([...content().childNodes].map((node) => node.nodeType)).toEqual([Node.TEXT_NODE]);
    expect(headerLoaderText()).toBe(status);

    // Narrower again: cut, so the count layout comes back.
    perLine = 12;
    TestResizeObserver.resize();
    expect(countLayout(content())?.words).toBe('Titel werden hoc…');
  });

  it('watches the status text only while a status with a count shows', () => {
    const watched = content();
    showLoader(true, 'Receiving...', PRO);
    expect(TestResizeObserver.watched()).toEqual([]);

    showLoader(true, 'Uploading tracks 1/3', PRO);
    expect(TestResizeObserver.watched()).toEqual([watched]);
    // One watch while it shows, as its count and progress change.
    showLoader(true, 'Uploading tracks 2/3', PRO);
    updateLoader(50, PRO);
    expect(TestResizeObserver.live).toHaveLength(1);
    expect(TestResizeObserver.watched()).toEqual([watched]);

    // A status without a count in front ends the watch; the upload's
    // status coming back starts it again.
    showLoader(true, 'Receiving...', 'pro-room-upload-2');
    expect(TestResizeObserver.watched()).toEqual([]);
    showLoader(false, undefined, 'pro-room-upload-2');
    expect(TestResizeObserver.watched()).toEqual([watched]);

    // The loader hides: nothing is left watching.
    showLoader(false, undefined, PRO);
    expect(TestResizeObserver.watched()).toEqual([]);
  });

  it('decides again for a status that shows again with the same text after its box changed', () => {
    perLine = 12;
    const status = 'Upload wird abgeschlossen: 12/120';
    showLoader(true, status, PRO);
    expect(countLayout(content())).not.toBeNull();
    showLoader(false, undefined, PRO);

    // While the header shows no status, the window widens. The status shows
    // again in its plain text at once: the new watch's first report, alone
    // in its frame, must not change the text's height, or the browser
    // reports a "ResizeObserver loop" error (WebKit does).
    perLine = 40;
    showLoader(true, status, PRO);
    expect(countLayout(content())).toBeNull();
    expect(headerLoaderText()).toBe(status);
    const writes = new MutationObserver(() => undefined);
    writes.observe(content(), {
      attributes: true,
      characterData: true,
      childList: true,
      subtree: true,
    });
    TestResizeObserver.resize();
    expect(writes.takeRecords()).toEqual([]);
    writes.disconnect();
  });

  it('decides again before the watch starts only when the box changed width', () => {
    perLine = 12;
    const status = 'Upload wird abgeschlossen: 12/120';
    showLoader(true, status, PRO);
    const shown = countLayout(content());
    showLoader(false, undefined, PRO);

    // The same width: the status shows again as it left, nothing written.
    const writes = new MutationObserver(() => undefined);
    writes.observe(content(), {
      attributes: true,
      characterData: true,
      childList: true,
      subtree: true,
    });
    showLoader(true, status, PRO);
    expect(writes.takeRecords()).toEqual([]);
    writes.disconnect();
    expect(countLayout(content())).toEqual(shown);
  });

  it('gives a holder that shows without text the whole status, its count once', () => {
    perLine = 12;
    const status = 'Titel werden hochgeladen: 12/120';
    showLoader(true, status, PRO);
    showLoader(true, undefined, 'pro-room-upload-2');
    expect(headerLoaderText()).toBe(status);
    expect(readerText(content())).toBe(status);
  });
});

describe('updateLoader', () => {
  it('sets progress bar transform percentage', () => {
    updateLoader(50);
    expectHeaderProgress(50);
  });

  it('sets 100% scale', () => {
    updateLoader(100);
    expectHeaderProgress(100);
  });

  it('sets 0% scale', () => {
    updateLoader(0);
    expectHeaderProgress(0);
  });

  it('keeps default progress behind an explicitly named foreground holder', () => {
    showLoader(true, 'Preparing...');
    updateLoader(20);
    showLoader(true, 'Uploading...', 'remote-upload');
    updateLoader(40);

    expect(headerLoaderText()).toBe('Uploading...');
    expectHeaderProgress(0);

    showLoader(false, undefined, 'remote-upload');
    expect(headerLoaderText()).toBe('Preparing...');
    expectHeaderProgress(40);
  });

  it('ignores an unowned no-ID update while a named holder owns the surface', () => {
    showLoader(true, 'Named operation', 'loader-a');
    updateLoader(20, 'loader-a');

    updateLoader(85);

    expectHeaderProgress(20);
  });

  it('ignores a late explicit update after its holder was removed', () => {
    showLoader(true, 'Old operation', 'removed-loader');
    updateLoader(25, 'removed-loader');
    showLoader(false, undefined, 'removed-loader');
    vi.advanceTimersByTime(400);

    updateLoader(90, 'removed-loader');

    expect(document.getElementById('main-header')!.classList.contains('loading')).toBe(false);
    expectHeaderProgress(0);
  });

  it('follows targets with a time-normalized 160ms EMA without restarting in flight', () => {
    const raf = installAnimationFrameHarness();
    showLoader(true, 'Loading...', 'loader-a');
    updateLoader(80, 'loader-a');

    expectHeaderProgress(0);
    expect(raf.pending()).toBe(1);

    const start = performance.now();
    const firstTimestamp = start + 1000 / 120;
    raf.step(firstTimestamp);
    const firstAlpha = 1 - Math.exp(-(1000 / 120) / 160);
    const firstProgress = 80 * firstAlpha;
    expect(headerProgressPercent()).toBeCloseTo(firstProgress, 4);

    // A new target reuses the existing time origin instead of starting a new
    // CSS easing curve. One 120 Hz frame therefore advances by one 120 Hz dt.
    updateLoader(60, 'loader-a');
    expect(raf.pending()).toBe(1);
    raf.step(firstTimestamp + 1000 / 120);
    const secondProgress = firstProgress + (60 - firstProgress) * firstAlpha;
    expect(headerProgressPercent()).toBeCloseTo(secondProgress, 4);
    expect(raf.request).toHaveBeenCalledTimes(3);
  });

  it('only keeps an animation frame while a visual gap remains', () => {
    const raf = installAnimationFrameHarness();
    showLoader(true, 'Loading...', 'loader-a');

    updateLoader(50, 'loader-a');
    updateLoader(75, 'loader-a');
    expect(raf.pending()).toBe(1);

    let timestamp = performance.now();
    for (let frame = 0; frame < 200 && raf.pending() > 0; frame += 1) {
      timestamp += 1000 / 60;
      raf.step(timestamp);
    }

    expectHeaderProgress(75);
    expect(raf.pending()).toBe(0);
  });

  it('smoothly follows legitimate downward targets', () => {
    const raf = installAnimationFrameHarness();
    showLoader(true, 'Loading...', 'loader-a');
    const start = performance.now();
    updateLoader(100, 'loader-a');
    expectHeaderProgress(0);
    raf.step(start + 160);
    const firstProgress = 100 * (1 - Math.exp(-1));
    expect(headerProgressPercent()).toBeCloseTo(firstProgress, 4);

    updateLoader(25, 'loader-a');
    expect(raf.pending()).toBe(1);
    raf.step(start + 320);

    const expected = firstProgress + (25 - firstProgress) * (1 - Math.exp(-1));
    expect(headerProgressPercent()).toBeCloseTo(expected, 4);
    expect(headerProgressPercent()).toBeGreaterThan(25);
    expect(headerProgressPercent()).toBeLessThan(firstProgress);
  });

  it('uses the restored foreground target when an older frame is already pending', () => {
    const raf = installAnimationFrameHarness();
    showLoader(true, 'Background A', 'loader-a');
    updateLoader(20, 'loader-a');
    showLoader(true, 'Foreground B', 'loader-b');
    updateLoader(80, 'loader-b');
    updateLoader(40, 'loader-a');
    expect(raf.pending()).toBe(1);

    showLoader(false, undefined, 'loader-b');
    const start = performance.now();
    raf.step(start + 160);

    expect(headerLoaderText()).toBe('Background A');
    expect(headerProgressPercent()).toBeGreaterThan(0);
    expect(headerProgressPercent()).toBeLessThan(40);
  });

  it('cancels an old surface frame when the progress element is replaced', () => {
    const raf = installAnimationFrameHarness();
    showLoader(true, 'Loading...', 'loader-a');
    updateLoader(70, 'loader-a');
    const oldProgress = document.getElementById('header-progress-bg')!;
    expect(raf.pending()).toBe(1);

    const replacement = document.createElement('div');
    replacement.id = 'header-progress-bg';
    replacement.style.transform = 'scaleX(0)';
    oldProgress.replaceWith(replacement);
    updateLoader(40, 'loader-a');

    expect(raf.cancel).toHaveBeenCalledOnce();
    expect(raf.pending()).toBe(1);
    const start = performance.now();
    raf.step(start + 160);
    expect(
      Number.parseFloat(replacement.style.transform.match(/\(([^)]+)\)/)?.[1] ?? '0'),
    ).toBeCloseTo(0.4 * (1 - Math.exp(-1)), 5);
    expect(oldProgress.style.transform).toBe('scaleX(0)');
  });

  it('follows terminal completion with the same EMA through hide and delayed reset', () => {
    const raf = installAnimationFrameHarness();
    showLoader(true, 'Loading...', 'loader-a');
    updateLoader(90, 'loader-a');

    let timestamp = performance.now();
    for (let frame = 0; frame < 200 && raf.pending() > 0; frame += 1) {
      timestamp += 1000 / 60;
      raf.step(timestamp);
    }
    expectHeaderProgress(90);
    expect(raf.pending()).toBe(0);

    updateLoader(100, 'loader-a');
    expectHeaderProgress(90);
    expect(raf.pending()).toBe(1);

    showLoader(false, undefined, 'loader-a');
    expect(document.getElementById('main-header')!.classList.contains('loading')).toBe(false);
    expectHeaderProgress(90);
    expect(raf.pending()).toBe(1);

    const completionStart = performance.now();
    raf.step(completionStart + 160);
    const afterOneTau = 90 + (100 - 90) * (1 - Math.exp(-1));
    expect(headerProgressPercent()).toBeCloseTo(afterOneTau, 4);
    expect(headerProgressPercent()).toBeLessThan(100);

    raf.step(completionStart + 399);
    const beforeReset = 90 + (100 - 90) * (1 - Math.exp(-399 / 160));
    expect(headerProgressPercent()).toBeCloseTo(beforeReset, 4);
    expect(raf.pending()).toBe(1);

    vi.advanceTimersByTime(399);
    expect(headerProgressPercent()).toBeCloseTo(beforeReset, 4);
    vi.advanceTimersByTime(1);
    expectHeaderProgress(0);
    expect(raf.pending()).toBe(0);
  });

  it('keeps one frame and time origin for duplicate visible completion targets', () => {
    const raf = installAnimationFrameHarness();
    showLoader(true, 'Loading...', 'loader-a');
    const start = performance.now();

    updateLoader(100, 'loader-a');
    expectHeaderProgress(0);
    expect(raf.pending()).toBe(1);
    raf.step(start + 80);
    const afterHalfTau = 100 * (1 - Math.exp(-0.5));
    expect(headerProgressPercent()).toBeCloseTo(afterHalfTau, 4);

    const requestsBeforeDuplicate = raf.request.mock.calls.length;
    updateLoader(100, 'loader-a');
    expect(headerProgressPercent()).toBeCloseTo(afterHalfTau, 4);
    expect(raf.pending()).toBe(1);
    expect(raf.request).toHaveBeenCalledTimes(requestsBeforeDuplicate);

    raf.step(start + 160);
    expect(headerProgressPercent()).toBeCloseTo(100 * (1 - Math.exp(-1)), 4);
  });

  it('retargets the active terminal frame when a new holder opens during the fade', () => {
    const raf = installAnimationFrameHarness();
    showLoader(true, 'Finishing', 'loader-a');
    updateLoader(90, 'loader-a');

    let timestamp = performance.now();
    for (let frame = 0; frame < 200 && raf.pending() > 0; frame += 1) {
      timestamp += 1000 / 60;
      raf.step(timestamp);
    }
    expectHeaderProgress(90);

    updateLoader(100, 'loader-a');
    showLoader(false, undefined, 'loader-a');
    const completionStart = performance.now();
    raf.step(completionStart + 160);
    const terminalDisplayed = 90 + (100 - 90) * (1 - Math.exp(-1));
    expect(headerProgressPercent()).toBeCloseTo(terminalDisplayed, 4);

    vi.advanceTimersByTime(200);
    const requestsBeforeReopen = raf.request.mock.calls.length;
    showLoader(true, 'Next operation', 'loader-b');
    updateLoader(30, 'loader-b');
    expect(document.getElementById('main-header')!.classList.contains('loading')).toBe(true);
    expect(headerProgressPercent()).toBeCloseTo(terminalDisplayed, 4);
    expect(raf.pending()).toBe(1);
    expect(raf.request).toHaveBeenCalledTimes(requestsBeforeReopen);

    raf.step(completionStart + 320);
    const retargeted = terminalDisplayed + (30 - terminalDisplayed) * (1 - Math.exp(-1));
    expect(headerProgressPercent()).toBeCloseTo(retargeted, 4);
    expect(headerProgressPercent()).toBeGreaterThan(30);

    // The new show cancels the old completion reset rather than zeroing the
    // active operation when the original 400 ms deadline arrives.
    vi.advanceTimersByTime(400);
    expect(headerProgressPercent()).toBeCloseTo(retargeted, 4);
    expect(document.getElementById('main-header')!.classList.contains('loading')).toBe(true);
  });

  it('restores a background holder without flashing terminal 100', () => {
    const raf = installAnimationFrameHarness();
    showLoader(true, 'Background', 'loader-a');
    updateLoader(40, 'loader-a');

    let timestamp = performance.now();
    for (let frame = 0; frame < 200 && raf.pending() > 0; frame += 1) {
      timestamp += 1000 / 60;
      raf.step(timestamp);
    }
    expectHeaderProgress(40);

    showLoader(true, 'Foreground', 'loader-b');
    updateLoader(90, 'loader-b');
    const foregroundStart = performance.now();
    raf.step(foregroundStart + 160);
    const foregroundDisplayed = 40 + (90 - 40) * (1 - Math.exp(-1));
    expect(headerProgressPercent()).toBeCloseTo(foregroundDisplayed, 4);

    updateLoader(100, 'loader-b');
    expect(headerProgressPercent()).toBeCloseTo(foregroundDisplayed, 4);
    showLoader(false, undefined, 'loader-b');
    expect(headerLoaderText()).toBe('Background');
    expect(headerProgressPercent()).toBeCloseTo(foregroundDisplayed, 4);

    raf.step(foregroundStart + 320);
    const restored = foregroundDisplayed + (40 - foregroundDisplayed) * (1 - Math.exp(-1));
    expect(headerProgressPercent()).toBeCloseTo(restored, 4);
    expect(headerProgressPercent()).toBeGreaterThan(40);
    expect(headerProgressPercent()).toBeLessThan(foregroundDisplayed);
  });

  it('clamps progress while preserving legitimate holder decreases', () => {
    showLoader(true, 'Loading...', 'loader-a');

    updateLoader(-20, 'loader-a');
    expectHeaderProgress(0);
    updateLoader(180, 'loader-a');
    expectHeaderProgress(100);
    updateLoader(25, 'loader-a');
    expectHeaderProgress(25);
  });

  it('keeps a pre-holder compatibility tick across an immediate show', () => {
    const raf = installAnimationFrameHarness();

    updateLoader(55);
    expectHeaderProgress(55);
    expect(raf.pending()).toBe(0);

    showLoader(true, 'Loading...');
    expectHeaderProgress(55);
    expect(raf.pending()).toBe(0);
  });

  it('retains an unpainted target through hide and a quick reopen', () => {
    const raf = installAnimationFrameHarness();
    showLoader(true, 'First');
    updateLoader(65);
    expect(raf.pending()).toBe(1);

    showLoader(false);
    // The fill keeps converging under the 400 ms opacity fade. A quick reopen
    // therefore resumes the same time origin instead of losing the target.
    expect(raf.pending()).toBe(1);
    vi.advanceTimersByTime(200);
    showLoader(true, 'Second');
    expect(raf.pending()).toBe(1);

    const start = performance.now();
    raf.step(start + 160);
    expect(headerProgressPercent()).toBeGreaterThan(40);
    vi.advanceTimersByTime(400);
    expect(headerProgressPercent()).toBeGreaterThan(40);
  });

  it('snaps without scheduling frames for reduced motion or background tabs', () => {
    const raf = installAnimationFrameHarness();
    vi.stubGlobal('matchMedia', vi.fn().mockReturnValue({ matches: true }));
    showLoader(true, 'Reduced', 'loader-a');
    updateLoader(45, 'loader-a');
    expectHeaderProgress(45);
    expect(raf.request).not.toHaveBeenCalled();

    vi.stubGlobal('matchMedia', vi.fn().mockReturnValue({ matches: false }));
    const visibility = Object.getOwnPropertyDescriptor(document, 'visibilityState');
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });
    updateLoader(70, 'loader-a');
    expectHeaderProgress(70);
    expect(raf.request).not.toHaveBeenCalled();
    if (visibility) Object.defineProperty(document, 'visibilityState', visibility);
    else Reflect.deleteProperty(document, 'visibilityState');
  });

  it('finishes an active visual target when the page moves to the background', () => {
    const raf = installAnimationFrameHarness();
    showLoader(true, 'Loading...', 'loader-a');
    updateLoader(65, 'loader-a');
    expect(raf.pending()).toBe(1);

    const visibility = Object.getOwnPropertyDescriptor(document, 'visibilityState');
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });
    document.dispatchEvent(new Event('visibilitychange'));

    expectHeaderProgress(65);
    expect(raf.pending()).toBe(0);
    expect(raf.cancel).toHaveBeenCalledOnce();
    if (visibility) Object.defineProperty(document, 'visibilityState', visibility);
    else Reflect.deleteProperty(document, 'visibilityState');
  });

  it('snaps safely when requestAnimationFrame is unavailable', () => {
    vi.stubGlobal('requestAnimationFrame', undefined);
    vi.stubGlobal('cancelAnimationFrame', undefined);
    vi.stubGlobal('matchMedia', vi.fn().mockReturnValue({ matches: false }));
    showLoader(true, 'Fallback', 'loader-a');

    updateLoader(35, 'loader-a');

    expectHeaderProgress(35);
  });
});

// The visible percent is aria-hidden so screen readers learn
// how far a load has come from the progress bar alone. While a loader shows,
// #header-progress, an empty element over the fill's full extent, is a
// progress bar named by the status box and follows the foreground holder
// (RO-47); the fill only paints, and nothing on screen changes.
describe('header progress bar', () => {
  it('exposes an indeterminate progress bar named by the status until its holder reports progress', () => {
    expect(headerProgressBar()).toEqual(HEADER_PROGRESS_IDLE);

    showLoader(true, 'Checking connection type', 'loader-a');

    expect(headerProgressBar()).toEqual(progressBarAt(null));
    // The status box, the bar's name, stays plain text as before.
    expect(headerLoaderText()).toBe('Checking connection type');
    expect(roleAndAria(document.getElementById('header-loading-text')!)).toEqual([]);

    updateLoader(0, 'loader-a');

    expect(headerProgressBar()).toEqual(progressBarAt('0'));
  });

  it('reports whole percents rounded down and writes the value only when the whole percent changes', () => {
    showLoader(true, 'Receiving...');
    updateLoader(41.6);
    expect(headerProgressBar()).toEqual(progressBarAt('41'));

    // The DOM records a write of the same value too, so these must write
    // nothing at all.
    const watch = watchHeaderProgressBar();
    updateLoader(41.9);
    updateLoader(41);
    showLoader(true, 'Receiving...');
    expect(watch.writes()).toEqual([]);

    updateLoader(42.2);
    expect(watch.writes()).toEqual(['aria-valuenow']);
    expect(headerProgressBar()).toEqual(progressBarAt('42'));
    watch.stop();

    // 100 comes only when a holder reports it.
    updateLoader(99.9);
    expect(headerProgressBar()).toEqual(progressBarAt('99'));
    updateLoader(100);
    expect(headerProgressBar()).toEqual(progressBarAt('100'));
    expectHeaderProgress(100);
  });

  it('reports the target at once and never writes from an animation frame', () => {
    const raf = installAnimationFrameHarness();
    showLoader(true, 'Loading...', 'loader-a');
    updateLoader(80, 'loader-a');

    // The fill has yet to move; the bar reads the target already.
    expectHeaderProgress(0);
    expect(headerProgressBar()).toEqual(progressBarAt('80'));

    const watch = watchHeaderProgressBar();
    let timestamp = performance.now();
    for (let frame = 0; frame < 200 && raf.pending() > 0; frame += 1) {
      timestamp += 1000 / 60;
      raf.step(timestamp);
    }
    expectHeaderProgress(80);
    expect(raf.pending()).toBe(0);
    expect(watch.writes()).toEqual([]);
    watch.stop();
  });

  it('keeps a new holder indeterminate when it only carries over the fill of a quick reopen or an early tick', () => {
    showLoader(true, 'First');
    updateLoader(65);
    showLoader(false);
    vi.advanceTimersByTime(200);
    showLoader(true, 'Requesting file...');

    // The fill keeps the carried value as before, but the new load has not
    // reported yet: the bar must not read out the previous load's progress.
    expectHeaderProgress(65);
    expect(headerProgressBar()).toEqual(progressBarAt(null));

    showLoader(false);
    vi.advanceTimersByTime(400);
    expect(headerProgressBar()).toEqual(HEADER_PROGRESS_IDLE);
    expectHeaderProgress(0);

    // A tick before any holder only paints the fill.
    updateLoader(55);
    expect(headerProgressBar()).toEqual(HEADER_PROGRESS_IDLE);
    expectHeaderProgress(55);

    showLoader(true, 'Loading...');
    expectHeaderProgress(55);
    expect(headerProgressBar()).toEqual(progressBarAt(null));

    updateLoader(56);
    expect(headerProgressBar()).toEqual(progressBarAt('56'));
  });

  it('follows the foreground holder when a second holder opens in front, ticks behind it and ends', () => {
    showLoader(true, 'Preparing...');
    updateLoader(20);
    expect(headerProgressBar()).toEqual(progressBarAt('20'));

    showLoader(true, 'Uploading...', 'remote-upload');
    expect(headerProgressBar()).toEqual(progressBarAt(null));

    // The default holder behind takes its tick without showing it.
    updateLoader(40);
    expect(headerProgressBar()).toEqual(progressBarAt(null));

    updateLoader(30, 'remote-upload');
    expect(headerProgressBar()).toEqual(progressBarAt('30'));

    showLoader(false, undefined, 'remote-upload');
    expect(headerProgressBar()).toEqual(progressBarAt('40'));
    expect(headerLoaderText()).toBe('Preparing...');
  });

  // RO-47: the `_default` holder belongs to the foreground media load, whose
  // writers share it without a token; overlapping flows use named holders.
  it("keeps the default holder's reported value when a newer load takes it over, as the fill does", () => {
    showLoader(true, 'Preparing a.mp3');
    updateLoader(40);
    showLoader(true, 'Receiving b.mp3');

    expectHeaderProgress(40);
    expect(headerProgressBar()).toEqual(progressBarAt('40'));
  });

  it("lets a no-ID hide end only the default holder's progress bar", () => {
    showLoader(true, 'Uploading...', 'remote-upload');
    updateLoader(30, 'remote-upload');
    showLoader(true, 'Preparing a.mp3');
    // The new default holder is in front and has not reported.
    expect(headerProgressBar()).toEqual(progressBarAt(null));

    showLoader(false);

    expect(headerProgressBar()).toEqual(progressBarAt('30'));
    expect(headerLoaderText()).toBe('Uploading...');
  });

  it('clears the progress bar when the last holder ends, before the fill resets, and starts fresh on a reopen', () => {
    const header = document.getElementById('main-header')!;
    showLoader(true, 'Loading...', 'loader-a');
    updateLoader(80, 'loader-a');
    expect(headerProgressBar()).toEqual(progressBarAt('80'));

    showLoader(false, undefined, 'loader-a');
    expect(headerProgressBar()).toEqual(HEADER_PROGRESS_IDLE);
    expect(header.classList.contains('loading')).toBe(false);
    // The fill fades out with its value, as before.
    expectHeaderProgress(80);

    // A reopen during the fade starts a fresh bar.
    vi.advanceTimersByTime(200);
    showLoader(true, 'Next operation', 'loader-b');
    expect(headerProgressBar()).toEqual(progressBarAt(null));

    showLoader(false, undefined, 'loader-b');
    vi.advanceTimersByTime(400);
    expect(headerProgressBar()).toEqual(HEADER_PROGRESS_IDLE);
    expectHeaderProgress(0);

    // A hide with no holder left writes nothing.
    const watch = watchHeaderProgressBar();
    showLoader(false);
    expect(watch.writes()).toEqual([]);
    watch.stop();
  });

  it('writes the progress bar value without reading layout', () => {
    showLoader(true, 'Receiving...');
    const rect = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect');
    const offsetWidth = vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get');
    const computedStyle = vi.spyOn(globalThis, 'getComputedStyle');
    try {
      for (let step = 0; step <= 8; step += 1) updateLoader(step * 7.5);

      expect(headerProgressBar()).toEqual(progressBarAt('60'));
      expect(rect).not.toHaveBeenCalled();
      expect(offsetWidth).not.toHaveBeenCalled();
      expect(computedStyle).not.toHaveBeenCalled();
    } finally {
      rect.mockRestore();
      offsetWidth.mockRestore();
      computedStyle.mockRestore();
    }
  });

  // NVDA keys a progress bar's last reported value by the bar's box, and an
  // empty box is offscreen to it. The fill is scaled with the value, so the
  // bar is a separate element whose box CSS alone sets: the frame loop and
  // the reset move the fill and never touch the bar.
  it('keeps the progress bar element unstyled while only the fill moves', () => {
    const raf = installAnimationFrameHarness();
    const bar = document.getElementById('header-progress')!;
    const fill = document.getElementById('header-progress-bg')!;
    const styled: MutationRecord[] = [];
    const observer = new MutationObserver((records) => {
      styled.push(...records);
    });
    observer.observe(bar, { attributes: true, attributeFilter: ['style', 'class', 'hidden'] });
    const settle = () => {
      let timestamp = performance.now();
      for (let frame = 0; frame < 200 && raf.pending() > 0; frame += 1) {
        timestamp += 1000 / 60;
        raf.step(timestamp);
      }
    };

    try {
      showLoader(true, 'Loading...', 'loader-a');
      expect(headerProgressBar()).toEqual(progressBarAt(null));
      updateLoader(30, 'loader-a');
      settle();
      expectHeaderProgress(30);
      expect(headerProgressBar()).toEqual(progressBarAt('30'));
      updateLoader(75, 'loader-a');
      settle();
      expectHeaderProgress(75);
      expect(headerProgressBar()).toEqual(progressBarAt('75'));

      showLoader(false, undefined, 'loader-a');
      vi.advanceTimersByTime(400);
      expectHeaderProgress(0);
      expect(headerProgressBar()).toEqual(HEADER_PROGRESS_IDLE);

      styled.push(...observer.takeRecords());
      expect(styled.map((record) => record.attributeName)).toEqual([]);
      expect(bar.hasAttribute('style')).toBe(false);
      expect(fill.style.transform).toBe('scaleX(0)');
    } finally {
      observer.disconnect();
    }
  });

  // A copy of the header markup with only the fill (an older test fixture,
  // say) still shows the progress, nothing throws, and no element turns into
  // a progress bar there.
  it('paints the fill alone, with no progress bar anywhere, where the header has no progress bar element', () => {
    document.getElementById('header-progress')!.remove();
    const fill = document.getElementById('header-progress-bg')!;

    expect(() => {
      showLoader(true, 'Loading...', 'loader-a');
      updateLoader(45, 'loader-a');
      showLoader(true, 'Receiving...');
      updateLoader(20);
    }).not.toThrow();
    expect(headerLoaderText()).toBe('Receiving...');
    expectHeaderProgress(20);
    expect(document.querySelector('[role="progressbar"]')).toBeNull();
    expect(roleAndAria(fill)).toEqual([]);

    expect(() => {
      showLoader(false);
      showLoader(false, undefined, 'loader-a');
    }).not.toThrow();
    expect(document.getElementById('main-header')!.classList.contains('loading')).toBe(false);
    vi.advanceTimersByTime(400);
    expectHeaderProgress(0);
    expect(roleAndAria(fill)).toEqual([]);
  });
});
