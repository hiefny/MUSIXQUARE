import type { FileNotAdded, FileNotAddedReason } from '../ui/files-not-added.ts';
import { PRO_ROOM_MAX_ASSET_BYTES } from './contracts.ts';
import type { ProRoomUploadQueue } from './upload-queue.ts';

type FailedUploadQueue = Pick<ProRoomUploadQueue, 'dismissFailedBatch' | 'retryFailedBatch'>;

interface ProRoomUploadFailureDescription {
  readonly name: string;
  readonly size: number;
  readonly code: string | null;
}

/** The reason that the window gives for a code of the PRO client or Worker. */
function failureReason(failure: ProRoomUploadFailureDescription): FileNotAddedReason {
  switch (failure.code) {
    case 'PRO_ROOM_MEDIA_UPLOAD_SIZE_INVALID':
      return failure.size > PRO_ROOM_MAX_ASSET_BYTES ? 'tooLarge' : 'empty';
    case 'ROOM_QUOTA_EXCEEDED':
      return 'storageFull';
    case 'PRO_ROOM_PLAYLIST_LIMIT_REACHED':
    case 'PLAYLIST_CAPACITY_EXCEEDED':
    case 'REQUEST_TOO_LARGE':
      return 'playlistFull';
    // An upload usually meets the reservation limit when the room's shared
    // receipt ledger (256 receipts, each kept only while its request can be
    // retried; see RO-53) is full, not when the room is out of track space.
    case 'ROOM_STATE_CAPACITY_EXCEEDED':
    case 'RESERVATION_CAPACITY_EXCEEDED':
      return 'congestion';
    case 'ASSET_CAPACITY_EXCEEDED':
      return 'trackLimit';
    case 'PRO_ROOM_PLAYLIST_SWITCHED':
      return 'playlistSwitched';
    case 'PERMISSION_REQUIRED':
    case 'CAPABILITY_REQUIRED':
    case 'ADMINISTRATOR_REQUIRED':
    case 'RESERVATION_OWNER_REQUIRED':
      return 'permission';
    case 'SERVICE_MAINTENANCE':
      return 'maintenance';
    default:
      return 'interrupted';
  }
}

export function proRoomFilesNotAdded(
  failures: readonly ProRoomUploadFailureDescription[],
): FileNotAdded[] {
  return failures.map((failure) => ({ name: failure.name, reason: failureReason(failure) }));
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
