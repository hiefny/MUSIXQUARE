/**
 * The time of the remote-share Worker, which sets every expiry of a shared
 * file. The device clock may be wrong by hours, so an expiry is compared with
 * the time the Worker's last upload session was signed plus the time since.
 */
let anchor: { serverMs: number; wallMs: number; monotonicMs: number } | null = null;

export function noteRemoteShareServerTime(serverMs: number): void {
  anchor = { serverMs, wallMs: Date.now(), monotonicMs: performance.now() };
}

/** The device clock until the first upload session of this page. */
export function getRemoteShareServerNow(): number {
  if (!anchor) return Date.now();
  // The wall clock can be set back and the monotonic clock can stop while the
  // device sleeps. The longer time wins: an expired file is uploaded again.
  return (
    anchor.serverMs +
    Math.max(0, Date.now() - anchor.wallMs, performance.now() - anchor.monotonicMs)
  );
}
