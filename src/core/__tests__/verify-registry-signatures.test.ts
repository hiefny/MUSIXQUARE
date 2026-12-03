import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { afterEach, describe, expect, it } from 'vitest';

import {
  ATTESTATIONS_PATH_PREFIX,
  ATTESTATION_BUNDLE_HOST,
  REGISTRY_HOST,
  SIGNATURES_SCRIPT,
  SIGNATURE_RETRY_DELAY_MS,
  SIGNATURE_TRIES,
  findAttestationFetchFault,
  npmCacheIndexBucket,
  npmCacheKey,
  removeCachedAnswer,
  retryNpmArguments,
  startAttestationProxy,
  upstreamHostFor,
  verifyRegistrySignatures,
  workflowWarning,
  type AttestationProxy,
  type NpmRun,
  type SignatureCheck,
  type UpstreamRequest,
} from '../../../scripts/verify-registry-signatures.mts';

const ATTESTATION_URL =
  'https://registry.npmjs.org/-/npm/v1/attestations/@playwright%2ftest@1.65.1';

// npm 12.2.3 on 2026-12-02 (`npm run security:signatures`, stderr), when the
// registry's CDN answered that URL with "OK\r\n"; only the log path is made up.
const NPM12_FAULT = [
  'npm notice run musixquare@9.0.851 security:signatures',
  'npm notice run npm audit signatures',
  'npm error code FETCH_ERROR',
  'npm error errno FETCH_ERROR',
  `npm error invalid json response body at ${ATTESTATION_URL} reason: Unexpected token 'O', "OK`,
  'npm error " is not valid JSON',
  'npm error A complete log of this run can be found in: /home/runner/.npm/_logs/2026-12-02T11_00_22_248Z-debug-0.log',
  '',
].join('\n');

// CI's `npm run` (npm 11) prints its banner on stdout; the error is the same.
const NPM11_FAULT = [
  '',
  '> musixquare@9.0.850 security:signatures',
  '> npm audit signatures',
  '',
  'npm error code FETCH_ERROR',
  'npm error errno FETCH_ERROR',
  'npm error invalid json response body at https://registry.npmjs.org/-/npm/v1/attestations/workerd@1.20261123.1 ' +
    `reason: Unexpected token 'O', "OK" is not valid JSON`,
  'npm error A complete log of this run can be found in: /home/runner/.npm/_logs/2026-12-01T01_34_50_000Z-debug-0.log',
  '',
].join('\n');

const PASSED = [
  'audited 480 packages in 13s',
  '',
  '480 packages have verified registry signatures',
  '',
  '122 packages have verified attestations',
  '(use --json --include-attestations to view attestation details)',
  '',
].join('\n');

// npm's own wording after a run that found a verification failure.
const INVALID_SIGNATURE = [
  'audited 480 packages in 13s',
  '',
  '479 packages have verified registry signatures',
  '',
  '1 package has an invalid registry signature:',
  '',
  'example-package@1.0.0 (https://registry.npmjs.org/)',
  '',
  'Someone might have tampered with this package since it was published on the registry!',
  '',
].join('\n');
const INVALID_SIGNATURES = INVALID_SIGNATURE.replace(
  '1 package has an invalid registry signature:',
  '2 packages have invalid registry signatures:',
);
const INVALID_ATTESTATION = INVALID_SIGNATURE.replace(
  '1 package has an invalid registry signature:',
  '1 package has an invalid attestation:',
);
const INVALID_ATTESTATIONS = INVALID_SIGNATURE.replace(
  '1 package has an invalid registry signature:',
  '3 packages have invalid attestations:',
);
const MISSING_SIGNATURE = [
  'audited 480 packages in 13s',
  '',
  '1 package has a missing registry signature but the registry is providing signing keys:',
  '',
  'example-package@1.0.0 (https://registry.npmjs.org/)',
  '',
].join('\n');
const MISSING_SIGNATURES = MISSING_SIGNATURE.replace(
  '1 package has a missing registry signature',
  '2 packages have missing registry signatures',
);

