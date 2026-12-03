#!/usr/bin/env node
/**
 * CI's 'Verify dependency registry signatures' step: `npm run
 * security:signatures` (`npm audit signatures`), tried up to three times. A
 * failed try is retried, after 10 s and then 20 s, only when npm stopped
 * before it reported any signature or attestation result, on one of two
 * kinds of fault:
 * - A network or registry-server fault: npm's one error code is a socket, DNS
 *   or timeout error (ECONNRESET, ETIMEDOUT, EAI_AGAIN, EIDLETIMEOUT and the
 *   like), HTTP 408, 429, 500, 502 to 504 or 520 to 524 (Cloudflare, which
 *   serves the registry, reports its origin's faults as 52x), or a
 *   FETCH_ERROR whose message names a network failure. The same command runs
 *   again. Main CI run 47080812500 failed this way on 2026-12-03: npm stopped
 *   with EIDLETIMEOUT ("Idle timeout reached") on a packument's body, five
 *   minutes into the try.
 * - The registry's attestation fault, below. Its retry reads the attestation
 *   bundles through a loopback proxy, and so does every later try.
 *
 * The attestation fault: the npm registry answers an attestation bundle URL
 * (`/-/npm/v1/attestations/<name>@<version>`) with the text "OK" instead of
 * JSON, and npm stops with `FETCH_ERROR` "invalid json response body". It
 * failed this step in six CI runs from 2026-11-24 to 12-01 (the 9.0.839,
 * 9.0.842, 9.0.848 and 9.0.850 trains and PR #654), each of which passed only
 * when its failed jobs ran again on a new runner.
 *
 * Why running the same command again cannot pass (measured on 2026-12-02):
 * - The registry's CDN keeps the bad answer under the bundle's own
 *   `Cache-Control: public, max-age=31557600`. One CDN location still served
 *   "OK" for a bundle it had cached 8.6 days earlier, on 2026-11-23, ten days
 *   after that version was published (`CF-Cache-Status: HIT`), whatever the
 *   query string or no-cache request headers, while the other registry host
 *   served the JSON. A rerun on a new runner can pass because it may reach a
 *   CDN location without such a copy.
 * - npm's own HTTP cache stores the answer with the same headers, so a second
 *   run reads it from disk, and `--prefer-online` revalidates it with a 304.
 *
 * The retry reads only the attestation bundles from registry.npmjs.com, the
 * registry's other host, through a loopback proxy, with an empty temporary npm
 * cache. Few clients use that host, so a CDN location rarely holds a copy and
 * asks the registry itself. npm keeps registry.npmjs.org as its registry, so it
 * still takes the signing keys from the Sigstore TUF repository
 * (`registry.npmjs.org/keys.json`) and verifies every signature and every
 * attestation as on the first try. Pointing npm at registry.npmjs.com instead
 * would make it fetch the keys from the registry ("Fetching verification keys
 * using TUF failed"). The proxy forwards only GET and HEAD for
 * registry.npmjs.org, over HTTPS: attestation bundle paths to
 * registry.npmjs.com, every other path to registry.npmjs.org, with bodies and
 * end-to-end headers unchanged, except that a registry.npmjs.org credential is
 * never sent to registry.npmjs.com.
 *
 * That fault is retried once: another try through the same route would read
 * the same cached answer. Before its retry the bad answer is also removed from
 * npm's cache: setup-node saves that cache after a successful job, so a
 * passing retry must not leave it there. It is removed the way npm's HTTP
 * cache invalidates an entry, by deleting the key's index bucket. `npm cache
 * clean <key>` would not do: it hides the key from npm's cache listing but not
 * from its HTTP cache, and deletes the content, so the next run fails with
 * ENOENT on that URL (seen on 2026-12-02).
 *
 * Everything else fails at once with npm's exit code: a signature or
 * attestation mismatch (even beside one of those faults), any other npm error,
 * a non-JSON answer at any other URL, a try that ended on a signal, and a
 * fault on the third try. The step passes only when one whole `npm audit
 * signatures` run exits 0. Each retry is logged with the fault that caused it
 * and shown as a warning in the run's summary.
 */

