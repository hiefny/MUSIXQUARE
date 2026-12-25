#!/usr/bin/env node

import { pathToFileURL } from 'node:url';
import { JSDOM } from 'jsdom';
import {
  APP_BUILD_FLOOR_CLIENT_PATH,
  parseAppBuild,
} from '../cloudflare/app-build-floor-contract.ts';
import { LANGUAGE_OPTIONS } from '../src/i18n/locales.ts';
import {
  APP_GENERATION_POLL_MS,
  REQUIRED_CONSECUTIVE_GENERATION_READS,
} from './live-app-generation-smoke.mts';
import { readServiceWorkerAppBuild } from './live-smoke-app-build.mts';
import { readReleaseIdentity } from './release-identity.mts';

const AUTH_SESSION_URL = 'https://musixquare.com/api/auth/session';
const SECURITY_CONFIG_URL = 'https://musixquare.com/api/security-config';
const PAID_BOUNDARY_URL = 'https://musixquare.com/api/get-turn-config';
const UNKNOWN_HTML_ROUTE_URL = 'https://musixquare.com/__mxqr_live_smoke__/missing-html-route';
const APP_BUILD_FLOOR_CLIENT_READ_URL = `https://musixquare.com${APP_BUILD_FLOOR_CLIENT_PATH}`;
const APP_BUILD_FLOOR_CLIENT_READ_MAX_BYTES = 4 * 1024;
// The Apps-in-Toss build is retired. Its two former app-scoped origins and an
// unrelated mini-app origin must all be refused.
export const REJECTED_TOSS_ORIGINS = Object.freeze([
  'https://musixquare.apps.tossmini.com',
  'https://musixquare.private-apps.tossmini.com',
  'https://unrelated.apps.tossmini.com',
]);
export const APP_PUBLIC_BOUNDARY_TIMEOUT_MS = 10_000;
const APP_PUBLIC_BOUNDARY_RETRY_DELAY_MS = 2_000;
// Leaves the five-minute release step room for one last set of probes.
export const RELEASED_APP_TIMEOUT_MS = 180_000;
const MUSIXQUARE_COOKIE_RE = /(?:^|[,\r\n]\s*)(?:__Host|__Secure)-mxqr_[^=;,]*=/;

export interface AnonymousAccountSessionBoundaryRead {
  status: number;
  cacheControl: string;
  setCookie: string | null;
  payload: unknown;
}

export interface AnonymousAccountSessionBoundaryResult {
  configured: true;
  anonymousSessionRejected: true;
}

export interface ProductionCapabilityBoundaryRead {
  configStatus: number;
  config: unknown;
  paidStatus: number;
  paid: unknown;
}

export interface ProductionCapabilityBoundaryResult {
  capabilityRequired: true;
  anonymousPaidApiRejected: true;
}

export interface ProductionOriginBoundaryRead {
  status: number;
  allowOrigin: string | null;
}

export interface ProductionOriginBoundaryResult {
  tossOriginsRejected: true;
}

export interface LocalizedSeoBoundaryRead {
  path: string;
  status: number;
  cacheControl: string;
  lang: string;
  title: string;
  canonical: string;
  description: string;
  openGraphUrl: string;
  alternateCount: number;
  xDefault: string;
}

export interface LocalizedSeoBoundaryResult {
  localizedSeoReady: true;
  pages: number;
}

export interface UnknownHtmlRouteBoundaryRead {
  method: 'GET' | 'HEAD';
  status: number;
  contentType: string;
  cacheControl: string;
  robotsTag: string;
  body: string;
}

export interface UnknownHtmlRouteBoundaryResult {
  unknownHtmlRoutesRejected: true;
}

export interface AppBuildFloorClientReadBoundaryRead {
  /** The build the live App serves (its service worker), null when unreadable. */
  liveAppBuild: number | null;
  status: number;
  cacheControl: string;
  setCookie: string | null;
  body: string;
}