function faultAt(url: string, reason = `Unexpected token 'O', "OK" is not valid JSON`): string {
  return [
    'npm error code FETCH_ERROR',
    'npm error errno FETCH_ERROR',
    `npm error invalid json response body at ${url} reason: ${reason}`,
    'npm error A complete log of this run can be found in: /home/runner/.npm/_logs/x-debug-0.log',
  ].join('\n');
}

describe('registry signature check settings', () => {
  it('pins the script, one retry after 10 s and the two registry hosts', () => {
    expect(SIGNATURES_SCRIPT).toBe('security:signatures');
    expect(SIGNATURE_TRIES).toBe(2);
    expect(SIGNATURE_RETRY_DELAY_MS).toBe(10_000);
    expect(REGISTRY_HOST).toBe('registry.npmjs.org');
    expect(ATTESTATION_BUNDLE_HOST).toBe('registry.npmjs.com');
    expect(ATTESTATIONS_PATH_PREFIX).toBe('/-/npm/v1/attestations/');
  });

  it('keeps registry.npmjs.org as npm registry on the retry, so the keys still come from TUF', () => {
    expect(retryNpmArguments('http://127.0.0.1:4873/', '/tmp/registry-signatures-x')).toEqual([
      '--registry=http://registry.npmjs.org/',
      '--proxy=http://127.0.0.1:4873/',
      '--cache=/tmp/registry-signatures-x',
    ]);
  });

  it('reads only attestation bundles from the other registry host', () => {
    expect(upstreamHostFor('/-/npm/v1/attestations/workerd@1.20261123.1')).toBe(
      'registry.npmjs.com',
    );
    expect(upstreamHostFor('/-/npm/v1/attestations/@playwright%2ftest@1.65.1')).toBe(
      'registry.npmjs.com',
    );
    for (const pathname of [
      '/workerd',
      '/@playwright%2ftest',
      '/-/npm/v1/keys',
      '/-/npm/v1/attestations',
      '/-/npm/v1/security/advisories/bulk',
    ]) {
      expect(upstreamHostFor(pathname)).toBe('registry.npmjs.org');
    }
  });
});