import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import http from 'node:http';
import https from 'node:https';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import process from 'node:process';
import { pathToFileURL } from 'node:url';

import { npmInvocation } from './npm-invocation.mts';

/** The package.json script this step runs; it stays the one definition of the check. */
export const SIGNATURES_SCRIPT = 'security:signatures';
/** The wait before each retry: before try 2, then before try 3. */
export const SIGNATURE_RETRY_DELAYS_MS: readonly number[] = [10_000, 20_000];
/** The first try and one retry after each wait. */
export const SIGNATURE_TRIES = SIGNATURE_RETRY_DELAYS_MS.length + 1;
export const REGISTRY_HOST = 'registry.npmjs.org';
export const ATTESTATION_BUNDLE_HOST = 'registry.npmjs.com';
export const ATTESTATIONS_PATH_PREFIX = '/-/npm/v1/attestations/';

const LOG_PREFIX = '[registry signatures]';
const RETRY_ANNOTATION_TITLE = 'Registry signatures retried';

export interface AttestationFetchFault {
  /** The attestation bundle URL npm could not read as JSON. */
  readonly url: string;
  /** npm's parse error, with the line breaks of the registry's body written as \n. */
  readonly reason: string;
}

export interface TransientFetchFault {
  /** npm's error code. */
  readonly code: string;
  /** npm's first message line for that error, or '' when it printed none. */
  readonly detail: string;
}

const ESCAPE = String.fromCharCode(0x1b);
const ANSI_SEQUENCE = new RegExp(`${ESCAPE}\\[[0-9;]*[A-Za-z]`, 'gu');
const NPM_ERROR_LINE = /^npm error(?: (.*))?$/u;
const NPM_ERROR_CODE = /^code (\S+)$/u;
// npm's error fields, printed before its message lines.
const NPM_ERROR_FIELD = /^(?:code|errno|syscall) \S+$/u;
const INVALID_JSON = /^invalid json response body at (\S+) reason: ?(.*)$/u;
const NPM_LOG_FILE_LINE = 'A complete log of this run can be found in';
// What npm prints after a run that found a missing or invalid registry
// signature or an invalid attestation ("Someone might have tampered ...").
const VERIFICATION_FAILURE =
  /\b(?:invalid|missing) (?:registry signatures?|attestations?)\b|\btampered with\b/iu;

// Node's socket and DNS errors and the timeouts of npm's HTTP agent
// (@npmcli/agent), as npm prints them in its `code` line.
const NETWORK_ERROR_CODES: readonly string[] = [
  'EAI_AGAIN',
  'ECONNABORTED',
  'ECONNREFUSED',
  'ECONNRESET',
  'EHOSTDOWN',
  'EHOSTUNREACH',
  'ENETDOWN',
  'ENETUNREACH',
  'ENOTFOUND',
  'EPIPE',
  'ETIMEDOUT',
  'ERR_SOCKET_CONNECTION_TIMEOUT',
  'ECONNECTIONTIMEOUT',
  'EIDLETIMEOUT',
  'ERESPONSETIMEOUT',
  'ETRANSFERTIMEOUT',
];
// HTTP statuses (npm prints them as E<status>) for a request the registry did
// not serve this time: a request timeout, a rate limit and its server faults.
// Cloudflare, which serves the registry, reports its origin's as 520 to 524.
const REGISTRY_SERVER_ERROR_CODES: readonly string[] = [
  'E408',
  'E429',
  'E500',
  'E502',
  'E503',
  'E504',
  'E520',
  'E521',
  'E522',
  'E523',
  'E524',
];
const TRANSIENT_ERROR_CODES = new Set([...NETWORK_ERROR_CODES, ...REGISTRY_SERVER_ERROR_CODES]);
// npm's fetch messages for a request or a response body the network broke off.
// npm keeps the code FETCH_ERROR when the cause had no code of its own.
const FETCH_NETWORK_FAILURE =
  /^(?:request to \S+ failed, reason: (?<request>.+)|Invalid response body while trying to fetch \S+: (?<body>.+)|network timeout at: \S+|Response timeout while trying to fetch \S+ \(over \d+ms\))$/u;