export interface AppBuildFloorClientReadBoundaryResult {
  clientFloorRead: 'verified' | 'absent-on-older-app';
  /** True when the live App is this checkout's release: right after its App deploy. */
  strict: boolean;
  effectiveMinAppBuild: number | null;
}

const LOCALIZED_SEO_EXPECTATIONS = [
  { path: '/', lang: 'en', title: 'MUSIXQUARE', canonical: 'https://musixquare.com/', page: 'app' },
  {
    path: '/en/',
    lang: 'en',
    title: 'MUSIXQUARE',
    canonical: 'https://musixquare.com/',
    page: 'app',
  },
  {
    path: '/ko/',
    lang: 'ko',
    title: 'MUSIXQUARE 뮤직스퀘어',
    canonical: 'https://musixquare.com/ko/',
    page: 'app',
  },
  {
    path: '/ja/',
    lang: 'ja',
    title: 'MUSIXQUARE ミュージックスクエア',
    canonical: 'https://musixquare.com/ja/',
    page: 'app',
  },
  {
    path: '/zh-hans/about',
    lang: 'zh-Hans',
    title: '关于 MUSIXQUARE',
    canonical: 'https://musixquare.com/zh-hans/about',
    page: 'about',
  },
  {
    path: '/pt-br/about',
    lang: 'pt-BR',
    title: 'Sobre o MUSIXQUARE',
    canonical: 'https://musixquare.com/pt-br/about',
    page: 'about',
  },
  {
    path: '/th/about',
    lang: 'th',
    title: 'เกี่ยวกับ MUSIXQUARE',
    canonical: 'https://musixquare.com/th/about',
    page: 'about',
  },
] as const;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

// Only transport errors have a retry budget. In particular, a generic fetch
// TypeError can also mean a bad request option, redirect or certificate.
const RETRYABLE_TRANSPORT_CODES = new Set([
  'EAI_AGAIN',
  'ECONNRESET',
  'ECONNREFUSED',
  'EHOSTUNREACH',
  'ENETUNREACH',
  'EPIPE',
  'ETIMEDOUT',
  'UND_ERR_CONNECT_TIMEOUT',
  'UND_ERR_HEADERS_TIMEOUT',
  'UND_ERR_BODY_TIMEOUT',
  'UND_ERR_SOCKET',
]);

function describeTransport(error: unknown, signal: AbortSignal) {
  const name = error instanceof Error || error instanceof DOMException ? error.name : '';
  const cause = isRecord(error) && isRecord(error.cause) ? error.cause : error;
  const rawCode = isRecord(cause) ? cause.code : undefined;
  const known = typeof rawCode === 'string' && RETRYABLE_TRANSPORT_CODES.has(rawCode);
  const timeout = name === 'TimeoutError' || (name === 'AbortError' && signal.aborted);
  return {
    retryable: timeout || (known && name !== 'AbortError'),
    name: ['TimeoutError', 'AbortError', 'TypeError', 'Error'].includes(name) ? name : 'unknown',
    code: known ? rawCode : timeout ? 'TIMEOUT' : 'unknown',
  };
}

interface PublicProbe {
  method?: 'GET' | 'HEAD';
  accept?: string;
  origin?: string;
  acceptsHeaders: (response: Response) => boolean;
}

