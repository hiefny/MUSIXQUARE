import { log } from '../../core/log.ts';
import { beginLargeAudioResource } from './diagnostics.ts';
import { isAudioDecoderStartupError } from './startup-error.ts';

/** The worker crashed or did not answer in time. That alone does not make the file bad. */
class DecoderWorkerLostError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DecoderWorkerLostError';
  }
}

/** A worker that never started is a startup failure, which has its own handling. */
export function isDecoderWorkerLostError(error: unknown): boolean {
  if (isAudioDecoderStartupError(error)) return false;
  const seen = new Set<unknown>();
  while (error instanceof Error && !seen.has(error)) {
    if (error instanceof DecoderWorkerLostError) return true;
    seen.add(error);
    error = error.cause;
  }
  return false;
}

/**
 * A device that sleeps in the middle of a call finds the deadline overdue when
 * it wakes. Run the work once more with a new decoder; a file that really
 * stops the decoder fails that one too.
 */
export async function withOneFreshDecoder<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (!isDecoderWorkerLostError(error)) throw error;
    log.warn('[LargeAudio] Decoder worker lost. Trying once more with a new one', error);
    return work();
  }
}

/**
 * The decoder package's worker RPC does not reject outstanding requests when
 * its worker fails. Fence every request so a bad file or blocked WASM worker
 * cannot leave the room's preparation promise hanging indefinitely.
 */
export function decoderWorkerCall<T>(worker: unknown, result: Promise<T>): Promise<T> {
  const target = worker as Partial<
    Pick<Worker, 'addEventListener' | 'removeEventListener' | 'terminate'>
  >;
  const releaseResource = beginLargeAudioResource('workerCalls');
  return new Promise<T>((resolve, reject) => {
    let settled = false;
    const cleanup = (): void => {
      globalThis.clearTimeout(timeout);
      target.removeEventListener?.('error', onError);
      target.removeEventListener?.('messageerror', onError);
      releaseResource();
    };
    const fail = (error: unknown): void => {
      if (settled) return;
      settled = true;
      cleanup();
      try {
        target.terminate?.();
      } catch {
        // A teardown failure must not leave the waiting decoder promise pending.
      }
      reject(error);
    };
    const onError = (): void =>
      fail(new DecoderWorkerLostError('Incremental audio decoder worker failed'));
    target.addEventListener?.('error', onError);
    target.addEventListener?.('messageerror', onError);
    // This deadline owns a Worker RPC, not a room task. Session teardown clears
    // managed room timers before closing media; removing this deadline there
    // would strand an iterator waiting for a lost decoder response forever.
    const timeout = globalThis.setTimeout(
      () => fail(new DecoderWorkerLostError('Incremental audio decoder worker timed out')),
      15_000,
    );
    result.then((value) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(value);
    }, fail);
  });
}
