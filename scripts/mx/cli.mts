import { ReadableStream } from 'node:stream/web';
import type { Invoke, Parameters } from '../../src/control/client.ts';
import { CONTROL_API_VERSION, failure } from '../../src/control/protocol.ts';
import { fullBanner, terminalLook } from './banner.mts';
import { appAddress, endOnSignal, openBrowserSession, type BrowserChannel } from './browser.mts';
import { installBrowser } from './install.mts';
import { createMcpHandler, type ToolInvoke } from './mcp.mts';
import { createProClient } from './pro.mts';
import { program, versionText } from './program.mts';
import { deferSession } from './session.mts';
import { StartupError, startupMessage } from './startup.mts';
import { commandGroups, controlTools } from './tools.mts';

const help = `MUSIXQUARE control · V${CONTROL_API_VERSION}

  ${program} browser [--url=http://localhost:3000/] [--channel=chrome|msedge] [--headed|--headless]
      Keep an isolated browser open. Enter one command per line, exit with Ctrl+D or exit.
      room join 123456 | playback play | playback seek 30 | audio volume 40
      YouTube plays only with a window. In a terminal the tool asks whether to open one.
      --headed opens it without asking, and --headless runs without one.

  ${program} browser --headed
      Host a room with YouTube, and do the steps that need a person in the window.
      room create | queue add https://youtu.be/dEmO12aBc34 | playback pause

  ${program} install-browser [--headed]
      Download the Chromium build the browser needs, once per version of this tool.
      A window needs another build: add --headed here to download that one.
      With --channel the browser is your installed Chrome or Edge and needs no download.

  ${program} getCapabilities
  ${program} playback get
  ${program} queue add https://youtu.be/dEmO12aBc34
      PRO uses MXQR_ROOM and MXQR_API_KEY from the environment. Never pass a key as an argument.
      For a retry use --idempotency-key=... with the original arguments and key.

  ${program} mcp [--browser] [--allow=room.create,playback.play]
      MCP stdio starts read-only. Only explicitly listed actions are enabled.
      With --browser it also takes --url, --channel, --headed and --headless.
      YouTube plays there only with --headed.

  ${program} --version

  All commands and arguments: https://musixquare.com/developers/
`;