// A cause that names a network failure: one of those codes, or Node's and
// npm's wording for a dropped or timed-out connection.
const NETWORK_FAILURE_REASON = new RegExp(
  `\\b(?:${NETWORK_ERROR_CODES.join('|')})\\b|\\bsocket hang up\\b|` +
    '\\bnetwork socket disconnected\\b|\\btime(?:out|d out)\\b',
  'iu',
);

/**
 * npm's `npm error` lines without that prefix, or null when the output shows a
 * verification failure: such a run is never retried, whatever else it printed.
 */
function npmErrorLines(output: string): string[] | null {
  const text = output.replace(ANSI_SEQUENCE, '');
  if (VERIFICATION_FAILURE.test(text)) return null;
  return text.split(/\r\n|\r|\n/u).flatMap((line) => {
    const match = NPM_ERROR_LINE.exec(line);
    return match ? [match[1] ?? ''] : [];
  });
}

/** npm's one error code, or undefined when it printed none or more than one. */
function onlyErrorCode(errorLines: readonly string[]): string | undefined {
  const codes = errorLines.flatMap((line) => NPM_ERROR_CODE.exec(line)?.[1] ?? []);
  return codes.length === 1 ? codes[0] : undefined;
}

function isRegistryAttestationUrl(value: string): boolean {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  return (
    (url.protocol === 'https:' || url.protocol === 'http:') &&
    url.host === REGISTRY_HOST &&
    url.username === '' &&
    url.password === '' &&
    url.search === '' &&
    url.hash === '' &&
    url.pathname.length > ATTESTATIONS_PATH_PREFIX.length &&
    url.pathname.startsWith(ATTESTATIONS_PATH_PREFIX)
  );
}

/**
 * The registry's attestation fault, or null for every other result. It needs
 * npm's one error to be `FETCH_ERROR` "invalid json response body" at a
 * registry.npmjs.org attestation bundle URL (`https:` on the first try, `http:`
 * through the retry's proxy), and no verification failure in the output.
 */
export function findAttestationFetchFault(output: string): AttestationFetchFault | null {
  const errorLines = npmErrorLines(output);
  if (errorLines === null || onlyErrorCode(errorLines) !== 'FETCH_ERROR') return null;

  const index = errorLines.findIndex((line) => INVALID_JSON.test(line));
  const match = index < 0 ? null : INVALID_JSON.exec(errorLines[index] ?? '');
  const url = match?.[1];
  if (match === null || url === undefined || !isRegistryAttestationUrl(url)) return null;

  // The registry's body ends with a line break, so npm prints the rest of its
  // parse error on the following `npm error` lines.
  const rest = errorLines.slice(index + 1);
  const logLine = rest.findIndex((line) => line.startsWith(NPM_LOG_FILE_LINE));
  const reason = [match[2] ?? '', ...(logLine < 0 ? rest : rest.slice(0, logLine))]
    .join('\n')
    .trim()
    .replaceAll('\n', '\\n');
  return { url, reason };
}

function namesNetworkFailure(message: string): boolean {
  const match = FETCH_NETWORK_FAILURE.exec(message);
  if (match === null) return false;
  const reason = match.groups?.request ?? match.groups?.body;
  return reason === undefined || NETWORK_FAILURE_REASON.test(reason);
}

/**
 * A network or registry-server fault, or null for every other result. It needs
 * npm's one error code to be one of `TRANSIENT_ERROR_CODES`, or FETCH_ERROR
 * with a message that names a network failure, and no verification failure in
 * the output. The registry's attestation fault is not one: its FETCH_ERROR
 * message is "invalid json response body".
 */
