/**
 * Room-only audio routes. Importing this module is the initialization
 * boundary; ESM evaluation guarantees the listener graph is installed once.
 */

import { initAccountActivityStats } from '../account/activity-stats.ts';
import { registerSystemCaptureListeners } from '../audio/system-capture.ts';
import { log } from '../core/log.ts';
// The signaling transport itself: transport/index.ts asks for it once this
// module has loaded, so a room opens with everything it needs or not at all.
import './transport/cloudflare-signaling.ts';
import { initStandardOperatorFileUplink } from './operator-file-uplink.ts';
import { registerSystemAudioHostListeners } from './system-audio-host.ts';
import { registerSystemAudioGuestListeners } from './system-audio-guest.ts';
import { registerSystemAudioSfuListeners } from './system-audio-sfu.ts';
import { registerProSystemAudioServiceListeners } from '../pro-room/system-audio-service.ts';
import { prepareMediaSession } from '../player/media-session-loader.ts';
import { initLocalOutputRejoin } from '../player/local-output-rejoin.ts';
import { createSharingActionMotion } from '../ui/sharing-action-motion.ts';
import { registerSharingActionMotion } from '../ui/sharing-action-motion-port.ts';

// The capture hears a stop before the routes that carry its track.
registerSystemCaptureListeners();
registerSystemAudioHostListeners();
registerSystemAudioGuestListeners();
registerSystemAudioSfuListeners();
registerProSystemAudioServiceListeners();
initStandardOperatorFileUplink();

prepareMediaSession().catch((error: unknown) => {
  log.warn('[RoomSession] Optional MediaSession initialization failed', error);
});

// OS media controls, listening statistics and participant-local output
// recovery are optional enhancements. A browser-specific exception in any of
// them must not reject this module after the protocol-critical room listeners
// are already bound.
for (const [name, initialize] of [
  ['AccountActivityStats', initAccountActivityStats],
  ['LocalOutputRejoin', initLocalOutputRejoin],
  ['SharingActionMotion', () => registerSharingActionMotion(createSharingActionMotion)],
] as const) {
  try {
    initialize();
  } catch (error) {
    log.warn(`[RoomSession] Optional ${name} initialization failed`, error);
  }
}
