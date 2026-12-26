// Shared visible-name policy for browser and Worker boundaries.
//
// Unicode White_Space is handled separately by account nicknames because
// device/session display names may legitimately contain ordinary spaces.
// This module rejects characters that can produce an empty-looking or
// directionally misleading identifier without banning valid visible scripts.
const CONTROL_OR_SEPARATOR_RE = /[\p{Cc}\p{Cs}\u2028\u2029]/u;
const FORMAT_CONTROL_RE = /\p{Cf}/u;
const DEFAULT_IGNORABLE_RE = /\p{Default_Ignorable_Code_Point}/u;
const VISUALLY_BLANK_FILLER_RE = /[\u115F\u1160\u2800\u3164\uFFA0]/u;
const WHITE_SPACE_RE = /\p{White_Space}/u;
const VARIATION_SELECTOR_RE = /\p{Variation_Selector}/u;
const EMOJI_TAG_CHARACTER_RE = /[\u{E0020}-\u{E007E}]/u;
const EMOJI_CANCEL_TAG = '\u{E007F}';
const EMOJI_TAG_BASE = '\u{1F3F4}';
const JOINER_RE = /[\u200C\u200D]/u;
const ZERO_WIDTH_JOINER = '\u200D';
// The virama of each Indic script that spells with joiners, from Devanagari to Sinhala.
const VIRAMAS = '\\u094D\\u09CD\\u0A4D\\u0ACD\\u0B4D\\u0BCD\\u0C4D\\u0CCD\\u0D4D\\u0DCA';
const AFTER_VIRAMA_RE = new RegExp(`\\p{L}\\p{M}*[${VIRAMAS}]$`, 'u');
const BEFORE_VIRAMA_RE = new RegExp(`^[${VIRAMAS}]\\p{L}`, 'u');
const ENDS_WITH_LETTER_RE = /\p{L}$/u;
const STARTS_WITH_LETTER_RE = /^\p{L}/u;
const ENDS_WITH_ARABIC_LETTER_RE = /(?=\p{L})\p{Script=Arabic}\p{M}*$/u;
const STARTS_WITH_ARABIC_LETTER_RE = /^(?=\p{L})\p{Script=Arabic}/u;
const ENDS_WITH_EMOJI_RE = /\p{Extended_Pictographic}\uFE0F?\p{Emoji_Modifier}?$/u;
const STARTS_WITH_EMOJI_RE = /^\p{Extended_Pictographic}/u;
// A letter with its marks, or an emoji with its selector and skin tone.
const JOINER_CONTEXT_CODE_POINTS = 4;
const VISIBLE_NAME_CONTENT_RE = /[\p{L}\p{N}\p{P}\p{S}]/u;

/**
 * Report characters that create blank visual spacing in a display name.
 *
 * Unicode does not classify every blank-looking character as White_Space.
 * Hangul fillers and braille blank therefore need to share the same product
 * error as ordinary whitespace even though the security sanitizer also
 * rejects them independently.
 */
export function hasDisplayNameWhitespaceOrFiller(value: unknown): boolean {
  return (
    typeof value === 'string' &&
    (WHITE_SPACE_RE.test(value) || VISUALLY_BLANK_FILLER_RE.test(value))
  );
}

function isAllowedVariationSelector(character: string, previousCharacter: string | undefined) {
  return (
    VARIATION_SELECTOR_RE.test(character) &&
    typeof previousCharacter === 'string' &&
    VISIBLE_NAME_CONTENT_RE.test(previousCharacter)
  );
}

/**
 * A joiner is invisible, so it is allowed only where the spelling needs it:
 * between the parts of a joined emoji, between Arabic-script letters (the
 * Persian half space), and beside the virama of an Indic conjunct.
 */
function isAllowedJoiner(characters: readonly string[], index: number): boolean {
  const character = characters[index];
  if (character === undefined || !JOINER_RE.test(character)) return false;
  const before = characters.slice(Math.max(0, index - JOINER_CONTEXT_CODE_POINTS), index).join('');
  const after = characters.slice(index + 1, index + 1 + JOINER_CONTEXT_CODE_POINTS).join('');
  if (character === ZERO_WIDTH_JOINER) {
    return (
      (ENDS_WITH_EMOJI_RE.test(before) && STARTS_WITH_EMOJI_RE.test(after)) ||
      // At the end of a word too: older Malayalam spells its final letters so.
      AFTER_VIRAMA_RE.test(before) ||
      (ENDS_WITH_LETTER_RE.test(before) && BEFORE_VIRAMA_RE.test(after))
    );
  }
  return (
    (ENDS_WITH_ARABIC_LETTER_RE.test(before) && STARTS_WITH_ARABIC_LETTER_RE.test(after)) ||
    (AFTER_VIRAMA_RE.test(before) && STARTS_WITH_LETTER_RE.test(after))
  );
}

