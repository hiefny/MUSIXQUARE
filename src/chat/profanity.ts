/**
 * Profanity matching backed by a generated projection of the content-shield
 * dictionaries. Korean variations use substring matching, because particles
 * attach to the word; the generator leaves out entries that are ordinary Korean
 * and lists the ordinary words that contain a remaining one. English variations
 * require whole words to avoid censoring ordinary names that merely contain a
 * listed term.
 */
import patterns from './profanity-patterns.generated.json';

// The generator applies the severity, deduplication, exception, classification,
// escaping and longest-first ordering rules. Keeping only the
// final patterns avoids shipping content-shield's moderation metadata to every
// client. `npm run guard:profanity-patterns` prevents source-data drift.
const _compiledRegex = {
  korean: patterns.korean ? new RegExp(patterns.korean, 'gi') : null,
  english: patterns.english ? new RegExp(patterns.english, 'gi') : null,
};

// `\b` only knows ASCII letters: without this check it sees a word edge inside
// "pregătit" or "retardée".
const LATIN_LETTER_RE = /[\p{Script=Latin}\p{M}]/u;

/** Replace matched text with same-length asterisks. */
export function filterProfanity(text: string): string {
  let result = text;

  if (_compiledRegex.korean) {
    _compiledRegex.korean.lastIndex = 0;
    // The capture group is an ordinary word that merely contains a listed term.
    result = result.replace(_compiledRegex.korean, (match, ordinary?: string) =>
      ordinary === undefined ? '*'.repeat(match.length) : match,
    );
  }
  if (_compiledRegex.english) {
    _compiledRegex.english.lastIndex = 0;
    result = result.replace(
      _compiledRegex.english,
      (match, ordinary: string | undefined, offset: number, source: string) =>
        ordinary !== undefined ||
        LATIN_LETTER_RE.test(source.charAt(offset - 1)) ||
        LATIN_LETTER_RE.test(source.charAt(offset + match.length))
          ? match
          : '*'.repeat(match.length),
    );
  }

  return result;
}
