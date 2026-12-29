interface OperatorFileUplink {
  uploadStandardOperatorFiles(files: readonly File[], unsupported?: readonly File[]): Promise<void>;
  readUploadedOriginal(
    queueItemId: string,
    name: string,
    size: number,
  ): Promise<File | null> | null;
}

let uplink: OperatorFileUplink | null = null;

/** Only a connected room moves these files, so the uplink loads with the room features. */
export function registerOperatorFileUplink(loaded: OperatorFileUplink): void {
  uplink = loaded;
}

/** Queue the files that a Standard room's administrator selected to the host. */
export const uploadStandardOperatorFiles: OperatorFileUplink['uploadStandardOperatorFiles'] = (
  files,
  unsupported,
) =>
  uplink
    ? uplink.uploadStandardOperatorFiles(files, unsupported)
    : Promise.reject(new Error('OPERATOR_FILE_UPLINK_NOT_LOADED'));

/** This device's own File for a queue item, or null for one that it did not upload. */
export const readUploadedOriginal: OperatorFileUplink['readUploadedOriginal'] = (...item) =>
  uplink?.readUploadedOriginal(...item) ?? null;