export function findTransientFetchFault(output: string): TransientFetchFault | null {
  const errorLines = npmErrorLines(output);
  const code = errorLines === null ? undefined : onlyErrorCode(errorLines);
  if (errorLines === null || code === undefined) return null;

  const messages = errorLines.filter(
    (line) => line !== '' && !NPM_ERROR_FIELD.test(line) && !line.startsWith(NPM_LOG_FILE_LINE),
  );
  if (code === 'FETCH_ERROR') {
    const detail = messages.find(namesNetworkFailure);
    return detail === undefined ? null : { code, detail };
  }
  return TRANSIENT_ERROR_CODES.has(code) ? { code, detail: messages[0] ?? '' } : null;
}

/** The npm settings the retry passes to `npm audit signatures` after `--`. */
export function retryNpmArguments(proxyUrl: string, cacheDirectory: string): string[] {
  return [
    `--registry=http://${REGISTRY_HOST}/`,
    `--proxy=${proxyUrl}`,
    `--cache=${cacheDirectory}`,
  ];
}

/** The key under which npm's HTTP cache (make-fetch-happen) stores an answer. */
export function npmCacheKey(url: string): string {
  return `make-fetch-happen:request-cache:${url}`;
}

/**
 * The file that holds every index entry of one key in npm's cache: cacache's
 * index version 5 (cacache's `bucketPath`, the same since 2017), under the
 * `_cacache` folder of npm's `cache` setting.
 */
export function npmCacheIndexBucket(cacheDirectory: string, key: string): string {
  const hash = createHash('sha256').update(key).digest('hex');
  return join(
    cacheDirectory,
    '_cacache',
    'index-v5',
    hash.slice(0, 2),
    hash.slice(2, 4),
    hash.slice(4),
  );
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Forgets npm's cached answer for one URL by deleting the key's index bucket,
 * as make-fetch-happen does to invalidate an entry (`removeFully`). The content
 * stays: other keys may share it, and npm's cache verification collects it.
 * Returns what happened, for the log.
 */
export async function removeCachedAnswer(cacheDirectory: string, url: string): Promise<string> {
  const key = npmCacheKey(url);
  const bucket = npmCacheIndexBucket(cacheDirectory, key);
  let entries: string;
  try {
    entries = await readFile(bucket, 'utf8');
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
      return `npm's cache held no copy of that answer (no index bucket ${bucket}).`;
    }
    return `npm's cached copy of that answer was not removed: ${errorText(error)}`;
  }
  if (!entries.includes(JSON.stringify(key))) {
    return `npm's cached copy of that answer was not removed: ${bucket} has no entry for ${key}.`;
  }
  try {
    await rm(bucket, { force: true });
  } catch (error) {
    return `npm's cached copy of that answer was not removed: ${errorText(error)}`;
  }
  return `Removed npm's cached copy of that answer (index bucket ${bucket}).`;
}

function escapeWorkflowData(value: string): string {
  return value.replaceAll('%', '%25').replaceAll('\r', '%0D').replaceAll('\n', '%0A');
}

/** A GitHub Actions `::warning` line, which shows in the run's summary. */
export function workflowWarning(title: string, message: string): string {
  const escapedTitle = escapeWorkflowData(title).replaceAll(':', '%3A').replaceAll(',', '%2C');
  return `::warning title=${escapedTitle}::${escapeWorkflowData(message)}`;
}

/** Where the retry's proxy reads a registry path: attestation bundles from the other host. */
export function upstreamHostFor(pathname: string): string {
  return pathname.startsWith(ATTESTATIONS_PATH_PREFIX) ? ATTESTATION_BUNDLE_HOST : REGISTRY_HOST;
}

const HOP_BY_HOP_HEADERS = new Set([
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'proxy-connection',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
]);

function endToEndHeaders(headers: http.IncomingHttpHeaders): http.OutgoingHttpHeaders {
  const kept: http.OutgoingHttpHeaders = {};
  for (const [name, value] of Object.entries(headers)) {
    if (value !== undefined && !HOP_BY_HOP_HEADERS.has(name)) kept[name] = value;
  }
  return kept;
}

