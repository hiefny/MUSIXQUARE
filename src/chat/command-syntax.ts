/**
 * How the composer, the command runner and the Standard host read what was
 * typed for a command. A Japanese keyboard types the slash, the space, letters
 * and digits in full width; NFKC gives their plain forms. The message a
 * command carries is never changed.
 */

/** The text with a plain slash and command name in front; ordinary text stays as it is. */
export function normalizeCommandHead(text: string): string {
  const head = /^([/／]+)(\S*)/.exec(text);
  if (!head) return text;
  const [typed, slashes = '', name = ''] = head;
  // After two slashes the request itself starts, not a name.
  const plainName = slashes.length === 1 ? name.normalize('NFKC') : name;
  return '/'.repeat(slashes.length) + plainName + text.slice(typed.length);
}

/** `on` is true, `off` is false, anything else is a mistake (null). */
export function parseOnOff(arg: string | undefined): boolean | null {
  const flag = arg?.normalize('NFKC').toLowerCase();
  return flag === 'on' ? true : flag === 'off' ? false : null;
}

/** Seconds from 0 to 60, with or without a unit after the number; null for anything else. */
export function parseSlowmodeSeconds(arg: string | undefined): number | null {
  const digits = /^(\d+)\p{L}*$/u.exec((arg ?? '').normalize('NFKC'))?.[1];
  const seconds = digits === undefined ? NaN : Number(digits);
  return seconds <= 60 ? seconds : null;
}
