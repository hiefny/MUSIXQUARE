import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { JSDOM } from 'jsdom';
import { describe, expect, it, vi } from 'vitest';
import {
  CLASSIC_RUNTIME_ASSETS,
  compileClassicRuntimeAsset,
} from '../../../scripts/classic-runtime-assets.ts';
import {
  STANDARD_ROOM_FULL_PERMISSIONS,
  standardRoomCapabilities,
} from '../../network/standard-room-authority.ts';

const DEVELOPER_DOC_PATH = '.workshop/developers/developers.html';
const FAQ_PATH = '.workshop/faq/faq.html';
const PRIVACY_PATH = '.workshop/privacy/privacy.html';
const TERMS_PATH = '.workshop/terms/terms.html';
const SITEMAP_PATH = 'public/sitemap.xml';
const STYLE_PATH = 'public/legal-pages.css';

const MONTH_NUMBER: Readonly<Record<string, string>> = Object.freeze({
  January: '01',
  February: '02',
  March: '03',
  April: '04',
  May: '05',
  June: '06',
  July: '07',
  August: '08',
  September: '09',
  October: '10',
  November: '11',
  December: '12',
});

async function readDocument(path: string, url: string): Promise<JSDOM> {
  return new JSDOM(await readFile(path, 'utf8'), {
    pretendToBeVisual: true,
    runScripts: 'outside-only',
    url,
  });
}

async function policyAccordionRuntime(): Promise<string> {
  const asset = CLASSIC_RUNTIME_ASSETS.find(
    (candidate) => candidate.outputPath === 'policy-accordion.js',
  );
  if (!asset) throw new Error('Classic policy accordion runtime is missing from the manifest.');
  return (await compileClassicRuntimeAsset(resolve('.'), asset)).code;
}

function normalizedPolicyDate(document: Document): string {
  const dateText = document.querySelector('.policy-date')?.textContent?.trim() ?? '';
  const match =
    /^(?:(?:Effective date|Last updated): |API version: v\d+ · Updated )([A-Z][a-z]+) (\d{1,2}), (\d{4})$/u.exec(
      dateText,
    );
  if (!match) throw new Error(`Unrecognized policy date: ${dateText || '<missing>'}`);
  const [, monthName, day, year] = match;
  const month = MONTH_NUMBER[monthName];
  if (!month) throw new Error(`Unrecognized policy month: ${monthName}`);
  return `${year}-${month}-${day.padStart(2, '0')}`;
}