describe('registry attestation fault classification', () => {
  it('recognizes the fault npm 12 printed on 2026-12-02, body line break included', () => {
    expect(findAttestationFetchFault(NPM12_FAULT)).toEqual({
      url: ATTESTATION_URL,
      reason: `Unexpected token 'O', "OK\\n" is not valid JSON`,
    });
  });

  it('recognizes the same fault in CI npm 11 output and in CRLF or coloured output', () => {
    expect(findAttestationFetchFault(NPM11_FAULT)).toEqual({
      url: 'https://registry.npmjs.org/-/npm/v1/attestations/workerd@1.20261123.1',
      reason: `Unexpected token 'O', "OK" is not valid JSON`,
    });
    expect(findAttestationFetchFault(NPM12_FAULT.replaceAll('\n', '\r\n'))?.url).toBe(
      ATTESTATION_URL,
    );
    const escape = String.fromCharCode(0x1b);
    const coloured = NPM12_FAULT.replaceAll(
      'npm error',
      `${escape}[31mnpm${escape}[39m ${escape}[41merror${escape}[49m`,
    );
    expect(findAttestationFetchFault(coloured)?.url).toBe(ATTESTATION_URL);
  });

  it('recognizes the fault at the http form the retry proxy uses, and any non-JSON body', () => {
    const retryUrl = 'http://registry.npmjs.org/-/npm/v1/attestations/tinybench@6.1.4';
    expect(findAttestationFetchFault(faultAt(retryUrl))?.url).toBe(retryUrl);
    expect(
      findAttestationFetchFault(
        faultAt(ATTESTATION_URL, `Unexpected token '<', "<!DOCTYPE "... is not valid JSON`),
      )?.reason,
    ).toBe(`Unexpected token '<', "<!DOCTYPE "... is not valid JSON`);
  });

  it('never treats a verification failure as the fault, even beside the fault text', () => {
    for (const output of [
      INVALID_SIGNATURE,
      INVALID_SIGNATURES,
      INVALID_ATTESTATION,
      INVALID_ATTESTATIONS,
      MISSING_SIGNATURE,
      MISSING_SIGNATURES,
    ]) {
      expect(findAttestationFetchFault(output)).toBeNull();
      expect(findAttestationFetchFault(`${output}\n${NPM12_FAULT}`)).toBeNull();
      expect(findAttestationFetchFault(`${NPM12_FAULT}\n${output}`)).toBeNull();
    }
    expect(
      findAttestationFetchFault(`${NPM12_FAULT}\nSomeone might have tampered with these packages`),
    ).toBeNull();
  });

  it('leaves every other npm error and a passing run alone', () => {
    for (const output of [
      '',
      PASSED,
      // The cache trap of `npm cache clean <key>` (2026-12-02).
      [
        'npm error code ENOENT',
        'npm error syscall stat',
        `npm error enoent Invalid response body while trying to fetch ${ATTESTATION_URL}: ENOENT: no such file or directory`,
      ].join('\n'),
      ['npm error code E500', `npm error 500 Internal Server Error - GET ${ATTESTATION_URL}`].join(
        '\n',
      ),
      ['npm error code ECONNRESET', 'npm error network aborted'].join('\n'),
      ['npm error code EINTEGRITY', 'npm error sha512-x integrity checksum failed'].join('\n'),
      [
        'npm error code FETCH_ERROR',
        `npm error request to ${ATTESTATION_URL} failed, reason: socket hang up`,
      ].join('\n'),
      ['npm error code ETIMEDOUT', 'npm error request timed out'].join('\n'),
      'npm error found no installed dependencies to audit',
      // Two codes: something besides the fault went wrong.
      `${NPM12_FAULT}\nnpm error code E1`,
      // Not npm's error lines: the fault text quoted elsewhere.
      NPM12_FAULT.replaceAll('npm error ', 'npm warn '),
      NPM12_FAULT.replaceAll('npm error ', ''),
    ]) {
      expect(findAttestationFetchFault(output)).toBeNull();
    }
  });

  it('accepts a non-JSON answer only at a registry.npmjs.org attestation bundle URL', () => {
    for (const url of [
      'https://registry.npmjs.org/workerd',
      'https://registry.npmjs.org/-/npm/v1/keys',
      'https://registry.npmjs.org/-/npm/v1/attestations/',
      'https://registry.npmjs.org/-/npm/v1/attestationsx/workerd@1.20261123.1',
      'https://registry.npmjs.com/-/npm/v1/attestations/workerd@1.20261123.1',
      'https://registry.npmjs.org.example/-/npm/v1/attestations/workerd@1.20261123.1',
      'https://registry.npmjs.org:8443/-/npm/v1/attestations/workerd@1.20261123.1',
      'https://user:secret@registry.npmjs.org/-/npm/v1/attestations/workerd@1.20261123.1',
      'https://registry.npmjs.org/-/npm/v1/attestations/workerd@1.20261123.1?x=1',
      'ftp://registry.npmjs.org/-/npm/v1/attestations/workerd@1.20261123.1',
      'registry.npmjs.org/-/npm/v1/attestations/workerd@1.20261123.1',
    ]) {
      expect(findAttestationFetchFault(faultAt(url))).toBeNull();
    }
  });
});

interface Recorder {
  readonly events: string[];
  readonly logs: string[];
}

function run(
  exitCode: number | null,
  output: string,
  signal: NodeJS.Signals | null = null,
): NpmRun {
  return { exitCode, signal, output };
}

function fakeCheck(first: NpmRun, retry?: NpmRun): SignatureCheck & Recorder {
  const events: string[] = [];
  const logs: string[] = [];
  return {
    events,
    logs,
    runFirstTry: () => {
      events.push('first try');
      return Promise.resolve(first);
    },
    runRetry: () => {
      events.push('retry');
      if (retry === undefined) return Promise.reject(new Error('unexpected retry'));
      return Promise.resolve(retry);
    },
    forgetCachedAnswer: (url) => {
      events.push(`forget ${url}`);
      return Promise.resolve('Removed the cached answer.');
    },
    wait: (milliseconds) => {
      events.push(`wait ${milliseconds}`);
      return Promise.resolve();
    },
    log: (line) => {
      events.push('log');
      logs.push(line);
    },
    annotate: (message) => {
      events.push(`annotate ${message.slice(0, 16)}`);
    },
  };
}

