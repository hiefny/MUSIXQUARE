import { browserControls } from '../control/browser.ts';
import type { Invoke } from '../control/client.ts';
import { log } from '../core/log.ts';

// Keep the implementation out of the initial transfer. No state objects,
// event bus, network credentials or privileged debug hooks cross this boundary.
export function installBrowserControls(): void {
  if (Object.prototype.hasOwnProperty.call(window, 'mx')) return;
  const invoke: Invoke = async (name, params = {}) => {
    try {
      const { runBrowserCommand } = await import('./control-runtime.ts');
      return await runBrowserCommand(name, params);
    } catch (error) {
      log.warn('[Control] Browser command failed', error);
      return {
        ok: false,
        error: {
          code: 'CONTROL_UNAVAILABLE',
          message: 'The app could not finish this action. Check the current state.',
          retryable: false,
        },
      };
    }
  };
  Object.defineProperty(window, 'mx', { value: browserControls(invoke) });
}
