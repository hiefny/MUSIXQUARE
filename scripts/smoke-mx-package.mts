import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { CONTROL_API_VERSION } from '../src/control/protocol.ts';
import { PACKAGE_OUTPUT, readPackageManifest } from './lib/mx-package.mts';
import { npmInvocation } from './npm-invocation.mts';

/**
 * Packs the generated package, installs the tarball outside the repository and
 * runs the command through the link npm made for it, as a user would.
 *
 *   node scripts/smoke-mx-package.mts                     pack and install offline
 *   node scripts/smoke-mx-package.mts --tarball=FILE      check this exact tarball
 *   node scripts/smoke-mx-package.mts ... --registry      take playwright-core from npm
 *
 * It never contacts the app or the PRO API, never downloads a browser and never
 * publishes. Offline mode packs the repository's own playwright-core copy. Every
 * process it starts refuses connections that leave this computer, and one attempt
 * fails the run. Only npm's install under --registry goes without that guard.
 */

export interface RunResult {
  readonly code: number | null;
  readonly stdout: string;
  readonly stderr: string;
}

const TIMEOUT_MS = 60_000;
const ROOM = '012345';
const KEY = `mxqr_live_${'a'.repeat(16)}.${'b'.repeat(43)}`;
const MODERN = '2026-07-28';
const LEGACY = '2025-11-25';
/** Answers in the process itself and names what it was asked. Every other address is refused. */
const FETCH_STUB = `globalThis.fetch = async (address, init) => {
  if (String(address) !== 'https://api.musixquare.com/rooms/${ROOM}/playback') throw new Error('Unexpected request');
  const version = new Headers(init.headers).get('Musixquare-Version');
  return Response.json({ ok: true, command: 'playback.get', data: { version } }, { headers: { 'Musixquare-Version': '2' } });
};`;

/** An address set aside for documentation. No packet leaves even if the guard is broken. */
const OUTSIDE = '192.0.2.1';

/** Refuses each connection to another computer and writes its host to the log. */
const networkGuard = (log: string) => `import { appendFileSync } from 'node:fs';
import { Socket } from 'node:net';
const connect = Socket.prototype.connect;
Socket.prototype.connect = function (...args) {
  const [first, second] = Array.isArray(args[0]) ? args[0] : args;
  const options = typeof first === 'object' ? first : { port: first, host: second };
  const pipe = options.path || (typeof first === 'string' && !/^[0-9]+$/.test(first));
  const host = typeof options.host === 'string' ? options.host : 'localhost';
  if (pipe || /^(?:localhost|127(?:[.][0-9]+){3}|::1)$/.test(host)) return connect.apply(this, args);
  appendFileSync(${JSON.stringify(log)}, host + '\\n');
  throw new Error('Refused a connection to another computer');
};`;

/** Modules to load before the program. The flag has no space, so NODE_OPTIONS can carry it. */
const preload = (...modules: readonly string[]) =>
  modules.map((source) => `--import=data:text/javascript,${encodeURIComponent(source)}`).join(' ');

export function check(condition: unknown, message: string, result?: RunResult): asserts condition {
  if (condition) return;
  const detail = result
    ? `\nexit ${result.code}\nstdout: ${result.stdout.slice(0, 2_000)}\nstderr: ${result.stderr.slice(0, 2_000)}`
    : '';
  throw new Error(`[mx-package] ${message}${detail}`);
}

function isReply(value: unknown): value is Record<string, unknown> {
  return (
    typeof value === 'object' && value !== null && 'jsonrpc' in value && value.jsonrpc === '2.0'
  );
}

/** Every stdout line has to be one JSON-RPC reply; an empty or foreign line fails here. */
export function jsonRpcReplies(result: RunResult): Array<Record<string, unknown>> {
  check(result.stdout.endsWith('\n'), 'The last reply has no line end.', result);
  return result.stdout
    .slice(0, -1)
    .split('\n')
    .map((line) => {
      let reply: unknown;
      try {
        reply = JSON.parse(line);
      } catch {
        reply = null;
      }
      check(isReply(reply), 'stdout carries more than JSON-RPC.', result);
      return reply;
    });
}

/** The start screen is for a person at a terminal, and every stream here is a pipe. */
export function checkNoArtwork(result: RunResult): void {
  check(!/[█▀▄\x1b]/u.test(result.stdout + result.stderr), 'A pipe got the start screen.', result);
}

interface RunOptions {
  readonly cwd: string;
  readonly env?: NodeJS.ProcessEnv;
  readonly input?: string;
  /** Keeps stdin open until stderr shows this text. Without it, stdin ends after the input. */
  readonly until?: string | undefined;
  readonly verbatim?: boolean;
}

