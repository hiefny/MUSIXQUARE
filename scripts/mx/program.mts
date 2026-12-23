import { CONTROL_API_VERSION } from '../../src/control/protocol.ts';

/** Filled in by the published build. A checkout leaves both names undeclared. */
declare const __MXQ_PROGRAM__: string;
declare const __MXQ_VERSION__: string;

/** What a person types to start this tool. */
export const program =
  typeof __MXQ_PROGRAM__ === 'undefined' ? 'node scripts/mx.mts' : __MXQ_PROGRAM__;
export const packageVersion = typeof __MXQ_VERSION__ === 'undefined' ? null : __MXQ_VERSION__;
export const versionText = `${packageVersion ? packageVersion + ' · ' : ''}control API v${CONTROL_API_VERSION}`;