// Each GET/HEAD owns its own attempt and deadline, including the body read.
// Reject visible contract violations before a stalled body could hide them.
// The build-floor check already owns its separate, paired read and retry.
async function readPublicProbe(
  url: string,
  { method = 'GET', accept = 'application/json', origin, acceptsHeaders }: PublicProbe,
): Promise<{ response: Response; text: string }> {
  const label =
    `method=${method} path=${new URL(url).pathname}` +
    (origin ? ` originProbe=${REJECTED_TOSS_ORIGINS.indexOf(origin) + 1}` : '');
  for (let attempt = 1; ; attempt++) {
    const start = performance.now();
    const signal = AbortSignal.timeout(APP_PUBLIC_BOUNDARY_TIMEOUT_MS);
    let response: Response | undefined;
    const diagnostic = (phase: string) => {
      const ray = response?.headers.get('cf-ray') ?? '';
      return (
        `[app-public-boundary] ${label} attempt=${attempt} phase=${phase}` +
        ` elapsedMs=${Math.round(performance.now() - start)} status=${response?.status ?? 'none'}` +
        ` ray=${/^[0-9a-f]{16}(?:-[A-Z]{3,4})?$/.test(ray) ? ray : 'none'}`
      );
    };
    try {
      response = await fetch(url, {
        method,
        cache: 'no-store',
        headers: origin ? { Accept: accept, Origin: origin } : { Accept: accept },
        signal,
      });
      if (acceptsHeaders(response)) {
        // Origin probes need only status and CORS headers.
        if (origin) await response.body?.cancel().catch(() => undefined);
        const text = origin ? '' : await response.text();
        if (attempt > 1) console.warn(diagnostic('received'));
        return { response, text };
      }
    } catch (error) {
      const failure = describeTransport(error, signal);
      const detail =
        diagnostic(response ? 'body' : 'fetch') + ` name=${failure.name} code=${failure.code}`;
      if (!failure.retryable || attempt !== 1) throw new Error(detail);
      console.warn(`${detail} retryInMs=${APP_PUBLIC_BOUNDARY_RETRY_DELAY_MS}`);
      await new Promise((resolve) => setTimeout(resolve, APP_PUBLIC_BOUNDARY_RETRY_DELAY_MS));
      continue;
    }
    await response.body?.cancel().catch(() => undefined);
    throw new Error(`${diagnostic('headers')} unexpected HTTP status or headers`);
  }
}

function validSeoCache(kind: 'app' | 'about', cacheControl: string): boolean {
  return cacheControl.toLowerCase().includes(kind === 'app' ? 'no-store' : 's-maxage=86400');
}

type UnknownRouteHeaders = Pick<
  UnknownHtmlRouteBoundaryRead,
  'status' | 'contentType' | 'cacheControl' | 'robotsTag'
>;

function unknownRouteHeaders(response: Response): UnknownRouteHeaders {
  return {
    status: response.status,
    contentType: response.headers.get('Content-Type') || '',
    cacheControl: response.headers.get('Cache-Control') || '',
    robotsTag: response.headers.get('X-Robots-Tag') || '',
  };
}

function validUnknownRouteHeaders(headers: UnknownRouteHeaders): boolean {
  return (
    headers.status === 404 &&
    headers.contentType.toLowerCase().includes('text/html') &&
    headers.cacheControl.toLowerCase().includes('no-store') &&
    headers.robotsTag.toLowerCase() === 'noindex, nofollow'
  );
}

async function readAnonymousSession(): Promise<AnonymousAccountSessionBoundaryRead> {
  const { response, text } = await readPublicProbe(AUTH_SESSION_URL, {
    acceptsHeaders: ({ status, headers }) =>
      status === 200 &&
      (headers.get('Cache-Control') ?? '').toLowerCase().includes('no-store') &&
      !MUSIXQUARE_COOKIE_RE.test(headers.get('Set-Cookie') ?? ''),
  });
  const payload = parseJsonBody(text);
  if (!payload) throw new Error('Anonymous account session boundary returned invalid JSON');
  return {
    status: response.status,
    cacheControl: response.headers.get('Cache-Control') || '',
    setCookie: response.headers.get('Set-Cookie'),
    payload: payload.value,
  };
}

async function readCapabilityBoundary(): Promise<ProductionCapabilityBoundaryRead> {
  const [config, paid] = await Promise.all([
    readPublicProbe(SECURITY_CONFIG_URL, { acceptsHeaders: ({ status }) => status === 200 }),
    readPublicProbe(PAID_BOUNDARY_URL, { acceptsHeaders: ({ status }) => status === 401 }),
  ]);
  const settings = parseJsonBody(config.text);
  const rejection = parseJsonBody(paid.text);
  if (!settings || !rejection) {
    throw new Error(
      `Production capability boundary returned invalid JSON for ${settings ? 'get-turn-config' : 'security-config'}`,
    );
  }
  return {
    configStatus: config.response.status,
    config: settings.value,
    paidStatus: paid.response.status,
    paid: rejection.value,
  };
}

