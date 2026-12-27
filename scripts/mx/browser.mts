import { constants } from 'node:os';
import type { Browser, Page } from '@playwright/test';
import type { Invoke } from '../../src/control/client.ts';
import { CONTROL_API_VERSION, failure, type ControlResult } from '../../src/control/protocol.ts';
import { StartupError, startupSentences } from './startup.mts';
import {
  blockPlayer,
  windowNotice,
  windowlessNotice,
  withoutFiles,
  withoutPlayer,
} from './youtube.mts';

type ControlledPage = { mx?: { version: number; invoke: Invoke }; mxLeft?: boolean };
export type BrowserSession = { invoke: Invoke; close: () => Promise<void> };
/** A browser the person already has, in place of the downloaded Chromium. */
export type BrowserChannel = 'chrome' | 'msedge';
type LaunchChoice = { channel?: BrowserChannel | undefined; headed?: boolean | undefined };

/** The app address, checked before anything starts. */
export function appAddress(address = 'https://musixquare.com/'): URL {
  const url = URL.canParse(address) ? new URL(address) : null;
  const local =
    url &&
    ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) &&
    ['http:', 'https:'].includes(url.protocol);
  if (
    !url ||
    (!local && url.origin !== 'https://musixquare.com') ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    !/^\/(?:(?:[a-z]{2}(?:-[a-z]+)?|fil)\/)?$/i.test(url.pathname)
  )
    throw new StartupError('Use the MUSIXQUARE app or a loopback preview.');
  return url;
}

/** The environment for a child process that has no use for the room or its key. */
export const withoutCredentials = () =>
  Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^MXQR_/i.test(key)));

/** Playwright's message is read here to tell the cases apart and goes no further. */
function launchFailure(error: unknown, { channel, headed }: LaunchChoice): StartupError {
  const message = error instanceof Error ? error.message : '';
  if (channel && /Chromium distribution .* is not (?:found|supported)/.test(message))
    return new StartupError(startupSentences[channel]);
  if (message.includes("Executable doesn't exist"))
    return new StartupError(headed ? startupSentences.chromiumHeaded : startupSentences.chromium);
  if (process.platform !== 'linux') return new StartupError(startupSentences.launch);
  return new StartupError(
    headed ? startupSentences.launchLinuxHeaded : startupSentences.launchLinux,
  );
}

async function launchBrowser({ channel, headed = false }: LaunchChoice): Promise<Browser> {
  // Every other command has to start where Playwright is not installed.
  const { chromium } = await import('@playwright/test').catch(() => {
    throw new StartupError(startupSentences.component);
  });
  const linux = process.platform === 'linux';
  if (linux) console.error('On Linux the browser runs without the Chromium sandbox.');
  try {
    return await chromium.launch({
      headless: !headed,
      ...(channel ? { channel } : {}),
      // The OS sandbox contains a compromised renderer, and this session stays open on remote
      // media for the life of a room. Linux often cannot start the sandbox unprivileged, so it
      // keeps Playwright's default there.
      chromiumSandbox: !linux,
      ignoreDefaultArgs: ['--mute-audio'],
      env: withoutCredentials(),
    });
  } catch (error) {
    throw launchFailure(error, { channel, headed });
  }
}

async function loadApp(page: Page, url: URL) {
  const response = await page.goto(url.href, { waitUntil: 'domcontentloaded' }).catch(() => null);
  if (!response?.ok() || new URL(page.url()).origin !== url.origin)
    throw new StartupError(startupSentences.address);
  try {
    await page.waitForFunction(
      (version) => (globalThis as ControlledPage).mx?.version === version,
      CONTROL_API_VERSION,
    );
  } catch (error) {
    // Only a page that stayed open all that time says something about the app's version.
    if (error instanceof Error && error.name === 'TimeoutError')
      throw new StartupError(startupSentences.version);
    throw error;
  }
  if (new URL(page.url()).origin !== url.origin) throw new StartupError(startupSentences.address);
}

/** A closing window stops the load a moment before Playwright reports the page as closed. */
const closedByHand = async (page: Page) =>
  page.isClosed() ||
  page.waitForEvent('close', { timeout: 1000 }).then(
    () => true,
    () => false,
  );