function proxyTarget(requestTarget: string | undefined): URL | null {
  if (requestTarget === undefined) return null;
  let url: URL;
  try {
    // A forward proxy receives the absolute form; a bare path does not parse.
    url = new URL(requestTarget);
  } catch {
    return null;
  }
  const isRegistry =
    url.protocol === 'http:' &&
    url.host === REGISTRY_HOST &&
    url.username === '' &&
    url.password === '';
  return isRegistry ? url : null;
}

export type UpstreamRequest = (
  options: https.RequestOptions,
  onResponse: (response: http.IncomingMessage) => void,
) => http.ClientRequest;

export interface AttestationProxy {
  /** The value for npm's `--proxy`. */
  readonly url: string;
  /** Requests read from registry.npmjs.org, read from registry.npmjs.com, and refused. */
  readonly counts: Readonly<Record<'registry' | 'attestationBundles' | 'refused', number>>;
  close(): Promise<void>;
}

/**
 * Starts the retry's loopback proxy. It accepts only GET and HEAD requests for
 * `http://registry.npmjs.org/...` and reads each one over HTTPS from the host
 * `upstreamHostFor` names; anything else, CONNECT included, is refused.
 */
export async function startAttestationProxy({
  request = https.request,
}: { request?: UpstreamRequest } = {}): Promise<AttestationProxy> {
  const counts = { registry: 0, attestationBundles: 0, refused: 0 };
  const server = http.createServer((incoming, outgoing) => {
    const target = proxyTarget(incoming.url);
    const method = incoming.method ?? '';
    if (target === null || (method !== 'GET' && method !== 'HEAD')) {
      counts.refused += 1;
      outgoing.writeHead(target === null ? 403 : 405, { connection: 'close' }).end();
      return;
    }
    const host = upstreamHostFor(target.pathname);
    const headers: http.OutgoingHttpHeaders = { ...endToEndHeaders(incoming.headers), host };
    if (host === ATTESTATION_BUNDLE_HOST) {
      counts.attestationBundles += 1;
      // A token npm holds for registry.npmjs.org stays with that host.
      delete headers.authorization;
    } else {
      counts.registry += 1;
    }

    const upstream = request(
      { host, port: 443, method, path: `${target.pathname}${target.search}`, headers },
      (answer) => {
        answer.on('error', () => outgoing.destroy());
        outgoing.writeHead(answer.statusCode ?? 502, endToEndHeaders(answer.headers));
        answer.pipe(outgoing);
      },
    );
    upstream.on('error', () => {
      if (outgoing.headersSent) outgoing.destroy();
      else outgoing.writeHead(502, { connection: 'close' }).end();
    });
    outgoing.on('close', () => {
      if (!outgoing.writableFinished) upstream.destroy();
    });
    upstream.end();
  });
  server.on('connect', (_request: http.IncomingMessage, socket) => {
    counts.refused += 1;
    socket.end('HTTP/1.1 405 Method Not Allowed\r\nConnection: close\r\n\r\n');
  });

  await new Promise<void>((resolveListen, rejectListen) => {
    server.once('error', rejectListen);
    server.listen(0, '127.0.0.1', () => {
      server.off('error', rejectListen);
      resolveListen();
    });
  });
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}/`,
    counts,
    close: () =>
      new Promise<void>((resolveClose) => {
        server.close(() => resolveClose());
        server.closeAllConnections();
      }),
  };
}

export interface NpmRun {
  /** null when the process ended on a signal. */
  readonly exitCode: number | null;
  readonly signal: NodeJS.Signals | null;
  /** stdout and stderr together, as npm wrote them. */
  readonly output: string;
}

export interface SignatureCheck {
  /** `npm run security:signatures`, unchanged: every try until the attestation fault. */
  readonly runPlain: () => Promise<NpmRun>;
  /** The same script through the attestation proxy with an empty npm cache: every later try. */
  readonly runThroughProxy: () => Promise<NpmRun>;
  /** Removes npm's cached copy of a bad answer and says what happened, for the log. */
  readonly forgetCachedAnswer: (url: string) => Promise<string>;
  readonly wait: (milliseconds: number) => Promise<void>;
  readonly log: (line: string) => void;
  /** Shows a line in the GitHub Actions run summary; does nothing elsewhere. */
  readonly annotate: (message: string) => void;
}

function failureExitCode(run: NpmRun): number {
  return run.exitCode !== null && run.exitCode !== 0 ? run.exitCode : 1;
}

const RERUN_HINT =
  'a rerun of the failed job runs on a new runner, which may reach a CDN location without ' +
  'the bad copy.';

function announceRetry(check: SignatureCheck, message: string): void {
  check.log(`${LOG_PREFIX} ${message}`);
  check.annotate(message);
}

/** Runs the check and returns the step's exit code. */
export async function verifyRegistrySignatures(check: SignatureCheck): Promise<number> {
  let throughProxy = false;
  for (let tryNumber = 1; ; tryNumber += 1) {
    const result = await (throughProxy ? check.runThroughProxy() : check.runPlain());
    const thisTry = `Try ${tryNumber} of ${SIGNATURE_TRIES}`;
    if (result.exitCode === 0) {
      if (tryNumber > 1) check.log(`${LOG_PREFIX} ${thisTry} passed.`);
      return 0;
    }
    // A try that ended on a signal is final, whatever it printed.
    const output = result.signal === null ? result.output : '';
    // The wait before the next try; undefined after the last one.
    const delay = SIGNATURE_RETRY_DELAYS_MS[tryNumber - 1];

    const attestationFault = findAttestationFetchFault(output);
    if (attestationFault !== null) {
      const { url, reason } = attestationFault;
      if (throughProxy) {
        check.log(
          `${LOG_PREFIX} ${thisTry} failed with the same fault at ${url} (${reason}). No retry ` +
            'is left for that fault: another try through the same route would read the same ' +
            `copy, and ${RERUN_HINT}`,
        );
        return failureExitCode(result);
      }
      if (delay === undefined) {
        check.log(
          `${LOG_PREFIX} ${thisTry} failed with the registry's attestation fault at ${url} ` +
            `(${reason}). No retry is left; ${RERUN_HINT}`,
        );
        return failureExitCode(result);
      }
      check.log(`${LOG_PREFIX} ${await check.forgetCachedAnswer(url)}`);
      announceRetry(
        check,
        `${thisTry} failed only because the registry answered ${url} with a body that is not ` +
          `JSON (${reason}), and npm stopped before it reported any signature or attestation ` +
          `result. Retrying in ${delay / 1_000} s, reading the attestation bundles from ` +
          `${ATTESTATION_BUNDLE_HOST} through a loopback proxy with an empty npm cache; the ` +
          'signing keys still come from Sigstore TUF.',
      );
      await check.wait(delay);
      throughProxy = true;
      continue;
    }

    const transientFault = findTransientFetchFault(output);
    if (transientFault !== null) {
      const { code, detail } = transientFault;
      const fault =
        'a network or registry-server fault ' +
        `(npm error code ${code}${detail === '' ? '' : `: ${detail}`})`;
      if (delay === undefined) {
        check.log(`${LOG_PREFIX} ${thisTry} failed with ${fault}. No retry is left.`);
        return failureExitCode(result);
      }
      announceRetry(
        check,
        `${thisTry} failed with ${fault}, and npm stopped before it reported any signature or ` +
          `attestation result. Retrying in ${delay / 1_000} s` +
          (throughProxy
            ? ', again through the loopback proxy with an empty npm cache.'
            : ' with the same npm command.'),
      );
      await check.wait(delay);
      continue;
    }

    check.log(
      tryNumber === 1
        ? `${LOG_PREFIX} Not retried: try 1 of ${SIGNATURE_TRIES} failed with something other ` +
            "than the registry's attestation fault (FETCH_ERROR, invalid json response body at " +
            `a ${REGISTRY_HOST} attestation bundle URL) or a network or registry-server fault ` +
            '(a socket, DNS or timeout error, or HTTP 408, 429, 500, 502 to 504 or 520 to 524).'
        : `${LOG_PREFIX} ${thisTry} failed with something other than the registry's ` +
            'attestation fault or a network or registry-server fault; that failure is final.',
    );
    return failureExitCode(result);
  }
}

