import { resolve } from 'node:path';
import vm from 'node:vm';
import { JSDOM } from 'jsdom';
import { describe, expect, it, vi } from 'vitest';
import {
  CLASSIC_RUNTIME_ASSETS,
  compileClassicRuntimeAsset,
} from '../../../scripts/classic-runtime-assets.ts';
import { APP_DICTIONARIES } from '../../i18n/catalogs.ts';
import { LANGUAGE_OPTIONS } from '../../i18n/locales.ts';

async function foucCleanupRuntime(): Promise<string> {
  const asset = CLASSIC_RUNTIME_ASSETS.find(
    (candidate) => candidate.outputPath === 'fouc-cleanup.js',
  );
  if (!asset) throw new Error('Classic FOUC runtime is missing from the manifest.');
  return (await compileClassicRuntimeAsset(resolve('.'), asset)).code;
}

describe('FOUC cleanup fallback', () => {
  it('shows the reload surface if the built app entry module cannot start', async () => {
    let windowErrorListener: ((event: Event) => void) | undefined;
    const rootAdd = vi.fn();
    const rootRemove = vi.fn();
    const source = await foucCleanupRuntime();

    vm.runInNewContext(source, {
      document: {
        readyState: 'loading',
        hidden: false,
        body: { classList: { add: vi.fn() } },
        documentElement: {
          classList: {
            add: rootAdd,
            remove: rootRemove,
            contains: (name: string) => name === 'setup-boot-block',
          },
        },
        getElementById: vi.fn(() => null),
        addEventListener: vi.fn(),
      },
      window: {
        addEventListener: (type: string, callback: (event: Event) => void) => {
          if (type === 'error') windowErrorListener = callback;
        },
      },
      getComputedStyle: vi.fn(() => ({ getPropertyValue: () => '' })),
      requestAnimationFrame: vi.fn(() => 1),
      setTimeout: vi.fn(() => 1),
    });

    expect(windowErrorListener).toBeTypeOf('function');
    windowErrorListener?.({
      target: {
        src: 'https://musixquare.com/assets/main-deadbeef.js',
        tagName: 'SCRIPT',
      },
    } as unknown as Event);

    expect(rootAdd).toHaveBeenCalledWith('setup-boot-failed');
    expect(rootRemove).toHaveBeenCalledWith('setup-boot-block');
  });

  it.each(LANGUAGE_OPTIONS)(
    'says in $code that the app could not start, without a dictionary',
    async ({ code, htmlLang }) => {
      // A room link and `/` are served in English; bootstrap.js sets the language.
      const { window } = new JSDOM(
        `<!doctype html><html lang="${htmlLang}" class="setup-boot-block"><body>
          <div id="bootstrap-failure"><strong id="bootstrap-failure-title">The app couldn't start</strong>
          <p>Check your internet connection and try again.</p>
          <button id="bootstrap-retry">Retry</button></div></body></html>`,
        { runScripts: 'outside-only' },
      );
      window.requestAnimationFrame = vi.fn(() => 1);
      window.eval(await foucCleanupRuntime());
      const script = window.document.createElement('script');
      script.src = 'https://musixquare.com/assets/main-deadbeef.js';
      window.document.body.append(script);
      script.dispatchEvent(new window.Event('error'));

      expect(window.document.documentElement.classList).toContain('setup-boot-failed');
      expect(window.document.getElementById('bootstrap-failure-title')?.textContent).toBe(
        APP_DICTIONARIES[code]['app.start_failed'],
      );
      expect(window.document.querySelector('#bootstrap-failure p')?.textContent).toBe(
        APP_DICTIONARIES[code]['app.start_failed_hint'],
      );
      expect(window.document.getElementById('bootstrap-retry')?.textContent).toBe(
        APP_DICTIONARIES[code]['common.retry'],
      );
      window.close();
    },
  );

  it('stops polling for CSS after the timeout reveals the page', async () => {
    const frames: Array<() => void> = [];
    const timeouts = new Map<number, () => void>();
    const add = vi.fn();
    const getComputedStyle = vi.fn(() => ({
      getPropertyValue: () => '',
    }));
    const source = await foucCleanupRuntime();

    vm.runInNewContext(source, {
      document: {
        readyState: 'loading',
        hidden: true,
        body: { classList: { add } },
        documentElement: {},
        addEventListener: vi.fn(),
      },
      window: { addEventListener: vi.fn() },
      getComputedStyle,
      requestAnimationFrame: (callback: () => void) => {
        frames.push(callback);
        return frames.length;
      },
      setTimeout: (callback: () => void, delay: number) => {
        timeouts.set(delay, callback);
        return 1;
      },
    });

    expect(frames).toHaveLength(1);
    frames.shift()?.();
    expect(frames).toHaveLength(1);
    expect(getComputedStyle).toHaveBeenCalledOnce();

    timeouts.get(3000)?.();
    expect(add).toHaveBeenCalledOnce();
    frames.shift()?.();
    expect(frames).toHaveLength(0);
    expect(getComputedStyle).toHaveBeenCalledOnce();
  });

  it('fails open to the reload surface when bootstrap never reaches setup', async () => {
    const timeouts = new Map<number, () => void>();
    const rootAdd = vi.fn();
    const rootRemove = vi.fn();
    const source = await foucCleanupRuntime();

    vm.runInNewContext(source, {
      document: {
        readyState: 'loading',
        hidden: false,
        body: { classList: { add: vi.fn() } },
        documentElement: {
          classList: {
            add: rootAdd,
            remove: rootRemove,
            contains: (name: string) => name === 'setup-boot-block',
          },
        },
        getElementById: vi.fn(() => null),
        addEventListener: vi.fn(),
      },
      window: { addEventListener: vi.fn() },
      getComputedStyle: vi.fn(() => ({ getPropertyValue: () => '' })),
      requestAnimationFrame: vi.fn(() => 1),
      setTimeout: (callback: () => void, delay: number) => {
        timeouts.set(delay, callback);
        return 1;
      },
    });

    expect(timeouts.has(15_000)).toBe(true);
    timeouts.get(15_000)?.();
    expect(rootAdd).toHaveBeenCalledWith('setup-boot-failed');
    expect(rootRemove).toHaveBeenCalledWith('setup-boot-block');
  });

  it('reveals a cold-restored hidden document at DOMContentLoaded without waiting for a frame', async () => {
    const documentListeners = new Map<string, () => void>();
    const add = vi.fn();
    const source = await foucCleanupRuntime();

    vm.runInNewContext(source, {
      document: {
        readyState: 'loading',
        hidden: true,
        body: { classList: { add } },
        documentElement: {},
        addEventListener: (type: string, callback: () => void) => {
          documentListeners.set(type, callback);
        },
      },
      window: { addEventListener: vi.fn() },
      getComputedStyle: vi.fn(() => ({ getPropertyValue: () => '' })),
      requestAnimationFrame: vi.fn(() => 1),
      setTimeout: vi.fn(() => 1),
    });

    expect(add).not.toHaveBeenCalled();
    documentListeners.get('DOMContentLoaded')?.();
    expect(add).toHaveBeenCalledWith('fouc-loaded');
  });

  it('re-asserts the reveal class when WebKit returns the document via pageshow', async () => {
    const windowListeners = new Map<string, () => void>();
    const add = vi.fn();
    const source = await foucCleanupRuntime();

    vm.runInNewContext(source, {
      document: {
        readyState: 'complete',
        hidden: false,
        body: { classList: { add } },
        documentElement: {},
        addEventListener: vi.fn(),
      },
      window: {
        addEventListener: (type: string, callback: () => void) => {
          windowListeners.set(type, callback);
        },
      },
      getComputedStyle: vi.fn(() => ({ getPropertyValue: () => 'black' })),
      requestAnimationFrame: vi.fn(() => 1),
      setTimeout: vi.fn(() => 1),
    });

    expect(add).toHaveBeenCalledTimes(1);
    windowListeners.get('pageshow')?.();
    expect(add).toHaveBeenCalledTimes(2);
    expect(add).toHaveBeenLastCalledWith('fouc-loaded');
  });
});