async function readOriginBoundary(origin: string): Promise<ProductionOriginBoundaryRead> {
  const { response } = await readPublicProbe(PAID_BOUNDARY_URL, {
    origin,
    acceptsHeaders: ({ status }) => status === 401 || status === 403,
  });
  return {
    status: response.status,
    allowOrigin: response.headers.get('Access-Control-Allow-Origin'),
  };
}

async function readLocalizedSeoBoundary(): Promise<LocalizedSeoBoundaryRead[]> {
  return Promise.all(
    LOCALIZED_SEO_EXPECTATIONS.map(async ({ path, page }) => {
      const { response, text: html } = await readPublicProbe(`https://musixquare.com${path}`, {
        accept: 'text/html',
        acceptsHeaders: ({ status, headers }) =>
          status === 200 && validSeoCache(page, headers.get('Cache-Control') ?? ''),
      });

      const dom = new JSDOM(html);
      const document = dom.window.document;
      const result = {
        path,
        status: response.status,
        cacheControl: response.headers.get('Cache-Control') || '',
        lang: document.documentElement.lang,
        title: document.title,
        canonical: document.querySelector<HTMLLinkElement>('link[rel="canonical"]')?.href || '',
        description:
          document.querySelector<HTMLMetaElement>('meta[name="description"]')?.content || '',
        openGraphUrl:
          document.querySelector<HTMLMetaElement>('meta[property="og:url"]')?.content || '',
        alternateCount: document.querySelectorAll('link[rel="alternate"][hreflang]').length,
        xDefault: document.querySelector<HTMLLinkElement>('link[hreflang="x-default"]')?.href || '',
      };
      dom.window.close();
      return result;
    }),
  );
}

async function readUnknownHtmlRouteBoundary(): Promise<UnknownHtmlRouteBoundaryRead[]> {
  return Promise.all(
    (['GET', 'HEAD'] as const).map(async (method) => {
      const { response, text: body } = await readPublicProbe(UNKNOWN_HTML_ROUTE_URL, {
        method,
        accept: 'text/html,application/xhtml+xml',
        acceptsHeaders: (received) => validUnknownRouteHeaders(unknownRouteHeaders(received)),
      });
      return { method, ...unknownRouteHeaders(response), body };
    }),
  );
}

async function readAppBuildFloorClientReadBoundary(): Promise<AppBuildFloorClientReadBoundaryRead> {
  const liveAppBuild = await readServiceWorkerAppBuild();
  let response: Response;
  let body: string;
  try {
    response = await fetch(APP_BUILD_FLOOR_CLIENT_READ_URL, {
      cache: 'no-store',
      credentials: 'omit',
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(APP_PUBLIC_BOUNDARY_TIMEOUT_MS),
    });
    const bytes = new Uint8Array(await response.arrayBuffer());
    body =
      bytes.byteLength > APP_BUILD_FLOOR_CLIENT_READ_MAX_BYTES
        ? ''
        : new TextDecoder().decode(bytes);
  } catch {
    throw new Error('App build floor client read request failed');
  }
  return {
    liveAppBuild,
    status: response.status,
    cacheControl: response.headers.get('Cache-Control') || '',
    setCookie: response.headers.get('Set-Cookie'),
    body,
  };
}

async function readClientFloorOnceMore(
  read: () => Promise<AppBuildFloorClientReadBoundaryRead>,
  wait: (milliseconds: number) => Promise<unknown>,
  log: (line: string) => void,
): Promise<AppBuildFloorClientReadBoundaryRead> {
  let failure: string;
  try {
    const first = await read();
    if (first.liveAppBuild !== null && first.status < 500) return first;
    failure = first.liveAppBuild === null ? 'an unreadable live App build' : `HTTP ${first.status}`;
  } catch (error) {
    failure = error instanceof Error ? error.message : String(error);
  }
  log(`[app-public-boundary] App build floor client read got ${failure}; reading once more`);
  await wait(APP_PUBLIC_BOUNDARY_RETRY_DELAY_MS);
  return read();
}