interface NpmProcess extends NpmRun {
  readonly stdout: string;
}

function runNpm(args: readonly string[], { echo }: { echo: boolean }): Promise<NpmProcess> {
  const invocation = npmInvocation();
  return new Promise((resolveRun, rejectRun) => {
    const child = spawn(invocation.executable, [...invocation.prefixArgs, ...args], {
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let output = '';
    let stdout = '';
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => {
      output += chunk;
      stdout += chunk;
      if (echo) process.stdout.write(chunk);
    });
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (chunk: string) => {
      output += chunk;
      if (echo) process.stderr.write(chunk);
    });
    child.once('error', rejectRun);
    child.once('close', (exitCode, signal) => resolveRun({ exitCode, signal, output, stdout }));
  });
}

async function forgetCachedAnswer(url: string): Promise<string> {
  let config: NpmProcess;
  try {
    config = await runNpm(['config', 'get', 'cache'], { echo: false });
  } catch (error) {
    return `npm's cached copy of that answer was not removed: ${errorText(error)}`;
  }
  const cacheDirectory = config.stdout.trim().split(/\r?\n/u).at(-1)?.trim() ?? '';
  if (config.exitCode !== 0 || cacheDirectory === '') {
    return (
      "npm's cached copy of that answer was not removed: npm config get cache " +
      `exited ${config.exitCode ?? config.signal}.`
    );
  }
  return removeCachedAnswer(cacheDirectory, url);
}

