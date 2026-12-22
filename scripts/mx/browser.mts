import { chromium } from '@playwright/test';
import type { Invoke } from '../../src/control/client.ts';
import { CONTROL_API_VERSION, failure, type ControlResult } from '../../src/control/protocol.ts';

type ControlledPage = { mx?: { version: number; invoke: Invoke } };

/** An isolated session with no access to a user's normal browser profile. */
export async function openBrowserSession(address = 'https://musixquare.com/') {
  const url = new URL(address);
  const local =
    ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) &&
    ['http:', 'https:'].includes(url.protocol);
  if (
    (!local && url.origin !== 'https://musixquare.com') ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    !/^\/(?:[a-z]{2}(?:-[a-z]+)?\/)?$/i.test(url.pathname)
  )
    throw new Error('Use the MUSIXQUARE app or a loopback preview.');
  const browser = await chromium.launch({
    headless: true,
    // The OS sandbox contains a compromised renderer, and this session stays open on remote
    // media for the life of a room. Linux often cannot start the sandbox unprivileged, so it
    // keeps Playwright's default there.
    chromiumSandbox: process.platform !== 'linux',
    ignoreDefaultArgs: ['--mute-audio'],
    env: Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^MXQR_/i.test(key))),
  });
  try {
    const page = await browser.newPage();
    await page.goto(url.href, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(
      (version) => (globalThis as ControlledPage).mx?.version === version,
      CONTROL_API_VERSION,
    );
    if (new URL(page.url()).origin !== url.origin) throw new Error('Unexpected app origin.');
    const invoke: Invoke = async (name, params = {}) => {
      if (page.isClosed() || new URL(page.url()).origin !== url.origin)
        return failure('NOT_READY', 'The browser session is no longer available.');
      try {
        // Never evaluate arbitrary client text or expose the browser context as an agent tool.
        return await page.evaluate(
          async ({ name, params, origin, version }): Promise<ControlResult> => {
            const app = globalThis as ControlledPage & { location: { origin: string } };
            if (app.location.origin !== origin || app.mx?.version !== version) {
              return {
                ok: false,
                error: { code: 'NOT_READY', message: 'App unavailable.', retryable: false },
              };
            }
            return app.mx.invoke(name, params);
          },
          { name, params, origin: url.origin, version: CONTROL_API_VERSION },
        );
      } catch {
        return failure('NOT_READY', 'Check the browser session before repeating the operation.');
      }
    };
    return { invoke, close: () => browser.close() };
  } catch (error) {
    await browser.close();
    throw error;
  }
}
