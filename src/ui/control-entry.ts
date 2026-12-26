import { browserControls } from '../control/browser.ts';
import type { Invoke } from '../control/client.ts';
import { log } from '../core/log.ts';

// Keep the implementation out of the initial transfer. No state objects,
// event bus, network credentials or privileged debug hooks cross this boundary.
export function installBrowserControls(): void {
  if (Object.prototype.hasOwnProperty.call(window, 'mx')) return;
  const invoke: Invoke = async (name, params = {}) => {
    let loaded = false;
    try {
      const { runBrowserCommand } = await import('./control-runtime.ts');
      loaded = true;
      return await runBrowserCommand(name, params);
    } catch (error) {
      log.warn('[Control] Browser command failed', error);
      return {
        ok: false,
        error: {
          code: 'CONTROL_UNAVAILABLE',
          // Nothing ran when the file itself is missing, so say what brings it back.
          message: loaded
            ? 'The app could not finish this action. Check the current state.'
            : 'The app could not load its controls. Check the connection and try again. If that does not help, refresh the page. Refreshing leaves the room.',
          retryable: false,
        },
      };
    }
  };
  Object.defineProperty(window, 'mx', { value: browserControls(invoke) });
}
