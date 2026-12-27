/**
 * The wait for a window or screen whose file is fetched when it is opened.
 *
 * Once the wait can be felt, the header says so. The wait ends early when the
 * person goes elsewhere: to another tab, or to another window that opens
 * meanwhile. What arrives after that must stay closed, or it would cover what
 * the person does now.
 */

import { bus } from '../core/events.ts';
import { clearManagedTimer, setManagedTimer } from '../core/timers.ts';
import { t } from '../i18n/index.ts';
import { onNextWindowOpen } from './dom.ts';
import { showLoader } from './toast.ts';

/** An installed or preloaded file arrives sooner, and the header stays still. */
const WAIT_NOTICE_DELAY_MS = 300;

/** Returns the end of the wait, for the file's arrival or a cancel. */
export function beginOnDemandWait(id: string, onLeave: () => void): () => void {
  const loaderId = `on-demand-${id}`;
  const activeTab = document.querySelector('.tab-content.active')?.id;
  let ended = false;
  let noticeShown = false;
  const end = (): void => {
    if (ended) return;
    ended = true;
    clearManagedTimer(loaderId);
    if (noticeShown) showLoader(false, undefined, loaderId);
    stopTabs();
    stopWindows();
  };
  const leave = (): void => {
    if (ended) return;
    end();
    onLeave();
  };
  const stopTabs = bus.on('ui:tab-changed', (tabId) => {
    if (`tab-${tabId}` !== activeTab) leave();
  });
  const stopWindows = onNextWindowOpen(leave);
  setManagedTimer(
    loaderId,
    () => {
      noticeShown = true;
      showLoader(true, t('common.wait'), loaderId);
    },
    WAIT_NOTICE_DELAY_MS,
  );
  return end;
}
