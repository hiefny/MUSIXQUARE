import type { Invoke } from '../../src/control/client.ts';
import type { BrowserSession } from './browser.mts';
import { StartupError, startupMessage, startupSentences } from './startup.mts';

/**
 * How long a running command may go without an answer once the input has ended. Creating a room
 * is the slowest one: the app gives the TURN request 8 s and the signaling server up to 25 s
 * before it answers. The rest, almost as long again, is room for a slow computer.
 */
export const unansweredLimitMs = 60_000;

/**
 * Bounds each command from the end of the input on. While the input is open its client can still
 * end the wait. After that nobody can, and one unanswered command would keep the browser forever.
 * The limit starts again with each answer, so a long batch that moves on is never cut off.
 */
function limitAfterEnd(warn: (sentence: string) => void) {
  let ended = false;
  let expired: StartupError | undefined;
  let arm = () => {};
  const run = async <T,>(command: () => Promise<T>): Promise<T> => {
    // The page may be stuck, so the commands behind the overdue one are not sent to it.
    if (expired) throw expired;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const overdue = new Promise<never>((_, reject) => {
      arm = () => {
        timer = setTimeout(() => {
          expired = new StartupError(startupSentences.unanswered);
          warn(expired.message);
          reject(expired);
        }, unansweredLimitMs);
      };
    });
    if (ended) arm();
    try {
      return await Promise.race([command(), overdue]);
    } finally {
      arm = () => {};
      clearTimeout(timer);
    }
  };
  const inputEnded = () => {
    if (ended) return;
    ended = true;
    arm();
  };
  return { run, inputEnded };
}

/**
 * A browser session that callers can use before it is open. The opening begins once, at the
 * first `start` or command, and commands wait for it in order. After a failure each command
 * rejects with the sentence that `warn` received once. The same holds for the commands left
 * when one gets no answer after the end of the input.
 */
export function deferSession(
  open: (signal: AbortSignal) => Promise<BrowserSession>,
  warn: (sentence: string) => void,
) {
  const stop = new AbortController();
  const { run, inputEnded } = limitAfterEnd(warn);
  let settled = false;
  let session: Promise<BrowserSession | StartupError> | undefined;
  const attempt = async (): Promise<BrowserSession | StartupError> => {
    try {
      const opened = await open(stop.signal);
      if (!stop.signal.aborted) return opened;
      await opened.close();
    } catch (error) {
      if (!stop.signal.aborted) {
        const sentence = startupMessage(error);
        warn(sentence);
        return new StartupError(sentence);
      }
    }
    return new StartupError('The input closed before the browser was ready.');
  };
  const start = () => (session ??= attempt().finally(() => (settled = true)));
  let last: Promise<unknown> | undefined;
  const invoke: Invoke = (name, params) => {
    const opening = start();
    const result = (last ?? opening).then(async () => {
      const opened = await opening;
      if (opened instanceof StartupError) throw opened;
      return run(() => opened.invoke(name, params));
    });
    last = result.catch(() => {});
    return result;
  };
  return {
    invoke,
    // A failed opening is a value here, so nothing is left to catch.
    start: (): void => {
      start().catch(() => {});
    },
    /** Also true before the start, because the message read next can be the one that starts. */
    opening: () => !settled,
    inputEnded,
    /** Runs the commands already taken first. An opening that none of them needs ends early. */
    close: async () => {
      inputEnded();
      if (!session) return;
      if (!last) stop.abort();
      await last;
      const opened = await session;
      if (!(opened instanceof StartupError)) await opened.close();
    },
  };
}
