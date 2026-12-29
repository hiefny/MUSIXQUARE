import profanityPatterns from '../src/chat/profanity-patterns.generated.json' with { type: 'json' };
import {
  displayNameSecuritySkeleton,
  hasDisplayNameWhitespaceOrFiller,
  hasVisibleDisplayNameContent,
  sanitizeDisplayNameForValidation,
} from './display-name-policy.ts';

// The rules of an account nickname, for the account service and for the App,
// which checks a name with them before it sends it.
//
// New profile writes use the shorter product limit. Keep the stored/read
// boundary at 20 so accounts created before the limit changed remain valid in
// sessions and signed room assertions until their owner chooses a new name.
export const ACCOUNT_NICKNAME_MAX_CODE_POINTS = 12;
const NICKNAME_STORED_MAX_CODE_POINTS = 20;
// PRO room default identities are allocated by the server. Reserve the whole
// visible namespace so account nicknames cannot impersonate a Peer N label.
const GENERATED_PEER_NAME_RE = /^peer(?: \d+)?$/i;
const NUMBER_BADGE_NAME_RE = /^#\d+$/u;
export const RESERVED_NICKNAMES: ReadonlySet<string> = new Set([
  'host',
  'guest',
  'admin',
  'operator',
  'op',
  'mod',
  'moderator',
  'system',
  'server',
  'bot',
  '방장',
  '호스트',
  '관리자',
  '운영자',
]);

// Account nicknames only reject standalone English profanity. Chat moderation
// intentionally keeps its broader Korean-substring and English-word policy.
const ENGLISH_NICKNAME_PROFANITY_RE = profanityPatterns.accountEnglish
  ? new RegExp(profanityPatterns.accountEnglish, 'iu')
  : null;

/**
 * Fold compatibility forms and case for comparisons. The visible nickname
 * stays in NFC.
 */
export function foldAccountNickname(value: string): string {
  return value.normalize('NFKC').toLocaleLowerCase('en-US').normalize('NFC');
}

/** What the reserved-name, profanity and uniqueness rules read of a folded name. */
export function nicknamePolicyKey(folded: string): string {
  return displayNameSecuritySkeleton(folded).normalize('NFC');
}

export function isReservedNicknameKey(key: string): boolean {
  return (
    RESERVED_NICKNAMES.has(key) ||
    GENERATED_PEER_NAME_RE.test(key) ||
    NUMBER_BADGE_NAME_RE.test(key)
  );
}

export function isProfaneNicknameKey(key: string): boolean {
  return Boolean(ENGLISH_NICKNAME_PROFANITY_RE?.test(key));
}

/** Common character, reserved-name, and profanity policy for both limits. */
function normalizeAccountNicknameWithLimit(
  value: unknown,
  maxCodePoints: number,
  { rejectWhitespace = false }: { rejectWhitespace?: boolean } = {},
): string | null {
  if (typeof value !== 'string') return null;
  // Stored values retain the historical read boundary: trim surrounding
  // whitespace so old assertions remain valid. New writes pass
  // rejectWhitespace and are checked before any trimming can hide the input.
  const normalized = rejectWhitespace ? value.normalize('NFC') : value.normalize('NFC').trim();
  const comparisonKey = accountNicknameKey(normalized);
  if (
    !normalized ||
    !comparisonKey ||
    Array.from(normalized).length > maxCodePoints ||
    (rejectWhitespace && hasDisplayNameWhitespaceOrFiller(normalized)) ||
    (rejectWhitespace && hasDisplayNameWhitespaceOrFiller(comparisonKey)) ||
    sanitizeDisplayNameForValidation(normalized) !== normalized ||
    !hasVisibleDisplayNameContent(normalized) ||
    isReservedNicknameKey(comparisonKey) ||
    isProfaneNicknameKey(comparisonKey)
  ) {
    return null;
  }
  return normalized;
}

/**
 * Canonical global-uniqueness key. The display spelling remains NFC, while
 * compatibility forms and casing (for example full-width MUSIXQUARE) share a
 * single database claim, and so do spellings that differ only in selectors,
 * tags, or joiners, which can look exactly the same. Authorization must continue to use account/member
 * IDs; this key is only a product-level name reservation.
 */
export function accountNicknameKey(value: unknown): string | null {
  if (typeof value !== 'string' || !value) return null;
  const folded = foldAccountNickname(value);
  return folded &&
    sanitizeDisplayNameForValidation(folded) === folded &&
    hasVisibleDisplayNameContent(folded)
    ? nicknamePolicyKey(folded)
    : null;
}

/**
 * Normalize an already-persisted nickname for sessions and room assertions.
 * The 20-code-point compatibility ceiling deliberately matches the tracked D1
 * schema and must not be used to admit a new profile write.
 */
export function normalizeAccountNickname(value: unknown): string | null {
  return normalizeAccountNicknameWithLimit(value, NICKNAME_STORED_MAX_CODE_POINTS);
}

/** Authoritative boundary for every new or changed account nickname. */
export function normalizeNewAccountNickname(value: unknown): string | null {
  return normalizeAccountNicknameWithLimit(value, ACCOUNT_NICKNAME_MAX_CODE_POINTS, {
    rejectWhitespace: true,
  });
}