describe('registry signature retry decision', () => {
  it('passes on a clean first try without a retry or a log line', async () => {
    const check = fakeCheck(run(0, PASSED));
    await expect(verifyRegistrySignatures(check)).resolves.toBe(0);
    expect(check.events).toEqual(['first try']);
  });

  it('fails at once on a verification failure or any other npm error, keeping its exit code', async () => {
    for (const [output, exitCode] of [
      [INVALID_SIGNATURE, 1],
      [INVALID_ATTESTATION, 1],
      [MISSING_SIGNATURES, 1],
      ['npm error code E500\nnpm error 500 Internal Server Error', 1],
      ['npm error code ECONNRESET', 7],
    ] as const) {
      const check = fakeCheck(run(exitCode, output));
      await expect(verifyRegistrySignatures(check)).resolves.toBe(exitCode);
      expect(check.events).toEqual(['first try', 'log']);
      expect(check.logs[0]).toContain('Not retried: try 1 of 2 failed with something other than');
    }
  });

  it('does not retry a first try that ended on a signal, whatever it printed', async () => {
    const check = fakeCheck(run(null, NPM12_FAULT, 'SIGTERM'));
    await expect(verifyRegistrySignatures(check)).resolves.toBe(1);
    expect(check.events).toEqual(['first try', 'log']);
  });

  it('removes the cached bad answer, logs the reason, waits 10 s and passes on the retry', async () => {
    const check = fakeCheck(run(1, NPM12_FAULT), run(0, PASSED));
    await expect(verifyRegistrySignatures(check)).resolves.toBe(0);
    expect(check.events).toEqual([
      'first try',
      `forget ${ATTESTATION_URL}`,
      'log',
      'log',
      'annotate Try 1 of 2 faile',
      'wait 10000',
      'retry',
      'log',
    ]);
    expect(check.logs[0]).toBe('[registry signatures] Removed the cached answer.');
    expect(check.logs[1]).toContain(
      `Try 1 of 2 failed only because the registry answered ${ATTESTATION_URL} with a body ` +
        `that is not JSON (Unexpected token 'O', "OK\\n" is not valid JSON)`,
    );
    expect(check.logs[1]).toContain('the signing keys still come from Sigstore TUF');
    expect(check.logs[2]).toBe('[registry signatures] Try 2 of 2 passed.');
  });

  it('retries once only: the same fault again is final', async () => {
    const retryFault = faultAt('http://registry.npmjs.org/-/npm/v1/attestations/vite@8.3.8');
    const check = fakeCheck(run(1, NPM11_FAULT), run(1, retryFault));
    await expect(verifyRegistrySignatures(check)).resolves.toBe(1);
    expect(check.events.filter((event) => event === 'retry')).toHaveLength(1);
    expect(check.events.filter((event) => event.startsWith('forget '))).toHaveLength(1);
    expect(check.logs.at(-1)).toContain('Try 2 of 2 failed with the same fault at http://');
    expect(check.logs.at(-1)).toContain('No retry is left');
  });

  it('fails at once when the retry shows a verification failure or another error', async () => {
    for (const [retry, expected] of [
      [run(1, INVALID_SIGNATURE), 1],
      [run(1, INVALID_ATTESTATIONS), 1],
      [run(3, 'npm error code E403'), 3],
      [run(null, NPM12_FAULT, 'SIGKILL'), 1],
    ] as const) {
      const check = fakeCheck(run(1, NPM12_FAULT), retry);
      await expect(verifyRegistrySignatures(check)).resolves.toBe(expected);
      expect(check.events.filter((event) => event === 'retry')).toHaveLength(1);
    }
    const check = fakeCheck(run(1, NPM12_FAULT), run(1, INVALID_SIGNATURE));
    await verifyRegistrySignatures(check);
    expect(check.logs.at(-1)).toContain(
      "Try 2 of 2 failed with something other than the registry's attestation fault",
    );
  });
});

