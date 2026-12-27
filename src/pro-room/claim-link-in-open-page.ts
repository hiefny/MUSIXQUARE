/**
 * A PRO claim link opened in the address bar of a page that already shows the
 * room. Only the fragment differs, so the browser keeps the document and the
 * bootstrap, which takes a claim at page load, never runs. The page reloads
 * with the claim through the navigation owner, as if the link had been opened
 * in a new tab. In a room that leaves the room, so it asks first.
 */

import { isReloadFenced } from '../core/document-reload.ts';
import { isSessionResetPending, scheduleDocumentReload } from '../core/session-reset.ts';
import { t } from '../i18n/index.ts';
import { log } from '../core/log.ts';
import { takeClaimLinkFromAddress, type AddressClaimLink } from './claim-fragment.ts';
import { showNewClaimLinkGuidance } from './setup-flow.ts';

interface ClaimLinkInOpenPageDeps {
  isInRoom: () => boolean;
  confirmLeave: () => Promise<boolean>;
}

export function initClaimLinkInOpenPage({ isInRoom, confirmLeave }: ClaimLinkInOpenPageDeps): {
  dispose(): void;
} {
  const controller = new AbortController();
  let latest: AddressClaimLink | null = null;
  let asking = false;

  const onHashChange = async (): Promise<void> => {
    // This document is on its way out. The next one takes the claim.
    if (isSessionResetPending()) return;
    const link = takeClaimLinkFromAddress();
    // An earlier claim is at the server right now: its flow shows the outcome.
    if (!link || isReloadFenced()) return;
    if (!link.usable) {
      await showNewClaimLinkGuidance();
      return;
    }
    latest = link;
    if (asking) return;
    if (isInRoom()) {
      asking = true;
      try {
        if (!(await confirmLeave())) return;
      } finally {
        asking = false;
      }
    }
    latest.keepForReload();
    scheduleDocumentReload(t('dialog.refreshing_session'));
  };

  window.addEventListener(
    'hashchange',
    () => {
      onHashChange().catch((error: unknown) =>
        log.warn('[ProRoom] Claim link in an open page failed:', error),
      );
    },
    { signal: controller.signal },
  );
  return { dispose: () => controller.abort() };
}
