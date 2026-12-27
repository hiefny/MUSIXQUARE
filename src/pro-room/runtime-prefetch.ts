import { isProRoomCode } from './room-code.ts';

let requested = false;

/**
 * Download the PRO runtime as soon as the start screen holds a PRO code, so
 * Start does not wait for it. The files only go to the browser's cache: Start
 * still loads and runs the module (loadProRoomRuntime), and a failure here
 * leaves nothing behind that could fail that load.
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
    }),
  ).catch(() => {
    requested = false;
  });
}

export function resetProRoomRuntimePrefetchForTests(): void {
  requested = false;
}
