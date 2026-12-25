// Resource owner: RO-51 (the return-from-background dialog slot).
/**
 * The generic warning after a long absence from a room ("앱이 잠시
 * 백그라운드로 넘어갔어요").
 *
 * An audio recovery dialog for the same return already says the app came back
 * from the background, and its button is the gesture that restores this
 * device's sound. It therefore replaces the warning: once audio recovery owns
 * a return, the warning is skipped for the rest of it, and a warning that is
 * already on screen or queued is withdrawn (owner decision 2026-10-17).
 *
 * The forced update dialog (RO-22, train 9.0.14) is above both: one dialog per
 * return. While it is open, queued or reloading the page, the warning is not
 * shown, and when it takes the screen it withdraws a warning on screen or
 * queued (registry RO-51).
 */

import { isSystemAudioCaptureActive } from '../audio/system-audio-policy.ts';
import { t } from '../i18n/index.ts';
import { isStandardRoomOpenHere } from '../rooms/authority.ts';
import { showDialog } from './dialog.ts';

export function createLongBackgroundWarning(deps: {
  /** Whether an audio recovery dialog is open or queued. */
  hasAudioRecoveryPrompt: () => boolean;
  /** Whether the forced update dialog is open or queued, or its reload is in flight. */
  isForcedUpdatePending: () => boolean;
}) {
  let yielded = false;
  let openWarning: AbortController | null = null;

  return {
    /** A new return from the background: the warning may show again. */
    beginIncident(): void {
      yielded = false;
    },
    /** Audio recovery owns this return: skip or withdraw the warning. */
    yieldToAudioRecovery(): void {
      yielded = true;
      openWarning?.abort();
    },
    /** The forced update dialog takes the screen: withdraw the warning. */
    yieldToForcedUpdate(): void {
      openWarning?.abort();
    },
    /** Show the warning unless this return already belongs to a higher dialog. */
    async warn(): Promise<void> {
      if (yielded || deps.hasAudioRecoveryPrompt() || deps.isForcedUpdatePending()) return;
      // Sharing another tab's sound keeps this page hidden while it works as
      // intended, and quitting the app would end the share.
      if (isSystemAudioCaptureActive()) return;
      const abort = new AbortController();
      openWarning = abort;
      try {
        await showDialog({
          title: t('dialog.background_resume_title'),
          // Quitting the app ends a standard host's room for everyone, so the
          // host first gets something to try that keeps the room.
          message: t(
            isStandardRoomOpenHere()
              ? 'dialog.background_resume_host_message'
              : 'dialog.background_resume_message',
          ),
          buttonText: t('dialog.got_it'),
          defaultFocus: 'primary',
          signal: abort.signal,
        });
      } finally {
        if (openWarning === abort) openWarning = null;
      }
    },
  };
}
