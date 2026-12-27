#!/usr/bin/env node

import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const WARNING_DAYS = 30;
const DAY_MS = 86_400_000;
const REQUEST_TIMEOUT_MS = 10_000;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/**
 * One line about the token's own expiry. It never throws and never contains the token. The release
 * log is public, so the line names the date only when someone has to act on it.
 */
export async function describeTokenExpiry({
  accountId,
  token,
  now = new Date(),
}: {
  accountId: string | undefined;
  token: string | undefined;
  now?: Date;
}): Promise<string> {
  const unknown = (reason: string): string =>
    `::warning::Could not read when CLOUDFLARE_API_TOKEN expires (${reason}). Check the date in the Cloudflare dashboard.`;
  if (!accountId || !token) return unknown('the account ID or the token is not configured');
  let payload: unknown;
  try {
    const response = await fetch(
      `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(accountId)}/tokens/verify`,
      {
        headers: { Accept: 'application/json', Authorization: `Bearer ${token}` },
        redirect: 'error',
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      },
    );
    if (!response.ok) return unknown(`HTTP ${response.status}`);
    payload = await response.json();
  } catch (error) {
    return unknown(error instanceof Error ? error.name : 'request failed');
  }
  const result = isRecord(payload) && isRecord(payload.result) ? payload.result : null;
  if (!result) return unknown('the answer has no token data');
  if (result.expires_on === undefined || result.expires_on === null) {
    return 'CLOUDFLARE_API_TOKEN has no expiry date.';
  }
  const expiresAt = typeof result.expires_on === 'string' ? Date.parse(result.expires_on) : NaN;
  if (!Number.isFinite(expiresAt)) return unknown('the answer has an invalid date');
  const days = Math.floor((expiresAt - now.getTime()) / DAY_MS);
  const date = new Date(expiresAt).toISOString().slice(0, 10);
  return days <= WARNING_DAYS
    ? `::warning::CLOUDFLARE_API_TOKEN expires on ${date}, in ${days} days. Create a new token and replace the production environment secret before then, or releases stop.`
    : `CLOUDFLARE_API_TOKEN stays valid for more than ${WARNING_DAYS} days.`;
}

const entryPath = process.argv[1];
if (entryPath && import.meta.url === pathToFileURL(resolve(entryPath)).href) {
  // Advice only: a valid token must never stop a release, so this always exits 0.
  console.log(
    await describeTokenExpiry({
      accountId: process.env.CLOUDFLARE_ACCOUNT_ID,
      token: process.env.CLOUDFLARE_API_TOKEN,
    }),
  );
}
