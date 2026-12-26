/** Digits as people type and paste them into the code, PIN and sync fields. */

const DECIMAL_DIGIT = /\p{Nd}/u;

/**
 * Write the digits of any script (Persian, Arabic, Hindi, full-width...) as
 * 0-9. Unicode keeps each script's ten digits together in order, so a digit's
 * value is its distance from the start of its run.
 */
export function toAsciiDigits(text: string): string {
  return text.replace(/\p{Nd}/gu, (digit) => {
    const code = digit.codePointAt(0)!;
    let start = code;
    while (start > 0 && DECIMAL_DIGIT.test(String.fromCodePoint(start - 1))) start -= 1;
    return String((code - start) % 10);
  });
}

/** Leave only the digits in a field. The caret stays between the same two. */
export function keepDigitsInField(input: HTMLInputElement, maxLength: number): string {
  const keep = (text: string) => toAsciiDigits(text).replace(/\D+/g, '').slice(0, maxLength);
  const digits = keep(input.value);
  if (input.value !== digits) {
    const caret = keep(input.value.slice(0, input.selectionStart ?? undefined)).length;
    input.value = digits;
    if (document.activeElement === input) input.setSelectionRange(caret, caret);
  }
  return digits;
}

// What people, messengers and right-to-left text put between grouped digits.
const SEPARATOR = '[\\s\\p{Cf}\\p{Pd}.\\u00b7]*';
const GROUPED_CODE = new RegExp(
  `(?:^|[^\\w/=#&?@.-])(\\d(?:${SEPARATOR}\\d){5})(?:$|[^\\w/])`,
  'u',
);
const PARTIAL_CODE = new RegExp(`^${SEPARATOR}(?:\\d${SEPARATOR}){0,5}$`, 'u');

/** The code in an invite link to this app anywhere in `text`. */
function inviteLinkCode(text: string): string | null {
  const links = /(?:^|[^\w.@/-])(?:https?:\/\/)?([\w.:-]+)\/(\d{6})(?![\w-])/giu;
  for (const [, host, code] of text.matchAll(links)) {
    if (/^(?:www\.)?musixquare\.com$/iu.test(host!) || host === window.location.host) return code!;
  }
  return null;
}

/**
 * The room code in pasted text: the end of an invite link, or the only six
 * digits there, grouped or not. A longer number, such as a phone number, and
 * another site's address hold no code.
 */
export function roomCodeFromText(text: string): string | null {
  const ascii = toAsciiDigits(text);
  const linked = inviteLinkCode(ascii);
  if (linked) return linked;
  if (ascii.replace(/\D+/g, '').length !== 6) return null;
  return GROUPED_CODE.exec(ascii)?.[1]?.replace(/\D+/g, '') ?? null;
}

/** The digits of a pasted piece of a code, or null when the text is anything else. */
export function partialRoomCodeFromText(text: string): string | null {
  const ascii = toAsciiDigits(text);
  return PARTIAL_CODE.test(ascii) ? ascii.replace(/\D+/g, '') : null;
}