describe('GitHub Actions retry annotation', () => {
  it('escapes the workflow command data and title', () => {
    expect(workflowWarning('Retried: a, b', 'body 100% "OK\r\n" done\nnext')).toBe(
      '::warning title=Retried%3A a%2C b::body 100%25 "OK%0D%0A" done%0Anext',
    );
  });
});

describe("npm's cached copy of the bad answer", () => {
  const directories: string[] = [];

  afterEach(async () => {
    await Promise.all(
      directories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })),
    );
  });

  async function cacheDirectory(): Promise<string> {
    const directory = await mkdtemp(join(tmpdir(), 'registry-signatures-test-'));
    directories.push(directory);
    return directory;
  }

  async function writeBucket(cache: string, key: string, entryKey = key): Promise<string> {
    const bucket = npmCacheIndexBucket(cache, key);
    const entry = JSON.stringify({ key: entryKey, integrity: 'sha512-x', time: 1, size: 4 });
    await mkdir(dirname(bucket), { recursive: true });
    await writeFile(bucket, `\n${createHash('sha1').update(entry).digest('hex')}\t${entry}`);
    return bucket;
  }

  it("finds the key's index bucket where cacache's index version 5 keeps it", () => {
    const key = npmCacheKey(ATTESTATION_URL);
    expect(key).toBe(`make-fetch-happen:request-cache:${ATTESTATION_URL}`);
    // cacache's own bucketPath for this key, read from npm 12.2.3 on 2026-12-02.
    expect(npmCacheIndexBucket('/cache', key)).toBe(
      join(
        '/cache',
        '_cacache',
        'index-v5',
        'ed',
        '58',
        '4083edb2a0a037350cf4f72b2fc4f861330b41df775608d30f45769c49a9',
      ),
    );
  });

  it('deletes the whole bucket of that key, as npm invalidates an entry', async () => {
    const cache = await cacheDirectory();
    const bucket = await writeBucket(cache, npmCacheKey(ATTESTATION_URL));
    const otherBucket = await writeBucket(cache, npmCacheKey(`${ATTESTATION_URL}x`));
    await expect(removeCachedAnswer(cache, ATTESTATION_URL)).resolves.toBe(
      `Removed npm's cached copy of that answer (index bucket ${bucket}).`,
    );
    await expect(readFile(bucket, 'utf8')).rejects.toMatchObject({ code: 'ENOENT' });
    await expect(readFile(otherBucket, 'utf8')).resolves.toContain(`${ATTESTATION_URL}x`);
  });

  it('reports a missing bucket and leaves a bucket without that key alone', async () => {
    const cache = await cacheDirectory();
    await expect(removeCachedAnswer(cache, ATTESTATION_URL)).resolves.toContain(
      "npm's cache held no copy of that answer",
    );
    const bucket = await writeBucket(cache, npmCacheKey(ATTESTATION_URL), 'some other key');
    await expect(removeCachedAnswer(cache, ATTESTATION_URL)).resolves.toContain(
      `was not removed: ${bucket} has no entry for`,
    );
    await expect(readFile(bucket, 'utf8')).resolves.toContain('some other key');
  });
});

interface UpstreamCall {
  readonly host: string;
  readonly port: number | string | null | undefined;
  readonly method: string | undefined;
  readonly path: string | null | undefined;
  readonly headers: http.OutgoingHttpHeaders;
}

interface ProxyAnswer {
  readonly status: number;
  readonly headers: http.IncomingHttpHeaders;
  readonly body: Buffer;
}

