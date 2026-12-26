import { MSG } from '../../../core/constants.ts';
import { registerHandlers } from '../../../network/protocol.ts';
import type { DataConnection } from '../../../types/index.ts';

type DemoProtocolHandler = (data: Record<string, unknown>, conn: DataConnection) => void;

/** Routes the demo's messages to the runtime, as the eager loader does in the app. */
export function registerDemoProtocol(handle: DemoProtocolHandler): void {
  const forward = (data: Record<string, unknown>, conn?: DataConnection): void => {
    if (conn) handle(data, conn);
  };
  registerHandlers({
    [MSG.DEMO_ENTER]: forward,
    [MSG.DEMO_PLAY]: forward,
    [MSG.DEMO_PAUSE]: forward,
    [MSG.DEMO_EXIT]: forward,
    [MSG.REQUEST_DEMO_ENTER]: forward,
    [MSG.REQUEST_DEMO_EXIT]: forward,
  });
}
