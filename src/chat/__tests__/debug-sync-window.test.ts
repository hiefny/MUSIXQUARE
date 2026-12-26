/**
 * @vitest-environment jsdom
 */
/**
 * The `/debug sync` window (Phase 7 7A-1): the footer names the tab storage
 * the previous page's audio recovery totals come from (owner decision Q4),
 * and Chrome's output underruns are read once, when the window opens
 * (owner decision Q3 b), however often the window refreshes.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const timerMocks = vi.hoisted(() => {
  const callbacks = new Map<string, () => unknown>();
  return {
    callbacks,
    setManagedTimer: vi.fn((name: string, callback: () => unknown) => {
      callbacks.set(name, callback);
    }),
    clearManagedTimer: vi.fn((name: string) => {
      callbacks.delete(name);
    }),
  };
});

const recorder = vi.hoisted(() => ({
  readChromeOutputUnderruns: vi.fn<() => number | null>(() => 3),
  collectSyncFlightRecorderText: vi.fn(
    (underruns: number | null = null, maxRows = Infinity) =>
      `report ${underruns}${maxRows === Infinity ? ', every row' : ''}`,
  ),
  markSyncFlightRecorderIncident: vi.fn(),
}));

vi.mock('../../core/timers.ts', () => ({
  setManagedTimer: timerMocks.setManagedTimer,
  clearManagedTimer: timerMocks.clearManagedTimer,
}));
vi.mock('../../ui/chat-render.ts', () => ({ addSystemChatMessage: vi.fn() }));
vi.mock('../../ui/toast.ts', () => ({ showToast: vi.fn() }));
vi.mock('../../diagnostics/sync-flight-recorder.ts', () => recorder);

import { cmdDebug } from '../debug-console.ts';

async function flush(): Promise<void> {
  for (let tick = 0; tick < 5; tick += 1) await Promise.resolve();
}

beforeEach(() => {
  timerMocks.callbacks.clear();
  recorder.readChromeOutputUnderruns.mockClear();
  recorder.readChromeOutputUnderruns.mockReturnValue(3);
  recorder.collectSyncFlightRecorderText.mockClear();
});

afterEach(() => {
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
  document.body.innerHTML = '';
});

describe('/debug sync', () => {
  it('shows the newest rows and copies every row, on open and in the COPY tap', async () => {
    const writeText = vi.fn<(text: string) => Promise<void>>(() => Promise.resolve());
    vi.stubGlobal('navigator', Object.create(navigator, { clipboard: { value: { writeText } } }));
    cmdDebug(['sync']);
    await flush();
    const overlay = document.getElementById('debug-sync-flight-overlay')!;
    expect(overlay.querySelector('pre')?.textContent).toBe('report 3');
    expect(recorder.collectSyncFlightRecorderText).toHaveBeenCalledWith(3, 20);
    overlay.querySelector('button')!.click();
    expect(writeText.mock.calls).toEqual([['report 3, every row'], ['report 3, every row']]);
    vi.unstubAllGlobals();
  });

  it.each([
    ['sync', 'debug-sync-flight-overlay', 0],
    ['console', 'debug-console-overlay', 1000],
  ])('opens %s at the right end and follows the end from there', async (command, id, opensAt) => {
    const sizes = { scrollHeight: 1000, clientHeight: 200 };
    for (const [name, value] of Object.entries(sizes)) {
      const spy = vi.spyOn(Element.prototype, name as keyof typeof sizes, 'get');
      // The window is empty before the first text arrives.
      spy.mockImplementation(function (this: Element) {
        return this.textContent ? value : 200;
      });
    }
    try {
      cmdDebug([command]);
      await flush();
      const text = document.querySelector<HTMLElement>(`#${id} pre`)!;
      expect(text.scrollTop).toBe(opensAt);

      const refresh = timerMocks.callbacks.get('debug-text-overlay-poll')!;
      text.scrollTop = 0;
      refresh();
      await flush();
      expect(text.scrollTop).toBe(0);

      text.scrollTop = 800;
      refresh();
      await flush();
      expect(text.scrollTop).toBe(1000);
    } finally {
      vi.restoreAllMocks();
    }
  });

  it('says the window also reads tab storage', async () => {
    cmdDebug(['sync']);
    await flush();
    const overlay = document.getElementById('debug-sync-flight-overlay');
    expect(overlay?.querySelector('.debug-memory-hint')?.textContent).toBe(
      'tap edge / ESC to close | RAM + tab storage | tap COPY',
    );
  });

  it('reads the output underruns once, when it opens, and shows that reading on every refresh', async () => {
    cmdDebug(['sync']);
    await flush();
    recorder.readChromeOutputUnderruns.mockReturnValue(99);
    const refresh = timerMocks.callbacks.get('debug-text-overlay-poll');
    expect(refresh).toBeTypeOf('function');
    for (let second = 0; second < 3; second += 1) {
      refresh!();
      await flush();
    }

    expect(recorder.readChromeOutputUnderruns).toHaveBeenCalledTimes(1);
    expect(recorder.collectSyncFlightRecorderText.mock.calls.length).toBeGreaterThanOrEqual(4);
    expect(new Set(recorder.collectSyncFlightRecorderText.mock.calls.map(([n]) => n))).toEqual(
      new Set([3]),
    );
    expect(document.querySelector('#debug-sync-flight-overlay pre')?.textContent).toBe('report 3');
  });

  it('reads again when the window opens again', async () => {
    cmdDebug(['sync']);
    await flush();
    recorder.readChromeOutputUnderruns.mockReturnValue(null);
    cmdDebug(['sync']);
    await flush();
    expect(recorder.readChromeOutputUnderruns).toHaveBeenCalledTimes(2);
    expect(document.querySelector('#debug-sync-flight-overlay pre')?.textContent).toBe(
      'report null',
    );
  });
});