function parseJsonBody(body: string): { value: unknown } | null {
  try {
    return { value: JSON.parse(body) as unknown };
  } catch {
    return null;
  }
}

/**
 * The page's start and resume floor read (`APP_BUILD_FLOOR_CLIENT_PATH`).
 * Strict when the live App is this checkout's release, which the release's own
 * run requires (`verifyReleasedAppBoundary`): then anything but exactly
 * `{"effectiveMinAppBuild":N}` with `no-store` fails the release before its
 * commit marker, because a broken read silently disables the check. Against
 * an older App (a manual run after a rollback) a 404 or non-JSON answer is the
 * App without the read and passes; a JSON 200 must still have the exact shape.
 * A failed request, a 5xx or an unreadable live App build is read once more
 * after a short wait, so one brief edge error does not roll the release back.
 */
export async function verifyAppBuildFloorClientReadBoundary({
  read = readAppBuildFloorClientReadBoundary,
  releaseBuild = () => readReleaseIdentity().serviceWorkerCacheEpoch,
  log = console.log,
  wait = (milliseconds: number) => new Promise((resolve) => setTimeout(resolve, milliseconds)),
}: {
  read?: () => Promise<AppBuildFloorClientReadBoundaryRead>;
  releaseBuild?: () => number;
  log?: (line: string) => void;
  wait?: (milliseconds: number) => Promise<unknown>;
} = {}): Promise<AppBuildFloorClientReadBoundaryResult> {
  const result = await readClientFloorOnceMore(read, wait, log);
  if (result.liveAppBuild === null) {
    throw new Error(
      'App build floor client read cannot be judged: the live App build is unreadable',
    );
  }
  const strict = result.liveAppBuild === releaseBuild();
  const parsed = result.status === 200 ? parseJsonBody(result.body) : null;
  if (!strict && (result.status === 404 || (result.status === 200 && parsed === null))) {
    log(
      `[app-public-boundary] App without the client floor read (live App build ${result.liveAppBuild})`,
    );
    return { clientFloorRead: 'absent-on-older-app', strict, effectiveMinAppBuild: null };
  }
  const payload = parsed?.value;
  const keys = isRecord(payload) ? Object.keys(payload) : [];
  const effectiveMinAppBuild =
    isRecord(payload) && typeof payload.effectiveMinAppBuild === 'number'
      ? parseAppBuild(payload.effectiveMinAppBuild)
      : null;
  if (
    result.status !== 200 ||
    keys.length !== 1 ||
    keys[0] !== 'effectiveMinAppBuild' ||
    effectiveMinAppBuild === null
  ) {
    throw new Error(
      `App build floor client read returned an invalid answer (HTTP ${result.status})`,
    );
  }
  if (effectiveMinAppBuild > result.liveAppBuild) {
    throw new Error(
      `App build floor client read asks for build ${effectiveMinAppBuild} above the live App build ${result.liveAppBuild}`,
    );
  }
  if (!result.cacheControl.toLowerCase().includes('no-store')) {
    throw new Error('App build floor client read is not no-store');
  }
  if (MUSIXQUARE_COOKIE_RE.test(String(result.setCookie || ''))) {
    throw new Error('App build floor client read unexpectedly issued a MUSIXQUARE cookie');
  }
  return { clientFloorRead: 'verified', strict, effectiveMinAppBuild };
}

