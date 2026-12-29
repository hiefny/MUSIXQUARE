import {
  ACCOUNT_NICKNAME_MAX_CODE_POINTS,
  foldAccountNickname,
  isProfaneNicknameKey,
  isReservedNicknameKey,
  nicknamePolicyKey,
  RESERVED_NICKNAMES,
} from '../../cloudflare/account-nickname.ts';
import {
  hasDisplayNameWhitespaceOrFiller,
  hasVisibleDisplayNameContent,
  sanitizeDisplayNameForValidation,
} from '../../cloudflare/display-name-policy.ts';
import { t } from '../i18n/index.ts';
import { AccountApiError } from './api.ts';
import { saveAccountNickname } from './session.ts';
import { getAccountStatsScope, isAccountAuthenticated } from './state.ts';

export { ACCOUNT_NICKNAME_MAX_CODE_POINTS };

/**
 * The spelling that is checked and saved. A phone keyboard adds a space after a
 * suggested word, so spaces around the name go; one inside it is refused below.
 */
export function normalizeAccountNickname(value: string): string {
  return value.normalize('NFC').replace(/^\p{White_Space}+|\p{White_Space}+$/gu, '');
}

export function validateAccountNickname(value: string): string | null {
  const nickname = normalizeAccountNickname(value);
  if (!nickname) return t('account.nickname_required');
  const nicknameKey = foldAccountNickname(nickname);
  if (hasDisplayNameWhitespaceOrFiller(nickname) || hasDisplayNameWhitespaceOrFiller(nicknameKey)) {
    return t('account.nickname_whitespace');
  }
  const sanitizedNickname = sanitizeDisplayNameForValidation(nickname);
  const sanitizedComparisonKey = sanitizeDisplayNameForValidation(nicknameKey);
  if (sanitizedNickname !== nickname || sanitizedComparisonKey !== nicknameKey) {
    // Preserve the existing, explicit anti-impersonation message for visually
    // hidden characters inserted into a reserved identity such as HOST.
    if (RESERVED_NICKNAMES.has(foldAccountNickname(sanitizedNickname))) {
      return t('connect.rename_reserved');
    }
    return t('account.nickname_whitespace');
  }
  if (!hasVisibleDisplayNameContent(nickname) || !hasVisibleDisplayNameContent(nicknameKey)) {
    return t('account.nickname_required');
  }
  if (Array.from(nickname).length > ACCOUNT_NICKNAME_MAX_CODE_POINTS) {
    return t('account.nickname_hint');
  }
  const policyKey = nicknamePolicyKey(nicknameKey);
  if (isReservedNicknameKey(policyKey)) return t('connect.rename_reserved');
  if (isProfaneNicknameKey(policyKey)) return t('connect.rename_profanity');
  return null;
}

function isAccountNicknameTakenError(error: unknown): boolean {
  return (
    error instanceof AccountApiError && error.status === 409 && error.code === 'NICKNAME_TAKEN'
  );
}

export function accountNicknameMutationErrorMessage(error: unknown): string {
  if (isAccountNicknameTakenError(error)) return t('account.nickname_taken');
  return t('account.action_failed');
}

export async function updateCurrentAccountNickname(
  value: string,
  expectedScope = getAccountStatsScope(),
): Promise<string> {
  if (!isAccountAuthenticated()) throw new Error('ACCOUNT_LOGIN_REQUIRED');
  const validationError = validateAccountNickname(value);
  if (validationError) throw new Error(validationError);
  const nickname = normalizeAccountNickname(value);
  // Both standard and PRO rooms project account identity from a signed server
  // assertion. saveAccountNickname updates the account snapshot; its
  // subscriber refreshes the live assertion.
  return (await saveAccountNickname(nickname, expectedScope)).nickname;
}
