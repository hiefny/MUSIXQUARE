#!/usr/bin/env node
/**
 * CI's 'Verify dependency registry signatures' step: `npm run
 * security:signatures` (`npm audit signatures`) with one narrow retry.
 *
 * The fault: the npm registry answers an attestation bundle URL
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
 * Only that fault is retried, once, after a short wait: a second try through
 * the same route would read the same cached answer. A signature or
 * attestation mismatch, any other npm error, or a non-JSON answer at any other
 * URL fails at once with npm's exit code, and the step passes only when one
 * whole `npm audit signatures` run exits 0. After the fault on the first try
 * the bad answer is also removed from npm's cache: setup-node saves that cache
 * after a successful job, so a passing retry must not leave it there. It is
 * removed the way npm's HTTP cache invalidates an entry, by deleting the key's
 * index bucket. `npm cache clean <key>` would not do: it hides the key from
 * npm's cache listing but not from its HTTP cache, and deletes the content, so
 * the next run fails with ENOENT on that URL (seen on 2026-12-02).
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
/** The first try and the one retry. */
export const SIGNATURE_TRIES = 2;
export const SIGNATURE_RETRY_DELAY_MS = 10_000;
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

const ESCAPE = String.fromCharCode(0x1b);
const ANSI_SEQUENCE = new RegExp(`${ESCAPE}\\[[0-9;]*[A-Za-z]`, 'gu');
const NPM_ERROR_LINE = /^npm error(?: (.*))?$/u;
const NPM_ERROR_CODE = /^code (\S+)$/u;
const INVALID_JSON = /^invalid json response body at (\S+) reason: ?(.*)$/u;
const NPM_LOG_FILE_LINE = 'A complete log of this run can be found in';
// What npm prints after a run that found a missing or invalid registry
// signature or an invalid attestation ("Someone might have tampered ...").
const VERIFICATION_FAILURE =
  /\b(?:invalid|missing) (?:registry signatures?|attestations?)\b|\btampered with\b/iu;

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
  const text = output.replace(ANSI_SEQUENCE, '');
  if (VERIFICATION_FAILURE.test(text)) return null;

  const errorLines = text.split(/\r\n|\r|\n/u).flatMap((line) => {
    const match = NPM_ERROR_LINE.exec(line);
    return match ? [match[1] ?? ''] : [];
  });
  const codes = errorLines.flatMap((line) => NPM_ERROR_CODE.exec(line)?.[1] ?? []);
  if (codes.length !== 1 || codes[0] !== 'FETCH_ERROR') return null;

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
  /** `npm run security:signatures`, unchanged. */
  readonly runFirstTry: () => Promise<NpmRun>;
  /** The same script through the attestation proxy with an empty npm cache. */
  readonly runRetry: () => Promise<NpmRun>;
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

/** Runs the check and returns the step's exit code. */
export async function verifyRegistrySignatures(check: SignatureCheck): Promise<number> {
  const first = await check.runFirstTry();
  if (first.exitCode === 0) return 0;

  const fault = first.signal === null ? findAttestationFetchFault(first.output) : null;
  if (fault === null) {
    check.log(
      `${LOG_PREFIX} Not retried: try 1 of ${SIGNATURE_TRIES} failed with something other than ` +
        "the registry's attestation fault (FETCH_ERROR, invalid json response body at a " +
        `${REGISTRY_HOST} attestation bundle URL).`,
    );
    return failureExitCode(first);
  }

  check.log(`${LOG_PREFIX} ${await check.forgetCachedAnswer(fault.url)}`);
  const message =
    `Try 1 of ${SIGNATURE_TRIES} failed only because the registry answered ${fault.url} ` +
    `with a body that is not JSON (${fault.reason}), and npm stopped before it reported any ` +
    `signature or attestation result. Retrying once in ${SIGNATURE_RETRY_DELAY_MS / 1_000} s, ` +
    `reading the attestation bundles from ${ATTESTATION_BUNDLE_HOST} through a loopback proxy ` +
    'with an empty npm cache; the signing keys still come from Sigstore TUF.';
  check.log(`${LOG_PREFIX} ${message}`);
  check.annotate(message);
  await check.wait(SIGNATURE_RETRY_DELAY_MS);

  const retry = await check.runRetry();
  if (retry.exitCode === 0) {
    check.log(`${LOG_PREFIX} Try 2 of ${SIGNATURE_TRIES} passed.`);
    return 0;
  }
  const retryFault = retry.signal === null ? findAttestationFetchFault(retry.output) : null;
  check.log(
    retryFault === null
      ? `${LOG_PREFIX} Try 2 of ${SIGNATURE_TRIES} failed with something other than the ` +
          "registry's attestation fault; that failure is final."
      : `${LOG_PREFIX} Try 2 of ${SIGNATURE_TRIES} failed with the same fault at ` +
          `${retryFault.url} (${retryFault.reason}). No retry is left; a rerun of the failed ` +
          'job runs on a new runner, which may reach a CDN location without the bad copy.',
  );
  return failureExitCode(retry);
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
    runFirstTry: () => runNpm(['run', SIGNATURES_SCRIPT], { echo: true }),
    runRetry: runRetryThroughProxy,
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
