import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { PRO_ROOM_MAX_ASSET_BYTES } from '../contracts.ts';
import {
  proRoomFilesNotAdded,
  resolveProRoomUploadFailureDialog,
} from '../upload-failure-dialog.ts';

const REASONS = [
  ['PRO_ROOM_MEDIA_UPLOAD_SIZE_INVALID', PRO_ROOM_MAX_ASSET_BYTES + 1, 'tooLarge'],
  ['PRO_ROOM_MEDIA_UPLOAD_SIZE_INVALID', 0, 'empty'],
  ['ROOM_QUOTA_EXCEEDED', 4, 'storageFull'],
  ['PRO_ROOM_PLAYLIST_LIMIT_REACHED', 4, 'playlistFull'],
  ['PLAYLIST_CAPACITY_EXCEEDED', 4, 'playlistFull'],
  ['REQUEST_TOO_LARGE', 4, 'playlistFull'],
  ['ROOM_STATE_CAPACITY_EXCEEDED', 4, 'congestion'],
  ['RESERVATION_CAPACITY_EXCEEDED', 4, 'congestion'],
  ['ASSET_CAPACITY_EXCEEDED', 4, 'trackLimit'],
  ['PRO_ROOM_PLAYLIST_SWITCHED', 4, 'playlistSwitched'],
  ['PERMISSION_REQUIRED', 4, 'permission'],
  ['CAPABILITY_REQUIRED', 4, 'permission'],
  ['ADMINISTRATOR_REQUIRED', 4, 'permission'],
  ['RESERVATION_OWNER_REQUIRED', 4, 'permission'],
  ['SERVICE_MAINTENANCE', 4, 'maintenance'],
  ['ASSET_NOT_FOUND', 4, 'interrupted'],
  ['ASSET_NOT_READY', 4, 'interrupted'],
  ['UPLOAD_MISMATCH', 4, 'interrupted'],
  ['UPLOAD_INCOMPLETE', 4, 'interrupted'],
  ['PRO_ROOM_MEDIA_COMPLETE_MISMATCH', 4, 'interrupted'],
  ['PRO_ROOM_MEDIA_UPLOAD_NETWORK', 4, 'interrupted'],
  [null, 4, 'interrupted'],
] as const;

describe('PRO upload failure reasons', () => {
  it.each(REASONS)('explains %s (size %s) as %s', (code, size, reason) => {
    expect(proRoomFilesNotAdded([{ name: 'track.wav', size, code }])).toEqual([
      { name: 'track.wav', reason },
    ]);
  });

  it('names only failure codes that the PRO client or Worker produces', () => {
    const source = readFileSync(resolve('src/pro-room/upload-failure-dialog.ts'), 'utf8');
    const codes = [...source.matchAll(/'([A-Z][A-Z0-9_]+)'/gu)].map((match) => match[1]!);
    // Every other code is an upload that stopped on the way, so the mapping
    // does not name it.
    const named = REASONS.filter(([, , reason]) => reason !== 'interrupted').map(([code]) => code);
    expect(new Set(codes)).toEqual(new Set(named));
    const producers = [
      'cloudflare/pro-room-worker.ts',
      'cloudflare/service-maintenance.ts',
      'src/pro-room/api.ts',
      'src/pro-room/media-transfer.ts',
      'src/pro-room/playlist-state-manager.ts',
      'src/pro-room/upload-queue.ts',
    ]
      .map((path) => readFileSync(resolve(path), 'utf8'))
      .join('\n');
    const unproduced = codes.filter(
      (code) =>
        !new RegExp(
          `(?:Error|errorResponse)\\(\\s*'${code}'|\\berror: '${code}'|\\? '[A-Z_]+'\\s*: '${code}'`,
          'u',
        ).test(producers),
    );
    expect(unproduced).toEqual([]);
  });
});

function createQueue() {
  return {
    retryFailedBatch: vi.fn(() => true),
    dismissFailedBatch: vi.fn(() => true),
  };
}