function run(
  executable: string,
  args: readonly string[],
  { cwd, env, input = '', until, verbatim = false }: RunOptions,
): Promise<RunResult> {
  return new Promise((done, fail) => {
    const child = spawn(executable, args, {
      cwd,
      env: { ...process.env, ...env },
      timeout: TIMEOUT_MS,
      windowsVerbatimArguments: verbatim,
    });
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8').on('data', (text: string) => (stdout += text));
    child.stderr.setEncoding('utf8').on('data', (text: string) => {
      stderr += text;
      if (until !== undefined && stderr.includes(until)) child.stdin.end();
    });
    child.on('error', fail);
    // After a timeout on Windows only cmd.exe is gone. The end of its input stops the tool.
    child.on('exit', () => child.stdin.end());
    child.on('close', (code) => done({ code, stdout, stderr }));
    child.stdin.on('error', () => undefined);
    child.stdin.write(input);
    if (until === undefined) child.stdin.end();
  });
}

/** The silence of the guard says something only after it caught a connection. */
export async function checkNetworkGuard(work: string): Promise<void> {
  const log = join(work, 'guard-check.log');
  const program = `import { connect } from 'node:net';
import { createServer } from 'node:http';
const refused = async (attempt) => {
  try { await attempt(); } catch { return; }
  throw new Error('A connection was not refused');
};
await refused(() => fetch('http://${OUTSIDE}/'));
await refused(() => fetch('https://${OUTSIDE}/'));
await refused(() => connect(80, '${OUTSIDE}'));
await refused(() => connect({ port: 80, host: '${OUTSIDE}' }));
const server = createServer((_, response) => response.end('local'));
await new Promise((ready) => server.listen(0, '127.0.0.1', ready));
console.log(await (await fetch('http://127.0.0.1:' + server.address().port)).text());
server.close();
server.closeAllConnections();`;
  const args = [preload(networkGuard(log)), '--input-type=module', '--eval', program];
  const result = await run(process.execPath, args, { cwd: work });
  check(result.code === 0 && result.stdout === 'local\n', 'The network guard is broken.', result);
  check(
    readFileSync(log, 'utf8') === `${OUTSIDE}\n`.repeat(4),
    'The network guard kept no record.',
    result,
  );
}

/** One attempt is enough to fail the run. The guard writes one host on each line of the log. */
export function checkNoAttempts(log: string): void {
  const tried = readFileSync(log, 'utf8').split('\n').filter(Boolean);
  check(tried.length === 0, `Connections to other computers: ${tried.join(', ')}.`);
}

async function npm(
  args: readonly string[],
  cwd: string,
  cache: string,
  nodeOptions: string,
): Promise<string> {
  const { executable, prefixArgs } = npmInvocation();
  const result = await run(executable, [...prefixArgs, ...args], {
    cwd,
    // The update check would ask the registry even for an offline install.
    env: {
      npm_config_cache: cache,
      npm_config_update_notifier: 'false',
      NODE_OPTIONS: nodeOptions,
    },
  });
  check(result.code === 0, `npm ${args[0]} failed.`, result);
  return result.stdout;
}

async function pack(
  source: string,
  destination: string,
  cache: string,
  nodeOptions: string,
): Promise<string> {
  const args = ['pack', source, '--ignore-scripts', '--pack-destination', destination, '--silent'];
  const name = (await npm(args, destination, cache, nodeOptions)).trim();
  return join(destination, name);
}

