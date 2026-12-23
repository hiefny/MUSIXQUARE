import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { withoutCredentials } from './browser.mts';
import { StartupError, startupSentences } from './startup.mts';

function playwrightCommand(): string {
  try {
    // Resolved from this file: the browser build has to match the package this tool launches.
    const manifest = createRequire(import.meta.url).resolve('playwright-core/package.json');
    return join(dirname(manifest), 'cli.js');
  } catch {
    throw new StartupError(startupSentences.component);
  }
}

/** Downloads the browser on request only, and resolves to the exit code of the download. */
export function installBrowser(headed: boolean, start: typeof spawn = spawn): Promise<number> {
  const command = playwrightCommand();
  // Outside a project that lists it, Playwright warns that its own package should be installed first.
  console.error('Installing Chromium for this version. Ignore any advice to run another command.');
  // Without a channel, a headless launch uses only the headless shell and a window only the
  // full build.
  const child = start(
    process.execPath,
    [command, 'install', headed ? '--no-shell' : '--only-shell', 'chromium'],
    // Standard output stays free for replies, so both streams of the child go to stderr.
    { env: withoutCredentials(), stdio: ['ignore', 2, 2] },
  );
  return new Promise((resolve, reject) => {
    child.once('error', () => reject(new StartupError('The browser download could not start.')));
    child.once('close', (code) => {
      // The download says nothing when the browser is already there.
      if (code === 0) console.error('Chromium for this version is ready.');
      // A child ended by a signal has no exit code.
      resolve(code ?? 1);
    });
  });
}
