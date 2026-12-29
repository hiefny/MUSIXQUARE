import { remoteShareFormat } from '../../cloudflare/remote-share-contract.ts';
import { getState } from '../core/state.ts';
import { REMOTE_SHARE_MAX_BYTES } from '../core/constants.ts';
import { uploadWholeObject } from './r2-client.ts';
import {
  reserveRemoteTransportMemoryWithinBudget,
  resolveDecodeMemoryBudget,
} from '../player/decode-admission.ts';
import { currentAudioBufferPcmBytes, liveAudioBufferPcmBytes } from '../player/_state.ts';
import { isQueueItemId } from '../player/queue-model.ts';
import { getPeer } from '../network/peer-state.ts';
import type { QueueItemId, RemoteFileSharePayload } from '../types/index.ts';

interface UploadRemoteFileOptions {
  onUploadProgress?: (progress: number) => void;
  signal?: AbortSignal;
}

/**
 * Upload one file. The caller publishes any shared state: only it knows whether
 * this is preload work or the upload that the screen shows.
 */
export async function uploadRemoteFile(
  file: File,
  sessionId: number,
  queueItemId: QueueItemId,
  options: UploadRemoteFileOptions = {},
): Promise<RemoteFileSharePayload> {
  const { onUploadProgress, signal } = options;

  if (!Number.isSafeInteger(sessionId) || sessionId <= 0 || !isQueueItemId(queueItemId)) {
    throw new Error('REMOTE_SHARE_INVALID_IDENTITY');
  }
  if (!Number.isSafeInteger(file.size) || file.size <= 0 || file.size > REMOTE_SHARE_MAX_BYTES) {
    throw new Error('REMOTE_SHARE_FILE_TOO_LARGE');
  }
  if (signal?.aborted) throw new Error('REMOTE_SHARE_ABORTED');

  const memoryBudget = resolveDecodeMemoryBudget();
  const transportReservation = reserveRemoteTransportMemoryWithinBudget(file.size, {
    budget: memoryBudget,
    fileName: file.name,
    retainedPcmBytes:
      memoryBudget.tier === 'ios' ? liveAudioBufferPcmBytes() : currentAudioBufferPcmBytes(),
  });

  try {
    const roomId = getState('network.sessionCode') || getState('network.myId') || 'room';
    onUploadProgress?.(0);

    const uploaded = await uploadWholeObject(
      file,
      {
        roomId,
        name: file.name,
        mime: file.type || 'application/octet-stream',
        size: file.size,
        sessionId,
        queueItemId,
        requestRoomUploadAssertion: (request, requestSignal) => {
          const peer = getPeer();
          if (!peer?.requestRemoteShareUploadAssertion) {
            return Promise.reject(new Error('REMOTE_SHARE_UPLOAD_ASSERTION_UNAVAILABLE'));
          }
          return peer.requestRemoteShareUploadAssertion(request, requestSignal);
        },
      },
      (progress) => onUploadProgress?.(progress),
      signal,
    );

    onUploadProgress?.(1);

    return {
      roomId,
      objectId: uploaded.objectId,
      downloadUrl: uploaded.downloadUrl,
      storageFormat: remoteShareFormat.peerObject,
      storedSize: uploaded.storedSize,
      downloadToken: uploaded.downloadToken,
      name: file.name,
      mime: file.type || 'application/octet-stream',
      size: file.size,
      queueItemId,
      sessionId,
      expiresAt: uploaded.expiresAt,
    };
  } finally {
    transportReservation.release();
  }
}
