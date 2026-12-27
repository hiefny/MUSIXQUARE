import { createLinkedAbortScope, raceWithAbortSignal } from '../core/request-lifetime.ts';
import { isProRoomCode } from './room-code.ts';

/** The most that Start waits for the files below before it loads the module anyway. */
const MISSED_FILES_LIMIT_MS = 5_000;

let requested = false;
/** The files that the server said it does not have, once it answered for all of them. */
let missedUrls: Promise<string[]> = Promise.resolve([]);

/**
 * Download the PRO runtime as soon as the start screen holds a PRO code, so
 * Start does not wait for it. The files only go to the browser's cache: Start
 * still loads and runs the module (loadProRoomRuntime), after it asked again
 * for the files that were missing here.
 */
export function prefetchProRoomRuntime(code: string): void {
  const urls =
    typeof __MXQR_PRO_ROOM_RUNTIME_URLS__ === 'undefined' ? [] : __MXQR_PRO_ROOM_RUNTIME_URLS__;
  if (requested || !isProRoomCode(code)) return;
  requested = true;
  const answers = urls.map((url) => fetch(url));
  missedUrls = Promise.allSettled(answers).then((settled) =>
    urls.filter((_url, index) => {
      const answer = settled[index];
      return answer?.status === 'fulfilled' && !answer.value.ok;
    }),
  );
  Promise.all(
    answers.map(async (answer) => {
      const response = await answer;
      // The cache keeps a file only once its whole body was read.
      await response.arrayBuffer();
      if (!response.ok) throw new Error(`PRO_ROOM_RUNTIME_HTTP_${response.status}`);
    }),
  ).catch(() => {
    requested = false;
  });
}

/**
 * While a new version is being rolled out, a server can still answer 404 for
 * one of its files, and a 404 of /assets/ stays in the browser's cache for as
 * long as the file would. Load those files past the cache, so that Start gets
 * them and not the old answer. A scanned code starts in the same moment as the
 * early download, so its answers can still be on their way here.
 */
export async function reloadMissedProRoomRuntime(): Promise<void> {
  const limit = createLinkedAbortScope(undefined, MISSED_FILES_LIMIT_MS);
  try {
    const urls = await raceWithAbortSignal(missedUrls, limit.signal);
    missedUrls = Promise.resolve([]);
    await Promise.allSettled(
      urls.map(async (url) => {
        const response = await fetch(url, { cache: 'reload', signal: limit.signal });
        await response.arrayBuffer();
      }),
    );
  } catch {
    // No answer in time: the module loads as it would without the early download.
  } finally {
    limit.cleanup();
  }
}

export function resetProRoomRuntimePrefetchForTests(): void {
  requested = false;
  missedUrls = Promise.resolve([]);
}