async function runRetryThroughProxy(): Promise<NpmRun> {
  const proxy = await startAttestationProxy();
  let cacheDirectory: string | undefined;
  try {
    cacheDirectory = await mkdtemp(join(tmpdir(), 'registry-signatures-'));
    const run = await runNpm(
      ['run', SIGNATURES_SCRIPT, '--', ...retryNpmArguments(proxy.url, cacheDirectory)],
      { echo: true },
    );
    const { registry, attestationBundles, refused } = proxy.counts;
    console.error(
      `${LOG_PREFIX} Proxy: ${registry} requests read from ${REGISTRY_HOST}, ` +
        `${attestationBundles} attestation bundles read from ${ATTESTATION_BUNDLE_HOST}, ` +
        `${refused} refused.`,
    );
    return run;
  } finally {
    await proxy.close();
    if (cacheDirectory !== undefined) {
      await rm(cacheDirectory, { recursive: true, force: true }).catch((error: unknown) => {
        console.error(
          `${LOG_PREFIX} The temporary npm cache ${cacheDirectory} was not removed: ` +
            errorText(error),
        );
      });
    }
  }
}

async function main(): Promise<void> {
  process.exitCode = await verifyRegistrySignatures({
    runPlain: () => runNpm(['run', SIGNATURES_SCRIPT], { echo: true }),
    runThroughProxy: runRetryThroughProxy,
    forgetCachedAnswer,
    wait: (milliseconds) =>
      new Promise<void>((resolveWait) => setTimeout(resolveWait, milliseconds)),
    log: (line) => console.error(line),
    annotate: (message) => {
      if (process.env.GITHUB_ACTIONS !== 'true') return;
      process.stdout.write(`${workflowWarning(RETRY_ANNOTATION_TITLE, message)}\n`);
    },
  });
}

const entryPath = process.argv[1];
if (entryPath && import.meta.url === pathToFileURL(resolve(entryPath)).href) {
  main().catch((error: unknown) => {
    console.error(`${LOG_PREFIX} ${errorText(error)}`);
    process.exitCode = 1;
  });
}
