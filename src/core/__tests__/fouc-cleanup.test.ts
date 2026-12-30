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
          style: { setProperty: vi.fn() },
        },
        getElementById: vi.fn(() => null),
        querySelectorAll: () => [],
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
          <p>Check your internet connection\nand try again.</p>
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
        documentElement: { style: { setProperty: vi.fn() } },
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
          style: { setProperty: vi.fn() },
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

  describe('while the app files of a slow load still arrive', () => {
    /** The boot guard on a fake clock; `arrive` finishes a file at the clock's time. */
    async function bootOnAClock() {
      const source = await foucCleanupRuntime();
      const timers: Array<{ at: number; run: () => void }> = [];
      const files: Array<{ name: string; responseEnd: number }> = [];
      const classes = new Set(['setup-boot-block']);
      const properties = new Map<string, string>();
      let now = 0;
      vm.runInNewContext(source, {
        performance: { now: () => now, getEntriesByType: () => files },
        document: {
          readyState: 'loading',
          hidden: false,
          body: { classList: { add: vi.fn() } },
          documentElement: {
            classList: {
              add: (name: string) => classes.add(name),
              remove: (name: string) => classes.delete(name),
              contains: (name: string) => classes.has(name),
            },
            style: {
              setProperty: (name: string, value: string) => properties.set(name, value),
            },
          },
          getElementById: vi.fn(() => null),
          addEventListener: vi.fn(),
        },
        window: { addEventListener: vi.fn() },
        getComputedStyle: vi.fn(() => ({ getPropertyValue: () => '' })),
        requestAnimationFrame: vi.fn(() => 1),
        setTimeout: (run: () => void, delay: number) => timers.push({ at: now + delay, run }),
      });
      return {
        properties,
        failed: () => classes.has('setup-boot-failed'),
        arrive: (name: string) => files.push({ name, responseEnd: now }),
        advanceTo(time: number) {
          for (;;) {
            timers.sort((a, b) => a.at - b.at);
            if (!timers[0] || timers[0].at > time) break;
            const timer = timers.shift()!;
            now = timer.at;
            timer.run();
          }
          now = time;
        },
      };
    }

    it('keeps the loading screen until no file has arrived for 15 s', async () => {
      const page = await bootOnAClock();
      page.advanceTo(9_000);
      page.arrive('https://musixquare.com/assets/_state-11111111.js');
      page.advanceTo(18_000);
      expect(page.failed()).toBe(false);
      page.arrive('https://musixquare.com/assets/main-22222222.css');
      page.advanceTo(32_999);
      expect(page.failed()).toBe(false);
      page.advanceTo(33_001);
      expect(page.failed()).toBe(true);
    });

    it('offers Retry after 60 s even when files keep arriving', async () => {
      const page = await bootOnAClock();
      for (let time = 5_000; time < 60_000; time += 5_000) {
        page.advanceTo(time);
        page.arrive(`https://musixquare.com/assets/part-${time}.js`);
      }
      page.advanceTo(59_999);
      expect(page.failed()).toBe(false);
      page.advanceTo(60_001);
      expect(page.failed()).toBe(true);
    });

    it('still fails a start that hangs at 15 s: other requests are not app files', async () => {
      const page = await bootOnAClock();
      page.advanceTo(14_000);
      page.arrive('https://musixquare.com/api/status');
      page.advanceTo(15_001);
      expect(page.failed()).toBe(true);
    });

    it("moves the stylesheet's own reveal of Retry out of the way", async () => {
      // style.css and the boot splash count from this variable without a
      // script; left at 15 s they would show Retry over a load still running.
      const page = await bootOnAClock();
      expect(page.properties.get('--setup-boot-failure-delay')).toBe('60s');
    });
  });

  describe('app files whose 404 the browser stored while a deploy was spreading', () => {
    const MAIN = '/assets/main-deadbeef.js';
    const PART = '/assets/_state-deadbeef.js';

    /** The boot guard over a page with two app files, of which `stored` answers from the cache. */
    async function bootWithStored(stored: Record<string, number>) {
      const source = await foucCleanupRuntime();
      const listeners = new Map<string, (event: unknown) => void>();
      const timers: Array<() => void> = [];
      const reloaded: string[] = [];
      const fetchFile = vi.fn(async (url: string, init: RequestInit) => {
        if (init.cache === 'reload') {
          reloaded.push(url);
          return new Response('the file');
        }
        expect(init).toEqual({ cache: 'only-if-cached', mode: 'same-origin' });
        if (!stored[url]) throw new TypeError('not in the cache');
        return new Response(null, { status: stored[url] });
      });
      const addListener = (type: string, listener: (event: unknown) => void) => {
        listeners.set(type, listener);
      };
      vm.runInNewContext(source, {
        fetch: fetchFile,
        document: {
          readyState: 'loading',
          hidden: false,
          body: { classList: { add: vi.fn() } },
          documentElement: {
            classList: {
              add: vi.fn(),
              remove: vi.fn(),
              contains: (name: string) => name === 'setup-boot-block',
            },
            style: { setProperty: vi.fn() },
          },
          getElementById: vi.fn(() => null),
          querySelectorAll: () =>
            [MAIN, PART].map((url) => ({
              getAttribute: (name: string) =>
                name === (url === MAIN ? 'src' : 'href') ? url : null,
            })),
          addEventListener: addListener,
        },
        window: { addEventListener: addListener },
        getComputedStyle: vi.fn(() => ({ getPropertyValue: () => '' })),
        requestAnimationFrame: vi.fn(() => 1),
        setTimeout: (run: () => void) => timers.push(run),
      });
      return { listeners, reloaded, fetchFile, timers };
    }

    const pressRetry = (listeners: Map<string, (event: unknown) => void>) => {
      const form = { querySelector: () => ({ id: 'bootstrap-retry' }), submit: vi.fn() };
      const preventDefault = vi.fn();
      listeners.get('submit')?.({ target: form, preventDefault });
      return { form, preventDefault };
    };

    it('loads them again past that copy once the app module cannot start', async () => {
      const page = await bootWithStored({ [MAIN]: 200, [PART]: 404 });
      page.listeners.get('error')?.({
        target: { tagName: 'SCRIPT', src: `https://musixquare.com${MAIN}` },
      });
      await vi.waitFor(() => expect(page.reloaded).toEqual([PART]));
    });

    it('loads a missing app stylesheet again too', async () => {
      const page = await bootWithStored({ [PART]: 404 });
      page.listeners.get('error')?.({
        target: {
          tagName: 'LINK',
          rel: 'stylesheet',
          href: 'https://musixquare.com/assets/main-deadbeef.css',
        },
      });
      await vi.waitFor(() => expect(page.reloaded).toEqual([PART]));
    });

    it('does it at Retry before the page opens again', async () => {
      const page = await bootWithStored({ [PART]: 404 });
      const { form, preventDefault } = pressRetry(page.listeners);
      expect(preventDefault).toHaveBeenCalledOnce();
      expect(form.submit).not.toHaveBeenCalled();
      await vi.waitFor(() => expect(form.submit).toHaveBeenCalledOnce());
      expect(page.reloaded).toEqual([PART]);
    });

    it('opens the page again when that takes too long or cannot be asked', async () => {
      const page = await bootWithStored({ [PART]: 404 });
      page.fetchFile.mockImplementation(() => new Promise(() => undefined));
      const slow = pressRetry(page.listeners);
      page.timers.at(-1)?.();
      await vi.waitFor(() => expect(slow.form.submit).toHaveBeenCalledOnce());

      page.fetchFile.mockImplementation(() => {
        throw new TypeError('no fetch');
      });
      const refused = pressRetry(page.listeners);
      await vi.waitFor(() => expect(refused.form.submit).toHaveBeenCalledOnce());
    });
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
        documentElement: { style: { setProperty: vi.fn() } },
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
        documentElement: { style: { setProperty: vi.fn() } },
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