export async function verifyAnonymousAccountSessionBoundary({
  read = readAnonymousSession,
}: {
  read?: () => Promise<AnonymousAccountSessionBoundaryRead>;
} = {}): Promise<AnonymousAccountSessionBoundaryResult> {
  const result: unknown = await read();
  if (!isRecord(result)) {
    throw new Error('Anonymous account session boundary returned an invalid projection');
  }
  const payload = result.payload;
  if (
    result.status !== 200 ||
    !isRecord(payload) ||
    payload.configured !== true ||
    payload.authenticated !== false ||
    payload.account !== null
  ) {
    throw new Error('Anonymous account session boundary returned an invalid projection');
  }
  if (
    !String(result.cacheControl || '')
      .toLowerCase()
      .includes('no-store')
  ) {
    throw new Error('Anonymous account session boundary is not no-store');
  }
  if (MUSIXQUARE_COOKIE_RE.test(String(result.setCookie || ''))) {
    throw new Error('Anonymous account session boundary unexpectedly issued a MUSIXQUARE cookie');
  }
  return {
    configured: true,
    anonymousSessionRejected: true,
  };
}

export async function verifyProductionCapabilityBoundary({
  read = readCapabilityBoundary,
}: {
  read?: () => Promise<ProductionCapabilityBoundaryRead>;
} = {}): Promise<ProductionCapabilityBoundaryResult> {
  const result: unknown = await read();
  if (!isRecord(result)) {
    throw new Error('Production App capability protection is disabled or unreadable');
  }
  const config = result.config;
  const paid = result.paid;
  if (result.configStatus !== 200 || !isRecord(config) || config.capabilityRequired !== true) {
    throw new Error('Production App capability protection is disabled or unreadable');
  }
  if (result.paidStatus !== 401 || !isRecord(paid) || paid.error !== 'CAPABILITY_REQUIRED') {
    throw new Error('Anonymous paid API request was not rejected by the capability boundary');
  }
  return { capabilityRequired: true, anonymousPaidApiRejected: true };
}

export async function verifyProductionOriginBoundary({
  read = readOriginBoundary,
}: {
  read?: (origin: string) => Promise<ProductionOriginBoundaryRead>;
} = {}): Promise<ProductionOriginBoundaryResult> {
  for (const origin of REJECTED_TOSS_ORIGINS) {
    const result: unknown = await read(origin);
    if (
      !isRecord(result) ||
      (result.status !== 401 && result.status !== 403) ||
      result.allowOrigin === origin ||
      result.allowOrigin === '*'
    ) {
      throw new Error(`Production App still trusts the Toss origin ${origin}`);
    }
  }
  return { tossOriginsRejected: true };
}

export async function verifyLocalizedSeoBoundary({
  read = readLocalizedSeoBoundary,
}: {
  read?: () => Promise<LocalizedSeoBoundaryRead[]>;
} = {}): Promise<LocalizedSeoBoundaryResult> {
  const pages = await read();
  if (pages.length !== LOCALIZED_SEO_EXPECTATIONS.length) {
    throw new Error('Localized SEO boundary returned an incomplete page matrix');
  }

  for (const expectation of LOCALIZED_SEO_EXPECTATIONS) {
    const page = pages.find(({ path }) => path === expectation.path);
    const expectedXDefault =
      expectation.page === 'app' ? 'https://musixquare.com/' : 'https://musixquare.com/about';
    const cacheControl = String(page?.cacheControl || '');
    if (
      !page ||
      page.status !== 200 ||
      page.lang !== expectation.lang ||
      page.title !== expectation.title ||
      page.canonical !== expectation.canonical ||
      page.openGraphUrl !== expectation.canonical ||
      page.description.trim().length === 0 ||
      page.alternateCount !== LANGUAGE_OPTIONS.length + 1 ||
      page.xDefault !== expectedXDefault ||
      !validSeoCache(expectation.page, cacheControl)
    ) {
      throw new Error(`Localized SEO boundary is invalid: ${expectation.path}`);
    }
  }

  return { localizedSeoReady: true, pages: pages.length };
}

