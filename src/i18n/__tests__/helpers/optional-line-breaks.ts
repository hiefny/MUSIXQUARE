/**
 * These window texts say two things. They break between the two only where the
 * break keeps the window at two lines on a phone and on a wide screen (owner
 * decision 2026-12-30). In the other languages one of the two parts is wider
 * than a line, so a break there would make three lines, and the text wraps on
 * its own.
 */
export const OPTIONAL_LINE_BREAK_KEYS: ReadonlySet<string> = new Set([
  'app.start_failed_hint',
  'pro.transfer_done_message',
]);