describe('PRO upload failure dialog ownership', () => {
  it('treats the single close button as dismissal when no failed file is retryable', async () => {
    const queue = createQueue();
    await resolveProRoomUploadFailureDialog({
      queue,
      batchId: 'batch-1',
      canRetry: false,
      show: async () => ({ action: 'ok' }),
      isCurrent: () => true,
      explainDropped: vi.fn(),
      reportPresentationFailure: vi.fn(),
    });
    expect(queue.retryFailedBatch).not.toHaveBeenCalled();
    expect(queue.dismissFailedBatch).toHaveBeenCalledWith('batch-1');
  });

  it.each(['fallback', 'superseded', 'close'])(
    'releases the hidden failed batch when the dialog resolves programmatically as %s',
    async (action) => {
      const queue = createQueue();

      await resolveProRoomUploadFailureDialog({
        queue,
        batchId: 'batch-1',
        show: async () => ({ action }),
        isCurrent: () => true,
        explainDropped: vi.fn(),
        reportPresentationFailure: vi.fn(),
      });

      expect(queue.retryFailedBatch).not.toHaveBeenCalled();
      expect(queue.dismissFailedBatch).toHaveBeenCalledWith('batch-1');
    },
  );

  it('reports presentation rejection and releases the hidden failed batch', async () => {
    const queue = createQueue();
    const error = new Error('dialog host unavailable');
    const reportPresentationFailure = vi.fn();

    await resolveProRoomUploadFailureDialog({
      queue,
      batchId: 'batch-1',
      show: async () => Promise.reject(error),
      isCurrent: () => true,
      explainDropped: vi.fn(),
      reportPresentationFailure,
    });

    expect(reportPresentationFailure).toHaveBeenCalledWith(error);
    expect(queue.retryFailedBatch).not.toHaveBeenCalled();
    expect(queue.dismissFailedBatch).toHaveBeenCalledWith('batch-1');
  });

  it('contains a presentation reporter failure without blocking batch cleanup', async () => {
    const queue = createQueue();

    await expect(
      resolveProRoomUploadFailureDialog({
        queue,
        batchId: 'batch-1',
        show: async () => Promise.reject(new Error('dialog host unavailable')),
        isCurrent: () => true,
        explainDropped: vi.fn(),
        reportPresentationFailure: () => {
          throw new Error('logger unavailable');
        },
      }),
    ).resolves.toBeUndefined();

    expect(queue.retryFailedBatch).not.toHaveBeenCalled();
    expect(queue.dismissFailedBatch).toHaveBeenCalledWith('batch-1');
  });

  it.each(['secondary', 'back'])(
    'dismisses the failed batch only after the explicit %s action',
    async (action) => {
      const queue = createQueue();

      await resolveProRoomUploadFailureDialog({
        queue,
        batchId: 'batch-1',
        show: async () => ({ action }),
        isCurrent: () => true,
        explainDropped: vi.fn(),
        reportPresentationFailure: vi.fn(),
      });

      expect(queue.dismissFailedBatch).toHaveBeenCalledWith('batch-1');
      expect(queue.retryFailedBatch).not.toHaveBeenCalled();
    },
  );

  it('retries only while the room keeps the files, and explains a Retry that comes too late', async () => {
    const explainDropped = vi.fn();
    const currentQueue = createQueue();
    const staleQueue = createQueue();

    await resolveProRoomUploadFailureDialog({
      queue: currentQueue,
      batchId: 'batch-current',
      show: async () => ({ action: 'ok' }),
      isCurrent: () => true,
      explainDropped,
      reportPresentationFailure: vi.fn(),
    });
    expect(explainDropped).not.toHaveBeenCalled();
    await resolveProRoomUploadFailureDialog({
      queue: staleQueue,
      batchId: 'batch-stale',
      show: async () => ({ action: 'ok' }),
      isCurrent: () => false,
      explainDropped,
      reportPresentationFailure: vi.fn(),
    });
    expect(explainDropped).toHaveBeenCalledOnce();

    expect(currentQueue.retryFailedBatch).toHaveBeenCalledWith('batch-current');
    expect(currentQueue.dismissFailedBatch).not.toHaveBeenCalled();
    expect(staleQueue.retryFailedBatch).not.toHaveBeenCalled();
    expect(staleQueue.dismissFailedBatch).toHaveBeenCalledWith('batch-stale');
  });
});