function allowedEmojiTagIndexes(characters: readonly string[]): Set<number> {
  const allowed = new Set<number>();
  for (let index = 0; index < characters.length; index += 1) {
    if (characters[index] !== EMOJI_TAG_BASE) continue;
    let cursor = index + 1;
    while (cursor < characters.length) {
      const character = characters[cursor];
      if (character === undefined || !EMOJI_TAG_CHARACTER_RE.test(character)) break;
      cursor += 1;
    }
    if (cursor === index + 1 || characters[cursor] !== EMOJI_CANCEL_TAG) continue;
    for (let tagIndex = index + 1; tagIndex <= cursor; tagIndex += 1) {
      allowed.add(tagIndex);
    }
  }
  return allowed;
}

function isUnsafeDisplayNameCharacter(
  character: string,
  characters: readonly string[],
  index: number,
  allowedTags: ReadonlySet<number>,
): boolean {
  if (
    CONTROL_OR_SEPARATOR_RE.test(character) ||
    VISUALLY_BLANK_FILLER_RE.test(character) ||
    (WHITE_SPACE_RE.test(character) && character !== ' ')
  ) {
    return true;
  }
  return (
    (DEFAULT_IGNORABLE_RE.test(character) || FORMAT_CONTROL_RE.test(character)) &&
    !isAllowedVariationSelector(character, characters[index - 1]) &&
    !isAllowedJoiner(characters, index) &&
    !allowedTags.has(index)
  );
}

/**
 * Remove characters that must never participate in a visible identity.
 *
 * Callers compare the result with the input and reject on any difference.
 * We deliberately do not silently repair a submitted identity.
 */
export function sanitizeDisplayNameForValidation(value: unknown): string {
  if (typeof value !== 'string') return '';
  const characters = Array.from(value);
  const allowedTags = allowedEmojiTagIndexes(characters);
  return characters
    .filter(
      (character, index) =>
        !isUnsafeDisplayNameCharacter(character, characters, index, allowedTags),
    )
    .join('');
}

/**
 * Characters that do not show must not bypass the reserved-name, profanity, or
 * uniqueness checks. Valid selectors, tags, and joiners remain in the display
 * spelling but collapse in this security-only comparison skeleton.
 */
export function displayNameSecuritySkeleton(value: unknown): string {
  if (typeof value !== 'string') return '';
  return Array.from(value)
    .filter(
      (character) =>
        !VARIATION_SELECTOR_RE.test(character) &&
        !JOINER_RE.test(character) &&
        !EMOJI_TAG_CHARACTER_RE.test(character) &&
        character !== EMOJI_CANCEL_TAG,
    )
    .join('');
}

/** A name needs at least one visible letter, number, punctuation, or symbol. */
export function hasVisibleDisplayNameContent(value: unknown): boolean {
  return typeof value === 'string' && VISIBLE_NAME_CONTENT_RE.test(value);
}

/**
 * Chat text needs one character that shows. This only answers the question: the
 * text itself is sent as written, because joined emoji and several scripts need
 * the invisible joiners the check skips.
 */
export function hasVisibleTextContent(value: unknown): boolean {
  return sanitizeDisplayNameForValidation(value).trim().length > 0;
}

/**
 * Validate both the display spelling and its compatibility-normalized form.
 * This closes compatibility-filler aliases without changing the visible NFC
 * spelling stored by account and PRO room services.
 */
export function isSafeVisibleDisplayName(value: unknown): boolean {
  if (typeof value !== 'string' || !value) return false;
  const normalized = value.normalize('NFC');
  const compatibility = normalized.normalize('NFKC');
  return (
    sanitizeDisplayNameForValidation(normalized) === normalized &&
    sanitizeDisplayNameForValidation(compatibility) === compatibility &&
    hasVisibleDisplayNameContent(normalized) &&
    hasVisibleDisplayNameContent(compatibility)
  );
}
