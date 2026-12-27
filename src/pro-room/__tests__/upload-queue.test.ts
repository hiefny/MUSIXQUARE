/**
 * @vitest-environment jsdom
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ProRoomUploadQueue } from '../upload-queue.ts';
import { PRO_ROOM_MAX_ASSET_BYTES } from '../contracts.ts';
import {
  getProRoomUploadRows,
  setActiveProRoomUploadQueue,
  subscribeProRoomUploadRows,
} from '../active-upload-queue.ts';

const A = '00000000-0000-4000-8000-000000000001';
const B = '00000000-0000-4000-8000-000000000002';

function deferred(): {
  promise: Promise<void>;
  resolve(): void;
  reject(error: unknown): void;
} {
  let resolve!: () => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<void>((onResolve, onReject) => {
    resolve = onResolve;
    reject = onReject;
  });
  return { promise, resolve, reject };
}

afterEach(() => {
  setActiveProRoomUploadQueue(null);
});

describe('ProRoomUploadQueue', () => {
  it('keeps every file while held and starts the interrupted one again on release', async () => {
    let sequence = 0;
    const signals: AbortSignal[] = [];
    const onBatchSettled = vi.fn();
    const run = vi.fn(
      (_input: { file: File }, context: { signal: AbortSignal; isRetry: boolean }) =>
        new Promise<void>((resolve, reject) => {
          signals.push(context.signal);
          if (signals.length > 1) resolve();
          else context.signal.addEventListener('abort', () => reject(context.signal.reason));
        }),
    );
    const queue = new ProRoomUploadQueue({
      createId: () => `file-${++sequence}`,
      run,
      onBatchSettled,
    });
    queue.enqueueFiles([new File(['1'], 'first.wav'), new File(['2'], 'second.wav')]);
    expect(queue.rows.map((row) => row.phase)).toEqual(['uploading', 'waiting']);

    queue.hold();
    await queue.whenIdle();
    expect(signals[0]!.aborted).toBe(true);
    expect(queue.rows.map((row) => row.phase)).toEqual(['waiting', 'waiting']);
    expect(run).toHaveBeenCalledOnce();
    expect(onBatchSettled).not.toHaveBeenCalled();

    queue.release();
    await queue.whenIdle();
    expect(run.mock.calls.map(([input]) => input.file.name)).toEqual([
      'first.wav',
      'first.wav',
      'second.wav',
    ]);
    expect(run.mock.calls[1]![1].isRetry).toBe(true);
    expect(onBatchSettled).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ requestedCount: 2, failedCount: 0 }),
    );
  });

  it('continues allowed files after permanent size failures and retries only the recoverable remainder', async () => {
    const oversized = new File(['a'], 'oversized.flac');
    Object.defineProperty(oversized, 'size', { value: PRO_ROOM_MAX_ASSET_BYTES + 1 });
    const empty = new File([], 'empty.flac');
    const allowed = new File(['data'], 'allowed.flac');
    const onBatchSettled = vi.fn();
    let sequence = 0;
    let continuation: unknown;
    const run = vi.fn(async (input) => {
      if (!continuation) {
        continuation = input.retryState;
        throw new Error('temporary complete failure');
      }
      expect(input.retryState).toBe(continuation);
    });
    const queue = new ProRoomUploadQueue({
      createId: () => `file-${++sequence}`,
      run,
      onBatchSettled,
    });
    queue.enqueueFiles([oversized, empty, allowed]);
    await queue.whenIdle();
    expect(run).toHaveBeenCalledOnce();
    expect(run.mock.calls[0]![0].file).toBe(allowed);
    expect(onBatchSettled).toHaveBeenLastCalledWith(
      expect.objectContaining({
        failedCount: 3,
        retryableCount: 1,
        failures: [
          expect.objectContaining({
            name: oversized.name,
            code: 'PRO_ROOM_MEDIA_UPLOAD_SIZE_INVALID',
            retryable: false,
          }),
          expect.objectContaining({
            name: empty.name,
            code: 'PRO_ROOM_MEDIA_UPLOAD_SIZE_INVALID',
            retryable: false,
          }),
          expect.objectContaining({ name: allowed.name, retryable: true }),
        ],
      }),
    );
    expect(queue.retryFailedBatch('batch-1')).toBe(true);
    expect(queue.rows.every((row) => row.name === allowed.name)).toBe(true);
    await queue.whenIdle();
    expect(run).toHaveBeenCalledTimes(2);
    expect(queue.rows).toEqual([]);
  });

  it('releases a wholly permanent failed batch and never retries it', async () => {
    const run = vi.fn();
    const queue = new ProRoomUploadQueue({ createId: () => A, run });
    queue.enqueueFiles([new File([], 'empty.flac')]);
    await queue.whenIdle();
    expect(queue.retryFailedBatch('batch-1')).toBe(false);
    expect(queue.rows).toEqual([]);
    expect(run).not.toHaveBeenCalled();
  });

  it.each(['ASSET_NOT_FOUND', 'ASSET_NOT_READY', 'UPLOAD_MISMATCH', 'UPLOAD_INCOMPLETE'])(
    'does not retry an upload checkpoint that the server reports as %s',
    async (code) => {
      const run = vi.fn(async () => {
        throw Object.assign(new Error(code), { code });
      });
      const onBatchSettled = vi.fn();
      const queue = new ProRoomUploadQueue({ createId: () => A, run, onBatchSettled });
      queue.enqueueFiles([new File(['data'], 'lost.flac')]);
      await queue.whenIdle();
      expect(onBatchSettled).toHaveBeenCalledWith(
        expect.objectContaining({
          retryableCount: 0,
          failures: [expect.objectContaining({ code, retryable: false })],
        }),
      );
      expect(queue.retryFailedBatch('batch-1')).toBe(false);
      expect(run).toHaveBeenCalledOnce();
      expect(queue.rows).toEqual([]);
    },
  );

  it.each([
    // Another administrator can delete tracks while the dialog stays open.
    ['ROOM_QUOTA_EXCEEDED', true],
    ['PRO_ROOM_PLAYLIST_LIMIT_REACHED', true],
    ['PLAYLIST_CAPACITY_EXCEEDED', true],
    ['REQUEST_TOO_LARGE', true],
    ['ASSET_CAPACITY_EXCEEDED', true],
    // The room's receipts expire within minutes.
    ['ROOM_STATE_CAPACITY_EXCEEDED', true],
    // Somebody else has to give the permission first.
    ['PERMISSION_REQUIRED', false],
    ['CAPABILITY_REQUIRED', false],
    ['ADMINISTRATOR_REQUIRED', false],
    ['RESERVATION_OWNER_REQUIRED', false],
    // Unfinished uploads finish or expire, so the same file can succeed later.
    ['RESERVATION_CAPACITY_EXCEEDED', true],
  ] as const)('classifies the refusal %s as retryable: %s', async (code, retryable) => {
    const run = vi.fn(async () => {
      throw Object.assign(new Error(code), { code });
    });
    const onBatchSettled = vi.fn();
    const queue = new ProRoomUploadQueue({ createId: () => A, run, onBatchSettled });
    queue.enqueueFiles([new File(['data'], 'capacity.flac')]);
    await queue.whenIdle();
    expect(onBatchSettled).toHaveBeenCalledWith(
      expect.objectContaining({
        retryableCount: retryable ? 1 : 0,
        failures: [expect.objectContaining({ code, retryable })],
      }),
    );
    expect(queue.retryFailedBatch('batch-1')).toBe(retryable);
  });

  it('does not offer a retry that stays pinned to a playlist that is no longer active', async () => {
    // A retained retry keeps the playlist slot its upload started in. After
    // another administrator made a different playlist active, every retry of
    // that continuation fails the same way, so the file is terminal.
    const run = vi.fn(async () => {
      throw Object.assign(new Error('PRO_ROOM_PLAYLIST_SWITCHED'), {
        code: 'PRO_ROOM_PLAYLIST_SWITCHED',
      });
    });
    const onBatchSettled = vi.fn();
    const queue = new ProRoomUploadQueue({ createId: () => A, run, onBatchSettled });
    queue.enqueueFiles([new File(['data'], 'switched.flac')]);
    await queue.whenIdle();
    expect(onBatchSettled).toHaveBeenCalledWith(
      expect.objectContaining({
        retryableCount: 0,
        failures: [
          expect.objectContaining({ code: 'PRO_ROOM_PLAYLIST_SWITCHED', retryable: false }),
        ],
      }),
    );
    expect(queue.retryFailedBatch('batch-1')).toBe(false);
    expect(run).toHaveBeenCalledOnce();
    expect(queue.rows).toEqual([]);
  });

  it('cannot carry a failed continuation into a fresh authority lifetime', async () => {
    const continuations: unknown[] = [];
    const run = vi.fn(async (input) => {
      continuations.push(input.retryState);
      throw new Error('response lost');
    });
    const lifetime = new AbortController();
    const queue = new ProRoomUploadQueue({ createId: () => A, run, signal: lifetime.signal });
    const file = new File(['data'], 'one.flac');
    queue.enqueueFiles([file]);
    await queue.whenIdle();
    lifetime.abort();
    expect(queue.retryFailedBatch('batch-1')).toBe(false);
    expect(queue.rows).toEqual([]);
    const fresh = new ProRoomUploadQueue({ createId: () => A, run });
    fresh.enqueueFiles([file]);
    await fresh.whenIdle();
    expect(continuations).toHaveLength(2);
    expect(continuations[0]).not.toBe(continuations[1]);
    fresh.reset();
  });

  it('projects every selected file immediately and advances each one sequentially', async () => {
    const first = deferred();
    const second = deferred();
    const runs: Array<{
      id: string;
      batchId: string;
      current: number;
      total: number;
      round: number;
      onProgress(fraction: number): void;
    }> = [];
    const completedPhases: string[] = [];
    const onBatchSettled = vi.fn();
    const queue = new ProRoomUploadQueue({
      createId: vi.fn().mockReturnValueOnce(A).mockReturnValueOnce(B),
      run: vi.fn(async (input, context) => {
        runs.push({
          id: input.id,
          batchId: context.batchId,
          current: context.current,
          total: context.total,
          round: context.round,
          onProgress: context.onProgress,
        });
        await (input.id === A ? first.promise : second.promise);
      }),
      onBatchSettled,
    });
    queue.subscribe(() => {
      completedPhases.push(...queue.rows.map((row) => `${row.id}:${row.phase}`));
    });

    queue.enqueueFiles([new File(['a'], 'one.flac'), new File(['bb'], 'two.flac')]);

    expect(queue.rows).toEqual([
      expect.objectContaining({ id: A, phase: 'uploading' }),
      expect.objectContaining({ id: B, phase: 'waiting' }),
    ]);
    expect(runs.map(({ id }) => id)).toEqual([A]);
    expect(runs[0]).toMatchObject({ batchId: 'batch-1', current: 1, total: 2, round: 1 });

    const notificationsBeforeProgress = completedPhases.length;
    runs[0]!.onProgress(0.429);
    expect(queue.rows[0]).toMatchObject({ phase: 'uploading' });
    expect(completedPhases).toHaveLength(notificationsBeforeProgress);
    runs[0]!.onProgress(1);
    expect(queue.rows[0]).toMatchObject({ phase: 'confirming' });
    expect(queue.cancel(A)).toBe(false);

    first.resolve();
    await Promise.resolve();
    await Promise.resolve();
    expect(runs.map(({ id }) => id)).toEqual([A, B]);
    expect(runs[1]).toMatchObject({ batchId: 'batch-1', current: 2, total: 2, round: 1 });
    expect(queue.rows.find((row) => row.id === B)?.phase).toBe('uploading');

    second.resolve();
    await queue.whenIdle();
    await Promise.resolve();
    expect(completedPhases).toContain(`${A}:completed`);
    expect(completedPhases).toContain(`${B}:completed`);
    expect(queue.rows).toEqual([]);
    expect(onBatchSettled).toHaveBeenCalledOnce();
    expect(onBatchSettled).toHaveBeenCalledWith({
      batchId: 'batch-1',
      round: 1,
      requestedCount: 2,
      failedCount: 0,
      cancelledCount: 0,
      failedIds: [],
      failures: [],
      retryableCount: 0,
    });
  });

  it('settles failures as one batch and retries the same files and queue item ids once', async () => {
    const failure = new Error('temporary upload failure');
    const reportFailure = vi.fn();
    const onBatchSettled = vi.fn();
    const attempts = new Map<string, number>();
    const runContexts: Array<{
      id: string;
      file: File;
      batchId: string;
      current: number;
      total: number;
      round: number;
      isRetry: boolean;
    }> = [];
    const run = vi.fn(async (input, context) => {
      const attempt = (attempts.get(input.id) ?? 0) + 1;
      attempts.set(input.id, attempt);
      runContexts.push({
        id: input.id,
        file: input.file,
        batchId: context.batchId,
        current: context.current,
        total: context.total,
        round: context.round,
        isRetry: context.isRetry,
      });
      if (input.id === A && attempt === 1) throw failure;
      context.onProgress(1);
    });
    const firstFile = new File(['a'], 'one.flac');
    const queue = new ProRoomUploadQueue({
      createId: vi.fn().mockReturnValueOnce(A).mockReturnValueOnce(B),
      run,
      reportFailure,
      onBatchSettled,
    });

    queue.enqueueFiles([firstFile, new File(['b'], 'two.flac')]);
    await queue.whenIdle();

    expect(reportFailure).toHaveBeenCalledOnce();
    expect(reportFailure).toHaveBeenCalledWith(failure);
    expect(attempts).toEqual(
      new Map([
        [A, 1],
        [B, 1],
      ]),
    );
    expect(queue.rows).toEqual([expect.objectContaining({ id: A, phase: 'failed' })]);
    expect(onBatchSettled).toHaveBeenCalledOnce();
    expect(onBatchSettled).toHaveBeenLastCalledWith({
      batchId: 'batch-1',
      round: 1,
      requestedCount: 2,
      failedCount: 1,
      cancelledCount: 0,
      failedIds: [A],
      failures: [expect.objectContaining({ id: A, code: null, retryable: true })],
      retryableCount: 1,
    });

    expect(queue.retryFailedBatch('batch-1')).toBe(true);
    expect(queue.retryFailedBatch('batch-1')).toBe(false);
    await queue.whenIdle();
    await Promise.resolve();

    expect(attempts.get(A)).toBe(2);
    expect(runContexts).toEqual([
      expect.objectContaining({
        id: A,
        file: firstFile,
        batchId: 'batch-1',
        current: 1,
        total: 2,
        round: 1,
        isRetry: false,
      }),
      expect.objectContaining({
        id: B,
        batchId: 'batch-1',
        current: 2,
        total: 2,
        round: 1,
        isRetry: false,
      }),
      expect.objectContaining({
        id: A,
        file: firstFile,
        batchId: 'batch-1',
        current: 1,
        total: 1,
        round: 2,
        isRetry: true,
      }),
    ]);
    expect(onBatchSettled).toHaveBeenCalledTimes(2);
    expect(onBatchSettled).toHaveBeenLastCalledWith({
      batchId: 'batch-1',
      round: 2,
      requestedCount: 1,
      failedCount: 0,
      cancelledCount: 0,
      failedIds: [],
      failures: [],
      retryableCount: 0,
    });
    expect(queue.rows).toEqual([]);
  });

  it('dismisses every failed file in a settled batch at once', async () => {
    const onBatchSettled = vi.fn();
    const queue = new ProRoomUploadQueue({
      createId: vi.fn().mockReturnValueOnce(A).mockReturnValueOnce(B),
      run: async () => {
        throw new Error('upload failed');
      },
      onBatchSettled,
    });

    queue.enqueueFiles([new File(['a'], 'one.flac'), new File(['b'], 'two.flac')]);
    await queue.whenIdle();

    expect(onBatchSettled).toHaveBeenCalledOnce();
    expect(queue.rows).toHaveLength(2);
    expect(queue.dismissFailedBatch('batch-1')).toBe(true);
    expect(queue.dismissFailedBatch('batch-1')).toBe(false);
    expect(queue.rows).toEqual([]);
  });

  it('ignores late progress after failure so the settled batch stays retryable and dismissible', async () => {
    let reportLateProgress: ((fraction: number) => void) | null = null;
    const queue = new ProRoomUploadQueue({
      createId: () => A,
      run: async (_input, context) => {
        reportLateProgress = context.onProgress;
        throw new Error('transport failed before its late progress callback');
      },
    });

    queue.enqueueFiles([new File(['a'], 'one.flac')]);
    await queue.whenIdle();
    expect(queue.rows).toEqual([expect.objectContaining({ id: A, phase: 'failed' })]);

    (reportLateProgress as ((fraction: number) => void) | null)?.(0.5);

    expect(queue.rows).toEqual([expect.objectContaining({ id: A, phase: 'failed' })]);
    expect(queue.dismissFailedBatch('batch-1')).toBe(true);
    expect(queue.rows).toEqual([]);
  });

  it('settles a hundred failures once per round and admits only one batch retry', async () => {
    const ids = Array.from(
      { length: 100 },
      (_, index) => `00000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`,
    );
    const attempts = new Map<string, number>();
    let nextId = 0;
    const onBatchSettled = vi.fn();
    const queue = new ProRoomUploadQueue({
      createId: () => ids[nextId++]!,
      run: async (input, context) => {
        const attempt = (attempts.get(input.id) ?? 0) + 1;
        attempts.set(input.id, attempt);
        if (context.round === 1) throw new Error('batch outage');
      },
      onBatchSettled,
    });

    queue.enqueueFiles(
      Array.from({ length: 100 }, (_, index) => new File([String(index)], `${index}.flac`)),
    );
    await queue.whenIdle();

    expect(onBatchSettled).toHaveBeenCalledOnce();
    expect(onBatchSettled).toHaveBeenLastCalledWith(
      expect.objectContaining({
        batchId: 'batch-1',
        round: 1,
        requestedCount: 100,
        failedCount: 100,
        cancelledCount: 0,
      }),
    );
    expect(queue.retryFailedBatch('batch-1')).toBe(true);
    expect(queue.retryFailedBatch('batch-1')).toBe(false);
    await queue.whenIdle();
    await Promise.resolve();

    expect(onBatchSettled).toHaveBeenCalledTimes(2);
    expect(onBatchSettled).toHaveBeenLastCalledWith({
      batchId: 'batch-1',
      round: 2,
      requestedCount: 100,
      failedCount: 0,
      cancelledCount: 0,
      failedIds: [],
      failures: [],
      retryableCount: 0,
    });
    expect([...attempts.values()]).toEqual(Array.from({ length: 100 }, () => 2));
    expect(queue.rows).toEqual([]);
  });

  it('retires an ambiguous failed task when a later authoritative snapshot confirms it', async () => {
    const onBatchSettled = vi.fn();
    const queue = new ProRoomUploadQueue({
      createId: () => A,
      run: async () => {
        throw new Error('append response and immediate snapshot were both lost');
      },
      onBatchSettled,
    });

    queue.enqueueFiles([new File(['a'], 'one.flac')]);
    await queue.whenIdle();
    expect(queue.rows).toEqual([expect.objectContaining({ id: A, phase: 'failed' })]);
    expect(onBatchSettled).toHaveBeenCalledOnce();

    expect(queue.acknowledgeCommitted(new Set([A]))).toBe(true);
    expect(queue.rows).toEqual([]);
    expect(queue.acknowledgeCommitted(new Set([A]))).toBe(false);
    expect(queue.retryFailedBatch('batch-1')).toBe(false);
    expect(queue.dismissFailedBatch('batch-1')).toBe(false);
    expect(onBatchSettled).toHaveBeenCalledOnce();
  });

  it.each([
    { name: 'every other file arrives', secondFails: false },
    { name: 'another file really fails', secondFails: true },
  ])(
    'does not count a file that a snapshot confirmed while the batch still ran, when $name',
    async ({ secondFails }) => {
      const second = deferred();
      const onBatchSettled = vi.fn();
      const queue = new ProRoomUploadQueue({
        createId: vi.fn().mockReturnValueOnce(A).mockReturnValueOnce(B),
        run: async ({ id }) => {
          if (id === A) throw new Error('append response and its check were both lost');
          await second.promise;
        },
        onBatchSettled,
      });
      queue.enqueueFiles([new File(['a'], 'one.flac'), new File(['b'], 'two.flac')]);
      await vi.waitFor(() =>
        expect(queue.rows.map((row) => row.phase)).toEqual(['failed', 'uploading']),
      );

      expect(queue.acknowledgeCommitted(new Set([A]))).toBe(true);
      expect(onBatchSettled).not.toHaveBeenCalled();
      expect(queue.rows.map((row) => row.id)).toEqual([B]);

      if (secondFails) second.reject(new Error('offline'));
      else second.resolve();
      await queue.whenIdle();
      expect(onBatchSettled).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({
          requestedCount: 2,
          failedCount: secondFails ? 1 : 0,
          failedIds: secondFails ? [B] : [],
        }),
      );
    },
  );

  it('aborts an active upload, removes its temporary row, and continues the queue', async () => {
    const aborted = vi.fn();
    const onBatchSettled = vi.fn();
    const run = vi.fn(
      async (input: { id: string }, context: { signal: AbortSignal }): Promise<void> => {
        if (input.id !== A) return;
        await new Promise<void>((_resolve, reject) => {
          context.signal.addEventListener(
            'abort',
            () => {
              aborted();
              reject(context.signal.reason);
            },
            { once: true },
          );
        });
      },
    );
    const queue = new ProRoomUploadQueue({
      createId: vi.fn().mockReturnValueOnce(A).mockReturnValueOnce(B),
      run,
      onBatchSettled,
    });

    queue.enqueueFiles([new File(['a'], 'one.flac'), new File(['b'], 'two.flac')]);
    expect(queue.cancel(A)).toBe(true);
    await queue.whenIdle();
    await Promise.resolve();

    expect(aborted).toHaveBeenCalledOnce();
    expect(run).toHaveBeenCalledTimes(2);
    expect(queue.rows).toEqual([]);
    expect(onBatchSettled).toHaveBeenCalledOnce();
    expect(onBatchSettled).toHaveBeenCalledWith({
      batchId: 'batch-1',
      round: 1,
      requestedCount: 2,
      failedCount: 0,
      cancelledCount: 1,
      failedIds: [],
      failures: [],
      retryableCount: 0,
    });
  });

  it('leaves cancelled files out of the place and the total of the others', async () => {
    const places: Array<{ name: string; current: number; total: number }> = [];
    let active!: { current: number; total: number };
    const uploads = new Map<string, () => void>();
    const onBatchSettled = vi.fn();
    let sequence = 0;
    const queue = new ProRoomUploadQueue({
      createId: () => `file-${++sequence}`,
      run: ({ file }, context) => {
        active = context;
        places.push({ name: file.name, current: context.current, total: context.total });
        return new Promise((resolve, reject) => {
          uploads.set(file.name, resolve);
          context.signal.addEventListener('abort', () => reject(context.signal.reason));
        });
      },
      onBatchSettled,
    });
    queue.enqueueFiles(['1', '2', '3', '4', '5'].map((name) => new File([name], name)));

    // Waiting files go while the first one uploads: its own numbers follow.
    expect(active).toMatchObject({ current: 1, total: 5 });
    queue.cancel('file-3');
    queue.cancel('file-4');
    expect(active).toMatchObject({ current: 1, total: 3 });
    uploads.get('1')!();
    await vi.waitFor(() => expect(places).toHaveLength(2));
    // The file that was going up goes as well.
    queue.cancel('file-2');
    await vi.waitFor(() => expect(places).toHaveLength(3));
    expect(places).toEqual([
      { name: '1', current: 1, total: 5 },
      { name: '2', current: 2, total: 3 },
      { name: '5', current: 2, total: 2 },
    ]);
    uploads.get('5')!();
    await queue.whenIdle();
    expect(onBatchSettled).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ requestedCount: 5, cancelledCount: 3, failedCount: 0 }),
    );
  });

  it('discards active batch metadata on reset without publishing a settled event', async () => {
    const onBatchSettled = vi.fn();
    const queue = new ProRoomUploadQueue({
      createId: () => A,
      run: async (_input, context) => {
        await new Promise<void>((_resolve, reject) => {
          context.signal.addEventListener('abort', () => reject(context.signal.reason), {
            once: true,
          });
        });
      },
      onBatchSettled,
    });

    queue.enqueueFiles([new File(['a'], 'one.flac')]);
    queue.reset();
    await queue.whenIdle();

    expect(queue.rows).toEqual([]);
    expect(onBatchSettled).not.toHaveBeenCalled();
    expect(queue.retryFailedBatch('batch-1')).toBe(false);
  });

  it('publishes only the active room queue through the UI projection seam', () => {
    const queue = new ProRoomUploadQueue({
      createId: () => A,
      run: async () => undefined,
    });
    const listener = vi.fn();
    const unsubscribe = subscribeProRoomUploadRows(listener);

    setActiveProRoomUploadQueue(queue);
    queue.enqueueFiles([new File(['a'], 'one.flac')]);

    expect(listener).toHaveBeenCalled();
    expect(getProRoomUploadRows()[0]).toMatchObject({ id: A, name: 'one.flac' });

    setActiveProRoomUploadQueue(null);
    expect(getProRoomUploadRows()).toEqual([]);
    unsubscribe();
  });
});
