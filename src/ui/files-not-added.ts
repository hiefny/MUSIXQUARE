/**
 * The one window for files that could not be added, in every kind of room
 * (owner decision 2026-12-29): the file names stand under the reason they
 * share. A toast only ever says how many tracks came in.
 */

import { t, type I18nKey } from '../i18n/index.ts';
import { getFileDisplayName } from '../player/track-display.ts';
import { showDialog, type DialogSection } from './dialog.ts';

const REASON_KEYS = {
  unsupported: 'dialog.files_not_added.unsupported',
  playlistFull: 'dialog.files_not_added.playlist_full',
  tooLarge: 'dialog.files_not_added.too_large',
  empty: 'dialog.files_not_added.empty',
  folder: 'dialog.files_not_added.folder',
  permission: 'dialog.files_not_added.permission',
  hostBusy: 'dialog.files_not_added.host_busy',
  hostSilent: 'dialog.files_not_added.host_silent',
  offline: 'dialog.files_not_added.offline',
  interrupted: 'dialog.files_not_added.interrupted',
  storageFull: 'dialog.files_not_added.storage_full',
  trackLimit: 'dialog.files_not_added.track_limit',
  congestion: 'dialog.files_not_added.congestion',
  playlistSwitched: 'dialog.files_not_added.playlist_switched',
  maintenance: 'dialog.files_not_added.maintenance',
} as const satisfies Record<string, I18nKey>;

export type FileNotAddedReason = keyof typeof REASON_KEYS;

export interface FileNotAdded {
  readonly name: string;
  readonly reason: FileNotAddedReason;
}

/** The same reason for every file or folder of a selection. */
export function filesNotAdded(
  files: readonly { readonly name: string }[],
  reason: FileNotAddedReason,
): FileNotAdded[] {
  return files.map(({ name }) => ({ name, reason }));
}

/**
 * One section for each reason, in the order of its first file. A name is
 * composed (NFC) for display and stands in a bidi isolate: without it, a
 * right-to-left UI moves the number or bracket that a name starts with.
 */
export function fileNotAddedSections(files: readonly FileNotAdded[]): DialogSection[] {
  const names = new Map<FileNotAddedReason, string[]>();
  for (const { name, reason } of files) {
    const lines = names.get(reason) ?? [];
    lines.push(`\u2068${getFileDisplayName(name)}\u2069`);
    names.set(reason, lines);
  }
  return [...names].map(([reason, lines]) => ({ heading: t(REASON_KEYS[reason]), lines }));
}

/** Resolves `ok` when Retry was pressed, which is there only with `canRetry`. */
export function showFilesNotAdded(
  files: readonly FileNotAdded[],
  { canRetry = false, signal }: { canRetry?: boolean; signal?: AbortSignal } = {},
): ReturnType<typeof showDialog> {
  return showDialog({
    title: () => t('dialog.files_not_added.title', { count: files.length }),
    sections: () => fileNotAddedSections(files),
    buttonText: () => t(canRetry ? 'common.retry' : 'common.close'),
    ...(canRetry
      ? { secondaryText: () => t('common.close'), defaultFocus: 'secondary' as const }
      : {}),
    contentLayout: 'reading',
    signal,
  });
}
