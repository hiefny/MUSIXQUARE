import { createHmac } from 'node:crypto';

/**
 * The cookie pair a browser holds for a signed-in account: its name is signed
 * over the session row's creation time, so it must match the seeded row.
 */
export function accountSessionCookie(
  token: string,
  createdAtMs: number,
  sessionPepper: string,
): string {
  const digest = (purpose: string, value: string) =>
    createHmac('sha256', sessionPepper).update(`${purpose}\0${value}`).digest('base64url');
  const sessionHash = digest('account-session:v1', token);
  const signature = digest('account-cookie-name:v2', `${sessionHash}:${createdAtMs}`);
  return `__Host-mxqr_account_${createdAtMs.toString(36)}_${signature}=${token}`;
}