async function openApp(browser: Browser, url: URL, headed: boolean): Promise<Page> {
  // A person can resize the window, and a page of a fixed size would not follow it.
  const page = await browser.newPage(headed ? { viewport: null } : {});
  try {
    if (!headed) await blockPlayer(page.context());
    await loadApp(page, url);
    return page;
  } catch (error) {
    if (headed && (await closedByHand(page))) throw new StartupError(startupSentences.windowClosed);
    throw error;
  }
}

/**
 * Says once that the window was closed by hand. The returned function ends the watch before
 * this tool closes the browser itself.
 */
function watchWindow(page: Page): () => void {
  const closed = () => console.error(startupSentences.windowClosed);
  page.once('close', closed);
  return () => void page.off('close', closed);
}

const endingSignals = ['SIGINT', 'SIGTERM', 'SIGHUP'] as const;

/**
 * Ends the process on a signal while the tool asks its question or a browser may run.
 * Playwright's own handlers close the browser first, which looks like a window closed by hand,
 * and only the one for SIGINT ends the process. This one is there before them. Playwright stops
 * the browser and removes its profile when the process exits.
 */
export function endOnSignal(): () => void {
  const end = (signal: (typeof endingSignals)[number]) =>
    process.exit(128 + constants.signals[signal]);
  for (const signal of endingSignals) process.on(signal, end);
  return () => {
    for (const signal of endingSignals) process.off(signal, end);
  };
}

/** Runs commands in the app's page alone, whatever page a person opened in its place. */
function pageInvoke(page: Page, { origin }: URL): Invoke {
  return async (name, params = {}) => {
    if (page.isClosed() || new URL(page.url()).origin !== origin)
      return failure('NOT_READY', 'The browser session is no longer available.');
    try {
      // Never evaluate arbitrary client text or expose the browser context as an agent tool.
      const result = await page.evaluate(
        async ({ name, params, origin, version }): Promise<ControlResult> => {
          const app = globalThis as ControlledPage & { location: { origin: string } };
          if (app.location.origin !== origin || app.mx?.version !== version) {
            return {
              ok: false,
              error: { code: 'NOT_READY', message: 'App unavailable.', retryable: false },
            };
          }
          const result = await app.mx.invoke(name, params);
          if (name === 'room.leave') app.mxLeft = result.ok;
          return result;
        },
        { name, params, origin, version: CONTROL_API_VERSION },
      );
      // The app leaves by loading its page again, and the next command needs the new one.
      if (name === 'room.leave' && result.ok)
        await page.waitForFunction((version) => {
          const app = globalThis as ControlledPage;
          return !app.mxLeft && app.mx?.version === version;
        }, CONTROL_API_VERSION);
      return result;
    } catch {
      return failure('NOT_READY', 'Check the browser session before repeating the operation.');
    }
  };
}

/**
 * An isolated session with no access to a user's normal browser profile. An abort closes the
 * browser under a page that is still loading. A launch cannot be interrupted, so an abort
 * during it closes the browser as soon as it is there.
 */
export async function openBrowserSession(
  address?: string,
  { channel, headed = false, signal }: LaunchChoice & { signal?: AbortSignal } = {},
): Promise<BrowserSession> {
  const url = appAddress(address);
  const release = endOnSignal();
  let browser: Browser | undefined;
  let unwatch = () => {};
  const close = async () => {
    unwatch();
    try {
      await browser?.close();
    } finally {
      release();
    }
  };
  const abandon = () => {
    browser?.close().catch(() => {});
  };
  signal?.addEventListener('abort', abandon, { once: true });
  try {
    browser = await launchBrowser({ channel, headed });
    signal?.throwIfAborted();
    const page = await openApp(browser, url, headed);
    if (headed) unwatch = watchWindow(page);
    console.error(headed ? windowNotice : windowlessNotice);
    const invoke = withoutFiles(pageInvoke(page, url));
    return { invoke: headed ? invoke : withoutPlayer(invoke), close };
  } catch (error) {
    await close();
    throw error;
  } finally {
    signal?.removeEventListener('abort', abandon);
  }
}
