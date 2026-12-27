import { isProRoomCode } from './room-code.ts';

let requested = false;
/** Files that the server did not have yet. The browser may keep that answer. */
const missedUrls = new Set<string>();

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
  Promise.all(
    urls.map(async (url) => {
      const response = await fetch(url);
      // The cache keeps a file only once its whole body was read.
      await response.arrayBuffer();
      if (response.ok) return;
      missedUrls.add(url);
      throw new Error(`PRO_ROOM_RUNTIME_HTTP_${response.status}`);
    }),
  ).catch(() => {
    requested = false;
  });
}

/**
 * While a new version is being rolled out, a server can still answer 404 for
 * one of its files, and a 404 of /assets/ stays in the browser's cache for as
 * long as the file would. Load those files past the cache, so that Start gets
 * them and not the old answer.
 */
export async function reloadMissedProRoomRuntime(): Promise<void> {
  const urls = [...missedUrls];
  missedUrls.clear();
  await Promise.allSettled(
    urls.map(async (url) => {
      const response = await fetch(url, { cache: 'reload' });
      await response.arrayBuffer();
    }),
  );
}

export function resetProRoomRuntimePrefetchForTests(): void {
  requested = false;
  missedUrls.clear();
}