describe('policy-page accordions', () => {
  it('keeps dated public-document metadata aligned with the sitemap', async () => {
    const pages = await Promise.all([
      readDocument(PRIVACY_PATH, 'https://musixquare.com/privacy'),
      readDocument(TERMS_PATH, 'https://musixquare.com/terms'),
      readDocument(FAQ_PATH, 'https://musixquare.com/faq'),
      readDocument(DEVELOPER_DOC_PATH, 'https://musixquare.com/developers'),
    ]);
    const sitemap = new JSDOM(await readFile(SITEMAP_PATH, 'utf8'), {
      contentType: 'application/xml',
    });

    for (const [route, page] of [
      ['/privacy', pages[0]],
      ['/terms', pages[1]],
      ['/faq', pages[2]],
      ['/developers', pages[3]],
    ] as const) {
      const sitemapEntries = Array.from(sitemap.window.document.querySelectorAll('url')).filter(
        (entry) =>
          entry.querySelector('loc')?.textContent?.trim() === `https://musixquare.com${route}`,
      );
      expect(sitemapEntries, route).toHaveLength(1);
      expect(sitemapEntries[0]?.querySelector('lastmod')?.textContent?.trim(), route).toBe(
        normalizedPolicyDate(page.window.document),
      );
    }
  });

  it.each([
    [DEVELOPER_DOC_PATH, 'https://musixquare.com/developers', 11],
    [FAQ_PATH, 'https://musixquare.com/faq', 9],
  ])('uses accessible section-level disclosures in %s', async (path, url, expectedCount) => {
    const dom = await readDocument(path, url);
    const { document } = dom.window;
    const accordions = Array.from(
      document.querySelectorAll<HTMLDetailsElement>(
        'article.policy-doc > details.policy-accordion',
      ),
    );

    expect(accordions).toHaveLength(expectedCount);
    expect(accordions[0]?.open).toBe(true);
    expect(accordions.slice(1).every((accordion) => !accordion.open)).toBe(true);
    expect(new Set(accordions.map((accordion) => accordion.id)).size).toBe(expectedCount);
    expect(accordions.every((accordion) => accordion.id.length > 0)).toBe(true);
    expect(document.querySelector('script[src="/policy-accordion.js"]')).not.toBeNull();

    for (const accordion of accordions) {
      const summary = accordion.firstElementChild;
      expect(summary?.matches('summary.policy-accordion__summary')).toBe(true);
      expect(summary?.querySelector(':scope > h2')).not.toBeNull();
      expect(summary?.querySelector('button')).toBeNull();
      expect(accordion.children.length).toBeGreaterThan(1);
    }
  });

  it('documents the bounded PRO-room AI BOT beta data boundary', async () => {
    const [faq, privacy] = await Promise.all([
      readDocument(FAQ_PATH, 'https://musixquare.com/faq'),
      readDocument(PRIVACY_PATH, 'https://musixquare.com/privacy'),
    ]);
    const aiBot = faq.window.document.querySelector<HTMLDetailsElement>(
      'details#ai-bot-beta.policy-accordion',
    );

    expect(aiBot).not.toBeNull();
    expect(aiBot?.open).toBe(false);

    const normalizeText = (value: string): string => value.replace(/\s+/g, ' ').trim();
    const faqText = normalizeText(aiBot?.textContent ?? '');
    const privacyText = normalizeText(privacy.window.document.body.textContent ?? '');
    // Both pages name the room data that goes to Gemini with a request.
    for (const text of [faqText, privacyText]) {
      for (const phrase of [
        'names, titles, and artists of up to 100 tracks',
        'which track is selected, with its name, title, and artist even when it comes after the first 100',
        'number of tracks in each playlist',
        'playback, repeat, and shuffle state',
        'whether system audio is being shared',
        "room's effect settings",
      ]) {
        expect(text).toContain(phrase);
      }
    }
    expect(faqText).toContain('clear the playlist, and turn virtual treble on or off.');

    const disclosure = [faqText, privacyText].join(' ');
    for (const phrase of [
      'PRO rooms',
      '/bot',
      'Google Gemini API',
      'stored media URLs',
      'full chat history',
      'API keys',
      'participant lists',
      'sensitive information',
      'allowlist',
    ]) {
      expect(disclosure).toContain(phrase);
    }
    expect(disclosure).not.toContain('000001');
  });

  it('documents optional accounts without overstating account deletion', async () => {
    const [faq, privacy, terms] = await Promise.all([
      readDocument(FAQ_PATH, 'https://musixquare.com/faq'),
      readDocument(PRIVACY_PATH, 'https://musixquare.com/privacy'),
      readDocument(TERMS_PATH, 'https://musixquare.com/terms'),
    ]);
    const faqAccount = faq.window.document.querySelector<HTMLDetailsElement>(
      'details#accounts-and-permissions.policy-accordion',
    );
    expect(faqAccount).not.toBeNull();
    expect(faqAccount?.open).toBe(false);

    const normalizeText = (value: string): string => value.replace(/\s+/g, ' ').trim();
    const privacyText = normalizeText(privacy.window.document.body.textContent ?? '');
    const termsText = normalizeText(terms.window.document.body.textContent ?? '');
    const faqText = normalizeText(faqAccount?.textContent ?? '');

    for (const phrase of [
      'Google sign-in is optional',
      'OpenID identifier',
      'does not store the email address',
      'HMAC-pseudonymized',
      'Secure, HttpOnly',
      'no later than 30 days after that browser last used the room',
      '10 minutes',
      'room-scoped member identifier',
      'without creating an account',
      'point-in-time recovery',
    ]) {
      expect(privacyText).toContain(phrase);
    }

    for (const phrase of [
      'Google sign-in is optional',
      'without an account',
      'Where account-linked permissions are enabled',
      'ordinary-room grant lasts only while that room exists',
      'signed-in PRO-room grant may remain',
      'anonymous grant ends',
      'account is deleted',
      'accounts, rooms, connections, requests, or technical identifiers',
    ]) {
      expect(termsText).toContain(phrase);
    }

    for (const phrase of [
      'without signing in',
      'does not store the email address or Google tokens',
      'same account on several devices',
      'standard-room permission lasts only while the room exists',
      'account or room is deleted',
      'delete media already shared there',
    ]) {
      expect(faqText).toContain(phrase);
    }

    // Owner deletion revokes room authority while preserving the room/media.
    // An ordinary member's account deletion must not be described as suspending it.
    expect(privacyText).toContain("Deleting a PRO owner's account suspends the room");
    expect(termsText).toContain('If the account owns a PRO room, deletion suspends that room');
    expect(faqText).toContain('suspends any PRO room owned by that account');
    for (const text of [privacyText, termsText, faqText]) {
      expect(text).toMatch(
        /revokes (?:its|the room's) sessions, delegated authority, (?:PIN|password), and owner-recovery credential/u,
      );
      expect(text).toMatch(
        /(?:An operator|MUSIXQUARE) must transfer ownership before a new owner can activate the room/u,
      );
      expect(text).toMatch(
        /Account deletion does not decommission the room or (?:automatically )?delete media already shared/u,
      );
      expect(text).not.toContain('does not invalidate its separate room-recovery credential');
    }

    const allPublicCopy = normalizeText(
      `${privacyText} ${termsText} ${faq.window.document.body.textContent ?? ''}`,
    );
    for (const obsolete of [
      'MUSIXQUARE has no account profile',
      'MUSIXQUARE has no user accounts',
      'without paid subscriptions or user accounts',
      'has no paid plan, subscription, or user account',
    ]) {
      expect(allPublicCopy).not.toContain(obsolete);
    }
  });

  it('keeps public data-flow, storage, and media-capability facts aligned with the runtime', async () => {
    const [
      faq,
      privacy,
      terms,
      preloadSource,
      endpointsSource,
      accountAuthSource,
      proRoomSource,
      proBotSource,
    ] = await Promise.all([
      readDocument(FAQ_PATH, 'https://musixquare.com/faq'),
      readDocument(PRIVACY_PATH, 'https://musixquare.com/privacy'),
      readDocument(TERMS_PATH, 'https://musixquare.com/terms'),
      readFile('src/storage/preload.ts', 'utf8'),
      readFile('src/network/api-endpoints.ts', 'utf8'),
      readFile('cloudflare/account-auth.ts', 'utf8'),
      readFile('cloudflare/pro-room-worker.ts', 'utf8'),
      readFile('cloudflare/pro-bot.ts', 'utf8'),
    ]);
    const botTrackLimit = proBotSource.match(/^const BOT_MAX_TRACKS = (\d+);$/mu)?.[1];
    const botRemoveLimit = proBotSource.match(/^const BOT_MAX_REMOVE_ITEMS = (\d+);$/mu)?.[1];
    const normalizeText = (value: string): string => value.replace(/\s+/g, ' ').trim();
    const faqText = normalizeText(faq.window.document.body.textContent ?? '');
    const privacyText = normalizeText(privacy.window.document.body.textContent ?? '');
    const termsText = normalizeText(terms.window.document.body.textContent ?? '');
    const [
      appConfig,
      proRoomConfig,
      signalingConfig,
      remoteShareConfig,
      developerConfig,
      facadeConfig,
    ] = await Promise.all(
      [
        'cloudflare/wrangler.app.toml',
        'cloudflare/wrangler.pro-room.toml',
        'cloudflare/wrangler.signaling.toml',
        'cloudflare/wrangler.remote-share.toml',
        'cloudflare/wrangler.developer-api.toml',
        'cloudflare/wrangler.developer-api-facade.toml',
      ].map((path) => readFile(path, 'utf8')),
    );

    expect(privacyText).toContain('Effective date: December 27, 2026');
    expect(termsText).toContain('Effective date: December 26, 2026');
    expect(faqText).toContain('Last updated: December 27, 2026');
    expect(faqText).toContain('New PRO rooms start without an entry password');
    expect(faqText).not.toContain('An active PRO room always requires');
    expect(termsText).toContain('A room without an entry password can be joined');

    for (const phrase of [
      'Cloudflare D1 databases',
      'Durable Objects',
      'Workers KV',
      'temporary ordinary-room remote-share objects',
      'Secure, HttpOnly, SameSite=Lax',
      'Secure, HttpOnly, SameSite=Strict',
      'localStorage',
      'sessionStorage',
      'CacheStorage',
      'Credential-free custom Cloudflare Worker logs',
      'Bounded PRO diagnostics may include the six-digit room code',
      'Automatic invocation logs that include request URLs',
      'automatic Worker traces are disabled for all six Worker deployments',
      'selected standalone production pages',
      'no query string or fragment',
      'referrer exposes neither a query nor a six-digit room route',
      'main MUSIXQUARE single-page app does not load Web Analytics',
      'up to 400 days',
      'signaling connection opens',
      'paid-provider API access',
      'keyed digest of each one-time voucher code rather than the plaintext code',
      'grant audit and account-deletion fences are append-only',
      'Google Sans from Google Fonts',
      'does not request your location',
      'Closing the screensaver stops its updates',
    ]) {
      expect(privacyText).toContain(phrase);
    }
    expect(privacyText).not.toContain('Open-Meteo');
    for (const phrase of [
      'information about the current track, such as its title and artist',
      'On any device, opening the window for adding a YouTube video loads the YouTube player code',
      'On iPhone and iPad, the app loads the YouTube player in advance',
      'YouTube may use cookies or similar browser storage',
      'grant-audit, and ownership-transfer rows',
      'The app has no control that deletes a PRO room itself',
    ]) {
      expect(privacyText).toContain(phrase);
    }
    expect(privacyText).not.toContain('shows only a clock');
    expect(termsText).toContain('Google OpenID Connect');
    expect(termsText).toContain('Google Gemini API');
    expect(termsText).toContain('Cloudflare Privacy Policy');

    for (const phrase of [
      'sessions joined, seconds listened, and tracks played',
      'administrator with the Manage media permission',
      'one-time voucher from an operator-run campaign',
      'when remote delivery is selected',
      'PRO rooms can prefetch',
      'not integrated with MUSIXQUARE',
    ]) {
      expect(faqText).toContain(phrase);
    }
    // The FAQ uses the names the app shows and the limits the runtime enforces.
    for (const phrase of [
      'Center, Left, Right, or Bass',
      'room password in the Connect tab and choose its 8 digits',
      'Only the room owner and administrators can use it',
      'Only the host of a standard room or the owner of a PRO room can share system audio',
      'when nine or more devices besides the host are on the same network',
      'within about two minutes after its host leaves',
      `add up to ${botTrackLimit} YouTube tracks per request`,
      `remove up to ${botRemoveLimit} tracks per request`,
    ]) {
      expect(faqText).toContain(phrase);
    }
    expect(faqText).not.toMatch(
      /ordinary[- ]room|standard-room operator|authorized publisher|\bPINs?\b/iu,
    );
    expect(faqText).not.toContain('Standard rooms generate a password');
    // A direct share on one network is unlimited in both room kinds.
    for (const [text, standardRooms] of [
      [faqText, 'standard'],
      [privacyText, 'ordinary'],
      [termsText, 'ordinary'],
    ] as const) {
      expect(text).toContain('sharing is limited to two hours');
      expect(text).toContain(`there is no time limit, in ${standardRooms} and PRO rooms`);
      expect(text).not.toContain('PRO LAN-direct');
    }
    expect(endpointsSource).toContain('stun:stun.l.google.com');
    expect(privacyText).toContain('public STUN servers run by Google and Cloudflare');
    expect(faqText).not.toContain('Only the host can add local files');
    expect(faqText).not.toContain('Remote preload is not supported');
    expect(faqText).not.toContain('not supported because of their service policies');

    // The FAQ says that the Manage media permission is what lets an administrator
    // of a room add local audio.
    for (const allowed of [true, false]) {
      const capabilities = standardRoomCapabilities({
        ...STANDARD_ROOM_FULL_PERMISSIONS,
        'media.add': allowed,
      });
      for (const capability of ['media.add', 'queue.mutate', 'asset.upload'] as const) {
        expect(capabilities.includes(capability), `${capability} ${allowed}`).toBe(allowed);
      }
    }
    expect(preloadSource).toContain('preloadRemoteFileIfNeeded');
    expect(preloadSource).toContain('preloadProRoomPlaylistFile');
    expect(preloadSource).toContain('const PRO_ROOM_FILE_PRELOAD_ENABLED = true;');
    expect(accountAuthSource).toContain('HttpOnly; Secure; SameSite=Lax');
    expect(proRoomSource).toContain('const SESSION_TTL_SECONDS = 30 * 24 * 60 * 60;');
    expect(proRoomSource).toContain('const OWNER_COOKIE_MAX_AGE_SECONDS = 400 * 24 * 60 * 60;');
    expect(proRoomSource).toContain('HttpOnly; Secure; SameSite=Strict');
    expect(appConfig).toContain('binding = "SORO_IMAGE_BUCKET"');
    expect(appConfig).toContain('binding = "SORO_RSS_BACKUP"');
    expect(appConfig).toContain('database_name = "musixquare-auth"');
    expect(appConfig).toContain('database_name = "musixquare-admin-metrics"');
    expect(appConfig).toContain('database_name = "musixquare-developer-api"');
    expect(proRoomConfig).toContain('binding = "PRO_MEDIA_BUCKET"');
    expect(remoteShareConfig).toContain('binding = "REMOTE_SHARE_BUCKET"');
    expect(remoteShareConfig).toContain('class_name = "RemoteShareQuota"');
    // The FAQ and the notices of a reached limit say that it ends within an hour.
    const remoteShareLimit = (name: string): number =>
      Number(remoteShareConfig.match(new RegExp(`^${name} = "(\\d+)"$`, 'mu'))?.[1]);
    expect(remoteShareLimit('RATE_LIMIT_WINDOW_SECONDS')).toBe(3600);
    expect(remoteShareLimit('OBJECT_TTL_SECONDS')).toBe(3600);
    expect(faqText).toContain(
      `are limited to ${remoteShareLimit('ROOM_STORAGE_QUOTA_BYTES') / 1024 ** 3} GB per room within an hour`,
    );
    expect(faqText).toContain(
      `A room can upload ${remoteShareLimit('ROOM_UPLOADS_PER_WINDOW')} files and one network can upload ${remoteShareLimit('IP_UPLOADS_PER_WINDOW')} files per hour`,
    );
    expect(signalingConfig).toContain('class_name = "MusixquareRoom"');
    for (const config of [
      appConfig,
      proRoomConfig,
      signalingConfig,
      remoteShareConfig,
      developerConfig,
      facadeConfig,
    ]) {
      expect(config).toMatch(/\[observability\]\s+enabled = true/u);
      const logs = config.match(/\[observability\.logs\]([^[]+)/u)?.[1];
      expect(logs).toMatch(/enabled = true/u);
      expect(logs).toMatch(/invocation_logs = false/u);
      expect(logs).toMatch(/^head_sampling_rate = 1$/mu);
      expect(config).toMatch(/\[observability\.traces\]\s+enabled = false/u);
    }
    expect(privacyText).toContain('The logs of all six Workers use full configured sampling.');
  });

  it('keeps the public legal-page language, canonical links, contacts, and external links safe', async () => {
    const pages = await Promise.all([
      readDocument(PRIVACY_PATH, 'https://musixquare.com/privacy'),
      readDocument(TERMS_PATH, 'https://musixquare.com/terms'),
      readDocument(FAQ_PATH, 'https://musixquare.com/faq'),
    ]);
    const expectedUrls = [
      'https://musixquare.com/privacy',
      'https://musixquare.com/terms',
      'https://musixquare.com/faq',
    ];

    pages.forEach((page, index) => {
      const { document } = page.window;
      expect(document.documentElement.lang).toBe('en');
      expect(document.querySelector('link[rel="canonical"]')?.getAttribute('href')).toBe(
        expectedUrls[index],
      );
      expect(document.querySelector('meta[property="og:url"]')?.getAttribute('content')).toBe(
        expectedUrls[index],
      );

      const contact = document.querySelector<HTMLAnchorElement>(
        'a[href="mailto:contact@musixquare.com"]',
      );
      expect(contact?.textContent?.trim()).toBe('contact@musixquare.com');

      for (const link of document.querySelectorAll<HTMLAnchorElement>('a[target="_blank"]')) {
        const rel = new Set((link.getAttribute('rel') ?? '').split(/\s+/u).filter(Boolean));
        expect(rel.has('noopener')).toBe(true);
        expect(rel.has('noreferrer')).toBe(true);
      }
    });

    const privacyLinks = new Set(
      Array.from(pages[0].window.document.querySelectorAll<HTMLAnchorElement>('a[href]')).map(
        (link) => link.href,
      ),
    );
    for (const href of [
      'https://www.cloudflare.com/privacypolicy/',
      'https://www.youtube.com/t/terms',
      'https://policies.google.com/privacy',
      'https://security.google.com/settings/security/permissions',
      'https://ai.google.dev/gemini-api/terms',
    ]) {
      expect(privacyLinks.has(href)).toBe(true);
    }
  });

  it('preserves the public errors deep link without changing privacy or terms', async () => {
    const [developers, privacy, terms] = await Promise.all([
      readDocument(DEVELOPER_DOC_PATH, 'https://musixquare.com/developers'),
      readDocument(PRIVACY_PATH, 'https://musixquare.com/privacy'),
      readDocument(TERMS_PATH, 'https://musixquare.com/terms'),
    ]);

    expect(
      developers.window.document.querySelector('details#errors.policy-accordion'),
    ).not.toBeNull();
    for (const document of [privacy.window.document, terms.window.document]) {
      expect(document.querySelector('.policy-accordion')).toBeNull();
      expect(document.querySelector('script[src="/policy-accordion.js"]')).toBeNull();
    }
  });

  it('opens a hash target, preserves other open sections, and keeps the URL shareable', async () => {
    const dom = await readDocument(DEVELOPER_DOC_PATH, 'https://musixquare.com/developers#errors');
    const scrollIntoView = vi.fn();
    dom.window.HTMLElement.prototype.scrollIntoView = scrollIntoView;
    dom.window.eval(await policyAccordionRuntime());

    const overview = dom.window.document.querySelector<HTMLDetailsElement>('#overview');
    const errors = dom.window.document.querySelector<HTMLDetailsElement>('#errors');
    expect(overview?.open).toBe(true);
    expect(errors?.open).toBe(true);

    const authentication = dom.window.document.querySelector<HTMLDetailsElement>('#authentication');
    expect(authentication).not.toBeNull();
    if (!authentication || !errors) throw new Error('Expected policy accordions');

    authentication.open = true;
    authentication.dispatchEvent(new dom.window.Event('toggle'));
    expect(dom.window.location.hash).toBe('#authentication');
    // Phone browsers share and bookmark the canonical link, not the address.
    const canonical = dom.window.document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    expect(canonical?.href).toBe('https://musixquare.com/developers#authentication');
    expect(errors.open).toBe(true);

    authentication.open = false;
    authentication.dispatchEvent(new dom.window.Event('toggle'));
    expect(dom.window.location.hash).toBe('');
    expect(canonical?.href).toBe('https://musixquare.com/developers');
  });

  it('brings the title of a section closed from deep inside its text back into view', async () => {
    const dom = await readDocument(FAQ_PATH, 'https://musixquare.com/faq');
    try {
      const frames: Array<() => void> = [];
      dom.window.requestAnimationFrame = ((run: () => void) => frames.push(run)) as never;
      const scrolled: unknown[] = [];
      dom.window.HTMLElement.prototype.scrollIntoView = function (this: HTMLElement) {
        scrolled.push(this);
      };
      dom.window.eval(await policyAccordionRuntime());
      const accordion = dom.window.document.querySelector<HTMLDetailsElement>('.policy-accordion')!;
      const summary = accordion.querySelector('summary')!;
      const press = (open: boolean, top: number): void => {
        summary.getBoundingClientRect = () => ({ top }) as DOMRect;
        summary.dispatchEvent(new dom.window.Event('click'));
        accordion.open = open;
        frames.splice(0).forEach((run) => run());
      };

      press(false, 12);
      expect(scrolled, 'a title in view stays where it is').toEqual([]);
      press(true, -1130);
      expect(scrolled, 'opening moves nothing').toEqual([]);
      press(false, -1130);
      expect(scrolled).toEqual([accordion]);
    } finally {
      dom.window.close();
    }
  });

  it('prints every section and leaves the page as it was', async () => {
    const css = await readFile(STYLE_PATH, 'utf8');
    expect(css.slice(css.indexOf('@media print'))).toMatch(
      /\.policy-accordion:not\(\[open\]\)::details-content\s*\{[^}]*content-visibility:\s*visible;/u,
    );
    // The question list stays a grid with its gap. Its rule needs more weight
    // than the one that shows everything else in a closed section as a block.
    expect(css.slice(css.indexOf('@media print'))).toMatch(
      /\.policy-doc > \.policy-accordion:not\(\[open\]\) > dl\s*\{\s*display:\s*grid !important;/u,
    );
    // Neither a title nor a question is left alone at the foot of a sheet.
    expect(css.slice(css.indexOf('@media print'))).toMatch(
      /\.policy-accordion__summary,\s*\.policy-doc dt\s*\{\s*break-after:\s*avoid;/u,
    );

    const code = await policyAccordionRuntime();
    for (const supported of [true, false]) {
      const dom = await readDocument(FAQ_PATH, 'https://musixquare.com/faq');
      try {
        Object.defineProperty(dom.window, 'CSS', { value: { supports: () => supported } });
        dom.window.eval(code);
        const accordions = [
          ...dom.window.document.querySelectorAll<HTMLDetailsElement>('.policy-accordion'),
        ];
        const openBefore = accordions.map((accordion) => accordion.open);
        expect(openBefore).toContain(false);

        dom.window.dispatchEvent(new dom.window.Event('beforeprint'));
        expect(accordions.map((accordion) => accordion.open)).toEqual(
          supported ? openBefore : openBefore.map(() => true),
        );
        for (const [index, accordion] of accordions.entries()) {
          if (accordion.open !== openBefore[index]) {
            accordion.dispatchEvent(new dom.window.Event('toggle'));
          }
        }
        expect(dom.window.location.hash).toBe('');

        dom.window.dispatchEvent(new dom.window.Event('afterprint'));
        expect(accordions.map((accordion) => accordion.open)).toEqual(openBefore);
      } finally {
        dom.window.close();
      }
    }
  });

  it('keeps sticky, focus, reduced-motion, and print behavior scoped to accordions', async () => {
    const css = await readFile(STYLE_PATH, 'utf8');

    expect(css).toContain('.policy-accordion[open] > .policy-accordion__summary');
    expect(css).toContain('position: sticky;');
    expect(css).toContain('top: env(safe-area-inset-top, 0px);');
    expect(css).toContain('.policy-accordion__summary:focus-visible');
    expect(css).toContain('@media (prefers-reduced-motion: reduce)');
    expect(css).toContain('@media print');
    expect(css).toContain('.policy-accordion:not([open]) > :not(.policy-accordion__summary)');
  });

  it('prints dark on white, like the other pages', async () => {
    const paper = async (path: string) => {
      const css = await readFile(path, 'utf8');
      const root = css.slice(css.indexOf('@media print')).match(/:root\s*\{([^}]*)\}/u)?.[1] ?? '';
      return Object.fromEntries(
        [...root.matchAll(/(--(?:bg|divider|text-main|text-sub|text-muted)):\s*([^;]+);/gu)].map(
          (match) => [match[1], match[2]],
        ),
      );
    };
    const documentPaper = await paper(STYLE_PATH);
    expect(Object.keys(documentPaper)).toHaveLength(5);
    expect(documentPaper).toEqual(await paper('public/editorial-base.css'));
  });

  it('emphasizes only open headings and removes the introductory divider', async () => {
    const css = await readFile(STYLE_PATH, 'utf8');

    expect(css).toContain('.policy-shell:has(> .policy-doc > .policy-accordion) > .policy-hero');
    expect(css).toContain('.policy-doc > .policy-accordion:first-child');
    expect(css).toMatch(
      /\.policy-accordion__summary h2\s*\{[^}]*color: var\(--text-sub\);[^}]*font-weight: 500;/s,
    );
    expect(css).toMatch(
      /\.policy-accordion\[open\] > \.policy-accordion__summary h2\s*\{[^}]*color: var\(--text-main\);[^}]*font-weight: 700;/s,
    );
  });
});