describe('retry attestation proxy', () => {
  const closers: (() => Promise<void>)[] = [];

  afterEach(async () => {
    for (const close of closers.splice(0).reverse()) await close();
  });

  const BUNDLE = gzipSync(Buffer.from('{"attestations":[]}'));

  async function startUpstream(): Promise<number> {
    const server = http.createServer((request, response) => {
      if (request.url?.startsWith('/broken')) {
        request.socket.destroy();
        return;
      }
      if (request.url?.startsWith('/missing')) {
        response.writeHead(404, { 'content-type': 'application/json' }).end('{"error":"x"}');
        return;
      }
      response.writeHead(200, {
        'content-type': 'application/json',
        'content-encoding': 'gzip',
        'cache-control': 'public, max-age=31557600',
        // Hop-by-hop: the proxy's own connection sets its own value, if any.
        'keep-alive': 'timeout=99, max=7',
      });
      response.end(request.method === 'HEAD' ? undefined : BUNDLE);
    });
    await new Promise<void>((resolveListen) => server.listen(0, '127.0.0.1', resolveListen));
    closers.push(
      () =>
        new Promise<void>((resolveClose) => {
          server.close(() => resolveClose());
          server.closeAllConnections();
        }),
    );
    return (server.address() as AddressInfo).port;
  }

  async function startProxy(): Promise<{ proxy: AttestationProxy; calls: UpstreamCall[] }> {
    const upstreamPort = await startUpstream();
    const calls: UpstreamCall[] = [];
    const request: UpstreamRequest = (options, onResponse) => {
      calls.push({
        host: String(options.host),
        port: options.port,
        method: options.method,
        path: options.path,
        headers: { ...options.headers } as http.OutgoingHttpHeaders,
      });
      return http.request(
        {
          host: '127.0.0.1',
          port: upstreamPort,
          method: options.method,
          path: options.path,
          headers: options.headers,
        },
        onResponse,
      );
    };
    const proxy = await startAttestationProxy({ request });
    closers.push(() => proxy.close());
    return { proxy, calls };
  }

  function viaProxy(
    proxy: AttestationProxy,
    target: string,
    { method = 'GET', headers = {} }: { method?: string; headers?: http.OutgoingHttpHeaders } = {},
  ): Promise<ProxyAnswer> {
    const { hostname, port } = new URL(proxy.url);
    return new Promise((resolveAnswer, rejectAnswer) => {
      const outgoing = http.request(
        { host: hostname, port, method, path: target, headers, agent: false },
        (incoming) => {
          const chunks: Buffer[] = [];
          incoming.on('data', (chunk: Buffer) => chunks.push(chunk));
          incoming.on('end', () =>
            resolveAnswer({
              status: incoming.statusCode ?? 0,
              headers: incoming.headers,
              body: Buffer.concat(chunks),
            }),
          );
        },
      );
      outgoing.on('error', rejectAnswer);
      outgoing.end();
    });
  }

  it('reads attestation bundles from registry.npmjs.com and passes bytes and end-to-end headers through', async () => {
    const { proxy, calls } = await startProxy();
    const answer = await viaProxy(
      proxy,
      'http://registry.npmjs.org/-/npm/v1/attestations/@playwright%2ftest@1.65.1',
      {
        headers: {
          host: 'registry.npmjs.org',
          accept: '*/*',
          'accept-encoding': 'gzip,deflate',
          'user-agent': 'npm/11.19.1 node/v24.22.3 linux x64 workspaces/false',
          'npm-command': 'audit',
          connection: 'keep-alive',
          'proxy-connection': 'keep-alive',
        },
      },
    );
    expect(answer.status).toBe(200);
    expect(answer.body.equals(BUNDLE)).toBe(true);
    expect(answer.headers['content-encoding']).toBe('gzip');
    expect(answer.headers['cache-control']).toBe('public, max-age=31557600');
    expect(answer.headers['keep-alive']).not.toBe('timeout=99, max=7');
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({
      host: 'registry.npmjs.com',
      port: 443,
      method: 'GET',
      path: '/-/npm/v1/attestations/@playwright%2ftest@1.65.1',
    });
    expect(calls[0]?.headers).toMatchObject({
      host: 'registry.npmjs.com',
      accept: '*/*',
      'accept-encoding': 'gzip,deflate',
      'npm-command': 'audit',
    });
    expect(calls[0]?.headers.connection).toBeUndefined();
    expect(calls[0]?.headers['proxy-connection']).toBeUndefined();
    expect(proxy.counts).toEqual({ registry: 0, attestationBundles: 1, refused: 0 });
  });

  it('reads every other registry path, query included, from registry.npmjs.org', async () => {
    const { proxy, calls } = await startProxy();
    const packument = await viaProxy(proxy, 'http://registry.npmjs.org/workerd?write=true');
    const head = await viaProxy(proxy, 'http://registry.npmjs.org/-/npm/v1/keys', {
      method: 'HEAD',
    });
    const missing = await viaProxy(proxy, 'http://registry.npmjs.org/missing-package');
    expect([packument.status, head.status, missing.status]).toEqual([200, 200, 404]);
    expect(missing.body.toString()).toBe('{"error":"x"}');
    expect(calls.map(({ host, method, path }) => `${method} ${host}${path}`)).toEqual([
      'GET registry.npmjs.org/workerd?write=true',
      'HEAD registry.npmjs.org/-/npm/v1/keys',
      'GET registry.npmjs.org/missing-package',
    ]);
    expect(calls.every((call) => call.headers.host === 'registry.npmjs.org')).toBe(true);
    expect(proxy.counts).toEqual({ registry: 3, attestationBundles: 0, refused: 0 });
  });

  it('keeps a registry.npmjs.org credential away from registry.npmjs.com', async () => {
    const { proxy, calls } = await startProxy();
    const headers = { authorization: 'Bearer npm_example-token' };
    await viaProxy(proxy, 'http://registry.npmjs.org/workerd', { headers });
    await viaProxy(proxy, 'http://registry.npmjs.org/-/npm/v1/attestations/workerd@1.20261123.1', {
      headers,
    });
    expect(calls.map((call) => [call.host, call.headers.authorization])).toEqual([
      ['registry.npmjs.org', 'Bearer npm_example-token'],
      ['registry.npmjs.com', undefined],
    ]);
  });

  it('refuses other methods, hosts, forms and CONNECT without reading upstream', async () => {
    const { proxy, calls } = await startProxy();
    const refused = await Promise.all([
      viaProxy(proxy, 'http://registry.npmjs.org/workerd', { method: 'POST' }),
      viaProxy(proxy, 'http://registry.npmjs.org/workerd', { method: 'PUT' }),
      viaProxy(proxy, 'http://registry.npmjs.org/workerd', { method: 'DELETE' }),
      viaProxy(proxy, '/-/npm/v1/attestations/workerd@1.20261123.1'),
      viaProxy(proxy, 'https://registry.npmjs.org/workerd'),
      viaProxy(proxy, 'http://registry.npmjs.com/-/npm/v1/attestations/workerd@1.20261123.1'),
      viaProxy(proxy, 'http://registry.npmjs.org:8080/workerd'),
      viaProxy(proxy, 'http://user:secret@registry.npmjs.org/workerd'),
      viaProxy(proxy, 'http://example.com/workerd'),
    ]);
    expect(refused.map((answer) => answer.status)).toEqual([
      405, 405, 405, 403, 403, 403, 403, 403, 403,
    ]);

    const { hostname, port } = new URL(proxy.url);
    const connectStatus = await new Promise<number>((resolveConnect, rejectConnect) => {
      const connect = http.request({
        host: hostname,
        port,
        method: 'CONNECT',
        path: 'registry.npmjs.org:443',
        agent: false,
      });
      connect.on('connect', (response: http.IncomingMessage, socket) => {
        socket.destroy();
        resolveConnect(response.statusCode ?? 0);
      });
      connect.on('response', (response: http.IncomingMessage) =>
        resolveConnect(response.statusCode ?? 0),
      );
      connect.on('error', rejectConnect);
      connect.end();
    });
    expect(connectStatus).toBe(405);
    expect(calls).toEqual([]);
    expect(proxy.counts).toEqual({ registry: 0, attestationBundles: 0, refused: 10 });
  });

  it('answers 502 when the upstream connection fails', async () => {
    const { proxy } = await startProxy();
    const answer = await viaProxy(proxy, 'http://registry.npmjs.org/broken');
    expect(answer.status).toBe(502);
  });
});