/** A loopback server that answers 404 and keeps the requested paths. */
async function refusingServer(): Promise<{ url: string; asked: string[]; close(): Promise<void> }> {
  const asked: string[] = [];
  const server = createServer((request, response) => {
    asked.push(request.url ?? '');
    response.writeHead(404).end();
  });
  await new Promise<void>((ready) => server.listen(0, '127.0.0.1', ready));
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}/`,
    asked,
    close: async () => {
      const closed = new Promise((done) => server.close(done));
      server.closeAllConnections();
      await closed;
    },
  };
}

/** The installed command, started through npm's link in the consumer project. */
interface Installed {
  readonly name: string;
  /** What the tool tells a person to type. */
  readonly run: string;
  readonly version: string;
  start(
    args: string,
    options?: Pick<RunOptions, 'input' | 'until'> & {
      env?: NodeJS.ProcessEnv;
      /** Source of a module that loads before the command. */
      stub?: string;
    },
  ): Promise<RunResult>;
}

/** Values of the caller must not reach the checks that expect no credentials or browsers. */
function cleanEnvironment(browsers: string): NodeJS.ProcessEnv {
  const removed = Object.keys(process.env)
    .filter((key) => /^(?:MXQR_|PLAYWRIGHT_|NODE_OPTIONS$)/iu.test(key))
    .map((key) => [key, undefined]);
  // With TERM set, Windows would draw block characters too, so a faulty check for a terminal shows.
  const drawable = { TERM: 'xterm-256color', NO_COLOR: undefined };
  return { ...Object.fromEntries(removed), ...drawable, PLAYWRIGHT_BROWSERS_PATH: browsers };
}

async function installPackage(
  root: string,
  work: string,
  guard: string,
  { tarball, registry }: SmokeOptions,
): Promise<Installed> {
  const { name, version } = readPackageManifest(root);
  const cache = join(work, 'cache');
  const home = join(work, 'consumer');
  const browsers = join(work, 'no-browsers');
  for (const folder of [cache, home, browsers]) mkdirSync(folder);
  const target = tarball ?? (await pack(join(root, PACKAGE_OUTPUT), work, cache, preload(guard)));
  const playwright = join(root, 'node_modules/playwright-core');
  const local = registry ? [] : [await pack(playwright, work, cache, preload(guard)), '--offline'];
  writeFileSync(join(home, 'package.json'), '{ "name": "consumer", "private": true }\n');
  const quiet = ['--ignore-scripts', '--no-audit', '--no-fund', '--no-package-lock'];
  await npm(['install', target, ...local, ...quiet], home, cache, registry ? '' : preload(guard));

  const manifest = readFileSync(join(home, 'node_modules', name, 'package.json'), 'utf8');
  const installed = JSON.parse(manifest) as { version: string };
  check(installed.version === version, `Installed ${installed.version}, expected ${version}.`);

  const link = join(home, 'node_modules', '.bin', name);
  const clean = cleanEnvironment(browsers);
  return {
    name,
    run: `npx ${name}@${version}`,
    version,
    start: (args, { env, stub, ...rest } = {}) => {
      const NODE_OPTIONS = preload(guard, ...(stub ? [stub] : []));
      const options = { ...rest, cwd: home, env: { ...clean, NODE_OPTIONS, ...env } };
      if (process.platform !== 'win32') return run(link, args ? args.split(' ') : [], options);
      const line = ['/d', '/s', '/c', `""${link}.cmd" ${args}"`];
      return run(process.env.ComSpec ?? 'cmd.exe', line, { ...options, verbatim: true });
    },
  };
}

async function checkTexts({ run, version, start }: Installed): Promise<void> {
  const shown = await start('--version');
  const line = `MUSIXQUARE ${version} · control API v${CONTROL_API_VERSION}\n`;
  check(shown.code === 0 && shown.stdout === line, '--version is wrong.', shown);

  const help = await start('--help');
  check(help.code === 0 && help.stderr === '', '--help failed.', help);
  check(help.stdout.split('MUSIXQUARE control').length === 2, '--help must print once.', help);
  for (const usage of [
    'browser [--url=http://localhost:3000/] [--channel=chrome|msedge] [--headed|--headless]',
    'browser --headed',
    'install-browser [--headed]',
    'mcp [--browser] [--allow=room.create,playback.play]',
    '--version',
  ])
    check(help.stdout.includes(`\n  ${run} ${usage}\n`), `--help lacks "${usage}".`, help);
  check(!help.stdout.includes('scripts/mx.mts'), '--help names the checkout.', help);

  const bare = await start('');
  checkNoArtwork(bare);
  check(
    bare.code === 0 && bare.stderr === '' && bare.stdout === help.stdout,
    'A run without arguments must print the help to a pipe.',
    bare,
  );
}

/** Each refused start says one fixed text on standard error and leaves standard output empty. */
async function checkRefusals({ run, start }: Installed): Promise<void> {
  const keyless = (target: string) =>
    'Set MXQR_ROOM to a six-digit PRO room code.\n' +
    `Without a PRO key, run "${run} ${target}" instead.\n`;
  for (const [args, said] of [
    ['playback get', keyless('browser')],
    ['mcp', keyless('mcp --browser')],
    ['mcp --allow=playback.play --allow=playback.pause', 'Supply --allow once.\n'],
    ['browser --channel=chrome --channel=msedge', 'Supply --channel once.\n'],
    ['mcp --headed', 'Only the isolated browser accepts --headed.\n'],
    ['playback get --headed', 'Only the isolated browser accepts --headed.\n'],
    ['browser --headed --headed', 'Supply --headed once.\n'],
    ['mcp --browser --headed=yes', 'Use --headed without a value.\n'],
    ['mcp --headless', 'Only the isolated browser accepts --headless.\n'],
    ['playback get --headless', 'Only the isolated browser accepts --headless.\n'],
    ['browser --headless --headless', 'Supply --headless once.\n'],
    ['mcp --browser --headless=yes', 'Use --headless without a value.\n'],
    ['browser --headed --headless', 'Use --headed or --headless, not both.\n'],
    ['install-browser --headed=yes', 'Use --headed without a value.\n'],
    ['install-browser firefox', 'install-browser accepts only --headed.\n'],
    ['install-browser --headless', 'install-browser accepts only --headed.\n'],
    ['mcp --allow=playback.paly', 'Unsupported tool "playback.paly" in --allow.\n'],
  ] as const) {
    const refused = await start(args);
    checkNoArtwork(refused);
    check(refused.code === 1 && refused.stdout === '', `"${args}" must be refused.`, refused);
    check(refused.stderr === said, `"${args}" is refused with another text.`, refused);
  }
}

const PRO = { env: { MXQR_ROOM: ROOM, MXQR_API_KEY: KEY }, stub: FETCH_STUB };

async function checkPro({ start }: Installed): Promise<void> {
  const once = await start('playback get', PRO);
  checkNoArtwork(once);
  check(once.code === 0 && once.stderr === '', 'The one-shot PRO command failed.', once);
  const answer = JSON.parse(once.stdout) as { ok: boolean; data: { version: string } };
  check(
    answer.ok && answer.data.version === String(CONTROL_API_VERSION),
    'The PRO answer is wrong.',
    once,
  );
}

const message = (id: number, method: string, params: Record<string, unknown> = {}) =>
  `${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`;
const _meta = { 'io.modelcontextprotocol/protocolVersion': MODERN };
const MODERN_START = message(1, 'server/discover', { _meta }) + message(2, 'tools/list', { _meta });
const LEGACY_START =
  message(1, 'initialize', {
    protocolVersion: LEGACY,
    capabilities: {},
    clientInfo: { name: 'smoke', version: '1' },
  }) + message(2, 'tools/list');

interface McpResult {
  readonly protocolVersion?: string;
  readonly supportedVersions?: readonly string[];
  readonly serverInfo?: { version: string };
  readonly _meta?: Record<string, { version: string }>;
  readonly tools?: readonly unknown[];
  readonly ttlMs?: unknown;
  readonly cacheScope?: unknown;
  readonly isError?: boolean;
  readonly content?: ReadonlyArray<{ text: string }>;
}

function mcpResults(session: RunResult, expected: number): McpResult[] {
  const replies = jsonRpcReplies(session);
  const inOrder = replies.every((reply, index) => reply.id === index + 1 && 'result' in reply);
  check(replies.length === expected && inOrder, `Expected ${expected} MCP results.`, session);
  return replies.map((reply) => reply.result as McpResult);
}

async function checkMcp({ version, start }: Installed): Promise<void> {
  const older = await start('mcp', { ...PRO, input: LEGACY_START });
  const newer = await start('mcp', { ...PRO, input: MODERN_START });
  for (const session of [older, newer]) {
    checkNoArtwork(session);
    check(session.code === 0 && session.stderr === '', 'The MCP server failed.', session);
    check(mcpResults(session, 2)[1]?.tools?.length, 'No tools listed.', session);
  }
  const [initialized] = mcpResults(older, 2);
  check(initialized?.protocolVersion === LEGACY, 'The older revision is refused.', older);
  check(initialized.serverInfo?.version === version, 'serverInfo is stale.', older);
  check(!/ttlMs|cacheScope/u.test(older.stdout), 'The older revision has cache hints.', older);
  const [discovered, list] = mcpResults(newer, 2);
  const serverInfo = discovered?._meta?.['io.modelcontextprotocol/serverInfo'];
  check(discovered?.supportedVersions?.includes(MODERN), 'The revision is missing.', newer);
  check(serverInfo?.version === version, 'serverInfo is stale.', newer);
  // The official client refuses either result without both hints.
  for (const result of [discovered, list]) {
    check(typeof result?.ttlMs === 'number', 'ttlMs is missing.', newer);
    check(result.cacheScope === 'private', 'cacheScope is missing.', newer);
  }
}

/**
 * Without a browser the tool names its own install command and nothing else. Playwright's text
 * would suggest an unversioned download.
 */
async function checkMissingBrowser(
  { start }: Installed,
  target: string,
  hint: string,
): Promise<void> {
  const notice =
    process.platform === 'linux' ? 'On Linux the browser runs without the Chromium sandbox.\n' : '';
  const said = `${notice}${hint}\n`;

  const closed = await start(`browser ${target}`);
  checkNoArtwork(closed);
  check(closed.code === 1 && closed.stdout === '', 'Browser mode must fail.', closed);
  check(closed.stderr === said, 'Browser mode must print only the install hint.', closed);

  // The client gets its handshake and tool list even where no browser can start, and the
  // person reads the same sentence as the result of the first tool call. A call that was
  // received counts in the same way when the input ends right after it.
  for (const until of [hint, undefined]) {
    const waiting = await start(`mcp --browser ${target}`, {
      input: MODERN_START + message(3, 'tools/call', { _meta, name: 'getState' }),
      until,
    });
    checkNoArtwork(waiting);
    const [, list, call] = mcpResults(waiting, 3);
    check(list?.tools?.length, 'No browser tools listed.', waiting);
    check(call?.isError && call.content?.[0]?.text === hint, 'The call has no hint.', waiting);
    check(waiting.code === 1 && waiting.stderr === said, 'The MCP server hid the hint.', waiting);
  }
}

/**
 * Proves that the installed command finds playwright-core's own installer. The refused download
 * names the build it wanted, and nothing is installed.
 */
async function checkInstaller(
  { start }: Installed,
  server: Awaited<ReturnType<typeof refusingServer>>,
  headed: boolean,
): Promise<void> {
  server.asked.length = 0;
  const install = await start(headed ? 'install-browser --headed' : 'install-browser', {
    env: { PLAYWRIGHT_DOWNLOAD_HOST: server.url },
  });
  check(install.code === 1 && install.stdout === '', 'The refused download passed.', install);
  check(
    install.stderr.startsWith('Installing Chromium for this version. ') &&
      !install.stderr.includes('Chromium for this version is ready.'),
    'install-browser reports the wrong state.',
    install,
  );
  const wanted = headed
    ? /\/chrom(?:e|ium)-(?!headless)[^/]*\.zip$/u
    : /headless-shell[^/]*\.zip$/u;
  check(
    server.asked.length > 0 && server.asked.every((path) => wanted.test(path)),
    `install-browser asked for another build: ${server.asked.join(', ') || 'none'}.`,
    install,
  );
}

async function smoke(root: string, options: SmokeOptions): Promise<void> {
  // realpath: a temporary folder can itself be a link, and only npm's link is under test.
  const work = realpathSync(mkdtempSync(join(tmpdir(), 'mx-package-')));
  const server = await refusingServer();
  const attempts = join(work, 'attempts.log');
  writeFileSync(attempts, '');
  try {
    await checkNetworkGuard(work);
    const installed = await installPackage(root, work, networkGuard(attempts), options);
    const { name, version, run } = installed;
    await checkTexts(installed);
    await checkRefusals(installed);
    await checkPro(installed);
    await checkMcp(installed);
    const address = `--url=${server.url}`;
    await checkMissingBrowser(
      installed,
      address,
      `Chromium for this version is not installed. Run "${run} install-browser" once and try again.`,
    );
    await checkMissingBrowser(
      installed,
      `${address} --headed`,
      `The Chromium build with a window is not installed. Run "${run} install-browser --headed" once, or add --channel=chrome or --channel=msedge to use an installed browser.`,
    );
    check(server.asked.length === 0, 'A missing browser must stop before any request.');
    await checkInstaller(installed, server, false);
    await checkInstaller(installed, server, true);
    checkNoAttempts(attempts);
    console.log(`[mx-package] ${name}@${version} passed on Node ${process.versions.node}`);
  } finally {
    await server.close();
    rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}

export interface SmokeOptions {
  readonly tarball: string | undefined;
  readonly registry: boolean;
}

export function smokeOptions(args: readonly string[]): SmokeOptions {
  // An empty path would mean the current folder, so it is refused like any other mistake.
  const unknown = args.filter((arg) => arg !== '--registry' && !/^--tarball=./u.test(arg));
  check(unknown.length === 0, `Unknown option: ${unknown.join(' ')}`);
  const tarball = args.find((arg) => arg.startsWith('--tarball='))?.slice('--tarball='.length);
  return {
    tarball: tarball === undefined ? undefined : resolve(tarball),
    registry: args.includes('--registry'),
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
  await smoke(root, smokeOptions(process.argv.slice(2)));
}