export async function verifyUnknownHtmlRouteBoundary({
  read = readUnknownHtmlRouteBoundary,
}: {
  read?: () => Promise<UnknownHtmlRouteBoundaryRead[]>;
} = {}): Promise<UnknownHtmlRouteBoundaryResult> {
  const results = await read();
  const get = results.find(({ method }) => method === 'GET');
  const head = results.find(({ method }) => method === 'HEAD');
  if (
    results.length !== 2 ||
    !get ||
    !head ||
    !validUnknownRouteHeaders(get) ||
    !validUnknownRouteHeaders(head) ||
    !get.body.includes('Invalid URL.') ||
    !get.body.includes('aria-label="Go to MUSIXQUARE"') ||
    head.body !== ''
  ) {
    throw new Error('Unknown HTML routes do not preserve branded true 404 responses');
  }
  return { unknownHtmlRoutesRejected: true };
}

interface AppPublicBoundaryResult {
  appBuildFloorClientRead: AppBuildFloorClientReadBoundaryResult;
}

/**
 * The release's own run, right after its App deploy. An edge can still answer
 * with the previous build then, and the probes would judge that build instead.
 * So the probes start only after several reads in a row show this release, and
 * run again when the previous build answered during them. If this release does
 * not show within the budget, the smoke fails.
 */
export async function verifyReleasedAppBoundary<Result extends AppPublicBoundaryResult>({
  probe,
  readLiveAppBuild = () => readServiceWorkerAppBuild(),
  releaseBuild = () => readReleaseIdentity().serviceWorkerCacheEpoch,
  log = console.log,
  now = () => Date.now(),
  wait = (milliseconds: number) => new Promise((resolve) => setTimeout(resolve, milliseconds)),
}: {
  probe: () => Promise<Result>;
  readLiveAppBuild?: () => Promise<number | null>;
  releaseBuild?: () => number;
  log?: (line: string) => void;
  now?: () => number;
  wait?: (milliseconds: number) => Promise<unknown>;
}): Promise<Result> {
  const expected = releaseBuild();
  const deadline = now() + RELEASED_APP_TIMEOUT_MS;
  let consecutive = 0;
  for (;;) {
    const liveAppBuild = await readLiveAppBuild();
    consecutive = liveAppBuild === expected ? consecutive + 1 : 0;
    if (consecutive >= REQUIRED_CONSECUTIVE_GENERATION_READS) {
      const result = await probe();
      if (result.appBuildFloorClientRead.strict) return result;
      log('[app-public-boundary] another App build answered during the probes; probing again');
      consecutive = 0;
    } else if (consecutive === 0) {
      log(
        `[app-public-boundary] live App build ${liveAppBuild ?? 'unreadable'}, not yet ${expected}`,
      );
    }
    if (now() >= deadline) {
      throw new Error(
        `The live App did not settle on this release's build ${expected}: last read ${liveAppBuild ?? 'unreadable'}`,
      );
    }
    await wait(APP_GENERATION_POLL_MS);
  }
}

async function probePublicBoundary() {
  const [
    accountBoundary,
    capabilityBoundary,
    originBoundary,
    localizedSeoBoundary,
    unknownHtmlRouteBoundary,
    appBuildFloorClientRead,
  ] = await Promise.all([
    verifyAnonymousAccountSessionBoundary(),
    verifyProductionCapabilityBoundary(),
    verifyProductionOriginBoundary(),
    verifyLocalizedSeoBoundary(),
    verifyUnknownHtmlRouteBoundary(),
    verifyAppBuildFloorClientReadBoundary(),
  ]);
  return {
    accountBoundary,
    capabilityBoundary,
    originBoundary,
    localizedSeoBoundary,
    unknownHtmlRouteBoundary,
    appBuildFloorClientRead,
  };
}

/** `--released`: the live App must be this checkout's release (the release workflow). */
export async function main(args: readonly string[] = process.argv.slice(2)): Promise<void> {
  const result = args.includes('--released')
    ? await verifyReleasedAppBoundary({ probe: probePublicBoundary })
    : await probePublicBoundary();
  console.log(JSON.stringify({ ok: true, ...result }));
}

const entryPath = process.argv[1];
if (entryPath && import.meta.url === pathToFileURL(entryPath).href) {
  await main();
}
