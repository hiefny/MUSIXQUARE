import type { I18nKey } from '../i18n/index.ts';
import { getFileDisplayName } from '../player/track-display.ts';
import { PRO_ROOM_MAX_ASSET_BYTES } from './contracts.ts';
import type { ProRoomUploadQueue } from './upload-queue.ts';

type FailedUploadQueue = Pick<ProRoomUploadQueue, 'dismissFailedBatch' | 'retryFailedBatch'>;

interface ProRoomUploadFailureDescription {
  readonly name: string;
  readonly size: number;
  readonly code: string | null;
  readonly retryable: boolean;
}

type Translate = (key: I18nKey) => string;

/**
 * Dialog sentences for the codes the PRO client and Worker produce. Toast
 * copy is not reused here: the dialog gives one sentence per reason. It stands
 * above one file name or several, so it never speaks of "this file".
 */
function failureReasonKey(failure: ProRoomUploadFailureDescription): I18nKey {
  switch (failure.code) {
    case 'PRO_ROOM_MEDIA_UPLOAD_SIZE_INVALID':
      return failure.size > PRO_ROOM_MAX_ASSET_BYTES
        ? 'pro.upload.file_too_large'
        : 'pro.upload.empty_file';
    case 'ROOM_QUOTA_EXCEEDED':
      return 'pro.upload.quota_exceeded';
    case 'PRO_ROOM_PLAYLIST_LIMIT_REACHED':
    case 'PLAYLIST_CAPACITY_EXCEEDED':
    case 'REQUEST_TOO_LARGE':
      return 'pro.upload.playlist_full';
    case 'ROOM_STATE_CAPACITY_EXCEEDED':
      // An upload usually meets this when the room's shared receipt ledger
      // (256 receipts, each kept only while its request can be retried; see
      // RO-53) is full, not when the room is out of track space.
      return 'pro.upload.room_state_limit';
    case 'ASSET_CAPACITY_EXCEEDED':
      return 'pro.upload.room_capacity';
    case 'RESERVATION_CAPACITY_EXCEEDED':
      return 'pro.upload.pending_limit';
    case 'PRO_ROOM_PLAYLIST_SWITCHED':
      return 'pro.upload.playlist_switched';
    case 'PERMISSION_REQUIRED':
    case 'CAPABILITY_REQUIRED':
    case 'ADMINISTRATOR_REQUIRED':
    case 'RESERVATION_OWNER_REQUIRED':
      return 'pro.upload.permission_required';
    case 'ASSET_NOT_FOUND':
    case 'ASSET_NOT_READY':
    case 'UPLOAD_MISMATCH':
    case 'UPLOAD_INCOMPLETE':
      return 'pro.upload.retry_unavailable';
    case 'SERVICE_MAINTENANCE':
      return 'pro.upload.maintenance';
    default:
      return failure.retryable ? 'pro.upload.failed_retryable' : 'pro.upload.retry_unavailable';
  }
}

/**
 * The dialog lines below `intro`: a block for each reason, in the order of its
 * first file, with the reason once and then every name on its own line. A name
 * is composed (NFC) for display and stands in a bidi isolate: without it, a
 * right-to-left UI moves the number or bracket that a name starts with.
 */
export function describeProRoomUploadFailures(
  failures: readonly ProRoomUploadFailureDescription[],
  translate: Translate,
  intro: readonly string[] = [],
): string[] {
  const namesByReason = new Map<I18nKey, string[]>();
  for (const failure of failures) {
    const reason = failureReasonKey(failure);
    const names = namesByReason.get(reason) ?? [];
    names.push(`\u2068${getFileDisplayName(failure.name)}\u2069`);
    namesByReason.set(reason, names);
  }
  const lines = [...intro];
  for (const [reason, names] of namesByReason) {
    if (lines.length > 0) lines.push('');
    lines.push(translate(reason), ...names);
  }
  return lines;
}

interface ProRoomUploadFailureDialogOptions {
  queue: FailedUploadQueue;
  batchId: string;
  show(): Promise<{ action: string }>;
  isCurrent(): boolean;
  /** Retry was pressed after the room dropped the files. */
  explainDropped(): void;
  canRetry?: boolean;
  reportPresentationFailure(error: unknown): void;
}

/**
 * Failed rows are intentionally hidden behind the batch dialog. If that dialog
 * cannot remain visible, release the retained File objects instead of leaving
 * an invisible batch alive for the rest of the room session.
 */
export async function resolveProRoomUploadFailureDialog(
  options: ProRoomUploadFailureDialogOptions,
): Promise<void> {
  let action: string;
  try {
    ({ action } = await options.show());
  } catch (error) {
    try {
      options.reportPresentationFailure(error);
    } catch {
      // Reporting is observational and cannot block retained-file cleanup.
    }
    options.queue.dismissFailedBatch(options.batchId);
    return;
  }

  if (action === 'ok' && options.canRetry !== false) {
    if (options.isCurrent()) {
      if (!options.queue.retryFailedBatch(options.batchId)) {
        options.queue.dismissFailedBatch(options.batchId);
      }
    } else {
      options.queue.dismissFailedBatch(options.batchId);
      options.explainDropped();
    }
    return;
  }
  options.queue.dismissFailedBatch(options.batchId);
}
