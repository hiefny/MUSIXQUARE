import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { describeTokenExpiry } from '../../../scripts/check-cloudflare-token-expiry.mts';

const TOKEN = 'cloudflare-token-value';
const now = new Date('2027-06-01T00:00:00.000Z');

function answer(result: unknown, status = 200): void {
  vi.stubGlobal(
    'fetch',
    vi.fn<typeof fetch>(async () => Response.json({ success: status === 200, result }, { status })),
  );
}

const describeNow = () => describeTokenExpiry({ accountId: 'account', token: TOKEN, now });

afterEach(() => vi.unstubAllGlobals());

describe('Cloudflare deployment token expiry', () => {
  it('warns from 30 days before the date and names the date only then', async () => {
    answer({ status: 'active', expires_on: '2027-07-16T00:00:00Z' });
    expect(await describeNow()).toBe('CLOUDFLARE_API_TOKEN stays valid for more than 30 days.');
    expect(fetch).toHaveBeenCalledExactlyOnceWith(
      'https://api.cloudflare.com/client/v4/accounts/account/tokens/verify',
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );

    answer({ status: 'active', expires_on: '2027-07-02T00:00:00Z' });
    expect(await describeNow()).not.toContain('::warning::');
    answer({ status: 'active', expires_on: '2027-07-01T12:00:00Z' });
    expect(await describeNow()).toMatch(
      /^::warning::CLOUDFLARE_API_TOKEN expires on 2027-07-01, in 30 days\. /u,
    );
    answer({ status: 'active' });
    expect(await describeNow()).toBe('CLOUDFLARE_API_TOKEN has no expiry date.');
  });

  it('says when the date is unknown, never fails and never shows the token', async () => {
    const lines: string[] = [];
    answer(null, 403);
    lines.push(await describeNow());
    answer({ status: 'active', expires_on: 'soon' });
    lines.push(await describeNow());
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>(() => Promise.reject(new TypeError(`fetch failed ${TOKEN}`))),
    );
    lines.push(await describeNow());
    lines.push(await describeTokenExpiry({ accountId: 'account', token: undefined, now }));
    for (const line of lines) {
      expect(line).toMatch(/^::warning::Could not read when CLOUDFLARE_API_TOKEN expires \(/u);
      expect(line).not.toContain(TOKEN);
      expect(line).not.toContain('\n');
    }
  });

  it('runs in the credential step of the release, after the login check', () => {
    const workflow = readFileSync('.github/workflows/release.yml', 'utf8').replace(/\r\n/gu, '\n');
    const step = workflow
      .split('\n      - name: ')
      .find((part) => part.startsWith('Verify Cloudflare credentials\n'));
    expect(step).toContain(
      '\n          npm run --silent wrangler -- whoami\n' +
        '          node scripts/check-cloudflare-token-expiry.mts\n',
    );
  });
});
