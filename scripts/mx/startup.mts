import { CONTROL_API_VERSION } from '../../src/control/protocol.ts';
import { program } from './program.mts';

/**
 * A start or a session that cannot go on. The message is one of the fixed sentences in this
 * tool, so it is safe on stdio: it never carries an address, a credential or a browser's own
 * diagnostics.
 */
export class StartupError extends Error {}

export const startupSentences = {
  component: "The browser component could not be loaded. Reinstall this tool's packages.",
  // Playwright's own advice would install the browser of whatever version npm serves that day.
  chromium: `Chromium for this version is not installed. Run "${program} install-browser" once and try again.`,
  chromiumHeaded: `The Chromium build with a window is not installed. Run "${program} install-browser --headed" once, or add --channel=chrome or --channel=msedge to use an installed browser.`,
  chrome: 'Google Chrome is not installed here. Install it or start without --channel.',
  msedge: 'Microsoft Edge is not installed here. Install it or start without --channel.',
  launch: 'The browser could not start. Its sandbox may be unavailable to this account.',
  launchLinux: 'The browser could not start. System libraries it needs may be missing.',
  launchLinuxHeaded:
    'The browser window could not open. It needs a display, and system libraries may be missing.',
  windowClosed: 'The browser window was closed. Start this tool again to continue.',
  address: 'The app address could not be opened. Check that it is reachable.',
  version: `The app did not offer control API v${CONTROL_API_VERSION}. Update this tool or try again later.`,
  unanswered: 'The app stopped answering. This call may or may not have taken effect.',
};

/** The sentence to print for a failed start. Anything unexpected keeps its text to itself. */
export function startupMessage(error: unknown, mcp = false): string {
  if (error instanceof StartupError) return error.message;
  const message = error instanceof Error ? error.message : '';
  if (message.startsWith('Set MXQR_'))
    return (
      message +
      `\nWithout a PRO key, run "${program} ${mcp ? 'mcp --browser' : 'browser'}" instead.`
    );
  if (message.startsWith('Unsupported tool')) return message;
  return `Control startup failed. Check the options with "${program} --help" and try again.`;
}