function record(value: unknown): value is Parameters {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseCommand(
  line: string,
  target: 'browser' | 'pro',
): { command: string; params: Parameters } {
  if (line.startsWith('{')) {
    const parsed: unknown = JSON.parse(line);
    if (
      record(parsed) &&
      typeof parsed.command === 'string' &&
      (parsed.params === undefined || record(parsed.params))
    ) {
      return { command: parsed.command, params: parsed.params ?? {} };
    }
    throw new Error('Expected command and params.');
  }
  const [word = '', second = '', ...tail] = line.split(/\s+/);
  const grouped = commandGroups.includes(word);
  const command =
    word === 'status'
      ? target === 'browser'
        ? 'getState'
        : 'room.get'
      : grouped
        ? word + '.' + second
        : word;
  const raw = grouped ? tail.join(' ') : [second, ...tail].join(' ').trim();
  if (!raw) return { command, params: {} };
  if (raw.startsWith('{')) {
    const body: unknown = JSON.parse(line.slice(line.indexOf('{')));
    if (!record(body)) throw new Error('Expected a JSON object.');
    return { command, params: body };
  }
  const short = new Map([
    ['room.join', 'code'],
    ['queue.add', 'url'],
    ['playback.seek', 'positionSeconds'],
    ['playback.playItem', 'queueItemId'],
    ['queue.remove', 'queueItemId'],
    ['commands.get', 'commandId'],
    ['playlists.select', 'playlist'],
    ['playlists.getQueue', 'playlist'],
    ['audio.volume', 'percent'],
    ['audio.channel', 'channel'],
    ['audio.eq', 'preset'],
    ['settings.theme', 'mode'],
  ]);
  const key = short.get(command);
  // cmd.exe keeps single quotes, so quoted JSON arrives as one word that starts with a quote.
  if (!key || /^['"]|\s/.test(raw)) throw new Error('Supply named arguments as a JSON object.');
  const value = ['positionSeconds', 'playlist', 'percent'].includes(key) ? Number(raw) : raw;
  if (typeof value === 'number' && !Number.isFinite(value))
    throw new Error('Expected a finite number.');
  return { command, params: { [key]: value } };
}

export async function runLine(line: string, target: 'browser' | 'pro', invoke: Invoke) {
  try {
    const { command, params } = parseCommand(line.trim(), target);
    return await invoke(command, params);
  } catch (error) {
    // The session refused the command. Nothing was wrong with the line.
    if (error instanceof StartupError) return failure('NOT_READY', error.message);
    return failure('INVALID_REQUEST', 'Expected a command followed by named JSON arguments.');
  }
}

/**
 * Standard input split at LF alone. node:readline also ends a line at U+2028 and
 * U+2029, which JSON leaves unescaped inside a string. Text carried by one command
 * line would then run as further commands, and a JSON-RPC message would be cut into
 * pieces that fail to parse, so its id would get no reply.
 */
export async function* readLines(input: AsyncIterable<string | Uint8Array>) {
  const decoder = new TextDecoder();
  const withoutReturn = (line: string) => (line.endsWith('\r') ? line.slice(0, -1) : line);
  // An unfinished line stays in pieces, so a long one is joined once and not per chunk.
  let held: string[] = [];
  for await (const chunk of input) {
    const text = typeof chunk === 'string' ? chunk : decoder.decode(chunk, { stream: true });
    let start = 0;
    for (let end = text.indexOf('\n'); end !== -1; end = text.indexOf('\n', start)) {
      held.push(text.slice(start, end));
      yield withoutReturn(held.join(''));
      held = [];
      start = end + 1;
    }
    if (start < text.length) held.push(text.slice(start));
  }
  const last = held.join('') + decoder.decode();
  if (last) yield withoutReturn(last);
}

/**
 * Reads on while a call runs, so the end of the input is seen even behind a call that never
 * answers. The chunks wait in memory: they come from the program that started this one.
 */
function readAhead(input: AsyncIterable<string | Uint8Array>, ended: () => void) {
  return new ReadableStream<string | Uint8Array>({
    async start(controller) {
      try {
        for await (const chunk of input) controller.enqueue(chunk);
      } finally {
        ended();
      }
      controller.close();
    },
    // After exit the read that is under way would otherwise hold the process.
    cancel: () => void process.stdin.destroy(),
  });
}

/** One line per reply for any line reader: JSON leaves these three separators raw. */
const replyLine = (reply: unknown) =>
  JSON.stringify(reply).replace(
    /[\u0085\u2028\u2029]/g,
    (separator) => '\\u' + separator.charCodeAt(0).toString(16).padStart(4, '0'),
  );

/**
 * One reply per line: a typed command, or a JSON-RPC message when a handler is given.
 * Each reply is written before the next line is read. While `opening` holds, a tool call
 * waits for the browser, so reading goes on: the messages after it get their replies, and
 * the end of the input is seen at once.
 */
export async function serveLines(
  input: AsyncIterable<string | Uint8Array>,
  target: 'browser' | 'pro',
  invoke: Invoke,
  handle: ReturnType<typeof createMcpHandler> | null,
  write: (reply: unknown) => void,
  opening: () => boolean = () => false,
) {
  for await (const line of readLines(input)) {
    if (!handle) {
      if (line.trim() === 'exit') break;
      if (line.trim()) write(await runLine(line, target, invoke));
      continue;
    }
    let message: unknown;
    try {
      message = JSON.parse(line);
    } catch {
      write({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } });
      continue;
    }
    const waits = opening();
    const answered = handle(message).then((reply) => {
      if (reply !== undefined) write(reply);
    });
    if (!waits) await answered;
  }
}

const channels: readonly string[] = ['chrome', 'msedge'] satisfies BrowserChannel[];
const isChannel = (value: string): value is BrowserChannel => channels.includes(value);

/** A switch without a value. One that is given would otherwise be dropped without a word. */
function readSwitch(argv: string[], name: string): boolean {
  const given = argv.filter((arg) => arg === name || arg.startsWith(name + '='));
  if (given.length > 1) throw new StartupError(`Supply ${name} once.`);
  if (given[0]?.includes('=')) throw new StartupError(`Use ${name} without a value.`);
  return given.length === 1;
}

function readLaunch(argv: string[]) {
  const mcp = argv[0] === 'mcp';
  const target: 'browser' | 'pro' =
    argv[0] === 'browser' || (mcp && argv.includes('--browser')) ? 'browser' : 'pro';
  const option = (name: string, repeated = `Supply ${name} once.`) => {
    const [first, ...more] = argv.filter((arg) => arg.startsWith(name + '='));
    // Reading one of them would drop the rest without a word.
    if (more.length > 0) throw new StartupError(repeated);
    return first?.slice(name.length + 1);
  };
  const address = option('--url');
  const channel = option('--channel');
  const headed = readSwitch(argv, '--headed');
  const headless = readSwitch(argv, '--headless');
  if (address !== undefined && target !== 'browser')
    throw new StartupError('Only the isolated browser accepts --url.');
  if (channel !== undefined && target !== 'browser')
    throw new StartupError('Only the isolated browser accepts --channel.');
  if (headed && target !== 'browser')
    throw new StartupError('Only the isolated browser accepts --headed.');
  if (headless && target !== 'browser')
    throw new StartupError('Only the isolated browser accepts --headless.');
  if (headed && headless) throw new StartupError('Use --headed or --headless, not both.');
  if (channel !== undefined && !isChannel(channel))
    throw new StartupError('Use --channel=chrome or --channel=msedge.');
  const key = option('--idempotency-key', 'Supply one idempotency key.');
  const allow = option('--allow')?.split(',') ?? [];
  if (mcp || target === 'browser') {
    for (const arg of argv.slice(1)) {
      if (mcp && (arg === '--browser' || arg.startsWith('--allow='))) continue;
      if (target === 'browser' && /^--(?:(?:url|channel)=|head(?:ed|less)$)/.test(arg)) continue;
      throw new StartupError(`Invalid launch option. Run "${program} --help" for examples.`);
    }
  }
  // A mistyped name or address stops here, before a browser starts or a missing key is reported.
  if (mcp) controlTools(target, allow);
  if (target === 'browser') appAddress(address);
  // Left open when neither is given, because a person at a terminal is asked.
  const choice = { channel, headed: headed || headless ? headed : undefined };
  return { mcp, target, address, choice, key, allow };
}

function fail(sentence: string) {
  console.error(sentence);
  process.exitCode = 1;
}

/**
 * An MCP client gives up on a server that is silent until Chromium and the app are ready, so
 * there the opening waits for the first request of a session. The plain command opens first and
 * stops there after a failure, before it runs any command.
 */
async function openTarget({ mcp, target, address, choice }: ReturnType<typeof readLaunch>) {
  if (target === 'pro') return null;
  if (mcp)
    return deferSession((signal) => openBrowserSession(address, { ...choice, signal }), fail);
  const session = await openBrowserSession(address, choice);
  const opened = deferSession(async () => session, fail);
  opened.start();
  return opened;
}

function proInvoke(key: string | undefined): ToolInvoke {
  const pro = createProClient({
    roomCode: process.env.MXQR_ROOM ?? '',
    apiKey: process.env.MXQR_API_KEY ?? '',
  });
  return (name, params, options) =>
    pro.invoke(name, params, options ?? (key !== undefined ? { idempotencyKey: key } : {}));
}

/** Asks until one line answers. The end of the input is no answer. */
async function askForWindow(lines: AsyncIterator<string>): Promise<boolean | undefined> {
  const release = endOnSignal();
  try {
    for (;;) {
      process.stderr.write(
        'Open a browser window too? YouTube plays only in a window that you can see. [Y/n] ',
      );
      const { done, value } = await lines.next();
      if (done) return undefined;
      const answer = value.trim().toLowerCase();
      if (['', 'y', 'yes'].includes(answer)) return true;
      if (['n', 'no'].includes(answer)) return false;
    }
  } finally {
    release();
  }
}

/** Hands on the lines behind the answer, which can have arrived together with it. */
async function* remaining(lines: AsyncIterable<string>) {
  for await (const line of lines) yield line + '\n';
}

async function control(argv: string[]) {
  const launch = readLaunch(argv);
  const typed = launch.target === 'browser' && !launch.mcp && process.stdin.isTTY;
  // Standard output carries the replies, and the browser takes a while to open.
  if (typed) showBanner(process.stderr, false);
  if (!typed || !process.stderr.isTTY || launch.choice.headed !== undefined)
    return serve(argv, launch, process.stdin);
  const lines = readLines(process.stdin);
  try {
    const headed = await askForWindow(lines);
    if (headed === undefined) return;
    launch.choice.headed = headed;
    await serve(argv, launch, remaining(lines));
  } finally {
    // The read that is under way would hold the process after a browser that did not open.
    process.stdin.destroy();
  }
}

async function serve(
  argv: string[],
  launch: ReturnType<typeof readLaunch>,
  source: AsyncIterable<string | Uint8Array>,
) {
  const { mcp, target, key, allow } = launch;
  const browser = await openTarget(launch);
  try {
    const invoke = browser?.invoke ?? proInvoke(key);
    if (!browser && !mcp) {
      const line = argv.filter((arg) => !arg.startsWith('--idempotency-key=')).join(' ');
      const result = await runLine(line, target, invoke);
      console.log(replyLine(result));
      if (!result.ok) process.exitCode = 1;
      return;
    }
    const handle = mcp ? createMcpHandler(target, invoke, allow, browser?.start) : null;
    if (!handle && process.stdin.isTTY)
      console.error('MUSIXQUARE · try getCapabilities, room create, status or exit');
    const write = (reply: unknown) => console.log(replyLine(reply));
    const input = browser ? readAhead(source, browser.inputEnded) : source;
    await serveLines(input, target, invoke, handle, write, browser?.opening);
  } finally {
    await browser?.close();
  }
}

/** Artwork for a person at a terminal that can draw it. A pipe or a file gets none of it. */
function showBanner(stream: NodeJS.WriteStream, commands: boolean): boolean {
  const look = terminalLook(stream);
  const screen = look ? fullBanner(look.columns, { ...look, commands }) : '';
  if (screen) stream.write(screen);
  return screen !== '';
}

async function main(argv: string[]) {
  const [first = 'help'] = argv;
  // The help takes its place wherever the screen would leave out the commands.
  if (argv.length === 0 && showBanner(process.stdout, true)) return;
  if (first === 'help' || argv.includes('--help') || argv.includes('-h')) {
    console.log(help);
  } else if (first === '--version' || first === '-v') {
    console.log(`MUSIXQUARE ${versionText}`);
  } else if (first === 'install-browser') {
    const headed = readSwitch(argv, '--headed');
    if (argv.length > (headed ? 2 : 1))
      throw new StartupError('install-browser accepts only --headed.');
    process.exitCode = await installBrowser(headed);
  } else {
    await control(argv);
  }
}

/** Importing this module starts nothing: a launcher calls run once, whatever path led to it. */
export function run(argv: string[]): Promise<void> {
  return main(argv).catch((error: unknown) => {
    // Do not log launch URLs, credentials or browser process diagnostics on stdio.
    fail(startupMessage(error, argv[0] === 'mcp'));
  });
}
