/** Per-session state of the large-room data-plane warnings. */

import { bus } from '../core/events.ts';
import { WARN_WHEN_CONNECTED_LOCAL_GUESTS_AT_LEAST } from '../core/constants.ts';
import { getState } from '../core/state.ts';
import { t } from '../i18n/index.ts';
import { connectedLocalGuests } from '../share/file-delivery-policy.ts';
import { showToast } from './toast.ts';

let _fileShareWarned = false;
let _localParticipantsNoticeShown = false;

export function hasFileShareWarned(): boolean {
  return _fileShareWarned;
}

export function markFileShareWarned(): void {
  _fileShareWarned = true;
}

function resetWarnings(): void {
  _fileShareWarned = false;
  _localParticipantsNoticeShown = false;
}

// Leaving and starting are separate state transitions, so either one resets
// the warnings for the next session.
bus.on('state:network.sessionCode', (code: unknown) => {
  if (!code) {
    resetWarnings();
  }
});

bus.on('state:setup.sessionStarted', (started: unknown) => {
  if (started) {
    resetWarnings();
  }
});

// Files may be in the list before the room grows past the direct budget. The
// host of a Standard room then hears once that the next ones can arrive later.
// That is no agreement: the question for added files still comes. The same join
// can start the upload of the current file, whose toasts must not cover it.
bus.on('orchestrator:peer-evaluated', () => {
  if (_fileShareWarned || _localParticipantsNoticeShown) return;
  if (getState('room.context').kind === 'pro') return;
  if (connectedLocalGuests().length < WARN_WHEN_CONNECTED_LOCAL_GUESTS_AT_LEAST) return;
  if (!getState('playlist.items').some((item) => item.type === 'file')) return;
  _localParticipantsNoticeShown = true;
  showToast(t('toast.many_local_participants'), { keepReadable: true });
});
